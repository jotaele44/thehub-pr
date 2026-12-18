import { describe, expect, it, vi } from 'vitest';
import nws from './fixtures/nwsObservations.json';
import {
  DEFAULT_STATION, MAX_STATION_PAGES, NWS_BASE, QUANTITY_KEYS, QUANTITY_LABELS, STATION_PAGE_LIMIT, TOLERANCE, WEATHER_CONTRACT, WEATHER_NOTES,
  assess, loadObservation, loadStations, observationUrl, parseObservation, parseStations, stationsUrl,
} from './weather';

// P7-B: the weather reader. It is held to REAL answers of the National Weather Service, frozen (public domain), and its expectations are read off the real raw reports by
// hand; the paging rule, the failure states and the branches the real answers do not reach are driven with answers built here and named SYNTHETIC.
const NOW = new Date(nws.retrievedAt);
const ok = (body) => ({ ok: true, status: 200, statusText: 'OK', json: async () => body });
const fail = (status, statusText = '') => ({ ok: false, status, statusText, json: async () => ({}) });
const notFound = () => ({ ok: false, status: 404, statusText: 'Not Found', json: async () => nws.noObservation.answer });
const feature = (id, extra = {}) => ({ id: `${NWS_BASE}/stations/${id}`, type: 'Feature', geometry: { type: 'Point', coordinates: [-66.1, 18.5] }, properties: { stationIdentifier: id, name: `Station ${id}`, provider: 'HADS', subProvider: '', ...extra } });
const page = (n, from = 0, next = `${NWS_BASE}/stations?state%5B0%5D=PR&limit=500&cursor=x`) => ({ features: Array.from({ length: n }, (_, i) => feature(`S${from + i}`)), pagination: { next } });
const plan = (answers) => {
  const calls = [];
  const fn = vi.fn(async (url, init) => {
    calls.push({ url, init });
    const a = answers[calls.length - 1] ?? answers[answers.length - 1];
    if (a instanceof Error || a instanceof DOMException) throw a;
    return typeof a === 'function' ? a(url) : ok(a);
  });
  fn.calls = calls;
  return fn;
};
const latest = (id) => nws.latest[id].answer;
const get = (id) => assess(parseObservation(latest(id)), NOW.getTime());
const byKey = (assessment, key) => assessment.quantities.find((q) => q.key === key);

describe('the addresses', () => {
  it('asks for the stations of Puerto Rico with the page size it counts against, and for one station\'s latest report', () => {
    expect(stationsUrl()).toBe('https://api.weather.gov/stations?state=PR&limit=500');
    expect(STATION_PAGE_LIMIT).toBe(500);
    expect(observationUrl('TJSJ')).toBe('https://api.weather.gov/stations/TJSJ/observations/latest');
    expect(observationUrl('APRS_KP3M_5')).toBe('https://api.weather.gov/stations/APRS_KP3M_5/observations/latest');
    expect(observationUrl('a/b?c')).toBe('https://api.weather.gov/stations/a%2Fb%3Fc/observations/latest');
    expect(nws.source.urls.stations).toBe(stationsUrl());
  });

  it('sends nothing with a request but the address: a plain GET with only the abort signal', async () => {
    const fetchImpl = plan([latest('TJSJ')]);
    const controller = new AbortController();
    await loadObservation('TJSJ', { fetchImpl, now: NOW, signal: controller.signal });
    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0].url).toBe(observationUrl('TJSJ'));
    expect(Object.keys(fetchImpl.calls[0].init)).toEqual(['signal']);
  });
});

