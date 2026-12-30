// Phase 7, P7-F (FDX-046, in part): the stream and lake gauges the U.S. Geological Survey lists for Puerto Rico, from its Water Data API (OGC API, `/ogcapi/v0`).
//
// The service is keyless and answers cross-origin reads (`access-control-allow-origin: *`), so it is read from the browser, with a fixed box, the two parameter codes and
// (for the names) the identifiers of gauges the first read gave; nothing about the person is sent. What it answers is not taken at face value, because the probes that preceded
// this found these things (2026-12-28 and 2026-12-30):
//   - a repeated `parameter_code=a&parameter_code=b` silently keeps only the last one; the two codes must be ONE comma-separated value;
//   - the collection of locations is filtered by `id=`, and `monitoring_location_id=` is an HTTP 400 there;
//   - a value can be null (with a qualifier saying why: EQUIP, RATINGDEV, DISCONTINUED), and null is NO VALUE, never zero; the daily series has nulls too;
//   - nearly every current value is Provisional and every Approved value seen was years old, so the approval is shown on every value and never assumed;
//   - the daily series carries its own series identifiers (none matches a latest reading's), so a daily mean is joined by gauge and parameter, and one gauge and parameter
//     (a canal diversion) has TWO latest series, one of them silent since 2010;
//   - a gauge and parameter can have a daily mean and no latest reading at all;
//   - the newest daily mean of a day appears during the day after it; the date of the newest row is shown, never assumed.
export const GAUGES_CONTRACT = 'environment-gauges-v1';
export const OGC_BASE = 'https://api.waterdata.usgs.gov/ogcapi/v0/collections';
export const PR_BBOX = '-67.95,17.70,-65.20,18.70';
export const LATEST_LIMIT = 1000;
export const DAILY_LIMIT = 2000;
export const NAMES_CHUNK = 200;
export const DAILY_DAYS = 3;
export const REPORTING_HOURS = 48;
export const AHEAD_TOLERANCE_MS = 15 * 60_000;

export const NO_UNIT_GIVEN = '(none given)';
export const PARAMETERS = Object.freeze([
  Object.freeze({ code: '00060', key: 'streamflow', label: 'Streamflow', unit: 'ft^3/s', shortUnit: 'ft³/s' }),
  Object.freeze({ code: '00065', key: 'gageHeight', label: 'Gage height', unit: 'ft', shortUnit: 'ft' }),
]);

export const GAUGE_NOTES = Object.freeze([
  'Gage height is the height of the water above a reference point chosen for each gauge (its datum), so it is not comparable between gauges: a lake gauge reads hundreds of feet. Streamflow is a rate, in cubic feet per second.',
  'Provisional values have not been reviewed and are subject to revision. Approved is the Survey\'s own label for reviewed data; it is shown as given and is not a measure of accuracy.',
  'The latest reading and the daily mean are different statistics and are shown apart. The daily mean shown is the newest the service has published, and its date is given.',
  'A value the service leaves empty is no value, never zero; the qualifier it gives (for example EQUIP) is shown as the service writes it, and is not interpreted here.',
  'These are observations, not forecasts, and nothing here is an assessment of flooding, of water supply or of any instrument. "Reporting" and "silent" are a screening rule of this page (a value in the last 48 hours), not a finding about a gauge.',
]);

const PARAM_BY_CODE = new Map(PARAMETERS.map((p) => [p.code, p]));
const PARAM_ORDER = new Map(PARAMETERS.map((p, i) => [p.code, i]));
const CODES = PARAMETERS.map((p) => p.code).join(',');
const SITE = /^USGS-\d{8,15}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER = /^-?\d+(\.\d+)?$/;
const SENTINELS = new Set(['-999999', '-999999.0']);
const DAILY_MEAN = '00003';
const HOUR_MS = 3_600_000;
const fetchPlain = (...args) => fetch(...args);

// ---- addresses ---------------------------------------------------------------------------------------------------------------------------------------------

