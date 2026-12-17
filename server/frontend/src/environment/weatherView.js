import { FT_TO_M, INHG_TO_PA, KT_TO_KMH } from './metar';
import { spanText, utcText } from './seismicView';

// P7-B: the words and the arithmetic of the weather panel, as pure functions, so what the page says can be checked without a browser. Every conversion is a stated
// constant (a degree Fahrenheit is 5/9 of a degree Celsius; a knot is 1.852 km/h; an inch of mercury is 3386.389 Pa; a foot is 0.3048 m), and a value is written to the
// number of places its source can mean.
export const cToF = (c) => (c * 9) / 5 + 32;
export const kmhToKt = (kmh) => kmh / KT_TO_KMH;
export const paToHpa = (pa) => pa / 100;
export const paToInHg = (pa) => pa / INHG_TO_PA;
export const mToFt = (m) => m / FT_TO_M;

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
// The compass point a wind blows FROM, to 16 points; 360 is north as 0 is.
export const compassPoint = (degrees) => COMPASS[Math.round((((degrees % 360) + 360) % 360) / 22.5) % 16];

export const temperatureText = (c) => `${c.toFixed(1)} °C (${cToF(c).toFixed(1)} °F)`;
export const windSpeedText = (kmh) => `${kmh.toFixed(1)} km/h (${kmhToKt(kmh).toFixed(1)} kt)`;
export const directionText = (degrees) => `${Math.round(degrees)}° (from the ${compassPoint(degrees)})`;
export const pressureText = (pa) => `${paToHpa(pa).toFixed(1)} hPa (${paToInHg(pa).toFixed(2)} inHg)`;
export const baseText = (m) => `${Math.round(m)} m (${Math.round(mToFt(m)).toLocaleString('en-US')} ft)`;

// What a cloud group means, in the standard coding: a share of the sky in eighths (oktas), a base height, or an automated station's "none seen".
const AMOUNT_WORDS = Object.freeze({
  FEW: 'few (1 to 2 oktas)', SCT: 'scattered (3 to 4 oktas)', BKN: 'broken (5 to 7 oktas)', OVC: 'overcast (8 oktas)', VV: 'sky hidden, vertical visibility',
  CLR: 'clear (an automated station saw none)', SKC: 'sky clear', NSC: 'no significant cloud', NCD: 'no cloud detected',
});
export const amountText = (amount) => AMOUNT_WORDS[amount] ?? `${amount ?? 'unknown amount'} (not a coding this page knows)`;
export const layerText = (layer) => (layer.baseM === null ? amountText(layer.amount) : `${amountText(layer.amount)} at ${baseText(layer.baseM)}`);

// The quality-control flag the service attaches to a value, as the Meteorological Assimilation Data Ingest System (MADIS) defines it. Level 1 is a validity check, level 2
// internal, temporal and statistical consistency, level 3 consistency with the stations around.
const QC_WORDS = Object.freeze({
  Z: 'Z: preliminary, no quality control applied', C: 'C: coarse pass, passed level 1 (validity)', S: 'S: screened, passed levels 1 and 2',
  V: 'V: verified, passed levels 1, 2 and 3', X: 'X: rejected, failed level 1', Q: 'Q: questioned, passed level 1 and failed level 2 or 3',
  G: 'G: judged good by a person', B: 'B: judged bad by a person', T: 'T: air temperature returned because a virtual temperature could not be made',
});
export const qcText = (code) => (code === null || code === undefined ? 'no quality-control flag' : QC_WORDS[code] ?? `${code}: a flag this page does not know`);

const STATUS_WORDS = Object.freeze({
  AGREE: 'the service\'s field and the raw report agree',
  DISAGREE: 'the service\'s field and the raw report DISAGREE; both are shown and neither is chosen',
  FIELD_ONLY: 'the service\'s field only',
  RAW_ONLY: 'decoded from the raw report; the service\'s field is empty',
  NOT_REPORTED: 'not reported',
});
export const statusText = (status) => STATUS_WORDS[status] ?? status;

// The data provider a station is listed under, with its own identifier kept. Only the identifiers this page is sure of are explained.
const PROVIDER_WORDS = Object.freeze({
  APRSWXNET: 'APRSWXNET (amateur radio weather stations)', HADS: 'HADS (the Hydrometeorological Automated Data System)', RAWS: 'RAWS (remote automatic weather stations)',
  'NOS-NWLON': 'NOS-NWLON (NOAA water-level stations)', ASOS: 'ASOS (automated airport stations)',
});
export const providerText = (provider) => (provider === null || provider === undefined ? 'no provider given' : PROVIDER_WORDS[provider] ?? provider);

export const stationLabel = (station) => `${station.name ?? station.id} (${station.id})`;

// The one sentence above the readings: who reported, when it was observed, and how long before the read.
export function observedText(observation, ageMs) {
  return `Observed ${utcText(observation.timestamp)}${ageMs === null || ageMs === undefined ? '' : ` (${spanText(ageMs)} before it was read)`}`;
}

// The sentence under the station choice: how many stations the list holds, and what the reader counted and left out, so a count of stations is never quietly short.
// An entry with no usable identifier is not a station here, and one that repeats an identifier is listed once; both are said, with their numbers.
const entries = (n) => (n === 1 ? '1 entry' : `${n} entries`);
const leftOut = (list) => [
  list.rejected ? `${entries(list.rejected)} of the service's list had no usable identifier and ${list.rejected === 1 ? 'is' : 'are'} not listed.` : null,
  list.duplicates ? `${entries(list.duplicates)} of the service's list repeated an identifier and ${list.duplicates === 1 ? 'is' : 'are'} listed once.` : null,
].filter(Boolean);
export function stationListText(list) {
  if (list === null || list === undefined) return 'Reading the list of stations…';
  if (list.state === 'UNAVAILABLE') return `The list of stations could not be read (${list.reason}); the default station is offered.`;
  const first = list.state === 'TRUNCATED'
    ? `The first ${list.stations.length} stations are listed; the service has more than this page limit reads.`
    : `${list.stations.length} stations in Puerto Rico, of different kinds: the provider of each is shown beside its name.`;
  return [first, ...leftOut(list)].join(' ');
}

// The way a station's report relates to its raw message, in one line the panel prints.
export function rawStateText(assessment) {
  if (assessment.rawState === 'NO_RAW') return 'The service gave no raw report for this station, so its fields cannot be checked against one.';
  if (assessment.rawState === 'UNREADABLE') return `The raw report could not be read (${assessment.rawReason}), so the service's fields cannot be checked against it.`;
  const notes = [];
  if (assessment.report.copies > 1) notes.push(`the service's raw message holds the report ${assessment.report.copies} times${assessment.report.copiesAgree ? '' : ', and the copies differ'}; the first is read`);
  if (assessment.timeAgrees === false) notes.push('the report\'s own time is not the time of the observation');
  if (assessment.report.ignored.length) notes.push(`not read: ${assessment.report.ignored.join(' ')}`);
  return notes.length ? `Decoded from the raw report; ${notes.join('; ')}.` : 'Decoded from the raw report.';
}