describe('the list of stations', () => {
  const features = nws.stations.features;

  it('reads every station of the real answer, with provider counted by hand', () => {
    const { stations, rejected, duplicates } = parseStations(nws.stations);
    expect(stations).toHaveLength(features.length);
    expect(stations).toHaveLength(157);
    expect([rejected, duplicates]).toEqual([0, 0]);
    const byProvider = {};
    for (const f of features) { const k = f.properties.provider || '(none)'; byProvider[k] = (byProvider[k] ?? 0) + 1; }
    expect(byProvider).toEqual({ '(none)': 21, HADS: 53, RAWS: 10, APRSWXNET: 58, 'NOS-NWLON': 5, MesoWest: 3, MARITIME: 2, 'OTHER-MTR': 4, ASOS: 1 });
    const mine = {};
    for (const s of stations) { const k = s.provider ?? '(none)'; mine[k] = (mine[k] ?? 0) + 1; }
    expect(mine).toEqual(byProvider);
  });

  it('puts longitude before latitude as the service does (GeoJSON), and keeps an empty provider as none, never as a provider named ""', () => {
    const { stations } = parseStations(nws.stations);
    const buoy = stations.find((s) => s.id === '41053');
    expect(buoy).toMatchObject({ name: 'Buoy 41053', provider: null, latitude: 18.5, longitude: -66.1, elevationM: 0, timeZone: 'America/Puerto_Rico' });
    expect(stations.find((s) => s.id === 'TJSJ')).toMatchObject({ provider: 'OTHER-MTR' });
  });

  it('counts a feature with no usable identifier, and does not repeat a station that repeats an identifier', () => {
    const answer = { features: [feature('A1'), feature('A1'), { properties: {} }, null, feature(''), feature('a b'), feature('B2')] };
    const r = parseStations(answer);
    expect(r.stations.map((s) => s.id)).toEqual(['A1', 'B2']);
    expect([r.rejected, r.duplicates]).toEqual([4, 1]); // no properties, null, an empty identifier, and one with a space
    expect(parseStations({ features: [{ id: 'x', geometry: null, properties: { stationIdentifier: 'Z9' } }] }).stations[0]).toMatchObject({ latitude: null, longitude: null, elevationM: null, name: null });
  });

  it('refuses an answer that has no list at all', () => {
    for (const bad of [{}, null, { features: 'x' }]) expect(() => parseStations(bad)).toThrow(/no list of stations/);
  });

  it('has the service give two elevations for one station (San Juan airport: 3.048 m in the list, 19 m in its observation), which is why the page shows none', () => {
    const inList = parseStations(nws.stations).stations.find((s) => s.id === 'TJSJ').elevationM;
    const inObservation = latest('TJSJ').properties.elevation.value;
    expect([inList, inObservation]).toEqual([3.048, 19]);
  });

  it('reads the real answer in ONE request, because a page shorter than the page size is the last, though the service names a next page anyway', async () => {
    expect(nws.stations.pagination.next).toMatch(/cursor=/);
    expect(nws.stationsNext.features).toEqual([]);
    expect(nws.stationsNext.pagination.next).toMatch(/cursor=/);
    const fetchImpl = plan([nws.stations]);
    const r = await loadStations({ fetchImpl });
    expect(r.state).toBe('OK');
    expect(fetchImpl.calls).toHaveLength(1);
    expect(r.urls).toEqual([stationsUrl()]);
    expect(r.stations).toHaveLength(157);
    expect(r.contract).toBe(WEATHER_CONTRACT);
  });

  it('sorts by provider, then name, so the list reads the same every time', async () => {
    const r = await loadStations({ fetchImpl: plan([nws.stations]) });
    const keys = r.stations.map((s) => [s.provider ?? '', s.name ?? s.id]);
    expect(keys).toEqual([...keys].sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])));
  });

  it('SYNTHETIC: follows the next page when a page is full, and stops at the first page that is not', async () => {
    const fetchImpl = plan([page(STATION_PAGE_LIMIT, 0), page(100, STATION_PAGE_LIMIT)]);
    const r = await loadStations({ fetchImpl });
    expect(r.state).toBe('OK');
    expect(r.stations).toHaveLength(600);
    expect(fetchImpl.calls.map((c) => c.url)).toEqual([stationsUrl(), `${NWS_BASE}/stations?state%5B0%5D=PR&limit=500&cursor=x`]);
  });

  it('SYNTHETIC: says TRUNCATED, with the stations it has, when every page it is willing to read is full', async () => {
    const fetchImpl = plan([page(STATION_PAGE_LIMIT, 0), page(STATION_PAGE_LIMIT, 500), page(STATION_PAGE_LIMIT, 1000), page(STATION_PAGE_LIMIT, 1500), page(STATION_PAGE_LIMIT, 2000)]);
    const r = await loadStations({ fetchImpl });
    expect(MAX_STATION_PAGES).toBe(4);
    expect(r.state).toBe('TRUNCATED');
    expect(r.stations).toHaveLength(MAX_STATION_PAGES * STATION_PAGE_LIMIT);
    expect(fetchImpl.calls).toHaveLength(MAX_STATION_PAGES);
  });

  it('SYNTHETIC: does not follow a next link that is not an address of the service, nor a full page that names none', async () => {
    const away = await loadStations({ fetchImpl: plan([page(STATION_PAGE_LIMIT, 0, 'https://evil.example/stations?cursor=1')]) });
    expect(away).toMatchObject({ state: 'UNAVAILABLE', stations: null });
    expect(away.reason).toMatch(/not followed by an address of the service/);
    const none = await loadStations({ fetchImpl: plan([{ features: page(STATION_PAGE_LIMIT, 0).features }]) });
    expect(none.state).toBe('UNAVAILABLE');
  });

  it('is UNAVAILABLE, with no stations, when the service fails, answers an error, is not JSON, or has no list', async () => {
    const cases = [
      [new TypeError('Failed to fetch'), /could not be reached \(Failed to fetch\)/],
      [() => fail(503, 'Service Unavailable'), /HTTP 503 Service Unavailable/],
      [() => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }), /not JSON/],
      [{ nope: true }, /no list of stations/],
      [notFound, /HTTP 404 for the list of stations/],
    ];
    for (const [answer, reason] of cases) {
      const r = await loadStations({ fetchImpl: plan([answer]) });
      expect(r.state).toBe('UNAVAILABLE');
      expect(r.stations).toBeNull();
      expect(r.reason).toMatch(reason);
    }
  });

  it('lets a cancelled read end by itself, not as a failure of the service', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('Aborted', 'AbortError');
    await expect(loadStations({ fetchImpl: plan([abort]), signal: controller.signal })).rejects.toBe(abort);
  });
});

