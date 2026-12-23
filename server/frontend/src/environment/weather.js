import { FT_TO_M, INHG_TO_PA, KT_TO_KMH, decodeMetar } from './metar';

// Phase 7, P7-B (TWIN-034, 035, 036, 037, 038): the latest report of a weather station, from the National Weather Service's station-observation API.
//
// The service is keyless and answers cross-origin reads, so it is read from the browser, with only a station identifier (and the fixed state code for the list of
// stations); nothing about the person is sent. What it answers is not taken at face value, because the probes that preceded this found four things:
//   - the station list's `next` link is ALWAYS present (the page after the last one is empty and names another cursor), so "follow next until it is gone" never
//     ends; a page is the last when it is shorter than the page size asked for;
//   - the list of recent observations answers a different, emptier version of an observation than the single-observation address does, so only the latter is read;
//   - the parsed fields lose what the raw METAR says (a gust, a cloud layer, every value of a report), so each value is checked against the raw report, which is shown;
//   - an empty field is not a quiet sky: a quantity the service did not give is NOT REPORTED, never 0, and a station that has published nothing is NO REPORT, never UNAVAILABLE or zero.
export const WEATHER_CONTRACT = 'environment-weather-v1';
export const NWS_BASE = 'https://api.weather.gov';
export const STATION_PAGE_LIMIT = 500;
export const MAX_STATION_PAGES = 4;
export const DEFAULT_STATION = 'TJSJ';

export const WEATHER_NOTES = Object.freeze([
  'Stations are of different kinds (airports, buoys, tide gauges, fire-weather and amateur radio stations). A reading is only as good as its station and instruments, and the provider is shown.',
  'A value the service leaves empty is not reported, never zero. Where the station\'s raw report states it, it is decoded from the report and labelled as decoded; where the two differ, both are shown.',
  'Cloud cover is a list of layers (an amount and a base), not a percentage of the sky; a percentage would be a convention and is not given.',
  'These are observations, not forecasts, and nothing here is a model output or an assessment of anything.',
]);

// How far a service field may be from the raw report's value and still agree. Each is set above the largest difference measured over the frozen corpus of 164 real
// reports (wind 0.196 km/h, the service's own rounding of knots through metres per second; altimeter 5.15 Pa, its rounding to 10 Pa; sea-level pressure, temperature and
// dew point exactly) and far below a real disagreement (one knot is 1.852 km/h; one hundredth of an inch of mercury is 33.9 Pa; a degree is a degree).
export const TOLERANCE = Object.freeze({ temperatureTenths: 0.06, temperatureWhole: 0.5, direction: 0.5, windKmh: 0.25, altimeterPa: 10, seaLevelPa: 6, cloudBaseM: 5 });

// The units the reader understands for each quantity; a field in another unit is withheld, not converted by guess.
const QUANTITIES = Object.freeze([
  { key: 'temperature', label: 'Temperature', unit: 'wmoUnit:degC', shortUnit: '°C' },
  { key: 'dewpoint', label: 'Dew point', unit: 'wmoUnit:degC', shortUnit: '°C' },
  { key: 'windDirection', label: 'Wind direction', unit: 'wmoUnit:degree_(angle)', shortUnit: '°' },
  { key: 'windSpeed', label: 'Wind speed', unit: 'wmoUnit:km_h-1', shortUnit: 'km/h' },
  { key: 'windGust', label: 'Wind gust', unit: 'wmoUnit:km_h-1', shortUnit: 'km/h' },
  { key: 'barometricPressure', label: 'Barometric pressure (the service\'s field)', unit: 'wmoUnit:Pa', shortUnit: 'Pa' },
  { key: 'seaLevelPressure', label: 'Sea-level pressure', unit: 'wmoUnit:Pa', shortUnit: 'Pa' },
]);
export const QUANTITY_KEYS = Object.freeze(QUANTITIES.map((q) => q.key));
export const QUANTITY_LABELS = Object.freeze(Object.fromEntries(QUANTITIES.map((q) => [q.key, q.label])));

const fetchPlain = (...args) => fetch(...args);
const ID = /^[A-Za-z0-9_-]{1,32}$/;
const isoOf = (ms) => new Date(ms).toISOString();

export const stationsUrl = () => `${NWS_BASE}/stations?state=PR&limit=${STATION_PAGE_LIMIT}`;
export const observationUrl = (stationId) => `${NWS_BASE}/stations/${encodeURIComponent(stationId)}/observations/latest`;

