// P7-F: what the gauge panel says and how it finds rows, as pure functions, so the words can be checked without a browser.
import {
  DAILY_DAYS, DAILY_LIMIT, LATEST_LIMIT, PARAMETERS, REPORTING_HOURS,
} from './gauges';
import { spanText, utcText } from './seismicView';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const SHOWN_RAW = 40;

// A value as the service wrote it, with its unit; or why there is none. Never 0 for a value that is not there.
export function valueText(item, row) {
  switch (item.valueState) {
    case 'VALUE': return `${item.raw} ${row.shortUnit}`;
    case 'NO_VALUE': return 'no value';
    case 'UNREADABLE': {
      const raw = typeof item.raw === 'string' ? item.raw : '';
      return `unreadable value (“${raw.length > SHOWN_RAW ? `${raw.slice(0, SHOWN_RAW)}…` : raw}”)`;
    }
    case 'UNIT_UNEXPECTED':
      return item.unitUnexpected === '(none given)' ? `value withheld: the service gave no unit, not ${row.shortUnit}` : `value withheld: the service gave it in “${item.unitUnexpected}”, not ${row.shortUnit}`;
    default: return 'no value';
  }
}

export function approvalText(item) {
  if (item.approval === 'PROVISIONAL') return 'Provisional';
  if (item.approval === 'APPROVED') return 'Approved';
  return item.approvalGiven ? `Approval “${item.approvalGiven}” not recognised` : 'Approval not given';
}
export function approvalNote(item) {
  if (item.approval === 'PROVISIONAL') return 'Provisional data have not been reviewed and are subject to revision.';
  if (item.approval === 'APPROVED') return 'Approved is the Survey’s label for reviewed data; it is not a measure of accuracy.';
  return 'The service gave an approval this page does not know; it is not treated as approved.';
}

// The service's own codes, as it writes them: this page does not say what they mean.
export function qualifierText(item) {
  const q = item.qualifiers ?? [];
  if (!q.length) return 'no qualifier';
  return `${q.length === 1 ? 'qualifier' : 'qualifiers'}: ${q.join(', ')}`;
}

export function readingTimeText(reading) {
  if (reading.ahead) return `${utcText(reading.timeMs)} (ahead of this browser’s clock by ${spanText(-reading.ageMs)})`;
  return `${utcText(reading.timeMs)} (${spanText(reading.ageMs)} before it was read)`;
}

const STATE_WORDS = Object.freeze({
  REPORTING: `a value in the last ${REPORTING_HOURS} h`,
  SILENT: `last reading older than ${REPORTING_HOURS} h`,
  NO_VALUE: 'reading with no value',
  NO_INSTANTANEOUS: 'daily mean only, no latest reading',
});
// A word for a state of this page's screening rule. None of them says why a gauge is silent: the service does not say, and this page does not guess.
export const stateWord = (state) => STATE_WORDS[state] ?? state;

export const gaugeName = (row) => row.name ?? `name not read (${row.id})`;
export const positionText = (row) => (Number.isFinite(row.latitude) && Number.isFinite(row.longitude) ? `${row.latitude.toFixed(4)}, ${row.longitude.toFixed(4)}` : 'position not given');

// The latest reading of a row, in words; null when the latest read has none for it.
export function readingParts(row) {
  const r = row.instantaneous;
  if (!r) return null;
  return { value: valueText(r, row), time: readingTimeText(r), approval: approvalText(r), approvalNote: approvalNote(r), qualifier: qualifierText(r) };
}

// The series of the same gauge and parameter that are not the reading (the service can hold an old one beside the live one): each in words, with its own time.
export const otherSeriesText = (row) => row.otherSeries.map((s) => `${valueText(s, row)}, ${readingTimeText(s)}, ${approvalText(s)}`);

// The daily mean of a row, in words, or the reason there is none to show. A daily mean is a different statistic from a latest reading and is never combined with it.
export function dailyParts(row, dailyRead) {
  if (dailyRead.state !== 'OK') return { note: `daily means not read: ${dailyRead.reason ?? 'no reason given'}` };
  const d = row.daily;
  if (!d) return { note: dailyRead.truncated ? 'no daily mean in the part of the list that was read (the list may be cut short)' : `no daily mean in the last ${DAILY_DAYS} days` };
  return { value: valueText(d, row), date: `mean for ${d.date}`, approval: approvalText(d), approvalNote: approvalNote(d), qualifier: qualifierText(d) };
}

// The count above the table: the gauges with a value from the last REPORTING_HOURS, out of the gauges read, and how the rows divide.
export function countText(result) {
  const c = result.counts;
  if (c.rows === 0) return { headline: 'The service listed no gauge for this question. That is an answer it gave, not a missing one.', detail: null };
  return {
    headline: `${c.gaugesReporting} of ${plural(c.gauges, 'gauge', 'gauges')} ${c.gauges === 1 ? 'has' : 'have'} a value from the last ${REPORTING_HOURS} h.`,
    detail: `${plural(c.rows, 'gauge-and-parameter row', 'gauge-and-parameter rows')}: ${c.rowsReporting} reporting, ${c.rowsSilent} with a last reading older than ${REPORTING_HOURS} h, `
      + `${plural(c.rowsNoValue, 'reading', 'readings')} with no value, ${c.rowsNoInstantaneous} with a daily mean only.`,
  };
}

