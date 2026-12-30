import { beforeAll, describe, expect, it } from 'vitest';
import usg from './fixtures/usgsGauges.json';
import { DAILY_DAYS, REPORTING_HOURS, loadGauges } from './gauges';
import {
  PARAMETER_OPTIONS, SORT_OPTIONS, STATE_OPTIONS, approvalNote, approvalText, countText, dailyParts, filterCountText, filterRows, gaugeName, positionText, qualifierText,
  otherSeriesText, readingParts, readingTimeText, readsNotes, sortRows, stateWord, unavailableText, valueText,
} from './gaugesView';

// P7-F: what the gauge panel says, as pure functions. The wording is held to the REAL answers of the U.S. Geological Survey (frozen in the fixture) and to
// hand-built cases that are named SYNTHETIC.
const NOW = new Date(usg.retrievedAt);
const HOUR = 3_600_000;
const ok = (body) => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => body });
const fetchImpl = async (url) => ok(url.includes('/latest-continuous/') ? usg.latest : url.includes('/daily/') ? usg.daily : usg.names);
let result;
beforeAll(async () => { result = await loadGauges({ fetchImpl, now: NOW }); });
const rowOf = (id, code) => result.rows.find((r) => r.id === id && r.code === code);
const FLOW = '00060';
const STAGE = '00065';

describe('a value', () => {
  it('is the digits the service wrote and the unit of its parameter', () => {
    const flow = rowOf('USGS-50010500', FLOW);
    expect(valueText(flow.instantaneous, flow)).toBe('0.92 ft³/s');
    expect(valueText(flow.daily, flow)).toBe('1.01 ft³/s');
    const stage = rowOf('USGS-50010500', STAGE);
    expect(valueText(stage.instantaneous, stage)).toBe('7.86 ft');
    const dead = rowOf('USGS-50061000', FLOW);
    expect(valueText(dead.instantaneous, dead)).toBe('9.00 ft³/s');
  });

  it('says no value when the service gave none, and never 0', () => {
    const r = rowOf('USGS-50106100', FLOW);
    expect(valueText(r.instantaneous, r)).toBe('no value');
    expect(valueText(r.daily, r)).toBe('no value');
    expect(valueText(r.instantaneous, r)).not.toMatch(/0/);
  });

  it('SYNTHETIC: names an unreadable value and a withheld unit, and shows the service\'s text only up to a short length', () => {
    const row = { shortUnit: 'ft' };
    expect(valueText({ valueState: 'UNREADABLE', raw: 'abc' }, row)).toBe('unreadable value (“abc”)');
    expect(valueText({ valueState: 'UNREADABLE', raw: 'x'.repeat(200) }, row)).toBe(`unreadable value (“${'x'.repeat(40)}…”)`);
    expect(valueText({ valueState: 'UNREADABLE', raw: '' }, row)).toBe('unreadable value (“”)');
    expect(valueText({ valueState: 'UNIT_UNEXPECTED', raw: '5', unitUnexpected: 'm' }, row)).toBe('value withheld: the service gave it in “m”, not ft');
    expect(valueText({ valueState: 'UNIT_UNEXPECTED', raw: '5', unitUnexpected: '(none given)' }, row)).toBe('value withheld: the service gave no unit, not ft');
  });
});