export const latestUrl = () => `${OGC_BASE}/latest-continuous/items?bbox=${PR_BBOX}&parameter_code=${CODES}&f=json&limit=${LATEST_LIMIT}`;
export const dailyUrl = (now) => {
  const from = new Date(now.getTime() - DAILY_DAYS * 24 * HOUR_MS).toISOString().slice(0, 10);
  return `${OGC_BASE}/daily/items?bbox=${PR_BBOX}&parameter_code=${CODES}&statistic_id=${DAILY_MEAN}&time=${from}/..&f=json&limit=${DAILY_LIMIT}`;
};
// The identifiers go into the address only after each has been checked to be a USGS monitoring location (they come from an answer, never from the person).
export function namesUrl(ids) {
  const list = [...new Set(ids)];
  for (const id of list) if (typeof id !== 'string' || !SITE.test(id)) throw new RangeError('An identifier is not a USGS monitoring location.');
  list.sort();
  return `${OGC_BASE}/monitoring-locations/items?id=${list.join(',')}&properties=id,monitoring_location_name,site_type_code,site_type&f=json&limit=1000`;
}

// ---- decoders ----------------------------------------------------------------------------------------------------------------------------------------------

const featuresOf = (json, what) => {
  if (!json || typeof json !== 'object' || !Array.isArray(json.features)) throw new RangeError(`The answer has no list of ${what}.`);
  return json.features;
};
const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const pointOf = (geometry) => {
  const c = geometry?.type === 'Point' && Array.isArray(geometry.coordinates) ? geometry.coordinates : null;
  return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { longitude: c[0], latitude: c[1] } : { longitude: null, latitude: null };
};
const approvalOf = (given) => (given === 'Provisional' ? 'PROVISIONAL' : given === 'Approved' ? 'APPROVED' : 'UNKNOWN');
// A qualifier is null or a list of strings; anything else could be hiding why a value is not to be trusted, so the row is not read at all.
const qualifiersOf = (q) => (q === null || q === undefined ? [] : Array.isArray(q) && q.every((x) => typeof x === 'string') ? [...q] : null);
// a date is real when it survives a round trip through a Date (2026-02-30 becomes 2026-03-02, and 0050-01-01 becomes 1950-01-01, so neither does)
const realDate = (s) => {
  if (typeof s !== 'string' || !DATE_ONLY.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === s;
};

// A value as the service wrote it (its digits are its precision) and the number beside it. Null is NO VALUE; anything that is not a plain decimal (or a sentinel) is UNREADABLE;
// a value in a unit the reader does not know is withheld.
function valueOf(given, unitGiven, param) {
  if (given === null || given === undefined) return { raw: null, value: null, valueState: 'NO_VALUE', unitUnexpected: null };
  let raw = null;
  let value = null;
  if (typeof given === 'number' && Number.isFinite(given) && !SENTINELS.has(String(given))) { raw = String(given); value = given; }
  else if (typeof given === 'string') {
    if (NUMBER.test(given) && !SENTINELS.has(given)) { raw = given; value = Number(given); } else raw = given;
  }
  if (value === null) return { raw, value: null, valueState: 'UNREADABLE', unitUnexpected: null };
  if (unitGiven !== param.unit) return { raw, value: null, valueState: 'UNIT_UNEXPECTED', unitUnexpected: typeof unitGiven === 'string' && unitGiven ? unitGiven : NO_UNIT_GIVEN };
  return { raw, value, valueState: 'VALUE', unitUnexpected: null };
}

// The latest reading of each series of each gauge. A feature that is not a reading of one of the two parameters, of a USGS location, with a time and a series, is counted and
// not kept; a series that repeats is counted and not repeated. `truncated` is true when the list is as long as the limit asked for, because the service then may have more.
export function parseLatest(json) {
  const features = featuresOf(json, 'readings');
  const rows = [];
  const seen = new Set();
  const units = new Set();
  let rejected = 0;
  let duplicates = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const param = p && typeof p === 'object' ? PARAM_BY_CODE.get(p.parameter_code) : undefined;
    const qualifiers = p ? qualifiersOf(p.qualifier) : null;
    const ok = param && typeof p.monitoring_location_id === 'string' && SITE.test(p.monitoring_location_id) && typeof p.time === 'string' && INSTANT.test(p.time)
      && Number.isFinite(Date.parse(p.time)) && typeof p.time_series_id === 'string' && p.time_series_id !== '' && qualifiers !== null;
    if (!ok) { rejected += 1; continue; }
    if (seen.has(p.time_series_id)) { duplicates += 1; continue; }
    seen.add(p.time_series_id);
    const v = valueOf(p.value, p.unit_of_measure, param);
    if (v.unitUnexpected) units.add(v.unitUnexpected);
    rows.push(Object.freeze({
      id: p.monitoring_location_id, code: param.code, key: param.key, seriesId: p.time_series_id, ...v, unit: param.unit,
      time: p.time, timeMs: Date.parse(p.time), approval: approvalOf(p.approval_status), approvalGiven: typeof p.approval_status === 'string' ? p.approval_status : null,
      qualifiers: Object.freeze(qualifiers), ...pointOf(feature.geometry),
    }));
  }
  return { rows, rejected, duplicates, unexpectedUnits: [...units].sort(), truncated: features.length >= LATEST_LIMIT };
}