// One GET. Returns { status, body } for an answer of 200 or 404 (404 is interpreted as Not Found only with a recognized NWS problem document); anything else, and a body
// that is not JSON, is an Error with a plain reason. A cancelled read is rethrown as it is.
async function readJson(fetchImpl, url, signal) {
  let response;
  try {
    response = await fetchImpl(url, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`The service could not be reached (${error?.message ?? 'network error'}).`);
  }
  if (response.status === 404) {
    let body = null;
    try { body = await response.json(); } catch { body = null; }
    return { status: 404, body };
  }
  if (!response.ok) throw new Error(`The service answered HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`);
  try {
    return { status: response.status, body: await response.json() };
  } catch {
    throw new Error('The answer was not understood (it was not JSON).');
  }
}

// ---- stations ----------------------------------------------------------------------------------------------------------------------------------------------

// The list of stations as plain objects. A feature with no identifier is not a station here and is counted; one that repeats an identifier is counted and not repeated.
export function parseStations(geojson) {
  const features = Array.isArray(geojson?.features) ? geojson.features : null;
  if (!features) throw new RangeError('The answer has no list of stations.');
  const stations = [];
  const seen = new Set();
  let rejected = 0;
  let duplicates = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const id = typeof p?.stationIdentifier === 'string' ? p.stationIdentifier.trim() : '';
    if (!ID.test(id)) { rejected += 1; continue; }
    if (seen.has(id)) { duplicates += 1; continue; }
    seen.add(id);
    const c = feature?.geometry?.coordinates;
    stations.push(Object.freeze({
      id, name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : null,
      provider: typeof p.provider === 'string' && p.provider.trim() ? p.provider.trim() : null,
      subProvider: typeof p.subProvider === 'string' && p.subProvider.trim() ? p.subProvider.trim() : null,
      latitude: Array.isArray(c) && Number.isFinite(c[1]) ? c[1] : null, longitude: Array.isArray(c) && Number.isFinite(c[0]) ? c[0] : null,
      elevationM: Number.isFinite(p.elevation?.value) ? p.elevation.value : null, timeZone: typeof p.timeZone === 'string' ? p.timeZone : null,
    }));
  }
  return { stations, rejected, duplicates };
}

