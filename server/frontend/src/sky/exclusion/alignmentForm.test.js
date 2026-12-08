import { describe, expect, it } from 'vitest';
import { alignSources, MAX_SOURCES } from './clockAlignment';
import {
  EMPTY_SOURCE_DRAFT, MAX_DRAFT_SOURCES, TRACKS_SOURCE_NAME, parseEventLines, parseGapLines, sourcesFromDrafts,
} from './alignmentForm';

// The "other sources" form, as data (P6-D, FDX-038): what a person types about a camera, a witness or a sensor, turned into
// what the alignment engine takes, or into the first thing that is wrong and where. A clock offset is declared with its
// basis and never inferred; a time with no zone is refused; nothing is guessed and nothing is stored.
const camera = {
  ...EMPTY_SOURCE_DRAFT, name: 'Phone camera', sensorType: 'camera_frame', clockOffset: '3.2', clockOffsetBasis: 'Its clock was 3.2 s fast against NTP at 11:50',
  times: '2026-11-04T12:00:01Z\n2026-11-04T12:00:03Z, frame 2\n', gaps: '2026-11-04T12:00:05Z, 2026-11-04T12:00:09Z, recording paused',
};

describe('parseEventLines', () => {
  it('reads a time per line, with an optional label after a comma, and skips blank and comment lines', () => {
    const r = parseEventLines('# frames\n2026-11-04T12:00:01Z\n\n 2026-11-04T12:00:03Z , frame 2 \n2026-11-04T12:00:04.250+05:30');
    expect(r.ok).toBe(true);
    expect(r.events).toEqual([
      { time: '2026-11-04T12:00:01Z' }, { time: '2026-11-04T12:00:03Z', id: 'frame 2' }, { time: '2026-11-04T12:00:04.250+05:30' },
    ]);
  });

  it('names the line of a time it cannot read, and refuses a time with no zone', () => {
    const none = parseEventLines('2026-11-04T12:00:01Z\n2026-11-04T12:00:03');
    expect(none).toMatchObject({ ok: false });
    expect(none.message).toMatch(/^Line 2:/);
    expect(none.message).toMatch(/UTC designator|offset/);
    expect(parseEventLines('half past noon').message).toMatch(/^Line 1:/);
    expect(parseEventLines('2026-02-30T12:00:00Z').message).toMatch(/real one/);
  });

  it('refuses two lines with the same label, and too many lines', () => {
    expect(parseEventLines('2026-11-04T12:00:01Z, a\n2026-11-04T12:00:02Z, a').message).toMatch(/Line 2: .*label a/);
    const many = Array.from({ length: 100001 }, () => '2026-11-04T12:00:01Z').join('\n');
    expect(parseEventLines(many).message).toMatch(/at most 100000/);
  });
});

describe('parseGapLines', () => {
  it('reads start, end and a reason per line, the reason may contain commas', () => {
    const r = parseGapLines('2026-11-04T12:00:05Z, 2026-11-04T12:00:09Z, recording paused, then resumed\n');
    expect(r.ok).toBe(true);
    expect(r.gaps).toEqual([{ startUtc: '2026-11-04T12:00:05Z', endUtc: '2026-11-04T12:00:09Z', reason: 'recording paused, then resumed' }]);
  });

  it('refuses a gap with no reason, with no end, or backwards, naming its line', () => {
    expect(parseGapLines('2026-11-04T12:00:05Z, 2026-11-04T12:00:09Z').message).toMatch(/^Line 1: .*reason/);
    expect(parseGapLines('2026-11-04T12:00:05Z').message).toMatch(/^Line 1:/);
    expect(parseGapLines('2026-11-04T12:00:09Z, 2026-11-04T12:00:05Z, backwards').message).toMatch(/before it ends/);
    expect(parseGapLines('2026-11-04T12:00:05, 2026-11-04T12:00:09Z, no zone').message).toMatch(/^Line 1:/);
  });
});

