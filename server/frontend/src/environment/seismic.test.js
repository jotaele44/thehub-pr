import { describe, expect, it, vi } from 'vitest';
import fixture from './fixtures/usgsEarthquakes.json';
import {
  DEFAULT_REQUEST, EVENT_LIMIT, MAGNITUDE_FLOORS, MAX_DAYS, MAX_RADIUS_KM, SEISMIC_CONTRACT, SEISMIC_NOTES, USGS_EVENT_BASE,
  eventsUrl, loadEarthquakes, parseEvents, parseSeismicRequest, summarise, windowOf,
} from './seismic';

// P7-A: the earthquakes around a place, read from the U.S. Geological Survey. The fixture is a REAL answer of the service (public domain), frozen with the
// four requests that produced it, so the reader is held to what the service really says and not to this code's idea of it. The agreement checks below
// use arithmetic that is not the reader's: great-circle distance, a filter of the list by hand, the service's own second endpoint.
const NOW = new Date(fixture.retrievedAt);
const REQUEST = { latitude: fixture.query.latitude, longitude: fixture.query.longitude, radiusKm: fixture.query.radiusKm, days: 7, minMagnitude: fixture.query.minMagnitude };
const [URL_COUNT_FLOOR, URL_LIST_FLOOR, URL_COUNT_ALL] = fixture.source.urls;
const DAY = 86_400_000;
const START = Date.parse(fixture.query.start);
const END = Date.parse(fixture.query.end);

const haversineKm = (lat1, lon1, lat2, lon2) => {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(a));
};

// A fetch that answers the three requests with the real answers, and nothing else: an unexpected address throws, so a changed request shape is noticed.
function fakeFetch(overrides = {}) {
  const answers = { [URL_COUNT_FLOOR]: fixture.countWithFloor, [URL_LIST_FLOOR]: fixture.listWithFloor, [URL_COUNT_ALL]: fixture.countAllMagnitudes, ...overrides };
  const calls = [];
  const fn = vi.fn(async (url, init) => {
    calls.push({ url, init });
    if (!(url in answers)) throw new Error(`unexpected request ${url}`);
    const answer = answers[url];
    if (answer instanceof Error) throw answer;
    if (typeof answer === 'function') return answer();
    return { ok: true, status: 200, statusText: 'OK', json: async () => answer };
  });
  fn.calls = calls;
  return fn;
}
const http = (status, statusText = '') => () => ({ ok: false, status, statusText, json: async () => ({}) });

describe('the real answer the reader is held to', () => {
  it('is a real answer of the catalogue: the radius is honoured, by great-circle distance that is not the reader\'s', () => {
    const events = fixture.listAllMagnitudes.features;
    expect(events.length).toBeGreaterThan(20);
    let farthest = 0;
    for (const f of events) {
      const [lon, lat] = f.geometry.coordinates;
      farthest = Math.max(farthest, haversineKm(fixture.query.latitude, fixture.query.longitude, lat, lon));
    }
    expect(farthest).toBeLessThanOrEqual(fixture.query.radiusKm * 1.005);
    // and the radius did choose: the farthest event is in the outer half, so a wrong radius would have shown up
    expect(farthest).toBeGreaterThan(fixture.query.radiusKm * 0.3);
  });

  it('keeps every event inside the window it asked for', () => {
    for (const f of fixture.listAllMagnitudes.features) {
      expect(f.properties.time).toBeGreaterThanOrEqual(START);
      expect(f.properties.time).toBeLessThanOrEqual(END);
    }
  });

  it('applies the magnitude floor as the service says: the floor list is the every-magnitude list with the smaller events taken out by hand', () => {
    const byHand = fixture.listAllMagnitudes.features.filter((f) => f.properties.mag >= fixture.query.minMagnitude).map((f) => f.id).sort();
    const asked = fixture.listWithFloor.features.map((f) => f.id).sort();
    expect(asked).toEqual(byHand);
    expect(fixture.listAllMagnitudes.features.length).toBeGreaterThan(fixture.listWithFloor.features.length);
  });

  it('has the service\'s own count agree with its own list, at both floors (two endpoints, one answer)', () => {
    expect(fixture.countWithFloor.count).toBe(fixture.listWithFloor.features.length);
    expect(fixture.countAllMagnitudes.count).toBe(fixture.listAllMagnitudes.features.length);
  });

  it('is the answer to the requests the reader builds, address for address', () => {
    expect(eventsUrl('count', REQUEST, NOW)).toBe(URL_COUNT_FLOOR);
    expect(eventsUrl('query', REQUEST, NOW)).toBe(URL_LIST_FLOOR);
    expect(eventsUrl('count', REQUEST, NOW, { withFloor: false })).toBe(URL_COUNT_ALL);
    expect(eventsUrl('query', REQUEST, NOW, { withFloor: false })).toBe(fixture.source.urls[3]);
    expect(windowOf(REQUEST, NOW)).toEqual({ start: START, end: END });
  });
});