describe('one observation, parsed', () => {
  it('reads the real latest report of an airport: time, station, raw message, and each value with its unit and flag', () => {
    const o = parseObservation(latest('TJSJ'));
    expect(o).toMatchObject({ stationId: 'TJSJ', stationName: 'San Juan, Luis Munoz Marin International Airport', observedAt: '2026-12-15T16:56:00.000Z', timestamp: Date.parse('2026-12-15T16:56:00Z'), unexpectedUnits: [] });
    expect(o.rawMessage).toBe(latest('TJSJ').properties.rawMessage);
    expect(o.fields.windGust).toEqual({ value: 44.64, qc: 'S', unitGiven: 'wmoUnit:km_h-1', unitUnexpected: false });
    expect(o.fields.temperature).toMatchObject({ value: null, qc: 'Z' });
    expect(o.cloudLayers).toEqual([{ amount: 'SCT', baseM: 1070 }]);
    expect(Object.keys(o.fields)).toEqual(QUANTITY_KEYS);
  });

  it('keeps a station with no raw message and no cloud list (a buoy) as such: raw null, no layers, values as given', () => {
    const o = parseObservation(latest('41053'));
    expect(o.rawMessage).toBeNull();
    expect(o.cloudLayers).toEqual([]);
    expect(o.fields.temperature).toMatchObject({ value: 28.8, qc: 'V' });
    expect(o.fields.windSpeed).toMatchObject({ value: 36, qc: 'V' });
    expect(o.textDescription).toBe('Windy');
  });

  it('keeps a clear sky as a layer with no base (CLR), not as no layers', () => {
    expect(parseObservation(latest('TJPS')).cloudLayers).toEqual([{ amount: 'CLR', baseM: null }]);
  });

  it('withholds a value that is in a unit it does not know, and says so, rather than reading it as the unit it expected', () => {
    const body = structuredClone(latest('41053'));
    body.properties.temperature.unitCode = 'wmoUnit:degF';
    const o = parseObservation(body);
    expect(o.fields.temperature.value).toBeNull();
    expect(o.unexpectedUnits).toEqual(['temperature (wmoUnit:degF)']);
    expect(o.fields.windSpeed.value).toBe(36);
  });

  it('withholds a cloud base that is not in metres, rather than reading feet as metres', () => {
    const body = structuredClone(latest('TJSJ'));
    body.properties.cloudLayers = [{ base: { unitCode: 'wmoUnit:ft', value: 3500 }, amount: 'SCT' }, { base: { unitCode: 'wmoUnit:m', value: 910 }, amount: 'FEW' }, { amount: 'BKN' }, null];
    expect(parseObservation(body).cloudLayers).toEqual([{ amount: 'SCT', baseM: null }, { amount: 'FEW', baseM: 910 }, { amount: 'BKN', baseM: null }, { amount: null, baseM: null }]);
  });

  it('reads a value that is not a number as missing, never 0', () => {
    const body = structuredClone(latest('41053'));
    body.properties.windSpeed.value = '36';
    body.properties.temperature.value = Number.NaN;
    body.properties.windDirection = null;
    const o = parseObservation(body);
    expect([o.fields.windSpeed.value, o.fields.temperature.value, o.fields.windDirection.value]).toEqual([null, null, null]);
  });

  it('refuses an answer that has no observation or no time', () => {
    expect(() => parseObservation({})).toThrow(/no observation/);
    expect(() => parseObservation(null)).toThrow(/no observation/);
    expect(() => parseObservation({ properties: { timestamp: 'yesterday' } })).toThrow(/no time/);
    expect(() => parseObservation({ properties: {} })).toThrow(/no time/);
  });
});

