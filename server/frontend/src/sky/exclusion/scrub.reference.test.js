import { describe, expect, it, vi } from 'vitest';
import aircraftReference from './fixtures/aircraftReference.json';
import horizonsReference from '../referenceEphemerides.json';
import elementsText from '../fixtures/satellite-elements.json?raw';
import satelliteReference from '../fixtures/satelliteReference.json';
import { loadSatelliteElements } from '../satelliteElements';
import { gpUrl } from '../satellites';
import { parseTrackCsv } from './aircraftTracks';
import { EMPTY_DECLARATION_DRAFT, EMPTY_OBSERVATION_DRAFT } from './exclusionForm';
import { angularSeparation } from './geometry';
import { parseObservation } from './observation';
import { apparentElevation } from './refraction';
import { runExclusion } from './runExclusion';
import { createScrubber, reconstructAt } from './scrub';

// P6-D, FDX-040: the scrubbed view is held to the same independent references as the checks it shows. At an instant that is
// NOT the reported one, an aircraft, a satellite and a body must stand where Skyfield (aircraft, satellites) and JPL Horizons
// (bodies) put them; and every candidate the whole-window check found must be reachable on the scrubber, at its closest
// approach, with the separation the receipt gives. Agreement proves the arithmetic and the wiring of the instant, not that
// an aircraft flies straight between reports or that SGP4 matches what is overhead.
const frozen = JSON.parse(elementsText).items;
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const loaded = () => loadSatelliteElements({ fetchImpl: vi.fn(async (url) => ok(answers[url])), now: new Date('2026-11-04T08:00:00Z') });
const AIRCRAFT_OBSERVER = aircraftReference.observer;
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const csv = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const DECLARED = { source: 'synthetic tracks of the reference fixture', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
const parsedTracks = () => parseTrackCsv(csv, DECLARED);
const iso = (ms) => new Date(ms).toISOString();

// An observation whose reported time is NOT the instant being checked: the window runs from `before` to `after` seconds around the reference instant.
const observationAround = (refMs, observer, { offset = -120, uncertainty = 300 } = {}) => parseObservation({
  time: iso(refMs + offset * 1000), timeUncertaintySeconds: uncertainty, observer,
  direction: { azimuth: 10, elevation: 45, azimuthReference: 'TRUE', toleranceDegrees: 1 },
});

describe('aircraft at an instant of the window, against Skyfield', () => {
  const placedA = (ref) => {
    const observation = observationAround(Date.parse(ref.time), AIRCRAFT_OBSERVER, { offset: -100, uncertainty: 500 });
    const r = reconstructAt(observation, Date.parse(ref.time), { aircraft: parsedTracks() });
    expect(observation.time.getTime()).not.toBe(Date.parse(ref.time));
    return r.objects.find((o) => o.category === 'aircraft' && o.id === 'A');
  };

  it('puts aircraft A at every checked report where Skyfield does, and says it is OBSERVED', () => {
    expect(aircraftReference.looks.reports.length).toBeGreaterThanOrEqual(12);
    let worst = 0;
    for (const ref of aircraftReference.looks.reports) {
      const a = placedA(ref);
      expect(a.state).toBe('OBSERVED');
      worst = Math.max(worst, angularSeparation(a.azimuth, a.elevation, ref.azimuth, ref.elevation));
      expect(Math.abs(a.rangeKm * 1000 - ref.range_m)).toBeLessThan(1e-5);
    }
    expect(worst).toBeLessThan(1e-9);
  });

  it('puts aircraft A between two reports where Skyfield does for a straight line, and says it is INTERPOLATED', () => {
    expect(aircraftReference.looks.between.length).toBeGreaterThanOrEqual(12);
    let worst = 0;
    for (const ref of aircraftReference.looks.between) {
      const a = placedA(ref);
      expect(a.state).toBe('INTERPOLATED');
      worst = Math.max(worst, angularSeparation(a.azimuth, a.elevation, ref.azimuth, ref.elevation));
      expect(Math.abs(a.rangeKm * 1000 - ref.range_m)).toBeLessThan(1e-5);
    }
    expect(worst).toBeLessThan(1e-9);
  });
});

describe('satellites at an instant of the window, against Skyfield', () => {
  it('puts the ISS, Hubble and the Chinese space station where Skyfield does, at instants that are not the reported one', async () => {
    const satellites = await loaded();
    let compared = 0;
    for (const [key, sat] of Object.entries(satelliteReference.satellites)) {
      const observer = sat.observers['San Juan'];
      const spot = { lat: observer.lat, lon: observer.lon, height: observer.elevation_m };
      for (const look of observer.looks) {
        const ms = Date.parse(look.time);
        const observation = observationAround(ms, spot, { offset: -120, uncertainty: 300 });
        const r = reconstructAt(observation, ms, { satellites });
        const o = r.objects.find((x) => x.category === 'satellite' && x.id === key);
        if (!o) {
          // the same refusal as the checks: elements too far from their epoch are not propagated
          expect(r.unavailable).toContainEqual(expect.objectContaining({ category: 'satellite', id: key, reason: 'ELEMENTS_TOO_OLD' }));
          continue;
        }
        compared += 1;
        const azimuthError = Math.abs(((o.azimuth - look.azimuth) % 360 + 540) % 360 - 180);
        // the reference is geometric; the picture carries standard refraction, as the checks do
        expect(azimuthError).toBeLessThan(0.1);
        expect(Math.abs(o.elevation - apparentElevation(look.elevation))).toBeLessThan(0.02);
        expect(Math.abs(o.rangeKm - look.range_km)).toBeLessThan(0.2);
        expect(o.state).toBe('MODELLED');
      }
    }
    expect(compared).toBeGreaterThanOrEqual(20);
  });
});

describe('the Sun, Moon and planets at an instant of the window, against JPL Horizons', () => {
  const TOLERANCE_ARCMIN = horizonsReference.tolerances.position_arcmin;

  it('puts every body above 5 degrees where Horizons does, and never above the horizon when Horizons has it well below', () => {
    let compared = 0;
    let below = 0;
    for (const c of horizonsReference.horizons.cases) {
      const ms = Date.parse(c.time);
      const observation = observationAround(ms, { lat: c.lat, lon: c.lon, height: c.elevation_m });
      const o = reconstructAt(observation, ms, {}).objects.find((x) => x.category === 'celestial' && x.name === c.body);
      expect(o.state).toBe('MODELLED');
      if (c.refracted.alt >= 5) {
        const azimuthError = Math.abs(((o.azimuth - c.refracted.az) % 360 + 540) % 360 - 180) * Math.cos((c.refracted.alt * Math.PI) / 180);
        expect(Math.hypot(azimuthError, o.elevation - c.refracted.alt) * 60, `${c.body} ${c.observer} ${c.time}`).toBeLessThan(TOLERANCE_ARCMIN);
        expect(o.aboveHorizon).toBe(true);
        compared += 1;
      } else if (c.refracted.alt < -1) {
        // the two refraction models disagree by up to half a degree at the horizon, so low positions are not compared; but a body well below it is below it
        expect(o.aboveHorizon).toBe(false);
        below += 1;
      }
    }
    expect(compared).toBeGreaterThanOrEqual(40);
    expect(below).toBeGreaterThanOrEqual(30);
  });
});

describe('every candidate of the whole-window check can be reached on the scrubber, at its closest approach, with the separation the receipt gives', () => {
  const generatedAt = new Date('2026-12-01T00:00:00Z');
  const DECLARATION = { ...EMPTY_DECLARATION_DRAFT, source: 'synthetic tracks of the reference fixture', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
  const draft = (patch) => ({ ...EMPTY_OBSERVATION_DRAFT, timeUncertainty: '10', azimuthReference: 'TRUE', tolerance: '1', ...patch });
  const aircraftDraft = (patch) => draft({
    lat: String(AIRCRAFT_OBSERVER.lat), lon: String(AIRCRAFT_OBSERVER.lon), height: String(AIRCRAFT_OBSERVER.height), ...patch,
  });
  // the receipt's separation is the engine's own minimum, found on a finer grid than a millisecond lattice; 6e-7 degrees is what the
  // P6-C reference states for a minimum resolved on a 1 ms grid, so 2e-6 is a few times that.
  const TOLERANCE_DEGREES = 2e-6;

  async function checkAll(name, run) {
    expect(run.ok, `${name}: ${run.message}`).toBe(true);
    expect(run.receipt.candidates.length, name).toBeGreaterThan(0);
    for (const c of run.receipt.candidates) {
      const closest = Date.parse(c.closestAt);
      const scrubber = createScrubber(run.observation, run.skyInputs, { extraInstants: [closest] });
      expect(scrubber.instants, `${name}: ${c.name} is reachable`).toContain(Math.round(closest));
      const o = scrubber.at(closest).objects.find((x) => x.category === c.category && (x.id ?? x.name) === (c.id ?? c.name));
      expect(o, `${name}: ${c.name} is in the picture at its closest approach`).toBeDefined();
      expect(Math.abs(o.separationFromSightlineDegrees - c.minSeparationDegrees), `${name}: ${c.name}`).toBeLessThan(TOLERANCE_DEGREES);
      expect(o.insideSightline, `${name}: ${c.name} is inside the sight line there`).toBe(true);
      // The state at the closest approach is the engine's own `closestState` for an aircraft; a candidate's `basis` is a different thing
      // (OBSERVED if any report of the track was inside the sight line at some moment of the window), so it is not compared to the state at one instant.
      const engineState = c.category === 'aircraft' ? run.aircraft.items.find((i) => i.id === c.id).closestState : 'MODELLED';
      expect(o.state, `${name}: ${c.name}`).toBe(engineState);
      if (c.basis === 'INTERPOLATED') expect(o.state, `${name}: ${c.name} rests on no report, so it is not at one`).toBe('INTERPOLATED');
      if (c.category !== 'aircraft') expect(c.basis).toBe('MODELLED');
    }
  }

  it('for each aircraft scenario of the reference', async () => {
    const satelliteData = await loaded();
    let withCandidates = 0;
    for (const s of aircraftReference.scenarios) {
      const run = await runExclusion({
        observationDraft: aircraftDraft({
          time: s.time, timeUncertainty: String(s.uncertainty_s), azimuth: String(s.azimuth ?? 0), elevation: String(s.elevation ?? 10), tolerance: String(s.tolerance_deg),
        }),
        tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, satelliteData, generatedAt,
      });
      if (!run.ok || run.receipt.candidates.length === 0) continue;
      withCandidates += 1;
      await checkAll(s.name, run);
    }
    expect(withCandidates).toBeGreaterThanOrEqual(3);
  });

  it('for a sight line that moves, so the sight line at the instant is what matters', async () => {
    // a sight line that follows aircraft A from 12:01:50 to 12:02:20 (it flies a straight line; the sight line a great circle)
    const track = parsedTracks().tracks.find((t) => t.id === 'A');
    const { aircraftLookAt } = await import('./aircraftExclusion');
    const from = aircraftLookAt(AIRCRAFT_OBSERVER, track, EPOCH + 110000);
    const to = aircraftLookAt(AIRCRAFT_OBSERVER, track, EPOCH + 140000);
    const run = await runExclusion({
      observationDraft: aircraftDraft({
        time: iso(EPOCH + 110000), timeUncertainty: '2', azimuth: String(from.azimuth), elevation: String(from.elevation), tolerance: '1.5',
        moving: true, endAzimuth: String(to.azimuth), endElevation: String(to.elevation), endTime: iso(EPOCH + 140000),
      }),
      tracks: { text: csv, name: 't.csv', declarationDraft: DECLARATION }, generatedAt,
    });
    expect(run.observation.motion).not.toBeNull();
    await checkAll('moving sight line', run);
    // at the closest approach the sight line is not where it started
    const a = run.receipt.candidates.find((c) => c.id === 'A');
    const there = reconstructAt(run.observation, Date.parse(a.closestAt), run.skyInputs).sightline;
    expect(angularSeparation(there.azimuth, there.elevation, from.azimuth, from.elevation)).toBeGreaterThan(0.5);
  });

  it('for a satellite the sight line is aimed at', async () => {
    const satelliteData = await loaded();
    const iss = satelliteReference.satellites.ISS.observers['San Juan'];
    const lit = iss.looks.find((l) => l.sunlit && l.elevation > 20);
    const run = await runExclusion({
      observationDraft: draft({
        time: lit.time, timeUncertainty: '5', lat: String(iss.lat), lon: String(iss.lon), height: String(iss.elevation_m),
        azimuth: String(lit.azimuth), elevation: String(apparentElevation(lit.elevation)), tolerance: '1.5',
      }),
      satelliteData, generatedAt,
    });
    expect(run.receipt.candidates.map((c) => c.id)).toContain('ISS');
    await checkAll('ISS', run);
  });

  it('for each body above 20 degrees that the sight line is aimed at', async () => {
    let checked = 0;
    for (const c of horizonsReference.horizons.cases.filter((x) => x.refracted.alt > 20)) {
      const run = await runExclusion({
        observationDraft: draft({
          time: c.time, timeUncertainty: '30', lat: String(c.lat), lon: String(c.lon), height: String(c.elevation_m),
          azimuth: String(c.refracted.az), elevation: String(c.refracted.alt), tolerance: '0.5',
        }),
        generatedAt,
      });
      await checkAll(`${c.body} ${c.time}`, run);
      expect(run.receipt.candidates.map((x) => x.name)).toContain(c.body);
      checked += 1;
    }
    expect(checked).toBeGreaterThanOrEqual(15);
  });
});