describe('the form\'s values', () => {
  it('accepts the defaults, and a form\'s strings, as numbers', () => {
    expect(parseSeismicRequest(DEFAULT_REQUEST)).toEqual({ ok: true, request: DEFAULT_REQUEST });
    expect(parseSeismicRequest({ latitude: '18.2', longitude: '-66.5', radiusKm: '300', days: '7', minMagnitude: '2.5' })).toEqual({ ok: true, request: DEFAULT_REQUEST });
    expect(MAGNITUDE_FLOORS).toContain(DEFAULT_REQUEST.minMagnitude);
  });

  it('takes an empty or missing floor as every magnitude, not as zero', () => {
    for (const minMagnitude of [null, undefined, '']) expect(parseSeismicRequest({ ...DEFAULT_REQUEST, minMagnitude })).toMatchObject({ ok: true, request: { minMagnitude: null } });
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, minMagnitude: 0 })).toMatchObject({ ok: true, request: { minMagnitude: 0 } });
  });

  it('refuses a radius of 0 in words, because the service would answer it with "0 earthquakes"', () => {
    const r = parseSeismicRequest({ ...DEFAULT_REQUEST, radiusKm: 0 });
    expect(r).toMatchObject({ ok: false, field: 'radiusKm' });
    expect(r.message).toMatch(/false all-clear/);
  });

  it('refuses a radius that would be written as 0: above 0 is not enough, 0.0001 km is asked of the service as maxradiuskm=0, the same false all-clear', () => {
    for (const radiusKm of [0.0001, 0.0004, 0.00049999, '0.0003', 1e-9, Number.MIN_VALUE]) {
      const r = parseSeismicRequest({ ...DEFAULT_REQUEST, radiusKm });
      expect(r, String(radiusKm)).toMatchObject({ ok: false, field: 'radiusKm' });
      expect(r.message).toMatch(/at least 0\.001 km/);
      expect(r.message).toMatch(/false all-clear/);
    }
    // the smallest radius that is written as more than 0 is taken, and is the one asked
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, radiusKm: 0.0005 })).toMatchObject({ ok: true, request: { radiusKm: 0.001 } });
  });

  it('holds a request that is exactly what is sent: each number it carries is the number the address writes, so the headline never names a radius, place or floor that was not asked', () => {
    const cases = [
      [{ radiusKm: 0.0006 }, { radiusKm: 0.001 }],
      [{ radiusKm: 12.34567 }, { radiusKm: 12.346 }],
      [{ radiusKm: 299.9996 }, { radiusKm: 300 }],
      [{ radiusKm: '0.0015' }, { radiusKm: 0.002 }],
      [{ latitude: 18.123456789, longitude: -66.0000001 }, { latitude: 18.123457, longitude: -66 }],
      [{ longitude: -66.1234567 }, { longitude: -66.123457 }], // the longitude is held to six places too, as the latitude is (five would make it -66.12346)
      [{ latitude: -0.0000001, longitude: 89.9999999 }, { latitude: 0, longitude: 90 }], // a place a hair below the equator is the equator, and 0, not -0
      [{ minMagnitude: 0.001 }, { minMagnitude: 0 }],
      [{ minMagnitude: 2.504 }, { minMagnitude: 2.5 }],
      [{ minMagnitude: '0.006' }, { minMagnitude: 0.01 }],
      [{ minMagnitude: -0.004 }, { minMagnitude: 0 }],
    ];
    for (const [input, expected] of cases) {
      const parsed = parseSeismicRequest({ ...DEFAULT_REQUEST, ...input });
      expect(parsed.ok, JSON.stringify(input)).toBe(true);
      expect(parsed.request, JSON.stringify(input)).toEqual({ ...DEFAULT_REQUEST, ...expected });
      const sent = Object.fromEntries(new URL(eventsUrl('count', parsed.request, NOW)).searchParams);
      expect(Number(sent.latitude)).toBe(parsed.request.latitude);
      expect(Number(sent.longitude)).toBe(parsed.request.longitude);
      expect(Number(sent.maxradiuskm)).toBe(parsed.request.radiusKm);
      expect(Number(sent.maxradiuskm)).toBeGreaterThan(0); // an accepted radius is never asked as 0
      expect(Number(sent.minmagnitude)).toBe(parsed.request.minMagnitude);
    }
  });

  it.each([
    ['latitude', { latitude: 95 }], ['latitude', { latitude: -90.1 }], ['latitude', { latitude: 'abc' }], ['latitude', { latitude: '' }], ['latitude', { latitude: null }],
    ['longitude', { longitude: 180.5 }], ['longitude', { longitude: -181 }], ['longitude', { longitude: Number.NaN }],
    ['radiusKm', { radiusKm: -5 }], ['radiusKm', { radiusKm: MAX_RADIUS_KM + 1 }], ['radiusKm', { radiusKm: 'x' }], ['radiusKm', { radiusKm: Infinity }],
    ['days', { days: 0 }], ['days', { days: MAX_DAYS + 1 }], ['days', { days: 2.5 }], ['days', { days: 'seven' }],
    ['minMagnitude', { minMagnitude: 11 }], ['minMagnitude', { minMagnitude: -2 }], ['minMagnitude', { minMagnitude: 'big' }],
  ])('refuses a bad %s (%j) and names the field', (field, change) => {
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, ...change })).toMatchObject({ ok: false, field });
  });

  it('holds the limits as numbers, not only as the constants that carry them: 30 days, and half the Earth\'s circumference as the service counts it', () => {
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, days: 30 }).ok).toBe(true);
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, days: 31 })).toMatchObject({ ok: false, field: 'days' });
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, radiusKm: 20001.6 }).ok).toBe(true);
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, radiusKm: 20001.7 })).toMatchObject({ ok: false, field: 'radiusKm' });
  });

  it('takes the limits themselves', () => {
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, latitude: -90, longitude: 180, radiusKm: MAX_RADIUS_KM, days: MAX_DAYS, minMagnitude: 10 }).ok).toBe(true);
    expect(parseSeismicRequest({ ...DEFAULT_REQUEST, latitude: 90, longitude: -180, radiusKm: 0.001, days: 1, minMagnitude: -1 }).ok).toBe(true);
  });
});