describe('approval and qualifier', () => {
  it('reads Provisional and Approved as the service labels them, with what each means and does not mean', () => {
    const live = rowOf('USGS-50010500', FLOW).instantaneous;
    expect(approvalText(live)).toBe('Provisional');
    expect(approvalNote(live)).toMatch(/not been reviewed.*revision/i);
    const old = rowOf('USGS-50031200', FLOW).instantaneous;
    expect(approvalText(old)).toBe('Approved');
    expect(approvalNote(old)).toMatch(/reviewed/i);
    expect(approvalNote(old)).toMatch(/not a measure of accuracy/i);
  });

  it('SYNTHETIC: an approval it does not know is said not to be known and is not read as approved', () => {
    expect(approvalText({ approval: 'UNKNOWN', approvalGiven: 'Estimated' })).toBe('Approval “Estimated” not recognised');
    expect(approvalText({ approval: 'UNKNOWN', approvalGiven: null })).toBe('Approval not given');
    expect(approvalNote({ approval: 'UNKNOWN', approvalGiven: null })).toMatch(/not treated as approved/i);
    expect(approvalNote({ approval: 'UNKNOWN', approvalGiven: 'x' })).not.toMatch(/^reviewed/i);
  });

  it('shows qualifier codes as the service writes them, uninterpreted, and says when there is none', () => {
    expect(qualifierText(rowOf('USGS-50106100', FLOW).instantaneous)).toBe('qualifier: EQUIP');
    expect(qualifierText(rowOf('USGS-50031200', FLOW).instantaneous)).toBe('qualifier: ESTIMATED');
    expect(qualifierText(rowOf('USGS-50010500', FLOW).instantaneous)).toBe('no qualifier');
    expect(qualifierText({ qualifiers: ['EQUIP', 'ESTIMATED'] })).toBe('qualifiers: EQUIP, ESTIMATED');
  });
});

describe('when a reading was made', () => {
  it('gives the time in UTC and how long before it was read', () => {
    expect(readingTimeText(rowOf('USGS-50010500', FLOW).instantaneous)).toBe('2026-12-30 14:15:00 UTC (46 min before it was read)');
    expect(readingTimeText(rowOf('USGS-50075000', FLOW).instantaneous)).toBe('2025-07-16 14:30:00 UTC (532 days before it was read)');
  });

  it('SYNTHETIC: says a time ahead of this browser\'s clock is ahead, and does not print a negative age', () => {
    const ahead = readingTimeText({ timeMs: NOW.getTime() + 2 * HOUR, ageMs: -2 * HOUR, ahead: true });
    expect(ahead).toBe('2026-12-30 17:01:00 UTC (ahead of this browser’s clock by 2 h)');
    expect(readingTimeText({ timeMs: NOW.getTime() + 60_000, ageMs: -60_000, ahead: false })).toMatch(/less than a minute before it was read/);
  });
});

describe('the state of a row', () => {
  it('has one wording for each state, none of which says why a gauge is silent', () => {
    expect(stateWord('REPORTING')).toBe(`a value in the last ${REPORTING_HOURS} h`);
    expect(stateWord('SILENT')).toBe(`last reading older than ${REPORTING_HOURS} h`);
    expect(stateWord('NO_VALUE')).toBe('reading with no value');
    expect(stateWord('NO_INSTANTANEOUS')).toBe('daily mean only, no latest reading');
    for (const s of ['REPORTING', 'SILENT', 'NO_VALUE', 'NO_INSTANTANEOUS']) expect(stateWord(s)).not.toMatch(/fail|broken|fault|out of service|offline|dead/i);
    expect(stateWord('SOMETHING')).toBe('SOMETHING');
  });
});

describe('a gauge', () => {
  it('is named as the service names it, and by its identifier when no name was read', () => {
    expect(gaugeName(rowOf('USGS-50010500', FLOW))).toBe('Rio Guajataca at Lares, PR');
    expect(gaugeName({ id: 'USGS-50010500', name: null })).toBe('name not read (USGS-50010500)');
  });

  it('has a position as text, to four places, or says none was given', () => {
    expect(positionText(rowOf('USGS-50010500', FLOW))).toBe('18.2976, -66.8734');
    expect(positionText({ latitude: null, longitude: -66 })).toBe('position not given');
    expect(positionText({ latitude: 18, longitude: null })).toBe('position not given');
  });
});

