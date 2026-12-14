import { describe, expect, it, vi } from 'vitest';
import aircraftReference from './fixtures/aircraftReference.json';
import elementsText from '../fixtures/satellite-elements.json?raw';
import { loadSatelliteElements } from '../satelliteElements';
import { gpUrl } from '../satellites';
import { parseTrackCsv } from './aircraftTracks';
import { angularSeparation } from './geometry';
import { parseObservation, sightlineAt } from './observation';
import { overlayGeometry } from './exclusionView';
import { reconstructSky } from './reconstruction';
import { STARS, starPosition } from './stars';
import {
  CACHE_LIMIT, MAX_GRID_POSITIONS, clockText, createScrubber, describeInstant, offsetText, reconstructAt, scrubInstants, scrubStepSeconds, valueText,
} from './scrub';

// P6-D, FDX-040: the sky at any instant of the observation window. A view, not a result: it is held here to the reconstruction it
// wraps (the same picture at the reported instant), to the sight line's own movement, and to its limits (the window, the grid).
const frozen = JSON.parse(elementsText).items;
const ok = (body) => ({ ok: true, status: 200, json: async () => body });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const loaded = () => loadSatelliteElements({ fetchImpl: vi.fn(async (url) => ok(answers[url])), now: new Date('2026-11-04T08:00:00Z') });
const OBSERVER = aircraftReference.observer;
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const DECLARED = { source: 'synthetic tracks of the reference fixture', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
const tracks = () => parseTrackCsv(
  ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n'),
  DECLARED,
);
const at = (seconds) => new Date(EPOCH + seconds * 1000).toISOString();
const observe = ({ seconds = 124, uncertainty = 10, azimuth = 359.8, elevation = 11.8, tolerance = 1, motion } = {}) => parseObservation({
  time: at(seconds), timeUncertaintySeconds: uncertainty, observer: OBSERVER,
  direction: { azimuth, elevation, azimuthReference: 'TRUE', toleranceDegrees: tolerance }, ...(motion ? { motion } : {}),
});
const times = (observation) => [observation.window.start.getTime(), observation.window.end.getTime()];

describe('the instants the scrubber offers', () => {
  it('takes a second for a short window, both ends of it, and the reported instant', () => {
    const observation = observe({ seconds: 124, uncertainty: 10 });
    expect(scrubStepSeconds(observation)).toBe(1);
    const instants = scrubInstants(observation);
    const [start, end] = times(observation);
    expect(instants[0]).toBe(start);
    expect(instants[instants.length - 1]).toBe(end);
    expect(instants).toContain(observation.time.getTime());
    expect(instants).toHaveLength(21);
    for (let i = 1; i < instants.length; i += 1) expect(instants[i] - instants[i - 1]).toBe(1000);
  });

  it('is ascending, in whole milliseconds, with no repeats, and never outside the window', () => {
    const observation = observe({ seconds: 124.4, uncertainty: 7.3 });
    const instants = scrubInstants(observation, [EPOCH + 119000.4, EPOCH + 119000, EPOCH + 1e9, Number.NaN, EPOCH + 119000.0004, EPOCH + 120000.6]);
    const [start, end] = times(observation);
    // 124.4 s is not on the grid of a 14.6 s window starting at 116.7 s, yet it is always offered
    expect(instants).toContain(observation.time.getTime());
    // an extra instant is rounded, not cut: 120000.6 ms is 120001 ms
    expect(instants).toContain(EPOCH + 120001);
    expect(instants).not.toContain(EPOCH + 120000);
    expect(instants.every(Number.isInteger)).toBe(true);
    expect(instants).toEqual([...new Set(instants)].sort((a, b) => a - b));
    expect(instants.every((ms) => ms >= start && ms <= end)).toBe(true);
    expect(instants).toContain(EPOCH + 119000);
    expect(instants).not.toContain(EPOCH + 1e9);
  });

  it('widens its step with the window so it never offers more than a few hundred grid positions, and says what the step is', () => {
    const long = observe({ seconds: 3 * 3600, uncertainty: 3 * 3600 });
    expect(scrubStepSeconds(long)).toBe(Math.ceil((6 * 3600) / MAX_GRID_POSITIONS));
    const instants = scrubInstants(long);
    expect(instants.length).toBeLessThanOrEqual(MAX_GRID_POSITIONS + 2);
    for (let i = 1; i < instants.length; i += 1) expect(instants[i] - instants[i - 1]).toBeLessThanOrEqual(scrubStepSeconds(long) * 1000 + 1);
    expect(createScrubber(long, {}).stepSeconds).toBe(Math.ceil((6 * 3600) / MAX_GRID_POSITIONS));
    expect(scrubStepSeconds(observe({ uncertainty: 300 }))).toBe(1);
    expect(scrubStepSeconds(observe({ uncertainty: 301 }))).toBe(2);
  });

  it('adds the extra instants it is asked for that are inside the window, so a candidate\'s closest approach can be reached', () => {
    const observation = observe();
    const withExtra = scrubInstants(observation, [EPOCH + 119500, EPOCH + 126250]);
    expect(withExtra).toContain(EPOCH + 119500);
    expect(withExtra).toContain(EPOCH + 126250);
    expect(withExtra).toHaveLength(scrubInstants(observation).length + 2);
  });

  it('has one position for a report of one instant, and covers a moving sight line from before it started to after it ended', () => {
    const still = observe({ uncertainty: 0 });
    expect(scrubInstants(still)).toEqual([still.time.getTime()]);
    const moving = observe({ uncertainty: 5, motion: { endAzimuth: 10, endElevation: 20, endTime: at(134) } });
    const [start, end] = times(moving);
    expect(start).toBe(EPOCH + 119000);
    expect(end).toBe(EPOCH + 139000);
    expect(scrubInstants(moving)[0]).toBe(start);
    expect(scrubInstants(moving).at(-1)).toBe(end);
  });
});

describe('reconstructAt', () => {
  const inputs = () => ({ aircraft: tracks() });

  it('is the reconstruction itself at the reported instant, word for word', async () => {
    const observation = observe();
    const satellites = await loaded();
    const direct = reconstructSky(observation, { satellites, aircraft: tracks() });
    expect(reconstructAt(observation, observation.time.getTime(), { satellites, aircraft: tracks() })).toEqual(direct);
  });

  it('puts everything at the instant asked for, with the sight line where it points then, and says that it is not the reported instant', () => {
    const observation = observe();
    const r = reconstructAt(observation, EPOCH + 130000, inputs());
    expect(r.time).toBe(at(130));
    expect(r.conventions[0]).toMatch(/^Positions are at the instant shown, a moment inside the observation window, not the reported instant\./);
    const reported = reconstructSky(observation, inputs());
    expect(reported.conventions[0]).toMatch(/^Positions are at the reported instant only\./);
    // the same aircraft is a different place six seconds on
    const a = (x) => x.objects.find((o) => o.category === 'aircraft' && o.id === 'A');
    expect(angularSeparation(a(r).azimuth, a(r).elevation, a(reported).azimuth, a(reported).elevation)).toBeGreaterThan(0.1);
  });

  it('follows a sight line that moves: its direction, and every object\'s separation from it, are those of the instant', async () => {
    const observation = observe({ uncertainty: 5, azimuth: 340, elevation: 10, motion: { endAzimuth: 20, endElevation: 30, endTime: at(144) } });
    const everything = { satellites: await loaded(), aircraft: tracks() };
    const categories = new Set();
    for (const seconds of [119, 124, 130, 137, 144, 149]) {
      const ms = EPOCH + seconds * 1000;
      const r = reconstructAt(observation, ms, everything);
      const centre = sightlineAt(observation, ms);
      expect(r.sightline.azimuth).toBeCloseTo(centre.azimuth, 9);
      expect(r.sightline.elevation).toBeCloseTo(centre.elevation, 9);
      for (const o of r.objects) {
        categories.add(`${o.category}${o.kind ? `/${o.kind}` : ''}`);
        expect(o.separationFromSightlineDegrees, `${o.name} at ${seconds}`).toBeCloseTo(angularSeparation(centre.azimuth, centre.elevation, o.azimuth, o.elevation), 9);
        // and whether it is inside the sight line is judged against the sight line of that instant too
        expect(o.insideSightline).toBe(o.separationFromSightlineDegrees <= observation.direction.toleranceDegrees);
      }
    }
    // the check covered every kind of object the picture holds: Sun, Moon, planets, stars, satellites and aircraft
    expect([...categories].sort()).toEqual(['aircraft', 'celestial/moon', 'celestial/planet', 'celestial/star', 'celestial/sun', 'satellite']);
    // and it is held at the start before the time and at the end after the end time, as the engines hold it
    expect(reconstructAt(observation, EPOCH + 119000, inputs()).sightline.azimuth).toBeCloseTo(340, 9);
    expect(reconstructAt(observation, EPOCH + 149000, inputs()).sightline.azimuth).toBeCloseTo(20, 9);
  });

  it('rounds to whole milliseconds, and refuses an instant outside the window or one that is not a number', () => {
    const observation = observe();
    expect(reconstructAt(observation, EPOCH + 124000.4, inputs()).time).toBe(at(124));
    expect(reconstructAt(observation, EPOCH + 124000.6, inputs()).time).toBe(new Date(EPOCH + 124001).toISOString());
    expect(() => reconstructAt(observation, EPOCH + 113999, inputs())).toThrow(/outside the observation window/);
    expect(() => reconstructAt(observation, EPOCH + 134001, inputs())).toThrow(/outside the observation window/);
    expect(() => reconstructAt(observation, Number.NaN, inputs())).toThrow(/number of milliseconds/);
    expect(() => reconstructAt(observation, undefined, inputs())).toThrow(/number of milliseconds/);
    // the reconstruction itself refuses an instant that is not a number, whoever asks
    expect(() => reconstructSky(observation, { at: Number.NaN })).toThrow(/number of milliseconds/);
    // the ends of the window are inside it
    expect(reconstructAt(observation, EPOCH + 114000, inputs()).time).toBe(at(114));
    expect(reconstructAt(observation, EPOCH + 134000, inputs()).time).toBe(at(134));
  });

  it('puts every star where the star catalogue puts it at that instant, not where it stood at the reported one', () => {
    const observation = observe({ uncertainty: 60 });
    const place = { lat: OBSERVER.lat, lon: OBSERVER.lon, elevation: OBSERVER.height };
    const ms = EPOCH + 160000;
    const picture = reconstructAt(observation, ms, {});
    const stars = picture.objects.filter((o) => o.kind === 'star');
    expect(stars.length).toBeGreaterThan(10);
    for (const o of stars) {
      const star = STARS.find((x) => x.hip === o.hip);
      const direct = starPosition(star, new Date(ms), place);
      expect(o.azimuth, o.name).toBeCloseTo(direct.azimuth, 9);
      expect(o.elevation, o.name).toBeCloseTo(direct.altitude, 9);
    }
    // the sky turns, 0.004 degrees a second at the celestial equator and hardly at all at the pole: 36 s after the reported time the stars
    // that move most have moved by 0.15 degrees, and a picture frozen at the reported instant would have moved none of them
    const moved = stars.map((o) => {
      const before = starPosition(STARS.find((x) => x.hip === o.hip), observation.time, place);
      return angularSeparation(o.azimuth, o.elevation, before.azimuth, before.altitude);
    });
    expect(Math.max(...moved)).toBeGreaterThan(0.1);
    expect(Math.max(...moved)).toBeLessThan(0.2);
  });

  it('judges the age of a satellite\'s elements at the instant shown, not at the reported one, whichever side of the 14-day limit each is on', async () => {
    const satellites = await loaded();
    const iss = satellites.items.find((item) => item.id === 'ISS');
    const DAY = 86400000;
    const HOUR = 3600000;
    const limit = iss.element.epoch.getTime() + 14 * DAY;
    const reportedAt = (ms) => parseObservation({
      time: new Date(ms).toISOString(), timeUncertaintySeconds: 7200, observer: OBSERVER,
      direction: { azimuth: 10, elevation: 45, azimuthReference: 'TRUE', toleranceDegrees: 1 },
    });
    const placed = (r) => r.objects.find((o) => o.category === 'satellite' && o.id === 'ISS');
    const refused = (r) => r.unavailable.some((u) => u.category === 'satellite' && u.id === 'ISS' && u.reason === 'ELEMENTS_TOO_OLD');

    // reported just past the limit: the picture at the reported instant has no ISS, but one a little earlier in the window, inside the limit, does
    const late = reportedAt(limit + HOUR);
    expect(refused(reconstructAt(late, late.time.getTime(), { satellites }))).toBe(true);
    expect(placed(reconstructAt(late, late.time.getTime(), { satellites }))).toBeUndefined();
    const inside = reconstructAt(late, limit - HOUR / 2, { satellites });
    expect(placed(inside)).toMatchObject({ state: 'MODELLED' });
    expect(refused(inside)).toBe(false);

    // reported just inside the limit: the ISS is there at the reported instant and gone from the part of the window past the limit
    const early = reportedAt(limit - HOUR);
    expect(placed(reconstructAt(early, early.time.getTime(), { satellites }))).toMatchObject({ state: 'MODELLED' });
    const beyond = reconstructAt(early, limit + HOUR / 2, { satellites });
    expect(refused(beyond)).toBe(true);
    expect(placed(beyond)).toBeUndefined();
  });

  it('lists a track with no position then as unavailable, with the reason, and never places it', () => {
    const observation = observe({ seconds: 145, uncertainty: 40, azimuth: 0, elevation: 10 });
    const inGap = reconstructAt(observation, EPOCH + 145000, inputs());
    expect(inGap.objects.some((o) => o.category === 'aircraft' && o.id === 'B')).toBe(false);
    expect(inGap.unavailable).toContainEqual(expect.objectContaining({ category: 'aircraft', id: 'B', reason: 'GAP' }));
  });
});

describe('the scrubber', () => {
  it('offers the instants, knows which is the reported one, and answers for any of them', () => {
    const observation = observe();
    const scrubber = createScrubber(observation, { aircraft: tracks() });
    expect(scrubber.instants[scrubber.reportedIndex]).toBe(observation.time.getTime());
    expect(scrubber.reportedMs).toBe(observation.time.getTime());
    expect(scrubber.stepSeconds).toBe(1);
    for (const ms of scrubber.instants) expect(scrubber.at(ms).time).toBe(new Date(ms).toISOString());
  });

  it('remembers what it has worked out, a limited number of instants at a time, the one least recently asked for going first', () => {
    const observation = observe();
    const scrubber = createScrubber(observation, { aircraft: tracks() }, { cacheLimit: 3 });
    const [a, b, c, d] = scrubber.instants.slice(0, 4);
    const first = scrubber.at(a);
    expect(scrubber.at(a)).toBe(first);
    scrubber.at(b);
    scrubber.at(c);
    expect(scrubber.cacheSize()).toBe(3);
    scrubber.at(a); // a is now the most recently asked for, b the least
    scrubber.at(d);
    expect(scrubber.cacheSize()).toBe(3);
    expect(scrubber.at(a)).toBe(first);
    expect(scrubber.at(b)).not.toBeUndefined();
    expect(CACHE_LIMIT).toBeGreaterThanOrEqual(16);
    expect(createScrubber(observation, {}).cacheSize()).toBe(0);
  });

  it('finds the position nearest an instant, and the first of two equally near', () => {
    const observation = observe();
    const scrubber = createScrubber(observation, {}, { extraInstants: [EPOCH + 126400] });
    expect(scrubber.instants[scrubber.nearestIndex(EPOCH + 126450)]).toBe(EPOCH + 126400);
    expect(scrubber.instants[scrubber.nearestIndex(EPOCH + 126900)]).toBe(EPOCH + 127000);
    // exactly between two positions, the earlier one
    expect(scrubber.instants[scrubber.nearestIndex(EPOCH + 126700)]).toBe(EPOCH + 126400);
    expect(scrubber.nearestIndex(EPOCH - 1e9)).toBe(0);
    expect(scrubber.nearestIndex(EPOCH + 1e9)).toBe(scrubber.instants.length - 1);
  });

  it('keeps the cost of moving to a new instant small enough to follow a slider (measured, with the three satellites, two tracks and a horizon)', async () => {
    const observation = observe({ uncertainty: 60 });
    const satellites = await loaded();
    const scrubber = createScrubber(observation, { satellites, aircraft: tracks() }, { cacheLimit: 1 });
    const frames = scrubber.instants.slice(0, 40);
    const costs = frames.map((ms) => { const t = performance.now(); scrubber.at(ms); return performance.now() - t; }).sort((a, b) => a - b);
    const median = costs[Math.floor(costs.length / 2)];
    // measured at a few milliseconds on a development machine; this only catches a change of an order of magnitude or more
    expect(median).toBeLessThan(250);
  });
});

describe('the chart at an instant', () => {
  it('draws the sight line where it points at the instant of the picture it is given, and names its outline for the reported instant "start" and for any other "now"', () => {
    const observation = observe({ uncertainty: 5, azimuth: 340, elevation: 10, motion: { endAzimuth: 20, endElevation: 30, endTime: at(144) } });
    const reported = overlayGeometry(observation, reconstructSky(observation, { aircraft: tracks() }));
    expect(reported.sightline.shapes[0].at).toBe('start');
    expect(reported.sightline.centre.azimuth).toBeCloseTo(340, 9);
    const later = overlayGeometry(observation, reconstructAt(observation, EPOCH + 134000, { aircraft: tracks() }));
    const centre = sightlineAt(observation, EPOCH + 134000);
    expect(later.sightline.shapes[0].at).toBe('now');
    expect(later.sightline.centre.azimuth).toBeCloseTo(centre.azimuth, 9);
    expect(later.sightline.centre.elevation).toBeCloseTo(centre.elevation, 9);
    expect(later.sightline.centre.azimuth).not.toBeCloseTo(340, 1);
    // the end of the movement and its track are the same wherever the instant is
    expect(later.sightline.shapes.map((x) => x.at)).toEqual(['now', 'end']);
    expect(later.sightline.trackD).toBe(reported.sightline.trackD);
    // the reported instant reached by the scrubber is the reported picture
    const back = overlayGeometry(observation, reconstructAt(observation, observation.time.getTime(), { aircraft: tracks() }));
    expect(back.sightline.shapes[0].at).toBe('start');
    // a picture that does not say when it is (one made by hand) is the reported instant
    expect(overlayGeometry(observation, { objects: [], unavailable: [] }).sightline.shapes[0].at).toBe('start');
  });
});

describe('what the picture at an instant says in words', () => {
  it('says the clock in UTC, with milliseconds only when there are some', () => {
    expect(clockText(Date.parse('2026-11-04T12:02:04Z'))).toBe('12:02:04');
    expect(clockText(Date.parse('2026-11-04T00:00:00.050Z'))).toBe('00:00:00.050');
    expect(clockText(Date.parse('2026-11-04T23:59:59.999Z'))).toBe('23:59:59.999');
  });

  it('says how far from the reported time, with its sign, trimmed of needless decimals', () => {
    const observation = observe();
    const reported = observation.time.getTime();
    expect(offsetText(reported, observation)).toBe('the reported time');
    expect(offsetText(reported + 3000, observation)).toBe('+3 s from the reported time');
    expect(offsetText(reported - 3000, observation)).toBe('-3 s from the reported time');
    expect(offsetText(reported + 2500, observation)).toBe('+2.5 s from the reported time');
    expect(offsetText(reported - 1, observation)).toBe('-0.001 s from the reported time');
  });

  it('gives the slider its value text: the time, then how far from the reported one', () => {
    const observation = observe();
    expect(valueText(EPOCH + 127000, observation)).toBe('12:02:07 UTC, +3 s from the reported time');
    expect(valueText(EPOCH + 124000, observation)).toBe('12:02:04 UTC, the reported time');
  });

  it('says what is inside the sight line at an instant and what has no place, from the reconstruction alone', () => {
    const observation = observe({ uncertainty: 0, azimuth: 359.80522255143404, elevation: 11.77143144327053, tolerance: 1 });
    const r = reconstructAt(observation, observation.time.getTime(), { aircraft: tracks() });
    const d = describeInstant(r);
    expect(d.inside).toContainEqual(expect.objectContaining({ name: 'A', category: 'aircraft', state: expect.stringMatching(/OBSERVED|INTERPOLATED/) }));
    expect(d.inside.every((o) => o.separationDegrees <= 1)).toBe(true);
    expect(d.placed).toBe(r.objects.length);
    expect(d.unavailable).toEqual(r.unavailable.map((u) => ({ name: u.name, reason: u.reason })));
  });
});