describe('the address of a question', () => {
  it('asks for earthquakes only, in a fixed order, with the window in UTC to the second', () => {
    const url = eventsUrl('count', DEFAULT_REQUEST, new Date('2026-12-15T17:30:33.987Z'));
    expect(url).toBe(`${USGS_EVENT_BASE}/count?format=geojson&latitude=18.2&longitude=-66.5&maxradiuskm=300&starttime=2026-12-08T17:30:33&endtime=2026-12-15T17:30:33&eventtype=earthquake&minmagnitude=2.5`);
  });

  it('leaves the floor out for every magnitude, and says newest first and how many at most when it asks which', () => {
    const url = eventsUrl('query', { ...DEFAULT_REQUEST, minMagnitude: null }, new Date('2026-12-15T17:30:33Z'));
    expect(url).not.toContain('minmagnitude');
    expect(url.endsWith(`&orderby=time&limit=${EVENT_LIMIT}`)).toBe(true);
    expect(eventsUrl('count', DEFAULT_REQUEST, NOW)).not.toContain('orderby');
    expect(eventsUrl('query', DEFAULT_REQUEST, NOW, { withFloor: false })).not.toContain('minmagnitude');
  });

  it('writes a number the way the service reads it: no exponent, no more places than it means', () => {
    const url = eventsUrl('count', { latitude: 18.123456789, longitude: -66.0000001, radiusKm: 12.34567, days: 3, minMagnitude: 0.05 }, NOW);
    expect(url).toContain('latitude=18.123457');
    expect(url).toContain('longitude=-66');
    expect(url).toContain('maxradiuskm=12.346');
    expect(url).toContain('minmagnitude=0.05');
    expect(url).not.toMatch(/e[-+]\d/);
  });

  it('puts the start `days` whole days before the end, and the end at the whole second', () => {
    const w = windowOf({ ...DEFAULT_REQUEST, days: 3 }, new Date('2026-12-15T17:30:33.999Z'));
    expect(w.end).toBe(Date.parse('2026-12-15T17:30:33Z'));
    expect(w.end - w.start).toBe(3 * DAY);
  });
});