describe('each quantity beside the raw report, on the real reports', () => {
  it('TJSJ: the service gave only the gust and the cloud layer; the temperature, dew point, wind, altimeter and sea-level pressure come from the raw report, labelled so, and the gust and cloud agree with it', () => {
    const a = get('TJSJ');
    expect(a.rawState).toBe('DECODED');
    expect(a.timeAgrees).toBe(true);
    expect(a.report.copies).toBe(2);
    const status = Object.fromEntries(a.quantities.map((q) => [q.key, q.status]));
    expect(status).toEqual({ temperature: 'RAW_ONLY', dewpoint: 'RAW_ONLY', windDirection: 'RAW_ONLY', windSpeed: 'RAW_ONLY', windGust: 'AGREE', barometricPressure: 'RAW_ONLY', seaLevelPressure: 'RAW_ONLY' });
    expect(byKey(a, 'temperature').shown).toEqual({ value: 30.6, source: 'RAW' });
    expect(byKey(a, 'temperature').raw.from).toMatch(/T group/);
    expect(byKey(a, 'dewpoint').shown.value).toBe(21.7);
    expect(byKey(a, 'windDirection').shown).toEqual({ value: 100, source: 'RAW' });
    expect(byKey(a, 'windSpeed').shown.value).toBeCloseTo(14 * 1.852, 9);
    expect(byKey(a, 'windGust').shown).toEqual({ value: 44.64, source: 'FIELD' });
    expect(byKey(a, 'windGust').raw.value).toBeCloseTo(24 * 1.852, 9);
    expect(byKey(a, 'barometricPressure').shown.value).toBeCloseTo(30.03 * 3386.389, 6);
    expect(byKey(a, 'seaLevelPressure').shown.value).toBe(101690);
    expect(a.clouds.status).toBe('AGREE');
    expect(a.clouds.shown).toEqual({ value: [{ amount: 'SCT', baseM: 1070 }], source: 'FIELD' });
  });

  it('TJBQ: every parsed field is empty (flag Z) while the raw report is complete: all of it is decoded, and what the report does not say is NOT_REPORTED, not 0', () => {
    const a = get('TJBQ');
    const status = Object.fromEntries(a.quantities.map((q) => [q.key, q.status]));
    expect(status).toEqual({ temperature: 'RAW_ONLY', dewpoint: 'RAW_ONLY', windDirection: 'RAW_ONLY', windSpeed: 'RAW_ONLY', windGust: 'NOT_REPORTED', barometricPressure: 'RAW_ONLY', seaLevelPressure: 'NOT_REPORTED' });
    expect(byKey(a, 'temperature').shown.value).toBe(29);
    expect(byKey(a, 'temperature').raw.from).toMatch(/whole degrees/);
    expect(byKey(a, 'windGust').shown).toBeNull();
    expect(byKey(a, 'seaLevelPressure').shown).toBeNull();
    expect(a.clouds.status).toBe('RAW_ONLY');
    expect(a.clouds.shown.source).toBe('RAW');
    expect(a.clouds.shown.value.map((l) => [l.amount, Math.round(l.baseM)])).toEqual([['FEW', 1524], ['SCT', 1829]]);
  });

  it('TJPS: a clear sky agrees, and a dew point of minus 31 beside a temperature of 31 is shown as the report states it, decoded, not corrected', () => {
    const a = get('TJPS');
    expect(a.clouds.status).toBe('AGREE');
    expect(byKey(a, 'dewpoint')).toMatchObject({ status: 'RAW_ONLY', shown: { value: -31, source: 'RAW' } });
    expect(byKey(a, 'temperature').shown.value).toBe(31);
    expect(byKey(a, 'windGust').status).toBe('AGREE');
  });

  it('TJNR: the report written twice with spaces between the copies is decoded once, with its remarks, and says it was written twice', () => {
    const a = get('TJNR');
    expect(a.report.copies).toBe(2);
    expect(byKey(a, 'temperature').shown.value).toBe(29.4);
    expect(byKey(a, 'seaLevelPressure').shown.value).toBe(101760);
  });

  it('a buoy and a fire-weather, tide, amateur radio, maritime or MesoWest station have no raw report: the fields are shown as the service gave them, with no check, and an empty field is NOT_REPORTED', () => {
    for (const id of ['41053', 'ANCP4', 'MGZP4', 'AS775', 'JOXP4', 'COBP4']) {
      const a = get(id);
      expect(a.rawState).toBe('NO_RAW');
      expect(a.timeAgrees).toBeNull();
      expect(a.quantities.every((q) => q.status === 'FIELD_ONLY' || q.status === 'NOT_REPORTED')).toBe(true);
      expect(a.clouds.status).toBe('NOT_REPORTED');
    }
    const buoy = get('41053');
    expect(byKey(buoy, 'temperature')).toMatchObject({ status: 'FIELD_ONLY', shown: { value: 28.8, source: 'FIELD' }, qc: 'V' });
    expect(byKey(buoy, 'seaLevelPressure').shown.value).toBe(101570);
    expect(byKey(buoy, 'barometricPressure')).toMatchObject({ status: 'NOT_REPORTED', shown: null });
    expect(byKey(get('MGZP4'), 'barometricPressure').shown.value).toBe(101625.53);
  });

  it('a hydromet station that reported nothing at all has every quantity NOT_REPORTED: nothing is shown, and nothing is shown as zero', () => {
    const a = get('TOXP4');
    expect(a.quantities.every((q) => q.status === 'NOT_REPORTED' && q.shown === null)).toBe(true);
    expect(a.clouds).toMatchObject({ status: 'NOT_REPORTED', shown: null });
  });

  it('carries the service\'s quality flag of each field, empty or not', () => {
    const a = get('TJSJ');
    expect(byKey(a, 'windGust').qc).toBe('S');
    expect(byKey(a, 'temperature').qc).toBe('Z');
    expect(byKey(get('41053'), 'temperature').qc).toBe('V');
  });

  it('gives the age of the observation at the moment of the read', () => {
    expect(get('TJSJ').ageMs).toBe(NOW.getTime() - Date.parse('2026-12-15T16:56:00Z'));
    expect(assess(parseObservation(latest('TJSJ')), Number.NaN).ageMs).toBeNull();
  });
});