// The daily means (statistic 00003). A date is a calendar date as the service gives it, with no time zone applied; a gauge, parameter and date that repeats is counted and the
// first kept.
export function parseDaily(json) {
  const features = featuresOf(json, 'daily means');
  const rows = [];
  const seen = new Set();
  const units = new Set();
  let rejected = 0;
  let duplicates = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const param = p && typeof p === 'object' ? PARAM_BY_CODE.get(p.parameter_code) : undefined;
    const qualifiers = p ? qualifiersOf(p.qualifier) : null;
    const ok = param && typeof p.monitoring_location_id === 'string' && SITE.test(p.monitoring_location_id) && realDate(p.time) && p.statistic_id === DAILY_MEAN && qualifiers !== null;
    if (!ok) { rejected += 1; continue; }
    const key = `${p.monitoring_location_id}|${param.code}|${p.time}`;
    if (seen.has(key)) { duplicates += 1; continue; }
    seen.add(key);
    const v = valueOf(p.value, p.unit_of_measure, param);
    if (v.unitUnexpected) units.add(v.unitUnexpected);
    rows.push(Object.freeze({
      id: p.monitoring_location_id, code: param.code, key: param.key, date: p.time, ...v, unit: param.unit,
      approval: approvalOf(p.approval_status), approvalGiven: typeof p.approval_status === 'string' ? p.approval_status : null, qualifiers: Object.freeze(qualifiers),
    }));
  }
  return { rows, rejected, duplicates, unexpectedUnits: [...units].sort(), truncated: features.length >= DAILY_LIMIT };
}

// The name and the site type of each location, as the service labels them (the label is shown; this module has no glossary of its own).
export function parseNames(json) {
  const features = featuresOf(json, 'locations');
  const names = {};
  let rejected = 0;
  let duplicates = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const id = p && typeof p === 'object' ? p.id : undefined;
    if (typeof id !== 'string' || !SITE.test(id)) { rejected += 1; continue; }
    if (Object.prototype.hasOwnProperty.call(names, id)) { duplicates += 1; continue; }
    names[id] = Object.freeze({ name: text(p.monitoring_location_name), siteTypeCode: text(p.site_type_code), siteType: text(p.site_type), ...pointOf(feature.geometry) });
  }
  return { names: Object.freeze(names), rejected, duplicates };
}

// ---- the rows ----------------------------------------------------------------------------------------------------------------------------------------------

const reading = (s, nowMs) => {
  const ageMs = nowMs - s.timeMs;
  return Object.freeze({
    raw: s.raw, value: s.value, valueState: s.valueState, unitUnexpected: s.unitUnexpected, time: s.time, timeMs: s.timeMs, approval: s.approval, approvalGiven: s.approvalGiven,
    qualifiers: s.qualifiers, seriesId: s.seriesId, ageMs, ahead: ageMs < -AHEAD_TOLERANCE_MS,
  });
};
const before = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const newestFirst = (a, b) => b.timeMs - a.timeMs || before(a.seriesId, b.seriesId);
const EMPTY_INFO = Object.freeze({ name: null, siteType: null, siteTypeCode: null, latitude: null, longitude: null });
// the position of a row: the latest reading's own point, else the location's, else none
const positionOf = (...sources) => sources.find((p) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) ?? EMPTY_INFO;