// Every station of Puerto Rico. A page of a full page's size may be followed by another; a shorter one is the last. The service's own `next` link is followed only when
// it is an address of the service itself. UNAVAILABLE gives no list; TRUNCATED says the pages ran out before the list did.
export async function loadStations({ fetchImpl = fetchPlain, signal } = {}) {
  const urls = [];
  const stations = [];
  const seen = new Set();
  let rejected = 0;
  let duplicates = 0;
  let url = stationsUrl();
  let state = 'OK';
  try {
    for (let page = 1; ; page += 1) {
      urls.push(url);
      const { status, body } = await readJson(fetchImpl, url, signal);
      if (status !== 200) throw new Error(`The service answered HTTP ${status} for the list of stations.`);
      const got = parseStations(body);
      rejected += got.rejected;
      duplicates += got.duplicates;
      for (const s of got.stations) { if (seen.has(s.id)) duplicates += 1; else { seen.add(s.id); stations.push(s); } }
      const full = body.features.length >= STATION_PAGE_LIMIT;
      if (!full) break;
      const next = body?.pagination?.next;
      if (typeof next !== 'string' || !next.startsWith(`${NWS_BASE}/`)) throw new Error('A full page of stations was not followed by an address of the service.');
      if (page >= MAX_STATION_PAGES) { state = 'TRUNCATED'; break; }
      url = next;
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    return Object.freeze({ contract: WEATHER_CONTRACT, state: 'UNAVAILABLE', reason: error?.message ?? 'The stations could not be read.', stations: null, urls: Object.freeze(urls), rejected: 0, duplicates: 0 });
  }
  stations.sort((a, b) => (a.provider ?? '').localeCompare(b.provider ?? '') || (a.name ?? a.id).localeCompare(b.name ?? b.id) || a.id.localeCompare(b.id));
  return Object.freeze({ contract: WEATHER_CONTRACT, state, stations: Object.freeze(stations), urls: Object.freeze(urls), rejected, duplicates });
}

// ---- one observation ---------------------------------------------------------------------------------------------------------------------------------------

const quantityOf = (properties, spec) => {
  const q = properties?.[spec.key];
  const value = typeof q?.value === 'number' && Number.isFinite(q.value) ? q.value : null;
  const unit = typeof q?.unitCode === 'string' ? q.unitCode : null;
  const unitOk = unit === spec.unit;
  return { value: value !== null && unitOk ? value : null, qc: typeof q?.qualityControl === 'string' ? q.qualityControl : null, unitGiven: unit, unitUnexpected: value !== null && !unitOk };
};

// The service's observation as plain objects. A value in a unit the reader does not know is withheld and said so (`unexpectedUnits`); a value that is not a number is null.
export function parseObservation(geojson) {
  const p = geojson?.properties;
  if (!p || typeof p !== 'object') throw new RangeError('The answer has no observation.');
  const timestamp = Date.parse(p.timestamp);
  if (!Number.isFinite(timestamp)) throw new RangeError('The observation has no time.');
  const fields = {};
  const unexpectedUnits = [];
  for (const spec of QUANTITIES) {
    fields[spec.key] = quantityOf(p, spec);
    if (fields[spec.key].unitUnexpected) unexpectedUnits.push(`${spec.key} (${fields[spec.key].unitGiven})`);
  }
  const layers = Array.isArray(p.cloudLayers) ? p.cloudLayers.map((l) => ({
    amount: typeof l?.amount === 'string' ? l.amount : null,
    baseM: l?.base?.unitCode === 'wmoUnit:m' && Number.isFinite(l.base.value) ? l.base.value : null,
  })) : [];
  return {
    stationId: typeof p.stationId === 'string' ? p.stationId : null, stationName: typeof p.stationName === 'string' ? p.stationName : null,
    timestamp, observedAt: isoOf(timestamp), rawMessage: typeof p.rawMessage === 'string' && p.rawMessage.trim() ? p.rawMessage.trim() : null,
    textDescription: typeof p.textDescription === 'string' && p.textDescription.trim() ? p.textDescription.trim() : null,
    fields, cloudLayers: layers, unexpectedUnits,
  };
}

const within = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
const verdict = (field, raw, agrees) => {
  if (field !== null && raw !== null) return agrees ? 'AGREE' : 'DISAGREE';
  if (field !== null) return 'FIELD_ONLY';
  if (raw !== null) return 'RAW_ONLY';
  return 'NOT_REPORTED';
};
const shownOf = (status, field, raw) => {
  if (status === 'AGREE' || status === 'FIELD_ONLY') return { value: field, source: 'FIELD' };
  if (status === 'RAW_ONLY') return { value: raw, source: 'RAW' };
  return null; // DISAGREE: the service and the report differ, and this does not choose; NOT_REPORTED: there is nothing to show
};

function rawValues(report) {
  const wind = report?.wind ?? null;
  const tenths = report?.temperatureTenthsC ?? null;
  return {
    temperature: tenths !== null ? { value: tenths, from: 'the remarks\' T group (tenths of a degree)', tolerance: TOLERANCE.temperatureTenths } : (report?.temperatureWholeC ?? null) !== null ? { value: report.temperatureWholeC, from: 'the report body (whole degrees)', tolerance: TOLERANCE.temperatureWhole } : null,
    dewpoint: (report?.dewpointTenthsC ?? null) !== null ? { value: report.dewpointTenthsC, from: 'the remarks\' T group (tenths of a degree)', tolerance: TOLERANCE.temperatureTenths } : (report?.dewpointWholeC ?? null) !== null ? { value: report.dewpointWholeC, from: 'the report body (whole degrees)', tolerance: TOLERANCE.temperatureWhole } : null,
    windDirection: wind && !wind.variable && wind.speedKt > 0 ? { value: wind.directionDegrees, from: 'the wind group', tolerance: TOLERANCE.direction } : null,
    windSpeed: wind ? { value: wind.speedKt * KT_TO_KMH, from: `the wind group (${wind.speedKt} kt)`, tolerance: TOLERANCE.windKmh } : null,
    windGust: wind && wind.gustKt !== null ? { value: wind.gustKt * KT_TO_KMH, from: `the wind group (gust ${wind.gustKt} kt)`, tolerance: TOLERANCE.windKmh } : null,
    barometricPressure: (report?.altimeterInHg ?? null) !== null ? { value: report.altimeterInHg * INHG_TO_PA, from: `the altimeter setting (${report.altimeterInHg.toFixed(2)} inHg)`, tolerance: TOLERANCE.altimeterPa }
      : (report?.altimeterHpa ?? null) !== null ? { value: report.altimeterHpa * 100, from: `the altimeter setting (${report.altimeterHpa} hPa)`, tolerance: TOLERANCE.altimeterPa } : null,
    seaLevelPressure: (report?.seaLevelHpa ?? null) !== null ? { value: report.seaLevelHpa * 100, from: 'the remarks\' SLP group', tolerance: TOLERANCE.seaLevelPa } : null,
  };
}

function assessClouds(layers, report) {
  const rawLayers = report ? (report.clouds.length ? report.clouds.map((c) => ({ amount: c.amount, baseM: c.baseFt * FT_TO_M, type: c.type })) : report.skyClear ? [{ amount: report.skyClear, baseM: null, type: null }] : []) : [];
  const field = layers.length ? layers : null;
  const raw = rawLayers.length ? rawLayers : null;
  let agrees = false;
  if (field && raw) {
    agrees = field.length === raw.length && field.every((l, i) => l.amount === raw[i].amount && (l.baseM === null ? raw[i].baseM === null : raw[i].baseM !== null && within(l.baseM, raw[i].baseM, TOLERANCE.cloudBaseM)));
  }
  const status = verdict(field, raw, agrees);
  return { key: 'clouds', label: 'Cloud layers', field, raw, status, shown: shownOf(status, field, raw) };
}

// Each quantity of an observation beside what the raw report says. Statuses: AGREE (both, within the tolerance), DISAGREE (both, outside it: both are shown and neither
// is chosen), FIELD_ONLY (the service's field and no raw report, or none of that group in it), RAW_ONLY (the field is empty and the report says it: shown, said to be decoded),
// NOT_REPORTED (neither). The report's own time group must be the observation's time.
export function assess(observation, nowMs) {
  const decoded = observation.rawMessage === null ? null : decodeMetar(observation.rawMessage);
  const report = decoded?.ok ? decoded.report : null;
  const rawState = observation.rawMessage === null ? 'NO_RAW' : report ? 'DECODED' : 'UNREADABLE';
  const ts = new Date(observation.timestamp);
  const timeAgrees = report ? ts.getUTCDate() === report.day && ts.getUTCHours() === report.hour && ts.getUTCMinutes() === report.minute : null;
  const currentReport = timeAgrees === true ? report : null;
  const raws = rawValues(currentReport);
  const quantities = QUANTITIES.map((spec) => {
    const field = observation.fields[spec.key];
    const f = field.value;
    const r = raws[spec.key];
    const status = verdict(f, r?.value ?? null, f !== null && r ? within(f, r.value, r.tolerance) : false);
    return {
      key: spec.key, label: spec.label, unit: spec.shortUnit,
      field: f === null ? null : { value: f, qc: field.qc }, qc: field.qc,
      raw: r ? { value: r.value, from: r.from } : null, status, shown: shownOf(status, f, r?.value ?? null),
    };
  });
  return Object.freeze({
    rawState, rawReason: decoded && !decoded.ok ? decoded.reason : null, report, timeAgrees,
    quantities: Object.freeze(quantities), clouds: assessClouds(observation.cloudLayers, currentReport),
    ageMs: Number.isFinite(nowMs) ? nowMs - observation.timestamp : null,
  });
}

// One read of a station. REFUSED (not a station identifier; nothing was asked), UNAVAILABLE (the service gave no usable answer; no value is shown), NO_REPORT (the service
// returned a recognized Not Found response for the latest report: not evidence of a zero) or OK. `now` is when it is made; nothing is polled.
export async function loadObservation(stationId, { fetchImpl = fetchPlain, now = new Date(), signal } = {}) {
  const id = typeof stationId === 'string' ? stationId.trim() : '';
  if (!ID.test(id)) return Object.freeze({ contract: WEATHER_CONTRACT, state: 'REFUSED', field: 'station', message: 'Choose a station: its identifier is letters, digits, underscores or hyphens.' });
  const url = observationUrl(id);
  const base = { contract: WEATHER_CONTRACT, stationId: id, url, retrievedAt: now.toISOString() };
  try {
    const { status, body } = await readJson(fetchImpl, url, signal);
    if (status === 404) {
      if (body?.status !== 404 || body?.type !== `${NWS_BASE}/problems/NotFound`) {
        throw new Error('HTTP 404 without a recognized NWS problem response.');
      }
      return Object.freeze({ ...base, state: 'NO_REPORT', reason: typeof body.detail === 'string' ? body.detail : 'Not Found', observation: null, assessment: null });
    }
    const observation = parseObservation(body);
    return Object.freeze({ ...base, state: 'OK', observation: Object.freeze(observation), assessment: assess(observation, now.getTime()) });
  } catch (error) {
    if (signal?.aborted) throw error;
    return Object.freeze({ ...base, state: 'UNAVAILABLE', reason: error?.message ?? 'The report could not be read.', observation: null, assessment: null });
  }
}
