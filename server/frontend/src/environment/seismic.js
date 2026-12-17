// Phase 7, P7-A (TWIN-026, 027, 103, 104, 105, 110): the earthquakes around a place, from the U.S. Geological Survey's FDSN event service.
//
// The service is keyless and answers cross-origin reads, so it is read from the browser, once, with no key, no cookie and nothing stored. What the
// numbers are is part of the answer, never left to the reader to guess:
//   - the radius and the magnitude floor are QUERY PARAMETERS (the service applies them), not a filter applied here afterwards;
//   - every count is shown with its floor, radius and window; a lower floor gives more events (the count at every magnitude is read beside it);
//   - a request that fails is UNAVAILABLE, never zero: "0 earthquakes" is only ever an answer the service gave for a request it understood;
//   - the headline count is the SERVICE'S OWN count (its `count` endpoint), and the list it is read against must agree: if it does not, the state says so.
// A radius of 0 is refused here because the service answers it with a count of 0, which would be a false all-clear.
export const SEISMIC_CONTRACT = 'environment-seismic-v1';
export const USGS_EVENT_BASE = 'https://earthquake.usgs.gov/fdsnws/event/1';
export const MAX_RADIUS_KM = 20001.6;
export const MAX_DAYS = 30;
export const EVENT_LIMIT = 2000;
export const MAGNITUDE_FLOORS = Object.freeze([null, 1.5, 2.5, 3.5, 4.5]);
// Puerto Rico and the nearby seas (the Puerto Rico Trench, the Mona Passage, the Virgin Islands): the producer's own region, as a centre and a radius.
export const DEFAULT_REQUEST = Object.freeze({ latitude: 18.2, longitude: -66.5, radiusKm: 300, days: 7, minMagnitude: 2.5 });
const DAY_MS = 86_400_000;

export const SEISMIC_NOTES = Object.freeze([
  'A count is of the catalogue\'s earthquakes inside the radius and the window at or above the magnitude floor shown. A lower floor gives more events, so the count at every magnitude is read beside it.',
  'The catalogue is not equally complete at every magnitude or place: a low count is not evidence of low activity, and nothing here forecasts or assesses hazard.',
  'An event marked automatic has not been reviewed, and magnitudes are revised.',
  'Nothing here says what caused an event, and a count is not compared with anything else.',
]);

const finiteNumber = (value) => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return Number.NaN;
};
const refuse = (field, message) => ({ ok: false, field, message });

// The places the address writes each number to. The request is held to them too, so the number a headline names is the number that was asked of the service:
// a radius of 0.0001 km is not above 0 once it is written (it is asked as 0, and the service answers 0 with "0 earthquakes"), and a floor of 0.001 is asked as 0.
const WIRE_DIGITS = Object.freeze({ latitude: 6, longitude: 6, radiusKm: 3, minMagnitude: 2 });
const onWire = (value, digits) => Number(value.toFixed(digits)) + 0; // + 0: a place a hair below zero is 0, not -0