// One row for each gauge and parameter that either read has: the newest series is the reading (any other is listed beside it), the newest daily row is the daily mean, and the
// state comes from the reading's own time. REPORTING: a value no more than REPORTING_HOURS old. NO_VALUE: that recent, but with no value. SILENT: older (the last time is shown,
// with or without a value). NO_INSTANTANEOUS: the daily means have it and the latest read does not.
export function assemble({ latest, daily, names }, nowMs) {
  const groups = new Map();
  const group = (id, code) => {
    const key = `${id}|${code}`;
    if (!groups.has(key)) groups.set(key, { id, code, series: [], daily: [] });
    return groups.get(key);
  };
  for (const s of latest.rows) group(s.id, s.code).series.push(s);
  for (const d of daily ? daily.rows : []) group(d.id, d.code).daily.push(d);
  const rows = [];
  for (const g of groups.values()) {
    const param = PARAM_BY_CODE.get(g.code);
    const series = [...g.series].sort(newestFirst);
    const instantaneous = series.length ? reading(series[0], nowMs) : null;
    const newestDaily = [...g.daily].sort((a, b) => before(b.date, a.date))[0] || null;
    let state = 'NO_INSTANTANEOUS';
    if (instantaneous) {
      if (instantaneous.ageMs > REPORTING_HOURS * HOUR_MS) state = 'SILENT';
      else state = instantaneous.valueState === 'VALUE' ? 'REPORTING' : 'NO_VALUE';
    }
    const info = (names ? names.names[g.id] : undefined) || EMPTY_INFO;
    const point = positionOf(series[0], info);
    rows.push(Object.freeze({
      id: g.id, code: g.code, key: param.key, label: param.label, unit: param.unit, shortUnit: param.shortUnit,
      name: info.name, siteType: info.siteType, siteTypeCode: info.siteTypeCode, latitude: point.latitude, longitude: point.longitude,
      instantaneous, seriesCount: series.length, otherSeries: Object.freeze(series.slice(1).map((s) => reading(s, nowMs))),
      daily: newestDaily && Object.freeze({
        date: newestDaily.date, raw: newestDaily.raw, value: newestDaily.value, valueState: newestDaily.valueState, unitUnexpected: newestDaily.unitUnexpected,
        approval: newestDaily.approval, approvalGiven: newestDaily.approvalGiven, qualifiers: newestDaily.qualifiers,
      }),
      state,
    }));
  }
  const sortName = (r) => (r.name || r.id).toLowerCase();
  rows.sort((a, b) => before(sortName(a), sortName(b)) || before(a.id, b.id) || PARAM_ORDER.get(a.code) - PARAM_ORDER.get(b.code));
  const ids = new Set(rows.map((r) => r.id));
  const count = (state) => rows.filter((r) => r.state === state).length;
  const counts = Object.freeze({
    rows: rows.length, gauges: ids.size, rowsReporting: count('REPORTING'), rowsSilent: count('SILENT'), rowsNoValue: count('NO_VALUE'), rowsNoInstantaneous: count('NO_INSTANTANEOUS'),
    gaugesReporting: new Set(rows.filter((r) => r.state === 'REPORTING').map((r) => r.id)).size,
  });
  return { rows: Object.freeze(rows), counts };
}

// ---- reading -----------------------------------------------------------------------------------------------------------------------------------------------

const waitText = (value) => (/^\d+$/.test(value) ? `it asked for ${value} seconds before another` : `it gave “${value}” as the time to wait`);

// One GET, which reads no cookie and sends no header. Returns the state of the read and, when it is OK, what the decoder made of it. A cancelled read is rethrown as it is.
async function readOne(fetchImpl, url, signal, parse) {
  let response;
  try {
    response = await fetchImpl(url, { signal, credentials: 'omit' });
  } catch (error) {
    if (signal?.aborted) throw error;
    return { state: 'UNAVAILABLE', reason: `The service could not be reached (${error?.message ?? 'network error'}).` };
  }
  if (response.status === 429) {
    // the header is the service's own text, so it is kept short before it is shown; it is a number of seconds or an HTTP date
    const given = response.headers?.get?.('retry-after');
    const retryAfter = typeof given === 'string' && given.trim() ? given.trim().slice(0, 64) : null;
    return { state: 'RATE_LIMITED', retryAfter, reason: `The service answered HTTP 429 (too many requests)${retryAfter ? `; ${waitText(retryAfter)}` : ''}.` };
  }
  if (!response.ok) return { state: 'UNAVAILABLE', reason: `The service answered HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.` };
  let body;
  try {
    body = await response.json();
  } catch {
    if (signal?.aborted) throw signal.reason;
    return { state: 'UNAVAILABLE', reason: 'The answer was not understood (it was not JSON).' };
  }
  if (signal?.aborted) throw signal.reason;
  try {
    return { state: 'OK', parsed: parse(body) };
  } catch (error) {
    if (error instanceof RangeError) return { state: 'SHAPE', reason: error.message };
    throw error;
  }
}