describe('the parts of a row', () => {
  it('gives a reporting row its reading, time, approval and qualifier, and its daily mean beside them under its own date', () => {
    const row = rowOf('USGS-50010500', FLOW);
    expect(readingParts(row)).toEqual({
      value: '0.92 ft³/s', time: '2026-12-30 14:15:00 UTC (46 min before it was read)', approval: 'Provisional', approvalNote: approvalNote(row.instantaneous), qualifier: 'no qualifier',
    });
    expect(dailyParts(row, result.reads.daily)).toEqual({
      value: '1.01 ft³/s', date: 'mean for 2026-12-29', approval: 'Provisional', approvalNote: approvalNote(row.daily), qualifier: 'no qualifier',
    });
  });

  it('gives a row with no latest reading no reading, and says so in its state', () => {
    expect(readingParts({ instantaneous: null })).toBeNull();
  });

  it('says when a row has no daily mean in the window, and when the daily means were not read, and when the daily list may be cut short', () => {
    const row = rowOf('USGS-50075000', FLOW);
    expect(dailyParts(row, result.reads.daily)).toEqual({ note: `no daily mean in the last ${DAILY_DAYS} days` });
    expect(dailyParts(row, { state: 'UNAVAILABLE', reason: 'The service answered HTTP 500 Internal Server Error.' })).toEqual({ note: 'daily means not read: The service answered HTTP 500 Internal Server Error.' });
    expect(dailyParts(row, { state: 'RATE_LIMITED', reason: 'The service answered HTTP 429 (too many requests).' }).note).toMatch(/^daily means not read: The service answered HTTP 429/);
    expect(dailyParts(row, { state: 'SHAPE', reason: 'The answer has no list of daily means.' }).note).toMatch(/^daily means not read/);
    expect(dailyParts(row, { state: 'OK', truncated: true })).toEqual({ note: 'no daily mean in the part of the list that was read (the list may be cut short)' });
  });

  it('gives a daily mean that has no value its qualifier, as the service gave it', () => {
    const row = rowOf('USGS-50106100', STAGE);
    expect(dailyParts(row, result.reads.daily)).toMatchObject({ value: 'no value', date: 'mean for 2026-12-29', qualifier: 'qualifier: EQUIP' });
  });
});

describe('other series of a gauge and parameter', () => {
  it('lists each series that is not the reading, with its value, time and approval, so a dead series is seen to be dead and not mistaken for the live one', () => {
    expect(otherSeriesText(rowOf('USGS-50011000', FLOW))).toEqual(['69.0 ft³/s, 2010-10-01 03:45:00 UTC (5934 days 11 h before it was read), Approved']);
  });
  it('lists none for a row with one series', () => {
    expect(otherSeriesText(rowOf('USGS-50010500', FLOW))).toEqual([]);
    expect(otherSeriesText({ otherSeries: [], shortUnit: 'ft' })).toEqual([]);
  });
});