// The form's values, checked. A floor of null, '' or undefined means every magnitude the catalogue holds.
export function parseSeismicRequest(input = {}) {
  const latitude = finiteNumber(input.latitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return refuse('latitude', 'The latitude must be a number from -90 to 90 degrees.');
  const longitude = finiteNumber(input.longitude);
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return refuse('longitude', 'The longitude must be a number from -180 to 180 degrees.');
  const radiusKm = finiteNumber(input.radiusKm);
  if (!Number.isFinite(radiusKm) || radiusKm <= 0 || radiusKm > MAX_RADIUS_KM) {
    return refuse('radiusKm', `The radius must be more than 0 and at most ${MAX_RADIUS_KM} km (the service answers a radius of 0 with "0 earthquakes", which would be a false all-clear).`);
  }
  if (onWire(radiusKm, WIRE_DIGITS.radiusKm) <= 0) {
    return refuse('radiusKm', `The radius must be at least 0.001 km: the service is asked in thousandths of a kilometre, and a smaller radius is asked as 0, which it answers with "0 earthquakes", a false all-clear.`);
  }
  const days = finiteNumber(input.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return refuse('days', `The window must be a whole number of days from 1 to ${MAX_DAYS}.`);
  let minMagnitude = null;
  if (input.minMagnitude !== null && input.minMagnitude !== undefined && input.minMagnitude !== '') {
    minMagnitude = finiteNumber(input.minMagnitude);
    if (!Number.isFinite(minMagnitude) || minMagnitude < -1 || minMagnitude > 10) return refuse('minMagnitude', 'The magnitude floor must be a number from -1 to 10, or empty for every magnitude.');
  }
  return {
    ok: true,
    request: Object.freeze({
      latitude: onWire(latitude, WIRE_DIGITS.latitude),
      longitude: onWire(longitude, WIRE_DIGITS.longitude),
      radiusKm: onWire(radiusKm, WIRE_DIGITS.radiusKm),
      days,
      minMagnitude: minMagnitude === null ? null : onWire(minMagnitude, WIRE_DIGITS.minMagnitude),
    }),
  };
}

// The window ends at the whole second `now` falls in and starts `days` whole days before it.
export function windowOf(request, now) {
  const end = Math.floor(now.getTime() / 1000) * 1000;
  return { start: end - request.days * DAY_MS, end };
}

const stamp = (ms) => new Date(ms).toISOString().slice(0, 19);
const fixed = (value, digits) => String(Number(value.toFixed(digits)));

// The service's address for one question: 'count' answers how many, 'query' answers which. Earthquakes only, newest first, at most EVENT_LIMIT.
export function eventsUrl(kind, request, now, { withFloor = true } = {}) {
  const w = windowOf(request, now);
  const params = [
    ['format', 'geojson'], ['latitude', fixed(request.latitude, WIRE_DIGITS.latitude)], ['longitude', fixed(request.longitude, WIRE_DIGITS.longitude)], ['maxradiuskm', fixed(request.radiusKm, WIRE_DIGITS.radiusKm)],
    ['starttime', stamp(w.start)], ['endtime', stamp(w.end)], ['eventtype', 'earthquake'],
  ];
  if (withFloor && request.minMagnitude !== null) params.push(['minmagnitude', fixed(request.minMagnitude, WIRE_DIGITS.minMagnitude)]);
  if (kind === 'query') params.push(['orderby', 'time'], ['limit', EVENT_LIMIT]);
  return `${USGS_EVENT_BASE}/${kind}?${params.map(([key, value]) => `${key}=${value}`).join('&')}`;
}

// The service's list of events, as plain objects, newest first. An event with no time or no position is not an event here and is counted, not dropped quietly;
// a missing magnitude or depth stays missing (null), never 0.
export function parseEvents(geojson) {
  const features = Array.isArray(geojson?.features) ? geojson.features : null;
  if (!features) throw new RangeError('The answer has no list of events.');
  const events = [];
  let rejected = 0;
  for (const feature of features) {
    const p = feature?.properties;
    const c = feature?.geometry?.coordinates;
    if (!p || !Number.isFinite(p.time) || !Array.isArray(c) || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) { rejected += 1; continue; }
    events.push(Object.freeze({
      id: feature.id ?? p.code ?? null, time: p.time, magnitude: Number.isFinite(p.mag) ? p.mag : null, magnitudeType: p.magType ?? null,
      place: p.place ?? null, depthKm: Number.isFinite(c[2]) ? c[2] : null, latitude: c[1], longitude: c[0],
      status: p.status ?? null, network: p.net ?? null, type: p.type ?? null, url: typeof p.url === 'string' ? p.url : null,
    }));
  }
  events.sort((a, b) => b.time - a.time || String(a.id).localeCompare(String(b.id)));
  return { events, rejected };
}

// What the events say, read in the window: how many, the latest, the strongest, and a count for each 24 hours, oldest first. A bin covers its first
// instant up to, not including, its last; the final bin also takes the instant the window ends. The strongest ignores an event with no magnitude.
export function summarise(events, request, now) {
  const w = windowOf(request, now);
  const bins = Array.from({ length: request.days }, (_, i) => ({ from: w.start + i * DAY_MS, to: w.start + (i + 1) * DAY_MS, count: 0 }));
  const inWindow = events.filter((e) => e.time >= w.start && e.time <= w.end);
  for (const e of inWindow) bins[Math.min(request.days - 1, Math.floor((e.time - w.start) / DAY_MS))].count += 1;
  let strongest = null;
  for (const e of inWindow) if (e.magnitude !== null && (strongest === null || e.magnitude > strongest.magnitude)) strongest = e;
  return Object.freeze({ count: inWindow.length, outsideWindow: events.length - inWindow.length, latest: inWindow[0] ?? null, strongest, bins: Object.freeze(bins.map(Object.freeze)) });
}

const unavailable = (base, reason) => Object.freeze({ ...base, state: 'UNAVAILABLE', reason, counts: null, events: null, summary: null, rejectedEvents: 0 });

async function ask(fetchImpl, url, signal) {
  let response;
  try {
    response = await fetchImpl(url, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`The service could not be reached (${error?.message ?? 'network error'}).`);
  }
  if (!response.ok) throw new Error(`The service answered HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}.`);
  try {
    return await response.json();
  } catch {
    throw new Error('The answer was not understood (it was not JSON).');
  }
}

const readCount = (answer, what) => {
  if (!Number.isInteger(answer?.count) || answer.count < 0) throw new Error(`The answer to the ${what} had no count.`);
  return answer.count;
};

// One read. `now` is when it is made; nothing is polled. Returns a result in every case: REFUSED (the form's values are not valid; nothing was asked),
// UNAVAILABLE (the service did not give a usable answer; no number is shown), or OK, TRUNCATED (more events than the list holds) or INCONSISTENT (the service's list
// and its own count disagree) with the numbers.
export async function loadEarthquakes(input, { fetchImpl = (...args) => fetch(...args), now = new Date(), signal } = {}) {
  const parsed = parseSeismicRequest(input);
  if (!parsed.ok) return Object.freeze({ contract: SEISMIC_CONTRACT, state: 'REFUSED', field: parsed.field, message: parsed.message });
  const { request } = parsed;
  const w = windowOf(request, now);
  const urls = {
    countWithFloor: eventsUrl('count', request, now),
    listWithFloor: eventsUrl('query', request, now),
    countAll: request.minMagnitude === null ? null : eventsUrl('count', request, now, { withFloor: false }),
  };
  const base = { contract: SEISMIC_CONTRACT, request, window: Object.freeze({ start: new Date(w.start).toISOString(), end: new Date(w.end).toISOString() }), retrievedAt: now.toISOString(), urls: Object.freeze(urls), notes: SEISMIC_NOTES };
  try {
    const [countAnswer, listAnswer, allAnswer] = await Promise.all([
      ask(fetchImpl, urls.countWithFloor, signal), ask(fetchImpl, urls.listWithFloor, signal), urls.countAll ? ask(fetchImpl, urls.countAll, signal) : Promise.resolve(null),
    ]);
    const withFloor = readCount(countAnswer, 'count');
    const allMagnitudes = allAnswer === null ? withFloor : readCount(allAnswer, 'count at every magnitude');
    const { events, rejected } = parseEvents(listAnswer);
    const listed = events.length + rejected;
    let state = 'OK';
    if (withFloor > EVENT_LIMIT) state = 'TRUNCATED';
    else if (listed !== withFloor) state = 'INCONSISTENT';
    return Object.freeze({
      ...base, state, counts: Object.freeze({ withFloor, allMagnitudes, listed }), events: Object.freeze(events), rejectedEvents: rejected, summary: summarise(events, request, now),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    return unavailable(base, error?.message ?? 'The earthquakes could not be read.');
  }
}
