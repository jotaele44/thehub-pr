// P7-C: what the station registry and a check of a station say, as pure functions, so the words can be checked without a browser.
import { QUANTITY_LABELS } from './weather';
import { spanText } from './seismicView';
import { observedText, qcText, temperatureText } from './weatherView';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// A station as the list gives it. A value the list does not give is said not to be given, never left blank and never 0.
export const positionText = (station) => (Number.isFinite(station.latitude) && Number.isFinite(station.longitude) ? `${station.latitude.toFixed(4)}, ${station.longitude.toFixed(4)}` : 'position not given');
export const elevationText = (station) => (Number.isFinite(station.elevationM) ? `${station.elevationM.toFixed(1)} m (as the list gives it)` : 'elevation not given');
export const timeZoneText = (station) => (typeof station.timeZone === 'string' && station.timeZone ? station.timeZone : 'time zone not given');

// How many of the list are shown. A list the pages did not finish is the first of what the service has, and says so.
export function stationCountText(list, shown) {
  const n = list.stations.length;
  if (list.state === 'TRUNCATED') return `Showing ${shown} of the first ${plural(n, 'station', 'stations')} the service listed (it has more than this page limit reads).`;
  return `Showing ${shown} of ${plural(n, 'station', 'stations')}.`;
}

// The word in the table for a station: not read until it is checked.
const AVAILABILITY_WORDS = Object.freeze({ REPORTED: 'report found', NO_REPORT: 'no report', UNAVAILABLE: 'read failed', REFUSED: 'refused' });
export function availabilityWord(check) {
  if (!check) return 'not read';
  if (check.status === 'reading') return 'reading…';
  return AVAILABILITY_WORDS[check.quality.availability] ?? 'read failed';
}

// The sentence above the flags of a check: what the read found.
export function availabilityText(quality, result) {
  if (quality.availability === 'REPORTED') return `${observedText(result.observation, quality.ageMs)}.`;
  if (quality.availability === 'NO_REPORT') return 'The service returned Not Found for this station’s latest report: there is no report to check.';
  if (quality.availability === 'REFUSED') return result?.message ?? 'The station was refused: nothing was asked.';
  return `The read failed (${result?.reason ?? 'no reason given'}): nothing is shown as a value.`;
}

const TITLES = Object.freeze({
  SOURCE_QC: 'The service\'s quality codes', NOT_REPORTED: 'Not reported', STALE: 'Age of the report',
  DEW_POINT_ABOVE_TEMPERATURE: 'Dew point above the temperature', DEW_POINT_DEPRESSION: 'Dew point far below the temperature', CALIBRATION: 'Calibration',
});
const STATES = Object.freeze({
  GIVEN: 'given by the service', LISTED: 'listed', NONE: 'none', FLAGGED: 'flagged by this page\'s rule', CLEAR: 'not flagged by this rule', NOT_CHECKED: 'not checked',
  NOT_COVERED: 'not covered by any source read',
});
const labelOf = (key) => QUANTITY_LABELS[key] ?? key;
const decoded = (flag) => (Object.values(flag.values ?? {}).some((v) => v.source === 'RAW') ? ' Decoded from the raw report.' : '');
const depressionWords = (flag, below) => {
  const { temperature, dewpoint } = flag.values;
  const gap = (below ? flag.depressionC : -flag.depressionC).toFixed(1);
  return `The dew point (${temperatureText(dewpoint.value)}) is ${gap} °C ${below ? 'below' : 'above'} the temperature (${temperatureText(temperature.value)}), more than ${flag.limitC} °C.${decoded(flag)}`;
};

function textOf(flag) {
  if (flag.status === 'NOT_CHECKED') return `Not checked: ${flag.reason}.`;
  switch (flag.key) {
    case 'SOURCE_QC': {
      const parts = flag.codes.map((c) => `${qcText(c.code)} for ${c.quantities.map(labelOf).join(', ')}`);
      if (flag.withoutCode.length) parts.push(`no code for ${flag.withoutCode.map(labelOf).join(', ')}`);
      return `${parts.join('; ')}.`;
    }
    case 'NOT_REPORTED':
      return flag.status === 'LISTED' ? `Neither the service nor the raw report gives: ${flag.missing.join(', ')}.` : 'The service or the raw report gives every quantity.';
    case 'STALE':
      return flag.status === 'FLAGGED' ? `The report is ${spanText(flag.ageMs)} old, more than ${spanText(flag.limitMs)}.` : `The report is ${spanText(flag.ageMs)} old, not more than ${spanText(flag.limitMs)}.`;
    case 'DEW_POINT_ABOVE_TEMPERATURE':
      return flag.status === 'FLAGGED'
        ? depressionWords(flag, false)
        : `The dew point is not more than ${flag.limitC} °C above the temperature (temperature minus dew point is ${flag.depressionC.toFixed(1)} °C).${decoded(flag)}`;
    case 'DEW_POINT_DEPRESSION':
      return flag.status === 'FLAGGED'
        ? depressionWords(flag, true)
        : `The temperature minus the dew point is ${flag.depressionC.toFixed(1)} °C, not more than ${flag.limitC} °C.${decoded(flag)}`;
    default:
      return flag.reason;
  }
}

// The words for one flag: what it is, the state it is in, what it found, and how that was decided.
export function flagText(flag) {
  return { title: TITLES[flag.key] ?? flag.key, state: STATES[flag.status] ?? flag.status, text: textOf(flag), method: flag.method };
}