describe('sourcesFromDrafts', () => {
  it('turns a typed source into the engine\'s, with the declared offset and its basis, and the engine accepts it', () => {
    const r = sourcesFromDrafts([camera]);
    expect(r.ok).toBe(true);
    expect(r.sources).toHaveLength(1);
    expect(r.sources[0]).toMatchObject({
      sourceId: 'Phone camera', label: 'Phone camera', sensorType: 'camera_frame', clockOffsetSeconds: 3.2, clockOffsetBasis: 'Its clock was 3.2 s fast against NTP at 11:50',
    });
    expect(r.sources[0].events).toHaveLength(2);
    expect(r.sources[0].gaps).toEqual([{ startUtc: '2026-11-04T12:00:05Z', endUtc: '2026-11-04T12:00:09Z', reason: 'recording paused' }]);
    const aligned = alignSources(r.sources);
    expect(aligned.counts).toMatchObject({ sources: 1, events: 2, timestamps: 2, gaps: 1 });
    expect(aligned.events[0].time).toBe('2026-11-04T12:00:04.200Z');
  });

  it('leaves the offset undeclared, not zero, when none is typed, and the engine says so', () => {
    const r = sourcesFromDrafts([{ ...camera, clockOffset: '', clockOffsetBasis: '' }]);
    expect(r.ok).toBe(true);
    expect('clockOffsetSeconds' in r.sources[0]).toBe(false);
    expect(alignSources(r.sources).notes.join(' ')).toMatch(/declared no clock offset/);
  });

  it('requires the basis of an offset that is not zero, and says so at that field, but not for an offset of zero', () => {
    expect(sourcesFromDrafts([{ ...camera, clockOffsetBasis: '' }])).toMatchObject({ ok: false, field: 'source.0.clockOffsetBasis' });
    expect(sourcesFromDrafts([{ ...camera, clockOffset: '0', clockOffsetBasis: '' }]).ok).toBe(true);
    expect(sourcesFromDrafts([{ ...camera, clockOffset: 'fast' }])).toMatchObject({ ok: false, field: 'source.0.clockOffset' });
    expect(sourcesFromDrafts([{ ...camera, clockOffset: '90000' }])).toMatchObject({ ok: false, field: 'source.0.clockOffset' });
  });

  it('requires a name, a type that was chosen, and something to say: a time or a declared gap', () => {
    expect(sourcesFromDrafts([{ ...camera, name: ' ' }])).toMatchObject({ ok: false, field: 'source.0.name' });
    expect(sourcesFromDrafts([{ ...camera, sensorType: '' }])).toMatchObject({ ok: false, field: 'source.0.sensorType' });
    expect(sourcesFromDrafts([{ ...camera, sensorType: 'aircraft_track' }])).toMatchObject({ ok: false, field: 'source.0.sensorType' });
    expect(sourcesFromDrafts([{ ...camera, times: '', gaps: '' }])).toMatchObject({ ok: false, field: 'source.0.times' });
    expect(sourcesFromDrafts([{ ...camera, times: '', gaps: camera.gaps }]).ok).toBe(true);
  });

  it('names the source and the field of an error in a later source, and refuses two sources with one name, or the name of the tracks file', () => {
    const second = { ...camera, name: 'Witness', sensorType: 'observer_report', times: '2026-11-04T12:00:00' };
    expect(sourcesFromDrafts([camera, second])).toMatchObject({ ok: false, field: 'source.1.times' });
    expect(sourcesFromDrafts([camera, { ...camera, name: 'phone camera' }])).toMatchObject({ ok: false, field: 'source.1.name' });
    expect(sourcesFromDrafts([{ ...camera, name: TRACKS_SOURCE_NAME }])).toMatchObject({ ok: false, field: 'source.0.name' });
  });

  it('keeps a place for the tracks file under the engine\'s limit of sources', () => {
    expect(MAX_DRAFT_SOURCES).toBe(MAX_SOURCES - 1);
    const many = Array.from({ length: MAX_DRAFT_SOURCES + 1 }, (_, i) => ({ ...camera, name: `S${i}` }));
    expect(sourcesFromDrafts(many)).toMatchObject({ ok: false, field: 'sources' });
    expect(sourcesFromDrafts(many).message).toMatch(new RegExp(`at most ${MAX_DRAFT_SOURCES}`, 'i'));
    expect(sourcesFromDrafts(many.slice(0, MAX_DRAFT_SOURCES)).ok).toBe(true);
  });

  it('returns no sources, and no error, for no drafts, and does not change what it was given', () => {
    expect(sourcesFromDrafts([])).toEqual({ ok: true, sources: [] });
    const before = JSON.stringify([camera]);
    sourcesFromDrafts([camera]);
    expect(JSON.stringify([camera])).toBe(before);
    expect(Object.isFrozen(EMPTY_SOURCE_DRAFT)).toBe(true);
  });
});
