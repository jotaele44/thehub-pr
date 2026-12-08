import { describe, expect, it, vi } from 'vitest';
import elementsText from '../fixtures/satellite-elements.json?raw';
import { loadSatelliteElements } from '../satelliteElements';
import { gpUrl } from '../satellites';
import aircraftReference from './fixtures/aircraftReference.json';
import { EMPTY_SOURCE_DRAFT, MAX_DRAFT_SOURCES, TRACKS_SOURCE_NAME, tracksAsSource } from './alignmentForm';
import { MAX_EVENTS } from './clockAlignment';
import { EMPTY_DECLARATION_DRAFT, EMPTY_OBSERVATION_DRAFT } from './exclusionForm';
import { parseTrackCsv } from './aircraftTracks';
import { runExclusion } from './runExclusion';

// P6-D, FDX-038: other sources on the same timeline as the reported observation. The alignment is on when the person adds a
// source; the tracks file then joins it. A receipt made with no extra source is byte-identical to what it was before.
const frozen = JSON.parse(elementsText).items;
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const satelliteData = () => loadSatelliteElements({ fetchImpl: vi.fn(async (url) => ok(answers[url])), now: new Date('2026-11-04T08:00:00Z') });
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const csv = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const DECLARATION = { ...EMPTY_DECLARATION_DRAFT, source: 'reference tracks', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
const at = (seconds) => new Date(EPOCH + 300000 + seconds * 1000).toISOString();
const draft = (patch = {}) => ({
  ...EMPTY_OBSERVATION_DRAFT, time: at(0), timeUncertainty: '30',
  lat: String(aircraftReference.observer.lat), lon: String(aircraftReference.observer.lon), height: String(aircraftReference.observer.height),
  azimuth: '200', elevation: '60', azimuthReference: 'TRUE', tolerance: '0.5', ...patch,
});
const camera = (patch = {}) => ({ ...EMPTY_SOURCE_DRAFT, name: 'Phone camera', sensorType: 'camera_frame', times: `${at(-10)}\n${at(5)}\n${at(60)}`, ...patch });
const generatedAt = new Date('2026-12-01T00:00:00Z');

describe('a run with no other source', () => {
  it('has no alignment, and its receipt is byte-identical to what it was before this existed', async () => {
    const r = await runExclusion({ observationDraft: draft(), tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, satelliteData: await satelliteData(), generatedAt });
    expect(r.ok).toBe(true);
    expect(r.alignment).toBeNull();
    expect(r.receipt.alignment).toBeNull();
    expect(r.receipt.engines.alignment).toBeNull();
    // the digest of this receipt, pinned when the alignment was added: nothing about it may change when there is no source
    expect(r.receipt.contentDigest).toBe('f92dd9b524bf599e7e5af0d99ec8662ec95e15936e48bbacf2464eae8a19c706');
  });
});

describe('a run with other sources', () => {
  it('aligns them on one timeline, says which cover the reported window, and puts that in the receipt with its digest', async () => {
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera()], generatedAt });
    expect(r.ok).toBe(true);
    expect(r.alignment.contract).toBe('sky-clock-alignment-v1');
    expect(r.alignment.counts).toMatchObject({ sources: 1, events: 3, timestamps: 3 });
    expect(r.alignmentCoverage).toHaveLength(1);
    // the window is the reported time +- 30 s: two of the three frames fall inside it
    expect(r.alignmentCoverage[0]).toMatchObject({ sourceId: 'Phone camera', state: 'HAS_EVENTS', eventsInWindow: 2 });
    const a = r.receipt.alignment;
    expect(a.contract).toBe('sky-clock-alignment-v1');
    expect(a.counts.events).toBe(3);
    expect(a.coverage).toEqual(JSON.parse(JSON.stringify(r.alignmentCoverage)));
    expect(a.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(r.receipt.engines.alignment).toBe('sky-clock-alignment-v1');
    expect(r.receipt.limits.join(' ')).toMatch(/never inferred from the events/);
  });

  it('says NO_EVENTS_IN_WINDOW for a source with nothing in the window, as missing data and not as nothing happening', async () => {
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera({ times: `${at(-600)}\n${at(600)}` })], generatedAt });
    expect(r.alignmentCoverage[0]).toMatchObject({ state: 'NO_EVENTS_IN_WINDOW', eventsInWindow: 0 });
    expect(r.alignmentCoverage[0].nearestBefore).toBe(at(-600).replace('.000Z', '.000Z'));
    expect(r.alignmentCoverage[0].nearestAfter).toBe(at(600));
  });

  it('applies a declared clock offset, with its basis, to the times it covers the window with', async () => {
    // the frames are at -10, +5 and +60 s by the camera's clock, which was 100 s slow: by UTC they are at +90, +105 and +160
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera({ clockOffset: '100', clockOffsetBasis: 'checked against NTP at 11:50' })], generatedAt });
    expect(r.alignmentCoverage[0]).toMatchObject({ state: 'NO_EVENTS_IN_WINDOW', eventsInWindow: 0 });
    expect(r.alignment.sources[0]).toMatchObject({ clockOffsetSeconds: 100, clockOffsetDeclared: true, clockOffsetBasis: 'checked against NTP at 11:50' });
    expect(r.alignment.events.map((e) => e.offsetAppliedSeconds)).toEqual([100, 100, 100]);
    expect(r.receipt.alignment.sources[0].clockOffsetBasis).toBe('checked against NTP at 11:50');
  });

  it('adds the tracks file as a source, its times as they were aligned when it was read, and covers the window with it too', async () => {
    const r = await runExclusion({ observationDraft: draft(), tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, sourceDrafts: [camera()], generatedAt });
    expect(r.ok).toBe(true);
    expect(r.alignment.sources.map((s) => s.sourceId).sort()).toEqual(['Phone camera', TRACKS_SOURCE_NAME].sort());
    const tracks = r.alignmentCoverage.find((c) => c.sourceId === TRACKS_SOURCE_NAME);
    expect(tracks.sensorType).toBe('aircraft_track');
    const expectedEvents = r.parsedTracks.tracks.reduce((n, t) => n + t.observations.length, 0);
    expect(r.alignment.sources.find((s) => s.sourceId === TRACKS_SOURCE_NAME).events).toBe(expectedEvents);
    expect(r.alignment.notes.join(' ')).toMatch(/Tracks file|tracks file/);
  });

  it('refuses a source that is wrong, at its field, and runs nothing', async () => {
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera(), camera({ name: 'Witness', sensorType: 'observer_report', times: '2026-11-04T12:00:00' })] });
    expect(r).toMatchObject({ ok: false, field: 'source.1.times' });
    expect(r.message).toMatch(/Witness: Line 1:/);
  });

  it('refuses overlapping declared gaps, naming the source and the field', async () => {
    const gaps = `${at(0)}, ${at(30)}, paused\n${at(20)}, ${at(40)}, paused again`;
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera({ gaps })] });
    expect(r).toMatchObject({ ok: false, field: 'source.0.gaps' });
    expect(r.message).toMatch(/Phone camera.*overlap/);
  });

  it('keeps an event inside a gap its own source declared, with a warning that one of the two is wrong', async () => {
    const r = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera({ gaps: `${at(0)}, ${at(10)}, recording paused` })], generatedAt });
    expect(r.ok).toBe(true);
    expect(r.alignment.warnings).toHaveLength(1);
    expect(r.receipt.alignment.warnings[0].message).toMatch(/one of the two is wrong/);
    expect(r.alignmentCoverage[0].declaredGapsOverlapping).toHaveLength(1);
  });

  it('gives the same receipt digest for the same inputs whenever it is made, and another for another source', async () => {
    const a = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera()], generatedAt });
    const b = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera()], generatedAt: new Date('2027-01-01T00:00:00Z') });
    const c = await runExclusion({ observationDraft: draft(), sourceDrafts: [camera({ times: at(5) })], generatedAt });
    expect(b.receipt.contentDigest).toBe(a.receipt.contentDigest);
    expect(c.receipt.contentDigest).not.toBe(a.receipt.contentDigest);
  });

  it('takes at most the number of sources the form allows, and says so', async () => {
    const many = Array.from({ length: MAX_DRAFT_SOURCES + 1 }, (_, i) => camera({ name: `S${i}` }));
    expect(await runExclusion({ observationDraft: draft(), sourceDrafts: many })).toMatchObject({ ok: false, field: 'sources' });
  });

  it('leaves the tracks file off the timeline, and says so in the receipt, when the other sources leave it no room', async () => {
    // one source with all but two of the reports the alignment takes: the tracks file has more reports than that
    const full = Array.from({ length: MAX_EVENTS - 2 }, (_, i) => new Date(EPOCH + i * 1000).toISOString()).join('\n');
    const r = await runExclusion({
      observationDraft: draft(), tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, sourceDrafts: [camera({ times: full })], generatedAt,
    });
    expect(r.ok).toBe(true);
    expect(r.alignment.counts.sources).toBe(1);
    expect(r.alignment.events.some((e) => e.sourceId === TRACKS_SOURCE_NAME)).toBe(false);
    // the aircraft check itself still ran on the tracks file: only its place on the timeline was refused
    expect(r.aircraft).not.toBeNull();
    const left = r.receipt.notChecked.find((n) => n.category === 'alignment');
    expect(left).toMatchObject({ what: 'the tracks file on the other-sources timeline' });
    expect(left.reason).toMatch(/more reports than the alignment takes/);
  }, 30000);

  it('does not mention the tracks file on the timeline when it joined it', async () => {
    const r = await runExclusion({ observationDraft: draft(), tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, sourceDrafts: [camera()], generatedAt });
    expect(r.alignment.events.some((e) => e.sourceId === TRACKS_SOURCE_NAME)).toBe(true);
    expect(r.receipt.notChecked.some((n) => n.category === 'alignment')).toBe(false);
  });
});