describe('what was read', () => {
  it('counts the gauges that have a value from the last 48 hours, out of the gauges read, and says what the count is', () => {
    expect(countText(result)).toEqual({
      headline: '7 of 12 gauges have a value from the last 48 h.',
      detail: '21 gauge-and-parameter rows: 11 reporting, 7 with a last reading older than 48 h, 3 readings with no value, 0 with a daily mean only.',
    });
  });

  it('SYNTHETIC: says "1 gauge" in the singular, and reads an empty answer as an answer', () => {
    const one = { counts: { rows: 1, gauges: 1, rowsReporting: 1, rowsSilent: 0, rowsNoValue: 0, rowsNoInstantaneous: 0, gaugesReporting: 1 } };
    expect(countText(one).headline).toBe('1 of 1 gauge has a value from the last 48 h.');
    expect(countText(one).detail).toMatch(/^1 gauge-and-parameter row: 1 reporting/);
    const none = { counts: { rows: 0, gauges: 0, rowsReporting: 0, rowsSilent: 0, rowsNoValue: 0, rowsNoInstantaneous: 0, gaugesReporting: 0 } };
    expect(countText(none).headline).toBe('The service listed no gauge for this question. That is an answer it gave, not a missing one.');
  });

  it('has no notes when every read was whole', () => {
    expect(readsNotes(result)).toEqual([]);
  });

  it('SYNTHETIC: has a named note for each way a read can fall short, and none says a gauge is fine', () => {
    const reads = {
      latest: { state: 'OK', truncated: true, rejected: 2, duplicates: 1, unexpectedUnits: ['m^3/s'] },
      daily: { state: 'UNAVAILABLE', reason: 'The service answered HTTP 500 Internal Server Error.', truncated: false, rejected: 0, duplicates: 0, unexpectedUnits: [] },
      names: { state: 'PARTIAL', reason: 'The service could not be reached (Failed to fetch).', failed: 1, missing: 4, rejected: 0, duplicates: 0 },
    };
    const notes = readsNotes({ reads });
    const text = Object.fromEntries(notes.map((n) => [n.key, n.text]));
    expect(Object.keys(text).sort()).toEqual(['daily-failed', 'latest-duplicates', 'latest-rejected', 'latest-truncated', 'latest-units', 'names-partial'].sort());
    expect(text['latest-truncated']).toBe('The latest readings list is exactly as long as the limit asked for (1000), so the service may hold more gauges than are shown.');
    expect(text['latest-rejected']).toBe('2 rows in the latest readings answer could not be read (not a row of the two parameters, or no usable time, date or identifier, or a qualifier that could not be read) and are not counted.');
    expect(text['latest-duplicates']).toBe('1 row in the latest readings answer repeated one already read; the first was kept.');
    expect(text['latest-units']).toBe('A value was withheld because its unit was “m^3/s”, which this page does not read.');
    expect(text['daily-failed']).toBe('The daily means were not read (The service answered HTTP 500 Internal Server Error.): the daily column says so, and the latest readings are unaffected.');
    expect(text['names-partial']).toBe('Some names were not read (The service could not be reached (Failed to fetch).): 4 gauges are shown by their identifiers.');
  });

  it('SYNTHETIC: says the same of the daily means, in the singular and the plural, and only when that read itself was made', () => {
    const base = { names: { state: 'OK', missing: 0 } };
    const daily = readsNotes({ reads: { ...base, latest: { state: 'OK' }, daily: { state: 'OK', truncated: false, rejected: 1, duplicates: 3, unexpectedUnits: ['m', 'cm'] } } });
    const text = Object.fromEntries(daily.map((n) => [n.key, n.text]));
    expect(Object.keys(text)).toEqual(['daily-rejected', 'daily-duplicates', 'daily-units']);
    expect(text['daily-rejected']).toBe('1 row in the daily means answer could not be read (not a row of the two parameters, or no usable time, date or identifier, or a qualifier that could not be read) and is not counted.');
    expect(text['daily-duplicates']).toBe('3 rows in the daily means answer repeated one already read; the first was kept.');
    expect(text['daily-units']).toBe('A value was withheld because its unit was “m”, “cm”, which this page does not read.');
    // a read that failed has no counts to speak of: only its failure is said
    const failed = readsNotes({ reads: { ...base, latest: { state: 'OK' }, daily: { state: 'UNAVAILABLE', reason: 'r', rejected: 9, duplicates: 9, truncated: true, unexpectedUnits: ['x'] } } });
    expect(failed.map((n) => n.key)).toEqual(['daily-failed']);
  });

  it('SYNTHETIC: a names read that failed outright, and a names read that merely lacks some gauges, are told apart', () => {
    const base = { latest: { state: 'OK' }, daily: { state: 'OK' } };
    expect(readsNotes({ reads: { ...base, names: { state: 'UNAVAILABLE', reason: 'The service answered HTTP 500 Internal Server Error.', failed: 1, missing: 12 } } }).map((n) => n.key)).toEqual(['names-failed']);
    expect(readsNotes({ reads: { ...base, names: { state: 'UNAVAILABLE', reason: 'x', failed: 1, missing: 12 } } })[0].text).toMatch(/^The names were not read \(x\): every gauge is shown by its identifier\.$/);
    const lacking = readsNotes({ reads: { ...base, names: { state: 'OK', missing: 1, failed: 0 } } });
    expect(lacking.map((n) => n.key)).toEqual(['names-missing']);
    expect(lacking[0].text).toBe('The service gave no name for 1 gauge; it is shown by its identifier.');
    expect(readsNotes({ reads: { ...base, names: { state: 'OK', missing: 3, failed: 0 } } })[0].text).toBe('The service gave no name for 3 gauges; they are shown by their identifiers.');
    expect(readsNotes({ reads: { ...base, names: { state: 'SKIPPED', missing: 0, failed: 0 } } })).toEqual([]);
  });

  it('SYNTHETIC: says a daily list that is as long as its limit may be cut short', () => {
    const notes = readsNotes({ reads: { latest: { state: 'OK' }, daily: { state: 'OK', truncated: true }, names: { state: 'OK', missing: 0 } } });
    expect(notes.map((n) => n.key)).toEqual(['daily-truncated']);
    expect(notes[0].text).toMatch(/^The daily means list is exactly as long as the limit asked for \(2000\)/);
  });
});