const SKIPPED = Object.freeze({ state: 'SKIPPED', failed: 0, missing: 0, rejected: 0, duplicates: 0 });
const summary = (read) => {
  if (read.state !== 'OK') return Object.freeze({ state: read.state, reason: read.reason, retryAfter: read.retryAfter ?? null, truncated: false, rejected: 0, duplicates: 0, unexpectedUnits: Object.freeze([]) });
  const { rejected, duplicates, unexpectedUnits, truncated } = read.parsed;
  return Object.freeze({ state: 'OK', truncated, rejected, duplicates, unexpectedUnits: Object.freeze([...unexpectedUnits]) });
};

// The names of the gauges the other reads found, in chunks so that no address grows with the island, one after another.
async function readNames(fetchImpl, ids, signal) {
  const urls = [];
  const names = {};
  let failed = 0;
  let firstReason;
  let rejected = 0;
  let duplicates = 0;
  for (let i = 0; i < ids.length; i += NAMES_CHUNK) {
    const url = namesUrl(ids.slice(i, i + NAMES_CHUNK));
    urls.push(url);
    const read = await readOne(fetchImpl, url, signal, parseNames);
    if (read.state === 'OK') { Object.assign(names, read.parsed.names); rejected += read.parsed.rejected; duplicates += read.parsed.duplicates; } else { failed += 1; if (firstReason === undefined) firstReason = read.reason; }
  }
  const missing = ids.filter((id) => !Object.prototype.hasOwnProperty.call(names, id)).length;
  let state = 'OK';
  if (failed === urls.length) state = 'UNAVAILABLE';
  else if (failed > 0) state = 'PARTIAL';
  return { urls, names: { names, rejected, duplicates }, read: Object.freeze({ state, reason: firstReason, failed, missing, rejected, duplicates }) };
}

// One read of the gauges, when it is asked for (never polled): the latest readings and the daily means at once, then the names of the gauges they found.
// UNAVAILABLE: the latest read gave no usable answer, so no row is shown (a failed read is not a gauge with no reading). OK otherwise: a failed daily or names read is said so
// in `reads` and leaves the other columns as they are. `now` is when it is made.
export async function loadGauges({ fetchImpl = fetchPlain, now = new Date(), signal } = {}) {
  const urls = { latest: latestUrl(), daily: dailyUrl(now), names: [] };
  const [latestRead, dailyRead] = await Promise.all([readOne(fetchImpl, urls.latest, signal, parseLatest), readOne(fetchImpl, urls.daily, signal, parseDaily)]);
  const base = { contract: GAUGES_CONTRACT, retrievedAt: now.toISOString() };
  if (latestRead.state !== 'OK') {
    return Object.freeze({
      ...base, state: 'UNAVAILABLE', reason: latestRead.reason, urls: Object.freeze({ ...urls, names: Object.freeze([]) }), rows: null, counts: null,
      reads: Object.freeze({ latest: summary(latestRead), daily: summary(dailyRead), names: SKIPPED }),
    });
  }
  const latest = latestRead.parsed;
  const daily = dailyRead.state === 'OK' ? dailyRead.parsed : null;
  const ids = [...new Set([...latest.rows.map((r) => r.id), ...(daily ? daily.rows : []).map((r) => r.id)])].sort();
  let namesRead = SKIPPED;
  let names = null;
  if (ids.length) {
    const got = await readNames(fetchImpl, ids, signal);
    urls.names = got.urls;
    namesRead = got.read;
    names = got.names;
  }
  const { rows, counts } = assemble({ latest, daily, names }, now.getTime());
  return Object.freeze({
    ...base, state: 'OK', urls: Object.freeze({ ...urls, names: Object.freeze([...urls.names]) }), rows, counts,
    reads: Object.freeze({ latest: summary(latestRead), daily: summary(dailyRead), names: namesRead }),
  });
}