describe('tracksAsSource', () => {
  const parsed = () => parseTrackCsv(csv, { source: 'x', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' });

  it('lists every report of every track, once, with the track and the time, as an aircraft-track source at no offset', () => {
    const r = tracksAsSource(parsed());
    expect(r.ok).toBe(true);
    const total = parsed().tracks.reduce((n, t) => n + t.observations.length, 0);
    expect(r.source.events).toHaveLength(total);
    expect(r.source).toMatchObject({ sourceId: TRACKS_SOURCE_NAME, sensorType: 'aircraft_track', clockOffsetSeconds: 0 });
    expect(r.source.events[0].id).toMatch(/^A#1$/);
    expect(r.source.events.every((e) => /Z$/.test(e.time))).toBe(true);
    expect(r.note).toMatch(/as they were aligned when the file was read/);
  });

  it('puts each report at exactly the time it was aligned to when the file was read: the file\'s own offset is applied once, never again', () => {
    const declared = { source: 'x', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
    const plain = parseTrackCsv(csv, declared);
    const shifted = parseTrackCsv(csv, { ...declared, clockOffsetSeconds: 120 });
    const timesOf = (p) => tracksAsSource(p).source.events.map((e) => Date.parse(e.time));
    const aligned = (p) => p.tracks.flatMap((t) => t.observations.map((o) => o.ms));
    expect(timesOf(plain)).toEqual(aligned(plain));
    expect(timesOf(shifted)).toEqual(aligned(shifted));
    // the offset moved every report by 120 s once (in the reading of the file), and the source adds none of its own
    expect(timesOf(shifted).map((ms, i) => ms - timesOf(plain)[i])).toEqual(timesOf(plain).map(() => 120000));
    expect(tracksAsSource(shifted).note).toMatch(/120 s, is already applied/);
    expect(tracksAsSource(plain).note).toMatch(/offset of 0 s is already applied/);
  });

  it('puts the tracks file on the timeline at those same times in a run, in the receipt\'s alignment too', async () => {
    const r = await runExclusion({
      observationDraft: draft(), tracks: { text: csv, name: 't.csv', declarationDraft: { ...DECLARATION, clockOffsetSeconds: '120', clockOffsetBasis: 'declared in the test' } }, sourceDrafts: [camera()], generatedAt,
    });
    expect(r.ok).toBe(true);
    const fromRun = r.alignment.events.filter((e) => e.sourceId === TRACKS_SOURCE_NAME).map((e) => Date.parse(e.time)).sort((a, b) => a - b);
    const fromFile = r.parsedTracks.tracks.flatMap((t) => t.observations.map((o) => o.ms)).sort((a, b) => a - b);
    expect(fromRun).toEqual(fromFile);
  });

  it('leaves the tracks file out, saying why, when there is not room for its reports', () => {
    const r = tracksAsSource(parsed(), { room: 3 });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/more reports than the alignment takes/);
  });
});