describe('when the latest read cannot be used', () => {
  it('says what happened, that no row is shown, and that a failed read is not "no gauge reporting"', () => {
    const failed = { state: 'UNAVAILABLE', reason: 'The service answered HTTP 503 Service Unavailable.', reads: { latest: { state: 'UNAVAILABLE' } } };
    const t = unavailableText(failed);
    expect(t.title).toBe('The gauge readings could not be read.');
    expect(t.reason).toBe('The service answered HTTP 503 Service Unavailable.');
    expect(t.note).toBe('No row and no count is shown: a read that failed is not “0 gauges reporting”. Read again to retry.');
  });

  it('SYNTHETIC: says what a rate limit asks for, and that nothing was retried', () => {
    const limited = { state: 'UNAVAILABLE', reason: 'The service answered HTTP 429 (too many requests); it asked for 30 seconds before another.', reads: { latest: { state: 'RATE_LIMITED', retryAfter: '30' } } };
    expect(unavailableText(limited).title).toBe('The service says there have been too many requests.');
    expect(unavailableText(limited).note).toBe('Nothing was retried, and no row or count is shown. It asked for 30 seconds before another request; read again after that.');
    const bare = { state: 'UNAVAILABLE', reason: 'x', reads: { latest: { state: 'RATE_LIMITED', retryAfter: null } } };
    expect(unavailableText(bare).note).toBe('Nothing was retried, and no row or count is shown. It did not say how long to wait; read again later.');
    const dated = { state: 'UNAVAILABLE', reason: 'x', reads: { latest: { state: 'RATE_LIMITED', retryAfter: 'Wed, 21 Oct 2026 07:28:00 GMT' } } };
    expect(unavailableText(dated).note).toBe('Nothing was retried, and no row or count is shown. It gave “Wed, 21 Oct 2026 07:28:00 GMT” as the time to wait; read again after that.');
    const shape = { state: 'UNAVAILABLE', reason: 'The answer has no list of readings.', reads: { latest: { state: 'SHAPE' } } };
    expect(unavailableText(shape).title).toBe('The gauge readings came back in a shape this page does not read.');
  });
});