describe('each status, on observations built to reach it', () => {
  const observe = (fields = {}, raw = 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200', layers = [], stamp = '2026-12-15T12:00:00+00:00') => parseObservation({
    properties: {
      timestamp: stamp, rawMessage: raw, cloudLayers: layers,
      temperature: { unitCode: 'wmoUnit:degC', value: null, qualityControl: 'Z' }, dewpoint: { unitCode: 'wmoUnit:degC', value: null, qualityControl: 'Z' },
      windDirection: { unitCode: 'wmoUnit:degree_(angle)', value: null, qualityControl: 'Z' }, windSpeed: { unitCode: 'wmoUnit:km_h-1', value: null, qualityControl: 'Z' },
      windGust: { unitCode: 'wmoUnit:km_h-1', value: null, qualityControl: 'Z' }, barometricPressure: { unitCode: 'wmoUnit:Pa', value: null, qualityControl: 'Z' },
      seaLevelPressure: { unitCode: 'wmoUnit:Pa', value: null, qualityControl: 'Z' }, ...fields,
    },
  });
  const q = (key, value, code = 'S') => ({ [key]: { unitCode: { temperature: 'wmoUnit:degC', dewpoint: 'wmoUnit:degC', windDirection: 'wmoUnit:degree_(angle)', windSpeed: 'wmoUnit:km_h-1', windGust: 'wmoUnit:km_h-1', barometricPressure: 'wmoUnit:Pa', seaLevelPressure: 'wmoUnit:Pa' }[key], value, qualityControl: code } });
  const assessOf = (o) => assess(o, Date.parse('2026-12-15T12:30:00Z'));

  it('holds the tolerances as numbers, above what was measured on the real reports and below a real disagreement', () => {
    expect(TOLERANCE).toEqual({ temperatureTenths: 0.06, temperatureWhole: 0.5, direction: 0.5, windKmh: 0.25, altimeterPa: 10, seaLevelPa: 6, cloudBaseM: 5 });
    expect(TOLERANCE.windKmh).toBeGreaterThan(0.196); // the worst the service's own knots-to-km/h conversion differed from knots times 1.852, over 55 real values
    expect(TOLERANCE.windKmh).toBeLessThan(1.852 / 2); // half a knot
    expect(TOLERANCE.altimeterPa).toBeGreaterThan(5.15);
    expect(TOLERANCE.altimeterPa).toBeLessThan(33.86 / 2); // half of a hundredth of an inch of mercury
  });

  it('SYNTHETIC: each tolerance, at its edge as a number (not as the constant): just inside agrees, just outside disagrees', () => {
    const at = (fields, raw, layers) => assessOf(observe(fields, raw, layers));
    const status = (a, key) => byKey(a, key).status;
    expect(status(at(q('temperature', 25.05)), 'temperature')).toBe('AGREE');
    expect(status(at(q('temperature', 25.07)), 'temperature')).toBe('DISAGREE');
    expect(status(at(q('temperature', 24.95)), 'temperature')).toBe('AGREE');
    expect(status(at(q('temperature', 24.93)), 'temperature')).toBe('DISAGREE');
    const noT = 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2';
    expect(status(at(q('temperature', 25.45), noT), 'temperature')).toBe('AGREE');
    expect(status(at(q('temperature', 25.55), noT), 'temperature')).toBe('DISAGREE');
    expect(status(at(q('windSpeed', 18.52 + 0.24)), 'windSpeed')).toBe('AGREE');
    expect(status(at(q('windSpeed', 18.52 + 0.26)), 'windSpeed')).toBe('DISAGREE');
    expect(status(at(q('windSpeed', 18.52 - 0.24)), 'windSpeed')).toBe('AGREE');
    expect(status(at(q('windSpeed', 18.52 - 0.26)), 'windSpeed')).toBe('DISAGREE');
    expect(status(at(q('windDirection', 100.4)), 'windDirection')).toBe('AGREE');
    expect(status(at(q('windDirection', 99.4)), 'windDirection')).toBe('DISAGREE');
    expect(status(at(q('barometricPressure', 101591.67 + 9.9)), 'barometricPressure')).toBe('AGREE');
    expect(status(at(q('barometricPressure', 101591.67 + 10.1)), 'barometricPressure')).toBe('DISAGREE');
    expect(status(at(q('barometricPressure', 101591.67 - 10.1)), 'barometricPressure')).toBe('DISAGREE');
    expect(status(at(q('seaLevelPressure', 101600 + 5.9)), 'seaLevelPressure')).toBe('AGREE');
    expect(status(at(q('seaLevelPressure', 101600 + 6.1)), 'seaLevelPressure')).toBe('DISAGREE');
    expect(status(at(q('seaLevelPressure', 101600 - 6.1)), 'seaLevelPressure')).toBe('DISAGREE');
    const raw = 'TJXX 151200Z 10010KT 10SM SCT040 25/20 A3000';
    const cloud = (m) => at({}, raw, [{ amount: 'SCT', base: { unitCode: 'wmoUnit:m', value: m } }]).clouds.status;
    expect(cloud(1219.2 + 4.9)).toBe('AGREE');
    expect(cloud(1219.2 + 5.1)).toBe('DISAGREE');
    expect(cloud(1219.2 - 5.1)).toBe('DISAGREE');
  });

  it('SYNTHETIC AGREE: a field within the tolerance of the report is shown as the field', () => {
    const a = assessOf(observe({ ...q('temperature', 25), ...q('windSpeed', 18.52), ...q('windDirection', 100), ...q('seaLevelPressure', 101600), ...q('barometricPressure', 101590) })); // A3000 is 30.00 inHg: 101591.7 Pa, to within the service's rounding of 10 Pa
    expect(byKey(a, 'temperature')).toMatchObject({ status: 'AGREE', shown: { value: 25, source: 'FIELD' } });
    expect(byKey(a, 'windSpeed')).toMatchObject({ status: 'AGREE' });
    expect(byKey(a, 'windDirection')).toMatchObject({ status: 'AGREE' });
    expect(byKey(a, 'seaLevelPressure')).toMatchObject({ status: 'AGREE' });
    expect(byKey(a, 'barometricPressure')).toMatchObject({ status: 'AGREE' });
  });

  it('SYNTHETIC DISAGREE: a field outside the tolerance is shown beside the report\'s value and neither is chosen', () => {
    const a = assessOf(observe({ ...q('temperature', 31.2), ...q('windSpeed', 30), ...q('windDirection', 190) }));
    for (const key of ['temperature', 'windSpeed', 'windDirection']) expect(byKey(a, key)).toMatchObject({ status: 'DISAGREE', shown: null });
    expect(byKey(a, 'temperature').field.value).toBe(31.2);
    expect(byKey(a, 'temperature').raw.value).toBe(25);
  });

  it('SYNTHETIC: the tolerances are the edges: just inside agrees, just outside disagrees (temperature in tenths, wind, direction, altimeter, sea-level pressure)', () => {
    const t = TOLERANCE;
    const at = (fields) => assessOf(observe(fields));
    expect(byKey(at(q('temperature', 25 + t.temperatureTenths - 0.001)), 'temperature').status).toBe('AGREE');
    expect(byKey(at(q('temperature', 25 + t.temperatureTenths + 0.01)), 'temperature').status).toBe('DISAGREE');
    const kmh = 10 * 1.852;
    expect(byKey(at(q('windSpeed', kmh + t.windKmh - 0.001)), 'windSpeed').status).toBe('AGREE');
    expect(byKey(at(q('windSpeed', kmh + t.windKmh + 0.01)), 'windSpeed').status).toBe('DISAGREE');
    expect(byKey(at(q('windDirection', 100.4)), 'windDirection').status).toBe('AGREE');
    expect(byKey(at(q('windDirection', 100.6)), 'windDirection').status).toBe('DISAGREE');
    const pa = 30 * 3386.389;
    expect(byKey(at(q('barometricPressure', pa + t.altimeterPa - 0.1)), 'barometricPressure').status).toBe('AGREE');
    expect(byKey(at(q('barometricPressure', pa + t.altimeterPa + 0.1)), 'barometricPressure').status).toBe('DISAGREE');
    expect(byKey(at(q('seaLevelPressure', 101600 + t.seaLevelPa - 0.1)), 'seaLevelPressure').status).toBe('AGREE');
    expect(byKey(at(q('seaLevelPressure', 101600 + t.seaLevelPa + 0.1)), 'seaLevelPressure').status).toBe('DISAGREE');
  });

  it('SYNTHETIC: a temperature is compared in whole degrees when the report has no T group, with the wider tolerance', () => {
    const noT = 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2';
    expect(byKey(assessOf(observe(q('temperature', 25.4), noT)), 'temperature').status).toBe('AGREE');
    expect(byKey(assessOf(observe(q('temperature', 25.6), noT)), 'temperature').status).toBe('DISAGREE');
  });

  it('SYNTHETIC FIELD_ONLY: a field with a report that does not carry that group is shown as the field alone', () => {
    const a = assessOf(observe(q('seaLevelPressure', 101650), 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2'));
    expect(byKey(a, 'seaLevelPressure')).toMatchObject({ status: 'FIELD_ONLY', shown: { value: 101650, source: 'FIELD' } });
  });

  it('SYNTHETIC: a calm wind is a speed of 0 that agrees with a field of 0, and has no direction to compare', () => {
    const calm = 'TJXX 151200Z 00000KT 10SM CLR 25/20 A3000 RMK AO2';
    const a = assessOf(observe({ ...q('windSpeed', 0), ...q('windDirection', 0) }, calm));
    expect(byKey(a, 'windSpeed')).toMatchObject({ status: 'AGREE', shown: { value: 0, source: 'FIELD' } });
    expect(byKey(a, 'windDirection')).toMatchObject({ status: 'FIELD_ONLY' });
    const none = assessOf(observe({}, calm));
    expect(byKey(none, 'windSpeed')).toMatchObject({ status: 'RAW_ONLY', shown: { value: 0, source: 'RAW' } });
    expect(byKey(none, 'windDirection')).toMatchObject({ status: 'NOT_REPORTED', shown: null });
  });

  it('SYNTHETIC: a variable wind has no direction to compare, and a gust the report does not state is not a gust of 0', () => {
    const vrb = assessOf(observe({ ...q('windDirection', 200) }, 'TJXX 151200Z VRB04KT 10SM CLR 25/20 A3000'));
    expect(byKey(vrb, 'windDirection')).toMatchObject({ status: 'FIELD_ONLY' });
    expect(byKey(vrb, 'windSpeed').shown.value).toBeCloseTo(4 * 1.852, 9);
    expect(byKey(vrb, 'windGust')).toMatchObject({ status: 'NOT_REPORTED', shown: null });
  });

  it('SYNTHETIC clouds: layers are compared by amount, order and base to within the tolerance; a different amount, base or count disagrees', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM FEW020 SCT040 25/20 A3000';
    const layer = (amount, baseM) => ({ amount, base: { unitCode: 'wmoUnit:m', value: baseM } });
    const same = assessOf(observe({}, raw, [layer('FEW', 610), layer('SCT', 1220)]));
    expect(same.clouds.status).toBe('AGREE');
    for (const layers of [[layer('FEW', 610), layer('BKN', 1220)], [layer('FEW', 610), layer('SCT', 1260)], [layer('FEW', 610)], [layer('SCT', 1220), layer('FEW', 610)]]) {
      const a = assessOf(observe({}, raw, layers));
      expect(a.clouds.status).toBe('DISAGREE');
      expect(a.clouds.shown).toBeNull();
      expect(a.clouds.field).toHaveLength(layers.length);
      expect(a.clouds.raw).toHaveLength(2);
    }
    expect(assessOf(observe({}, raw, [])).clouds.status).toBe('RAW_ONLY');
    expect(assessOf(observe({}, 'TJXX 151200Z 10010KT 10SM 25/20 A3000', [layer('FEW', 610)])).clouds.status).toBe('FIELD_ONLY');
    expect(assessOf(observe({}, 'TJXX 151200Z 10010KT 10SM 25/20 A3000', [])).clouds.status).toBe('NOT_REPORTED');
  });

  it('SYNTHETIC: a cloud base agrees to within 5 m and not beyond (4000 ft is 1219.2 m)', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM SCT040 25/20 A3000';
    const field = (baseM) => assessOf(observe({}, raw, [{ amount: 'SCT', base: { unitCode: 'wmoUnit:m', value: baseM } }])).clouds.status;
    expect(field(1219.2 + TOLERANCE.cloudBaseM - 0.1)).toBe('AGREE');
    expect(field(1219.2 - TOLERANCE.cloudBaseM + 0.1)).toBe('AGREE');
    expect(field(1219.2 + TOLERANCE.cloudBaseM + 0.1)).toBe('DISAGREE');
    expect(field(1219.2 - TOLERANCE.cloudBaseM - 0.1)).toBe('DISAGREE');
    expect(field(null)).toBe('DISAGREE');
  });

  it('SYNTHETIC: an altimeter coded in hectopascals (Q) is compared in pascals', () => {
    const q1013 = 'LFXX 151200Z 24010KT 9999 FEW020 15/10 Q1013';
    expect(byKey(assessOf(observe({}, q1013)), 'barometricPressure')).toMatchObject({ status: 'RAW_ONLY', shown: { value: 101300, source: 'RAW' } });
    expect(byKey(assessOf(observe(q('barometricPressure', 101300), q1013)), 'barometricPressure').status).toBe('AGREE');
    expect(byKey(assessOf(observe(q('barometricPressure', 101300 + TOLERANCE.altimeterPa + 1), q1013)), 'barometricPressure').status).toBe('DISAGREE');
    expect(byKey(assessOf(observe({}, q1013)), 'barometricPressure').raw.from).toBe('the altimeter setting (1013 hPa)');
  });

  it('SYNTHETIC: a report whose own time is not the time of the observation says so, and one that cannot be read is UNREADABLE with the reason', () => {
    expect(assessOf(observe({}, undefined, [], '2026-12-15T12:05:00+00:00')).timeAgrees).toBe(false);
    expect(assessOf(observe({}, undefined, [], '2026-12-16T12:00:00+00:00')).timeAgrees).toBe(false);
    expect(assessOf(observe({}, undefined, [], '2026-12-15T13:00:00+00:00')).timeAgrees).toBe(false);
    expect(assessOf(observe({}, undefined, [], '2026-12-15T12:00:00+00:00')).timeAgrees).toBe(true);
    const mismatch = assessOf(observe(q('temperature', 25), undefined, [], '2026-12-15T12:05:00+00:00'));
    expect(mismatch).toMatchObject({ rawState: 'DECODED', timeAgrees: false });
    expect(mismatch.report).not.toBeNull();
    expect(byKey(mismatch, 'temperature')).toMatchObject({ status: 'FIELD_ONLY', raw: null, shown: { value: 25, source: 'FIELD' } });
    expect(byKey(mismatch, 'windSpeed')).toMatchObject({ status: 'NOT_REPORTED', raw: null, shown: null });
    expect(mismatch.clouds).toMatchObject({ status: 'NOT_REPORTED', raw: null, shown: null });
    const garbled = assessOf(observe(q('temperature', 25), 'not a report'));
    expect(garbled).toMatchObject({ rawState: 'UNREADABLE', timeAgrees: null });
    expect(garbled.rawReason).toMatch(/no station and time group/);
    expect(byKey(garbled, 'temperature').status).toBe('FIELD_ONLY');
  });

  it('SYNTHETIC: a gust of 0 from the service is a gust of 0 (a number the service gave), and is shown', () => {
    const a = assessOf(observe(q('windGust', 0), 'TJXX 151200Z 10010KT 10SM CLR 25/20 A3000'));
    expect(byKey(a, 'windGust')).toMatchObject({ status: 'FIELD_ONLY', shown: { value: 0, source: 'FIELD' } });
  });
});