// What a read that was not whole said. A note says what is missing or uncertain; none says anything about a gauge being well.
export function readsNotes(result) {
  const { latest, daily, names } = result.reads;
  const notes = [];
  const add = (key, text) => notes.push({ key, text });
  const whole = (read, key, what, limit, more) => {
    if (read.state !== 'OK') return;
    if (read.truncated) add(`${key}-truncated`, `The ${what} list is exactly as long as the limit asked for (${limit}), so the service may hold more ${more} than are shown.`);
    if (read.rejected) {
      add(`${key}-rejected`, `${plural(read.rejected, 'row', 'rows')} in the ${what} answer could not be read (not a row of the two parameters, or no usable time, date or identifier, or a qualifier that could not be read) and ${read.rejected === 1 ? 'is' : 'are'} not counted.`);
    }
    if (read.duplicates) add(`${key}-duplicates`, `${plural(read.duplicates, 'row', 'rows')} in the ${what} answer repeated one already read; the first was kept.`);
    if (read.unexpectedUnits?.length) add(`${key}-units`, `A value was withheld because its unit was ${read.unexpectedUnits.map((u) => `“${u}”`).join(', ')}, which this page does not read.`);
  };
  whole(latest, 'latest', 'latest readings', LATEST_LIMIT, 'gauges');
  whole(daily, 'daily', 'daily means', DAILY_LIMIT, 'daily means');
  if (daily.state !== 'OK') add('daily-failed', `The daily means were not read (${daily.reason}): the daily column says so, and the latest readings are unaffected.`);
  if (names.state === 'UNAVAILABLE') add('names-failed', `The names were not read (${names.reason}): every gauge is shown by its identifier.`);
  else if (names.state === 'PARTIAL') {
    add('names-partial', `Some names were not read (${names.reason}): ${names.missing === 1 ? '1 gauge is shown by its identifier' : `${names.missing} gauges are shown by their identifiers`}.`);
  } else if (names.state === 'OK' && names.missing > 0) {
    add('names-missing', names.missing === 1 ? 'The service gave no name for 1 gauge; it is shown by its identifier.' : `The service gave no name for ${names.missing} gauges; they are shown by their identifiers.`);
  }
  return notes;
}

// The panel when the latest read cannot be used: no row and no count, because a failed read is not "no gauge reporting".
export function unavailableText(result) {
  const latest = result.reads.latest;
  if (latest.state === 'RATE_LIMITED') {
    const wait = latest.retryAfter;
    let ask = 'It did not say how long to wait; read again later.';
    if (wait) ask = /^\d+$/.test(wait) ? `It asked for ${plural(Number(wait), 'second', 'seconds')} before another request; read again after that.` : `It gave “${wait}” as the time to wait; read again after that.`;
    return { title: 'The service says there have been too many requests.', reason: result.reason, note: `Nothing was retried, and no row or count is shown. ${ask}` };
  }
  if (latest.state === 'SHAPE') {
    return {
      title: 'The gauge readings came back in a shape this page does not read.', reason: result.reason,
      note: 'No row and no count is shown: an answer this page could not read is not “0 gauges reporting”. The service may have changed its answer; read again to retry.',
    };
  }
  return { title: 'The gauge readings could not be read.', reason: result.reason, note: 'No row and no count is shown: a read that failed is not “0 gauges reporting”. Read again to retry.' };
}

export const PARAMETER_OPTIONS = Object.freeze([['', 'Both parameters'], ...PARAMETERS.map((p) => [p.code, p.label])]);
export const STATE_OPTIONS = Object.freeze([['', 'Every state'], ...['REPORTING', 'SILENT', 'NO_VALUE', 'NO_INSTANTANEOUS'].map((s) => [s, stateWord(s)])]);
export const SORT_OPTIONS = Object.freeze([['name', 'Name'], ['newest', 'Newest reading first']]);

// A filter is applied here and sends nothing: text in the name or the identifier, one parameter, one state.
export function filterRows(rows, { text = '', code = '', state = '' } = {}) {
  const needle = text.trim().toLowerCase();
  return rows.filter((r) => (!code || r.code === code) && (!state || r.state === state) && (!needle || (r.name ?? '').toLowerCase().includes(needle) || r.id.toLowerCase().includes(needle)));
}

export function filterCountText(shown, total) {
  if (shown === 0) return 'No row matches.';
  return shown === total ? `Showing all ${plural(total, 'row', 'rows')}.` : `Showing ${shown} of ${plural(total, 'row', 'rows')}.`;
}

// 'name' keeps the order the rows were read in; 'newest' puts the latest reading first and the rows with no latest reading last (a stable sort, so ties stay by name).
export function sortRows(rows, order) {
  if (order !== 'newest') return [...rows];
  const at = (r) => r.instantaneous?.timeMs ?? -Infinity;
  // newer first; two rows with no latest reading give NaN, which is a tie
  return [...rows].sort((a, b) => (at(b) - at(a)) || 0);
}