describe('finding rows', () => {
  it('lists the options of its three controls, with the words of the states', () => {
    expect(PARAMETER_OPTIONS).toEqual([['', 'Both parameters'], ['00060', 'Streamflow'], ['00065', 'Gage height']]);
    expect(STATE_OPTIONS.map(([v]) => v)).toEqual(['', 'REPORTING', 'SILENT', 'NO_VALUE', 'NO_INSTANTANEOUS']);
    expect(STATE_OPTIONS[0][1]).toBe('Every state');
    expect(STATE_OPTIONS[1][1]).toBe(stateWord('REPORTING'));
    expect(SORT_OPTIONS).toEqual([['name', 'Name'], ['newest', 'Newest reading first']]);
  });

  it('filters by text in the name or the identifier, by parameter and by state, and all three together', () => {
    const all = result.rows;
    expect(filterRows(all, {})).toHaveLength(21);
    expect(filterRows(all, { text: 'guajataca' }).map((r) => r.id).sort()).toEqual(['USGS-50010500', 'USGS-50010500', 'USGS-50011000', 'USGS-50011000']);
    expect(filterRows(all, { text: '  50075000 ' }).map((r) => r.code).sort()).toEqual([FLOW, STAGE]);
    expect(filterRows(all, { code: STAGE })).toHaveLength(10);
    expect(filterRows(all, { code: FLOW })).toHaveLength(11);
    expect(filterRows(all, { state: 'SILENT' })).toHaveLength(7);
    const together = filterRows(all, { text: 'rio', code: FLOW, state: 'REPORTING' });
    expect(together.map((r) => r.id)).toEqual(['USGS-50064200', 'USGS-50010500']);
    expect(together.every((r) => r.code === FLOW && r.state === 'REPORTING' && /rio/i.test(r.name))).toBe(true);
    expect(filterRows(all, { text: 'no such gauge' })).toEqual([]);
  });

  it('filters a row with no name by its identifier, without failing', () => {
    expect(filterRows([{ id: 'USGS-50010500', name: null, code: FLOW, state: 'REPORTING' }], { text: '5001' })).toHaveLength(1);
    expect(filterRows([{ id: 'USGS-50010500', name: null, code: FLOW, state: 'REPORTING' }], { text: 'lares' })).toHaveLength(0);
  });

  it('says how many are shown, of how many', () => {
    expect(filterCountText(21, 21)).toBe('Showing all 21 rows.');
    expect(filterCountText(4, 21)).toBe('Showing 4 of 21 rows.');
    expect(filterCountText(1, 1)).toBe('Showing all 1 row.');
    expect(filterCountText(0, 21)).toBe('No row matches.');
  });

  it('orders by name (as read), or by newest reading first with the rows that have no reading last, without changing the list it was given', () => {
    const rows = result.rows;
    const before = rows.map((r) => `${r.id}|${r.code}`);
    expect(sortRows(rows, 'name').map((r) => `${r.id}|${r.code}`)).toEqual(before);
    const newest = sortRows(rows, 'newest');
    const times = newest.map((r) => r.instantaneous?.timeMs ?? -Infinity);
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(newest).toHaveLength(21);
    expect(rows.map((r) => `${r.id}|${r.code}`)).toEqual(before);
    expect(sortRows(rows, 'whatever')).toEqual(rows);
  });

  it('keeps rows read at the same time in the order they were read (the real answer has four rows at 14:45)', () => {
    const newest = sortRows(result.rows, 'newest');
    const at = (r) => r.instantaneous.timeMs;
    const top = at(newest[0]);
    expect(result.rows.filter((r) => at(r) === top).length).toBeGreaterThan(1);
    expect(newest.filter((r) => at(r) === top).map((r) => `${r.id}|${r.code}`)).toEqual(result.rows.filter((r) => at(r) === top).map((r) => `${r.id}|${r.code}`));
  });

  it('SYNTHETIC: a reading at the very start of the epoch is a reading, and sorts before a row with none', () => {
    const none = { id: 'USGS-1', name: 'A', code: FLOW, instantaneous: null };
    const epoch = { id: 'USGS-2', name: 'B', code: FLOW, instantaneous: { timeMs: 0 } };
    expect(sortRows([none, epoch], 'newest').map((r) => r.name)).toEqual(['B', 'A']);
    expect(sortRows([none, { ...none, name: 'C' }], 'newest').map((r) => r.name)).toEqual(['A', 'C']);
  });

  it('SYNTHETIC: puts a row with no latest reading after every row that has one', () => {
    const a = { id: 'USGS-1', name: 'A', code: FLOW, instantaneous: null };
    const b = { id: 'USGS-2', name: 'B', code: FLOW, instantaneous: { timeMs: 5 } };
    const c = { id: 'USGS-3', name: 'C', code: FLOW, instantaneous: { timeMs: 9 } };
    expect(sortRows([a, b, c], 'newest').map((r) => r.name)).toEqual(['C', 'B', 'A']);
  });
});