describe('one read of a station', () => {
  it('reads the real latest report: OK, with the observation, its assessment and its age, and asks one question', async () => {
    const fetchImpl = plan([latest('TJSJ')]);
    const r = await loadObservation('TJSJ', { fetchImpl, now: NOW });
    expect(r).toMatchObject({ contract: WEATHER_CONTRACT, state: 'OK', stationId: 'TJSJ', url: observationUrl('TJSJ'), retrievedAt: '2026-12-15T18:07:22.000Z' });
    expect(r.observation.stationId).toBe('TJSJ');
    expect(r.assessment.ageMs).toBe(NOW.getTime() - Date.parse('2026-12-15T16:56:00Z'));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(DEFAULT_STATION).toBe('TJSJ');
  });

  it('says NO_REPORT for a station the service holds no observation for, with its own words: not UNAVAILABLE, and no value', async () => {
    expect(nws.noObservation.status).toBe(404);
    const r = await loadObservation('APRS_KP4LA', { fetchImpl: plan([notFound]), now: NOW });
    expect(r).toMatchObject({ state: 'NO_REPORT', reason: 'Not Found', observation: null, assessment: null });
  });

  it('SYNTHETIC: an unrecognized 404 is UNAVAILABLE and does not show a reading', async () => {
    const type = `${NWS_BASE}/problems/NotFound`;
    for (const json of [
      async () => { throw new SyntaxError('x'); },
      async () => null,
      async () => ({ status: 404 }),
      async () => ({ status: 400, type }),
    ]) {
      const r = await loadObservation('X9', { fetchImpl: plan([() => ({ ok: false, status: 404, json })]), now: NOW });
      expect(r).toMatchObject({ state: 'UNAVAILABLE', observation: null, assessment: null });
    }
  });

  describe('is UNAVAILABLE, with no value at all, whenever the service does not give a usable answer', () => {
    const expectNothing = (r, reason) => {
      expect(r.state).toBe('UNAVAILABLE');
      expect(r.reason).toMatch(reason);
      expect(r.observation).toBeNull();
      expect(r.assessment).toBeNull();
    };
    it('when the network fails', async () => expectNothing(await loadObservation('TJSJ', { fetchImpl: plan([new TypeError('Failed to fetch')]), now: NOW }), /could not be reached \(Failed to fetch\)/));
    it('when the service answers with an error', async () => expectNothing(await loadObservation('TJSJ', { fetchImpl: plan([() => fail(500, 'Internal Server Error')]), now: NOW }), /HTTP 500 Internal Server Error/));
    it('when the answer is not JSON', async () => expectNothing(await loadObservation('TJSJ', { fetchImpl: plan([() => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } })]), now: NOW }), /not JSON/));
    it('when the answer has no observation or no time', async () => {
      expectNothing(await loadObservation('TJSJ', { fetchImpl: plan([{ type: 'Feature' }]), now: NOW }), /no observation/);
      expectNothing(await loadObservation('TJSJ', { fetchImpl: plan([{ properties: { timestamp: 'x' } }]), now: NOW }), /no time/);
    });
    it('and keeps what was asked, so the page can say what failed', async () => {
      const r = await loadObservation('TJSJ', { fetchImpl: plan([() => fail(502)]), now: NOW });
      expect(r).toMatchObject({ stationId: 'TJSJ', url: observationUrl('TJSJ'), retrievedAt: '2026-12-15T18:07:22.000Z' });
    });
  });

  it('refuses something that is not a station identifier without asking the service anything', async () => {
    const fetchImpl = plan([latest('TJSJ')]);
    for (const bad of ['', '  ', 'a b', '../etc', 'TJSJ/observations', null, undefined, 42, 'x'.repeat(33)]) {
      const r = await loadObservation(bad, { fetchImpl, now: NOW });
      expect(r).toMatchObject({ state: 'REFUSED', field: 'station' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('takes an identifier of up to 32 characters, with its surrounding spaces taken off', async () => {
    const fetchImpl = plan([latest('TJSJ')]);
    const long = 'A'.repeat(32);
    expect((await loadObservation(long, { fetchImpl, now: NOW })).state).toBe('OK');
    expect(fetchImpl.calls[0].url).toBe(observationUrl(long));
    const spaced = await loadObservation('  TJSJ  ', { fetchImpl, now: NOW });
    expect(spaced).toMatchObject({ state: 'OK', stationId: 'TJSJ' });
    expect(fetchImpl.calls[1].url).toBe(observationUrl('TJSJ'));
    expect((await loadObservation('a-b_9', { fetchImpl, now: NOW })).state).toBe('OK');
  });

  it('SYNTHETIC: preserves detail for a recognized Not Found problem', async () => {
    const problem = (detail) => () => ({ ok: false, status: 404, json: async () => ({ type: `${NWS_BASE}/problems/NotFound`, title: 'Not Found', status: 404, detail }) });
    expect((await loadObservation('X9', { fetchImpl: plan([problem('No such station')]), now: NOW })).reason).toBe('No such station');
    expect((await loadObservation('X9', { fetchImpl: plan([problem(undefined)]), now: NOW })).reason).toBe('Not Found');
  });

  it('lets a cancelled read end by itself, not as a failure of the service', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('Aborted', 'AbortError');
    await expect(loadObservation('TJSJ', { fetchImpl: plan([abort]), now: NOW, signal: controller.signal })).rejects.toBe(abort);
  });
});

describe('what the page may say', () => {
  it('carries the four things a reader must not be left to guess: kinds of station, empty is not zero, layers not a percentage, observations not forecasts', () => {
    expect(WEATHER_NOTES).toHaveLength(4);
    expect(WEATHER_NOTES.join(' ')).toMatch(/different kinds/);
    expect(WEATHER_NOTES.join(' ')).toMatch(/never zero/);
    expect(WEATHER_NOTES.join(' ')).toMatch(/not a percentage/);
    expect(WEATHER_NOTES.join(' ')).toMatch(/not forecasts/);
  });
});

describe('the names of the quantities', () => {
  it('has a label for each quantity the reader reads, the same one its assessment carries, and none for anything else', () => {
    expect(Object.keys(QUANTITY_LABELS)).toEqual(QUANTITY_KEYS);
    expect(QUANTITY_LABELS).toEqual({
      temperature: 'Temperature', dewpoint: 'Dew point', windDirection: 'Wind direction', windSpeed: 'Wind speed', windGust: 'Wind gust',
      barometricPressure: 'Barometric pressure (the service\'s field)', seaLevelPressure: 'Sea-level pressure',
    });
    const observation = parseObservation({ properties: { timestamp: '2026-12-15T12:00:00+00:00', rawMessage: null, cloudLayers: [] } });
    for (const q of assess(observation, 0).quantities) expect(q.label, q.key).toBe(QUANTITY_LABELS[q.key]);
    expect(Object.isFrozen(QUANTITY_LABELS)).toBe(true);
  });
});