describe('the list of events', () => {
  it('reads every event of the real answer, newest first, with the fields the service gives', () => {
    const { events, rejected } = parseEvents(fixture.listAllMagnitudes);
    expect(rejected).toBe(0);
    expect(events).toHaveLength(fixture.listAllMagnitudes.features.length);
    for (let i = 1; i < events.length; i += 1) expect(events[i - 1].time).toBeGreaterThanOrEqual(events[i].time);
    const raw = fixture.listAllMagnitudes.features.find((f) => f.id === events[0].id);
    expect(events[0]).toEqual({
      id: raw.id, time: raw.properties.time, magnitude: raw.properties.mag, magnitudeType: raw.properties.magType, place: raw.properties.place,
      depthKm: raw.geometry.coordinates[2], latitude: raw.geometry.coordinates[1], longitude: raw.geometry.coordinates[0],
      status: raw.properties.status, network: raw.properties.net, type: raw.properties.type, url: raw.properties.url,
    });
    expect(events[0].url).toMatch(/^https:\/\/earthquake\.usgs\.gov\/earthquakes\/eventpage\//);
  });

  it('counts an event with no time or no position as not read, and does not drop it quietly', () => {
    const good = { id: 'a', properties: { time: 1000, mag: 3, magType: 'md', place: 'p', status: 'reviewed', net: 'pr', type: 'earthquake', url: 'u' }, geometry: { coordinates: [-66, 18, 10] } };
    const answer = { features: [good, { id: 'b', properties: { mag: 2 }, geometry: { coordinates: [-66, 18, 5] } }, { id: 'c', properties: { time: 2000 }, geometry: null }, { id: 'd', properties: { time: 3000 }, geometry: { coordinates: [-66] } }, null] };
    const { events, rejected } = parseEvents(answer);
    expect(events.map((e) => e.id)).toEqual(['a']);
    expect(rejected).toBe(4);
  });

  it('counts an event with a time and a latitude but no longitude as not read (each coordinate is checked on its own)', () => {
    const f = (coordinates) => ({ id: 'x', properties: { time: 1000 }, geometry: { coordinates } });
    for (const coordinates of [[null, 18], [undefined, 18], ['-66', 18], [-66, null], [-66, 'north']]) {
      expect(parseEvents({ features: [f(coordinates)] })).toMatchObject({ events: [], rejected: 1 });
    }
    expect(parseEvents({ features: [f([-66, 18])] })).toMatchObject({ rejected: 0 });
  });

  it('reads a link only when it is text, and names an event by its code when the service gives it no id', () => {
    const f = (id, properties) => ({ ...(id === undefined ? {} : { id }), properties: { time: 1000, ...properties }, geometry: { coordinates: [-66, 18] } });
    const { events } = parseEvents({ features: [f('a', { url: 42 }), f('b', { url: { href: 'https://earthquake.usgs.gov/x' } }), f(undefined, { code: 'pr2026abcd' }), f(undefined, {})] });
    expect(events.map((e) => [e.id, e.url])).toEqual([['a', null], ['b', null], [null, null], ['pr2026abcd', null]]); // same instant, so by id as text: 'a', 'b', 'null', 'pr2026abcd'
  });

  it('keeps a missing magnitude or depth missing (null), never 0', () => {
    const { events } = parseEvents({ features: [{ id: 'a', properties: { time: 1000, mag: null }, geometry: { coordinates: [-66, 18] } }] });
    expect(events[0]).toMatchObject({ magnitude: null, depthKm: null, place: null, status: null, type: null, url: null });
  });

  it('puts events at the same instant in a fixed order, so the same answer is always read the same way', () => {
    const f = (id) => ({ id, properties: { time: 5000, mag: 2 }, geometry: { coordinates: [-66, 18, 5] } });
    expect(parseEvents({ features: [f('b'), f('a'), f('c')] }).events.map((e) => e.id)).toEqual(['a', 'b', 'c']);
  });

  it('refuses an answer that has no list at all', () => {
    for (const bad of [{}, null, { features: 'x' }, { count: 3 }]) expect(() => parseEvents(bad)).toThrow(/no list of events/);
  });
});

describe('what the events say', () => {
  const at = (ms, mag, id) => ({ id, time: ms, magnitude: mag });
  const request = { ...DEFAULT_REQUEST, days: 3 };
  const now = new Date('2026-12-15T12:00:00Z');
  const { start, end } = windowOf(request, now);

  it('counts each event in exactly one 24 hour bin, oldest bin first, and the bins add up to the count', () => {
    const events = [at(end, 2, 'e'), at(start + 2 * DAY + 1, 3, 'd'), at(start + DAY + 5, 1, 'c'), at(start + 10, 2, 'b'), at(start, 4, 'a')];
    const s = summarise(events, request, now);
    expect(s.bins.map((b) => b.count)).toEqual([2, 1, 2]);
    expect(s.bins.reduce((sum, b) => sum + b.count, 0)).toBe(s.count);
    expect(s.bins[0].from).toBe(start);
    expect(s.bins[2].to).toBe(end);
    for (let i = 1; i < s.bins.length; i += 1) expect(s.bins[i].from - s.bins[i - 1].from).toBe(DAY);
  });

  it('puts an event exactly on a bin edge in the later bin, the first instant in the first bin and the last instant in the last', () => {
    const s = summarise([at(start + DAY, 2, 'edge'), at(start, 2, 'first'), at(end, 2, 'last')], request, now);
    expect(s.bins.map((b) => b.count)).toEqual([1, 1, 1]);
  });

  it('does not count an event outside the window, and says how many there were', () => {
    const s = summarise([at(start - 1, 5, 'early'), at(end + 1, 5, 'late'), at(start + 5, 2, 'in')], request, now);
    expect(s.count).toBe(1);
    expect(s.outsideWindow).toBe(2);
    expect(s.strongest.id).toBe('in');
  });

  it('gives the latest and the strongest, ignores an event with no magnitude, and keeps the newer of two of the same size', () => {
    const events = [at(start + 4 * 3600e3, 2.5, 'newer'), at(start + 3 * 3600e3, null, 'unknown'), at(start + 2 * 3600e3, 2.5, 'older'), at(start + 1 * 3600e3, 1.1, 'small')];
    const sorted = [...events].sort((a, b) => b.time - a.time);
    const s = summarise(sorted, request, now);
    expect(s.latest.id).toBe('newer');
    expect(s.strongest.id).toBe('newer');
    const none = summarise([at(start + 5, null, 'x')], request, now);
    expect(none.strongest).toBeNull();
  });

  it('reads the latest in the window: an event the service lists after the window ends is not "the latest"', () => {
    const s = summarise([at(end + 5000, 2, 'after'), at(start + 3 * 3600e3, 2, 'inside')], request, now);
    expect(s.latest.id).toBe('inside');
    expect(s.count).toBe(1);
    const only = summarise([at(end + 5000, 2, 'after')], request, now);
    expect(only.latest).toBeNull();
  });

  it('has nothing for no events: zero, no latest, no strongest, and every bin zero', () => {
    const s = summarise([], request, now);
    expect(s).toMatchObject({ count: 0, latest: null, strongest: null, outsideWindow: 0 });
    expect(s.bins.map((b) => b.count)).toEqual([0, 0, 0]);
  });

  it('agrees on the real list with a count made by a different method: by hand, event against bin edges', () => {
    const { events } = parseEvents(fixture.listWithFloor);
    const s = summarise(events, REQUEST, NOW);
    const byHand = Array.from({ length: 7 }, () => 0);
    for (const f of fixture.listWithFloor.features) {
      const t = f.properties.time;
      for (let i = 0; i < 7; i += 1) {
        const lo = START + i * DAY;
        const hi = lo + DAY;
        if (t >= lo && (t < hi || (i === 6 && t <= hi))) { byHand[i] += 1; break; }
      }
    }
    expect(s.bins.map((b) => b.count)).toEqual(byHand);
    expect(s.count).toBe(fixture.countWithFloor.count);
    expect(s.latest.time).toBe(Math.max(...fixture.listWithFloor.features.map((f) => f.properties.time)));
    expect(s.strongest.magnitude).toBe(Math.max(...fixture.listWithFloor.features.map((f) => f.properties.mag)));
  });
});

describe('one read', () => {
  it('asks the three questions it needs, once each, with nothing but the address, and answers with the service\'s own numbers', async () => {
    const fetchImpl = fakeFetch();
    const r = await loadEarthquakes(REQUEST, { fetchImpl, now: NOW });
    expect(fetchImpl.calls.map((c) => c.url).sort()).toEqual([URL_COUNT_FLOOR, URL_LIST_FLOOR, URL_COUNT_ALL].sort());
    // a plain GET: no header of ours, so the browser makes no preflight request
    for (const call of fetchImpl.calls) expect(Object.keys(call.init ?? {})).toEqual(['signal']);
    expect(r).toMatchObject({
      contract: SEISMIC_CONTRACT, state: 'OK', request: REQUEST, retrievedAt: NOW.toISOString(),
      counts: { withFloor: fixture.countWithFloor.count, allMagnitudes: fixture.countAllMagnitudes.count, listed: fixture.listWithFloor.features.length },
      window: { start: new Date(START).toISOString(), end: new Date(END).toISOString() },
    });
    expect(r.events).toHaveLength(fixture.countWithFloor.count);
    expect(r.summary.count).toBe(fixture.countWithFloor.count);
    expect(r.notes).toBe(SEISMIC_NOTES);
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.counts)).toBe(true);
  });

  it('shows the count at every magnitude beside the count above the floor, and they differ (the reason a count must carry its floor)', async () => {
    const r = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch(), now: NOW });
    expect(r.counts.allMagnitudes).toBeGreaterThan(r.counts.withFloor);
  });

  it('asks only two questions when there is no floor, and the two counts are then the same number', async () => {
    const request = { ...REQUEST, minMagnitude: null };
    const urls = { count: eventsUrl('count', request, NOW), list: eventsUrl('query', request, NOW) };
    const fetchImpl = fakeFetch({ [urls.count]: fixture.countAllMagnitudes, [urls.list]: fixture.listAllMagnitudes });
    const r = await loadEarthquakes(request, { fetchImpl, now: NOW });
    expect(fetchImpl.calls).toHaveLength(2);
    expect(r.state).toBe('OK');
    expect(r.counts).toMatchObject({ withFloor: fixture.countAllMagnitudes.count, allMagnitudes: fixture.countAllMagnitudes.count });
    expect(r.urls.countAll).toBeNull();
  });

  it('says plainly that zero is an answer when the service gave one: a count of 0 and an empty list are OK, with no latest', async () => {
    const fetchImpl = fakeFetch({ [URL_COUNT_FLOOR]: { count: 0 }, [URL_LIST_FLOOR]: { features: [] }, [URL_COUNT_ALL]: { count: 3 } });
    const r = await loadEarthquakes(REQUEST, { fetchImpl, now: NOW });
    expect(r).toMatchObject({ state: 'OK', counts: { withFloor: 0, allMagnitudes: 3, listed: 0 } });
    expect(r.events).toEqual([]);
    expect(r.summary).toMatchObject({ count: 0, latest: null });
  });

  it('says INCONSISTENT, with both numbers, when the service\'s list and its own count disagree', async () => {
    const r = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: { count: fixture.countWithFloor.count + 2 } }), now: NOW });
    expect(r.state).toBe('INCONSISTENT');
    expect(r.counts.withFloor).toBe(fixture.countWithFloor.count + 2);
    expect(r.counts.listed).toBe(fixture.countWithFloor.count);
  });

  it('says TRUNCATED when there are more events than the list holds, and still gives the service\'s count', async () => {
    const r = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: { count: EVENT_LIMIT + 500 } }), now: NOW });
    expect(r.state).toBe('TRUNCATED');
    expect(r.counts.withFloor).toBe(EVENT_LIMIT + 500);
  });

  it('is OK when the catalogue holds exactly as many events as the list can hold, and TRUNCATED from one more', async () => {
    const make = (n) => ({ features: Array.from({ length: n }, (_, i) => ({ id: `e${i}`, properties: { time: START + i * 1000, mag: 3 }, geometry: { coordinates: [-66, 18, 10] } })) });
    const exact = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: { count: 2000 }, [URL_LIST_FLOOR]: make(2000) }), now: NOW });
    expect(exact.state).toBe('OK');
    expect(exact.counts).toMatchObject({ withFloor: 2000, listed: 2000 });
    const over = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: { count: 2001 }, [URL_LIST_FLOOR]: make(2000) }), now: NOW });
    expect(over.state).toBe('TRUNCATED');
  });

  it('counts an unreadable event as listed, so a list with one in it is not called inconsistent', async () => {
    const list = { features: [...fixture.listWithFloor.features, { id: 'bad', properties: {}, geometry: null }] };
    const r = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_LIST_FLOOR]: list, [URL_COUNT_FLOOR]: { count: list.features.length } }), now: NOW });
    expect(r.state).toBe('OK');
    expect(r.rejectedEvents).toBe(1);
    expect(r.events).toHaveLength(fixture.listWithFloor.features.length);
  });

  describe('is UNAVAILABLE, with no number at all, whenever the service does not give a usable answer', () => {
    const expectNothing = (r, reason) => {
      expect(r.state).toBe('UNAVAILABLE');
      expect(r.reason).toMatch(reason);
      expect(r.counts).toBeNull();
      expect(r.events).toBeNull();
      expect(r.summary).toBeNull();
    };
    it('when the network fails', async () => {
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: new TypeError('Failed to fetch') }), now: NOW }), /could not be reached \(Failed to fetch\)/);
    });
    it('when the service answers with an error', async () => {
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_LIST_FLOOR]: http(503, 'Service Unavailable') }), now: NOW }), /HTTP 503 Service Unavailable/);
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: http(400, 'Bad Request') }), now: NOW }), /HTTP 400/);
    });
    it('when the answer is not JSON', async () => {
      const notJson = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } });
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_LIST_FLOOR]: notJson }), now: NOW }), /not JSON/);
    });
    it('when a count is missing, negative or not a whole number', async () => {
      for (const bad of [{}, { count: -1 }, { count: 2.5 }, { count: '23' }, null]) {
        expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: bad }), now: NOW }), /had no count/);
      }
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_ALL]: {} }), now: NOW }), /had no count/);
    });
    it('when the list is missing', async () => {
      expectNothing(await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_LIST_FLOOR]: {} }), now: NOW }), /no list of events/);
    });
    it('and keeps what was asked, so the page can say what failed', async () => {
      const r = await loadEarthquakes(REQUEST, { fetchImpl: fakeFetch({ [URL_COUNT_FLOOR]: new TypeError('down') }), now: NOW });
      expect(r.request).toEqual(REQUEST);
      expect(r.retrievedAt).toBe(NOW.toISOString());
      expect(r.urls.countWithFloor).toBe(URL_COUNT_FLOOR);
    });
  });

  it('refuses a request that is not valid without asking the service anything', async () => {
    const fetchImpl = fakeFetch();
    const r = await loadEarthquakes({ ...REQUEST, radiusKm: 0 }, { fetchImpl, now: NOW });
    expect(r).toMatchObject({ state: 'REFUSED', field: 'radiusKm' });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(r.counts).toBeUndefined();
  });

  it('passes the abort signal to every question and lets a cancelled read end by itself, not as a failure of the service', async () => {
    const controller = new AbortController();
    const fetchImpl = fakeFetch();
    await loadEarthquakes(REQUEST, { fetchImpl, now: NOW, signal: controller.signal });
    for (const call of fetchImpl.calls) expect(call.init.signal).toBe(controller.signal);
    controller.abort();
    const aborting = vi.fn(async (url, init) => { if (init.signal.aborted) throw new DOMException('Aborted', 'AbortError'); return { ok: true, status: 200, json: async () => ({}) }; });
    await expect(loadEarthquakes(REQUEST, { fetchImpl: aborting, now: NOW, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('what the page may say', () => {
  it('carries the four things a reader must not be left to guess', () => {
    expect(SEISMIC_NOTES).toHaveLength(4);
    const text = SEISMIC_NOTES.join(' ');
    expect(text).toMatch(/magnitude floor/);
    expect(text).toMatch(/not equally complete/);
    expect(text).toMatch(/automatic has not been reviewed/);
    expect(text).toMatch(/caused/);
  });
});
