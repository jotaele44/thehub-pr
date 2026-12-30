import { describe, expect, it, vi } from 'vitest';
import usg from './fixtures/usgsGauges.json';
import {
  DAILY_DAYS, DAILY_LIMIT, GAUGES_CONTRACT, GAUGE_NOTES, LATEST_LIMIT, NAMES_CHUNK, OGC_BASE, PARAMETERS, PR_BBOX, REPORTING_HOURS,
  assemble, dailyUrl, latestUrl, loadGauges, namesUrl, parseDaily, parseLatest, parseNames,
} from './gauges';

// P7-F: the gauges reader. It is held to REAL answers of the U.S. Geological Survey's Water Data API, frozen (public domain; see the fixture's `about`), and its expectations
// are read off those answers by hand; the branches the real answers do not reach (a daily mean with no latest reading, a clock ahead, the row cap, the failure states, a
// value that is not a number) are driven with answers built here from a real row and named SYNTHETIC.
const NOW = new Date(usg.retrievedAt);
const HOUR = 3_600_000;
const ok = (body) => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => body });
const failWith = (status, statusText = '', headers = {}) => ({ ok: false, status, statusText, headers: { get: (name) => headers[name.toLowerCase()] ?? null }, json: async () => ({}) });
const notJson = () => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => { throw new SyntaxError('Unexpected token <'); } });

const latestOf = (id, code) => usg.latest.features.filter((f) => f.properties.monitoring_location_id === id && f.properties.parameter_code === code);
const clone = (x) => JSON.parse(JSON.stringify(x));
// SYNTHETIC: a real latest row with some of its properties (or the feature itself) replaced
const row = (props = {}, base = latestOf('USGS-50010500', '00060')[0], feature = {}) => ({ ...clone(base), ...feature, properties: { ...clone(base.properties), ...props } });
const envelope = (features, extra = {}) => ({ type: 'FeatureCollection', features, numberReturned: features.length, timeStamp: usg.retrievedAt, links: [], ...extra });
// SYNTHETIC: a real daily row with some properties replaced
const dailyBase = usg.daily.features.find((f) => f.properties.monitoring_location_id === 'USGS-50010500' && f.properties.parameter_code === '00060' && f.properties.time === '2026-12-29');
const drow = (props = {}) => ({ ...clone(dailyBase), properties: { ...clone(dailyBase.properties), ...props } });

// a fetch that answers by address; `over` replaces an answer (a body, an Error, a response object or a function of the url)
const plan = (over = {}) => {
  const calls = [];
  const fn = vi.fn(async (url, init) => {
    calls.push({ url, init });
    const key = url.includes('/latest-continuous/') ? 'latest' : url.includes('/daily/') ? 'daily' : url.includes('/monitoring-locations/') ? 'names' : 'other';
    const answer = key in over ? over[key] : usg[key];
    const a = typeof answer === 'function' ? answer(url) : answer;
    if (a instanceof Error || a instanceof DOMException) throw a;
    if (a && typeof a.ok === 'boolean' && typeof a.json === 'function') return a;
    return ok(a);
  });
  fn.calls = calls;
  return fn;
};
const load = (over, options = {}) => loadGauges({ fetchImpl: plan(over), now: NOW, ...options });
const headerOf = (result) => result.reads.latest.retryAfter;
const rowOf = (result, id, code) => result.rows.find((r) => r.id === id && r.code === code);

describe('what it asks', () => {
  it('asks the three addresses the fixture records, byte for byte', () => {
    expect(latestUrl()).toBe(usg.source.urls.latest);
    expect(dailyUrl(NOW)).toBe(usg.source.urls.daily);
    const ids = Object.keys(usg.selected);
    expect(namesUrl(ids)).toBe(usg.source.urls.names);
  });

  it('asks for the two parameters in ONE comma-separated value (a repeated parameter keeps only the last), a fixed box, and nothing about the person', () => {
    for (const url of [latestUrl(), dailyUrl(NOW)]) {
      expect(url.startsWith(`${OGC_BASE}/`)).toBe(true);
      expect(url.match(/parameter_code=/g)).toHaveLength(1);
      expect(url).toContain('parameter_code=00060,00065');
      expect(url).toContain(`bbox=${PR_BBOX}`);
      expect(url).toContain('f=json');
    }
    expect(PR_BBOX).toBe('-67.95,17.70,-65.20,18.70');
    expect(latestUrl()).toContain(`limit=${LATEST_LIMIT}`);
    expect(dailyUrl(NOW)).toContain(`limit=${DAILY_LIMIT}`);
    expect(dailyUrl(NOW)).toContain('statistic_id=00003');
    expect(PARAMETERS.map((p) => p.code)).toEqual(['00060', '00065']);
  });

  it('starts the daily window DAILY_DAYS days back in UTC, across a month, a year and a leap day', () => {
    expect(DAILY_DAYS).toBe(3);
    expect(dailyUrl(new Date('2027-01-01T00:30:00Z'))).toContain('time=2026-12-29/..');
    expect(dailyUrl(new Date('2026-12-30T23:59:59Z'))).toContain('time=2026-12-27/..');
    expect(dailyUrl(new Date('2028-03-02T10:00:00Z'))).toContain('time=2028-02-28/..');
    expect(dailyUrl(new Date('2026-03-02T10:00:00Z'))).toContain('time=2026-02-27/..');
  });

  it('asks for the names with `id=` (monitoring_location_id is a 400 on this collection), as a comma list, sorted and without repeats, with only the properties it shows', () => {
    const url = namesUrl(['USGS-50075000', 'USGS-50010500', 'USGS-50010500']);
    expect(url).toBe(`${OGC_BASE}/monitoring-locations/items?id=USGS-50010500,USGS-50075000&properties=id,monitoring_location_name,site_type_code,site_type&f=json&limit=1000`);
    expect(url).not.toContain('monitoring_location_id');
  });

  it('refuses an identifier that is not a USGS monitoring location (nothing is put in an address that was not read from an answer first)', () => {
    expect(() => namesUrl(['USGS-50010500&x=1'])).toThrow(RangeError);
    expect(() => namesUrl(['NWIS-50010500'])).toThrow(RangeError);
    expect(() => namesUrl(['USGS-12'])).toThrow(RangeError);
    expect(() => namesUrl([''])).toThrow(RangeError);
  });
});

describe('the latest readings, from the real answer', () => {
  const got = parseLatest(usg.latest);
  const find = (id, code) => got.rows.filter((r) => r.id === id && r.code === code);

  it('reads every row of the answer, rejecting and repeating nothing', () => {
    expect(got.rows).toHaveLength(22);
    expect(got.rejected).toBe(0);
    expect(got.duplicates).toBe(0);
    expect(got.unexpectedUnits).toEqual([]);
    expect(got.truncated).toBe(false);
  });

  it('keeps a value as the service wrote it (its digits are its precision), and the number beside it', () => {
    const [flow] = find('USGS-50061000', '00060');
    expect(flow).toMatchObject({ raw: '9.00', value: 9, valueState: 'VALUE', unit: 'ft^3/s', key: 'streamflow', approval: 'APPROVED' });
    const [stage] = find('USGS-50010500', '00065');
    expect(stage).toMatchObject({ raw: '7.86', value: 7.86, key: 'gageHeight', unit: 'ft', approval: 'PROVISIONAL', approvalGiven: 'Provisional', qualifiers: [] });
    expect(find('USGS-182827067040500', '00065')[0].raw).toBe('404.88');
  });

  it('reads a null value as NO VALUE with its reason, never as 0', () => {
    for (const code of ['00060', '00065']) {
      const [r] = find('USGS-50106100', code);
      expect(r).toMatchObject({ raw: null, value: null, valueState: 'NO_VALUE', qualifiers: ['EQUIP'] });
    }
    expect(find('USGS-50148890', '00060')[0]).toMatchObject({ value: null, valueState: 'NO_VALUE', qualifiers: ['RATINGDEV'] });
    expect(find('USGS-50038100', '00060')[0].qualifiers).toEqual(['DISCONTINUED']);
  });

  it('keeps the qualifier codes as the service gives them, and the time as an instant', () => {
    expect(find('USGS-50031200', '00060')[0]).toMatchObject({ raw: '134', approval: 'APPROVED', qualifiers: ['ESTIMATED'], time: '2017-10-02T11:15:00+00:00', timeMs: Date.parse('2017-10-02T11:15:00Z') });
    expect(find('USGS-50075000', '00060')[0].timeMs).toBe(Date.parse('2025-07-16T14:30:00Z'));
  });

  it('reads the position of a row from its own point, as latitude and longitude', () => {
    const r = find('USGS-50010500', '00060')[0];
    const f = latestOf('USGS-50010500', '00060')[0];
    expect(r.longitude).toBe(f.geometry.coordinates[0]);
    expect(r.latitude).toBe(f.geometry.coordinates[1]);
  });

  it('keeps both series of a gauge and a parameter that has two (one is dead since 2010)', () => {
    const series = find('USGS-50011000', '00060');
    expect(series.map((s) => s.raw).sort()).toEqual(['47.4', '69.0']);
    expect(new Set(series.map((s) => s.seriesId)).size).toBe(2);
  });

  describe('SYNTHETIC: answers that are not what the service gave', () => {
    const one = (props, feature) => parseLatest(envelope([row(props, undefined, feature)]));

    it('reads a value that is not a number as UNREADABLE, never as 0', () => {
      for (const bad of ['abc', '', ' ', '-999999', '-999999.0', 'NaN', 'Infinity', '1,5', '--1', '1e', true, {}]) {
        const r = one({ value: bad }).rows[0];
        expect(r.valueState, JSON.stringify(bad)).toBe('UNREADABLE');
        expect(r.value).toBeNull();
      }
    });

    it('reads a number given as a JSON number, a negative number and a zero for what they are', () => {
      expect(one({ value: 5 }).rows[0]).toMatchObject({ value: 5, raw: '5', valueState: 'VALUE' });
      expect(one({ value: '-1.5' }).rows[0]).toMatchObject({ value: -1.5, raw: '-1.5', valueState: 'VALUE' });
      expect(one({ value: '0.00' }).rows[0]).toMatchObject({ value: 0, raw: '0.00', valueState: 'VALUE' });
    });

    it('withholds a value in a unit it does not read, and says which', () => {
      const got2 = one({ unit_of_measure: 'm^3/s' });
      expect(got2.rows[0]).toMatchObject({ value: null, valueState: 'UNIT_UNEXPECTED', unitUnexpected: 'm^3/s' });
      expect(got2.unexpectedUnits).toEqual(['m^3/s']);
      expect(one({ parameter_code: '00065', unit_of_measure: 'ft^3/s' }).rows[0].valueState).toBe('UNIT_UNEXPECTED');
    });

    it('rejects, and counts, a row that is not a reading of the two parameters, of a USGS location, with a time and a series', () => {
      const cases = [
        { parameter_code: '00010' }, { parameter_code: null }, { monitoring_location_id: 'USGS-12' }, { monitoring_location_id: 'NWIS-50010500' },
        { monitoring_location_id: 'USGS-50010500 ' }, { monitoring_location_id: 12345678 }, { time: 'yesterday' }, { time: null }, { time: undefined },
        { time_series_id: null }, { time_series_id: '' },
      ];
      for (const props of cases) {
        const r = one(props);
        expect(r.rows, JSON.stringify(props)).toEqual([]);
        expect(r.rejected, JSON.stringify(props)).toBe(1);
      }
      expect(parseLatest(envelope([{ type: 'Feature', geometry: null }, null, 7, row()])).rejected).toBe(3);
    });

    it('reads an approval it does not know as UNKNOWN, with what was given, and never as approved', () => {
      expect(one({ approval_status: 'Estimated' }).rows[0]).toMatchObject({ approval: 'UNKNOWN', approvalGiven: 'Estimated' });
      expect(one({ approval_status: null }).rows[0]).toMatchObject({ approval: 'UNKNOWN', approvalGiven: null });
      expect(one({ approval_status: 'approved' }).rows[0].approval).toBe('UNKNOWN');
    });

    it('rejects a row whose qualifier it cannot read (it could be hiding why the value is unreliable), and reads none as none', () => {
      expect(one({ qualifier: 'EQUIP' }).rejected).toBe(1);
      expect(one({ qualifier: [1] }).rejected).toBe(1);
      expect(one({ qualifier: {} }).rejected).toBe(1);
      expect(one({ qualifier: null }).rows[0].qualifiers).toEqual([]);
      expect(one({ qualifier: undefined }).rows[0].qualifiers).toEqual([]);
      expect(one({ qualifier: ['EQUIP', 'ESTIMATED'] }).rows[0].qualifiers).toEqual(['EQUIP', 'ESTIMATED']);
    });

    it('keeps the position null when the row has none, and keeps the row', () => {
      expect(one({}, { geometry: null }).rows[0]).toMatchObject({ latitude: null, longitude: null, valueState: 'VALUE' });
      expect(one({}, { geometry: { type: 'Point', coordinates: ['x', 1] } }).rows[0].longitude).toBeNull();
    });

    it('counts a series that repeats and keeps the first', () => {
      const a = row({ value: '1.0' });
      const b = row({ value: '2.0' });
      const r = parseLatest(envelope([a, b]));
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].raw).toBe('1.0');
      expect(r.duplicates).toBe(1);
    });

    it('refuses an answer that has no list of readings', () => {
      for (const body of [null, undefined, 7, 'x', {}, { features: null }, { features: {} }]) expect(() => parseLatest(body), JSON.stringify(body)).toThrow(RangeError);
    });

    it('says the list may be cut short when it is exactly as long as the limit asked for, not before', () => {
      const many = (n) => envelope(Array.from({ length: n }, (_, i) => row({ monitoring_location_id: `USGS-${String(50000000 + i)}`, time_series_id: `s${i}` })));
      expect(parseLatest(many(LATEST_LIMIT - 1)).truncated).toBe(false);
      expect(parseLatest(many(LATEST_LIMIT)).truncated).toBe(true);
      expect(parseLatest(many(LATEST_LIMIT)).rows).toHaveLength(LATEST_LIMIT);
    });
  });
});

describe('the daily means, from the real answer', () => {
  const got = parseDaily(usg.daily);

  it('reads every row of the answer', () => {
    expect(got.rows).toHaveLength(33);
    expect(got.rejected).toBe(0);
    expect(got.duplicates).toBe(0);
    expect(got.truncated).toBe(false);
  });

  it('keeps the date as the service gave it (a date, not an instant: no time zone is applied) and the value as written', () => {
    const r = got.rows.find((x) => x.id === 'USGS-50010500' && x.code === '00065' && x.date === '2026-12-29');
    expect(r).toMatchObject({ raw: '7.87', value: 7.87, valueState: 'VALUE', approval: 'PROVISIONAL', unit: 'ft', qualifiers: [] });
    expect(got.rows.find((x) => x.id === 'USGS-50010500' && x.code === '00065' && x.date === '2026-12-27').raw).toBe('7.90');
  });

  it('reads a daily null as NO VALUE with its qualifier', () => {
    const rows = got.rows.filter((x) => x.id === 'USGS-50106100');
    expect(rows).toHaveLength(6);
    for (const r of rows) expect(r).toMatchObject({ value: null, valueState: 'NO_VALUE', qualifiers: ['EQUIP'] });
  });

  describe('SYNTHETIC', () => {
    const one = (props) => parseDaily(envelope([drow(props)]));
    it('rejects a row whose date is not a real calendar date written as YYYY-MM-DD', () => {
      for (const date of ['2026-13-40', '2026-02-30', '2026-12-29T00:00:00Z', '12/29/2026', '2026-1-5', 'today', null, 20261229]) {
        expect(one({ time: date }).rejected, String(date)).toBe(1);
      }
      expect(one({ time: '2028-02-29' }).rows).toHaveLength(1);
    });
    it('rejects a row that is not the daily mean it asked for', () => {
      expect(one({ statistic_id: '00001' }).rejected).toBe(1);
      expect(one({ statistic_id: '00003' }).rows).toHaveLength(1);
    });
    it('counts a repeated gauge, parameter and date and keeps the first', () => {
      const r = parseDaily(envelope([drow({ value: '1.0' }), drow({ value: '2.0', time_series_id: 'other' })]));
      expect(r.rows).toHaveLength(1);
      expect(r.rows[0].raw).toBe('1.0');
      expect(r.duplicates).toBe(1);
    });
    it('reads a value that is not a number as UNREADABLE and a value in another unit as withheld', () => {
      expect(one({ value: 'Ice' }).rows[0]).toMatchObject({ value: null, valueState: 'UNREADABLE' });
      expect(one({ unit_of_measure: 'm' }).rows[0]).toMatchObject({ value: null, valueState: 'UNIT_UNEXPECTED' });
    });
    it('refuses an answer with no list, and says when it is as long as its limit', () => {
      expect(() => parseDaily({})).toThrow(RangeError);
      const many = envelope(Array.from({ length: DAILY_LIMIT }, (_, i) => drow({ monitoring_location_id: `USGS-${String(50000000 + i)}`, time_series_id: `d${i}` })));
      expect(parseDaily(many).truncated).toBe(true);
    });
  });
});

describe('the names, from the real answer', () => {
  const got = parseNames(usg.names);

  it('reads the name and the site type as the service labels them, and the position', () => {
    expect(Object.keys(got.names).sort()).toEqual(Object.keys(usg.selected).sort());
    expect(got.names['USGS-50010500']).toMatchObject({ name: 'Rio Guajataca at Lares, PR', siteTypeCode: 'ST', siteType: 'Stream' });
    expect(got.names['USGS-182827067040500']).toMatchObject({ siteTypeCode: 'LK', siteType: 'Lake, Reservoir, Impoundment' });
    expect(got.names['USGS-50011000'].siteType).toBe('Canal');
    expect(got.rejected).toBe(0);
  });

  it('SYNTHETIC: gives no name where the service gave none, rejects what is not a location, and counts a repeat', () => {
    const f = (props) => ({ type: 'Feature', geometry: null, properties: { id: 'USGS-50010500', monitoring_location_name: 'A', site_type_code: 'ST', site_type: 'Stream', ...props } });
    expect(parseNames(envelope([f({ monitoring_location_name: null })])).names['USGS-50010500'].name).toBeNull();
    expect(parseNames(envelope([f({ monitoring_location_name: '   ' })])).names['USGS-50010500'].name).toBeNull();
    expect(parseNames(envelope([f({ site_type: undefined })])).names['USGS-50010500'].siteType).toBeNull();
    expect(parseNames(envelope([f({ id: 'x' })])).rejected).toBe(1);
    const twice = parseNames(envelope([f({}), f({ monitoring_location_name: 'B' })]));
    expect(twice.names['USGS-50010500'].name).toBe('A');
    expect(twice.duplicates).toBe(1);
    expect(() => parseNames({})).toThrow(RangeError);
  });
});

describe('putting the reads together, from the real answers', () => {
  const result = parseAll();
  function parseAll() {
    return assemble({ latest: parseLatest(usg.latest), daily: parseDaily(usg.daily), names: parseNames(usg.names) }, NOW.getTime());
  }

  it('makes one row for each gauge and parameter (21 of them), sorted by name then parameter', () => {
    expect(result.rows).toHaveLength(21);
    expect(result.rows[0]).toMatchObject({ id: 'USGS-50011000', code: '00060', name: 'Canal de Derivacion at Lago de Guajataca, PR' });
    expect(result.rows[1]).toMatchObject({ id: 'USGS-50011000', code: '00065' });
    const names = result.rows.map((r) => r.name.toLowerCase());
    expect(names).toEqual([...names].sort());
  });

  it('counts the rows by state, and the gauges that have a value from the last 48 hours', () => {
    expect(REPORTING_HOURS).toBe(48);
    expect(result.counts).toEqual({ rows: 21, gauges: 12, rowsReporting: 11, rowsSilent: 7, rowsNoValue: 3, rowsNoInstantaneous: 0, gaugesReporting: 7 });
  });

  it('shows a reporting gauge with its provisional reading and its newest daily mean beside it, as two different statistics', () => {
    const r = rowOf(result, 'USGS-50010500', '00060');
    expect(r.state).toBe('REPORTING');
    expect(r.instantaneous).toMatchObject({ raw: '0.92', approval: 'PROVISIONAL', time: '2026-12-30T14:15:00+00:00' });
    expect(r.instantaneous.ageMs).toBe(Date.parse('2026-12-30T15:01:00Z') - Date.parse('2026-12-30T14:15:00Z'));
    expect(r.daily).toMatchObject({ date: '2026-12-29', raw: '1.01', approval: 'PROVISIONAL' });
    expect(r).toMatchObject({ name: 'Rio Guajataca at Lares, PR', siteType: 'Stream', unit: 'ft^3/s', label: 'Streamflow' });
  });

  it('shows a gauge that stopped reporting as SILENT with its last value and time (Rio Icacos, silent since 2025-07-16)', () => {
    for (const code of ['00060', '00065']) {
      const r = rowOf(result, 'USGS-50075000', code);
      expect(r.state).toBe('SILENT');
      expect(r.instantaneous.time).toBe('2025-07-16T14:30:00+00:00');
      expect(r.daily).toBeNull();
    }
    expect(rowOf(result, 'USGS-50075000', '00060').instantaneous.raw).toBe('6.44');
  });

  it('shows a reading with no value as NO VALUE when recent (EQUIP) and, when old, as silent without a value (DISCONTINUED)', () => {
    const recent = rowOf(result, 'USGS-50106100', '00060');
    expect(recent.state).toBe('NO_VALUE');
    expect(recent.instantaneous).toMatchObject({ raw: null, value: null, qualifiers: ['EQUIP'] });
    expect(recent.daily).toMatchObject({ date: '2026-12-29', raw: null, valueState: 'NO_VALUE', qualifiers: ['EQUIP'] });
    const old = rowOf(result, 'USGS-50038100', '00065');
    expect(old.state).toBe('SILENT');
    expect(old.instantaneous).toMatchObject({ raw: null, qualifiers: ['DISCONTINUED'] });
    expect(rowOf(result, 'USGS-50148890', '00060').state).toBe('NO_VALUE');
    expect(rowOf(result, 'USGS-50148890', '00060').daily).toBeNull();
    expect(rowOf(result, 'USGS-50148890', '00065').state).toBe('REPORTING');
  });

  it('shows the live series of a parameter that has two, and says there is another (last reported 2010-10-01)', () => {
    const r = rowOf(result, 'USGS-50011000', '00060');
    expect(r.state).toBe('REPORTING');
    expect(r.instantaneous.raw).toBe('47.4');
    expect(r.seriesCount).toBe(2);
    expect(r.otherSeries).toHaveLength(1);
    expect(r.otherSeries[0]).toMatchObject({ raw: '69.0', time: '2010-10-01T03:45:00+00:00', approval: 'APPROVED' });
    expect(r.daily).toMatchObject({ date: '2026-12-29', raw: '47.5' });
    expect(rowOf(result, 'USGS-50011000', '00065').seriesCount).toBe(1);
  });

  it('shows an APPROVED value as approved and keeps its qualifier (an estimate), without calling it current', () => {
    const r = rowOf(result, 'USGS-50031200', '00060');
    expect(r).toMatchObject({ state: 'SILENT' });
    expect(r.instantaneous).toMatchObject({ raw: '134', approval: 'APPROVED', qualifiers: ['ESTIMATED'] });
  });

  it('gives a gage height as a number of feet that belongs to its own gauge (a lake reads 404.88 ft)', () => {
    expect(rowOf(result, 'USGS-182827067040500', '00065').instantaneous.raw).toBe('404.88');
  });

  describe('SYNTHETIC: the states the real answers do not reach', () => {
    const build = (latestRows, dailyRows = [], names = {}, nowMs = NOW.getTime()) => assemble(
      { latest: parseLatest(envelope(latestRows)), daily: parseDaily(envelope(dailyRows)), names: { names, rejected: 0, duplicates: 0 } }, nowMs,
    );

    it('keeps a daily mean that has no latest reading as a row of its own, not dropped (a real gauge does this: USGS-50113950 gage height)', () => {
      const r = build([row()], [drow({ monitoring_location_id: 'USGS-50113950', parameter_code: '00065', unit_of_measure: 'ft', value: '2.5' })]);
      const lone = r.rows.find((x) => x.id === 'USGS-50113950');
      expect(lone).toMatchObject({ state: 'NO_INSTANTANEOUS', instantaneous: null, seriesCount: 0, name: null });
      expect(lone.daily).toMatchObject({ raw: '2.5', date: '2026-12-29' });
      // the other row is a real reading 46 minutes old, so it reports; the lone daily mean is neither a reading nor silent
      expect(r.counts).toMatchObject({ rows: 2, gauges: 2, rowsNoInstantaneous: 1, rowsReporting: 1, rowsSilent: 0, rowsNoValue: 0, gaugesReporting: 1 });
    });

    it('draws the line at 48 hours: exactly 48 h old is reporting, a second more is silent', () => {
      const at = (ms) => new Date(NOW.getTime() - ms).toISOString().replace('.000Z', '+00:00');
      expect(build([row({ time: at(48 * HOUR) })]).rows[0].state).toBe('REPORTING');
      expect(build([row({ time: at(48 * HOUR + 1000) })]).rows[0].state).toBe('SILENT');
      expect(build([row({ time: at(0) })]).rows[0].state).toBe('REPORTING');
    });

    it('says a reading whose time is ahead of this browser\'s clock is ahead (and does not call it silent or negative)', () => {
      const ahead = new Date(NOW.getTime() + 2 * HOUR).toISOString().replace('.000Z', '+00:00');
      const r = build([row({ time: ahead })]).rows[0];
      expect(r.state).toBe('REPORTING');
      expect(r.instantaneous.ahead).toBe(true);
      const near = new Date(NOW.getTime() + 10 * 60_000).toISOString().replace('.000Z', '+00:00');
      expect(build([row({ time: near })]).rows[0].instantaneous.ahead).toBe(false);
    });

    it('lets the newest daily row speak even when it has no value (it does not fall back to an older number)', () => {
      const r = build([row()], [drow({ time: '2026-12-28', value: '9.9' }), drow({ time: '2026-12-29', value: null, qualifier: ['EQUIP'] })]);
      expect(r.rows[0].daily).toMatchObject({ date: '2026-12-29', raw: null, valueState: 'NO_VALUE', qualifiers: ['EQUIP'] });
    });

    it('picks the newest series as the reading, whichever order they come in, and breaks a tie by the series id', () => {
      const old = row({ time: '2010-10-01T03:45:00+00:00', value: '69.0', time_series_id: 'b' });
      const live = row({ time: '2026-12-30T13:45:00+00:00', value: '47.4', time_series_id: 'a' });
      expect(build([old, live]).rows[0].instantaneous.raw).toBe('47.4');
      expect(build([live, old]).rows[0].instantaneous.raw).toBe('47.4');
      const t1 = row({ value: '1.0', time_series_id: 'b' });
      const t2 = row({ value: '2.0', time_series_id: 'a' });
      expect(build([t1, t2]).rows[0].instantaneous.raw).toBe(build([t2, t1]).rows[0].instantaneous.raw);
    });

    it('says a name was not given where the names have none, and still lists the row', () => {
      const r = build([row()], [], {});
      expect(r.rows[0]).toMatchObject({ name: null, siteType: null, siteTypeCode: null });
    });

    it('counts a gauge as reporting once, however many of its rows are', () => {
      const r = build([row(), row({ parameter_code: '00065', unit_of_measure: 'ft', time_series_id: 'x2' })]);
      expect(r.counts).toMatchObject({ rows: 2, gauges: 1, rowsReporting: 2, gaugesReporting: 1 });
    });

    it('does not count a reading without a value as a gauge that has a value', () => {
      const r = build([row({ value: null, qualifier: ['EQUIP'] })]);
      expect(r.counts).toMatchObject({ rowsNoValue: 1, rowsReporting: 0, gaugesReporting: 0 });
    });

    it('withholds the value of a reading in an unexpected unit and counts it as having no usable value', () => {
      const r = build([row({ unit_of_measure: 'm^3/s' })]).rows[0];
      expect(r.instantaneous.valueState).toBe('UNIT_UNEXPECTED');
      expect(r.state).toBe('NO_VALUE');
    });
  });
});

describe('reading the three addresses', () => {
  it('makes the latest and the daily reads first and the names read after them, GET only, with no credentials and no custom header', async () => {
    const fetchImpl = plan();
    const controller = new AbortController();
    const result = await loadGauges({ fetchImpl, now: NOW, signal: controller.signal });
    expect(result.state).toBe('OK');
    expect(fetchImpl.calls).toHaveLength(3);
    expect(fetchImpl.calls.slice(0, 2).map((c) => c.url).sort()).toEqual([dailyUrl(NOW), latestUrl()].sort());
    expect(fetchImpl.calls[2].url).toBe(usg.source.urls.names);
    for (const { init } of fetchImpl.calls) {
      expect(init).toEqual({ signal: controller.signal, credentials: 'omit' });
      expect(init.headers).toBeUndefined();
      expect(init.method).toBeUndefined();
    }
  });

  it('returns the contract, when it was read, the addresses, the state of each read and the rows, all frozen', async () => {
    const result = await load();
    expect(result).toMatchObject({ contract: GAUGES_CONTRACT, state: 'OK', retrievedAt: NOW.toISOString() });
    expect(result.urls).toEqual({ latest: latestUrl(), daily: dailyUrl(NOW), names: [usg.source.urls.names] });
    expect(result.reads.latest).toMatchObject({ state: 'OK', truncated: false, rejected: 0, duplicates: 0 });
    expect(result.reads.daily).toMatchObject({ state: 'OK', truncated: false, rejected: 0 });
    expect(result.reads.names).toMatchObject({ state: 'OK', missing: 0, rejected: 0 });
    expect(result.rows).toHaveLength(21);
    expect(result.counts.gaugesReporting).toBe(7);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.rows)).toBe(true);
    expect(Object.isFrozen(result.rows[0])).toBe(true);
    expect(Object.isFrozen(result.reads.latest)).toBe(true);
  });

  it('does not ask for names when the latest read has no readings, and says so (an empty answer is not a failure)', async () => {
    const fetchImpl = plan({ latest: envelope([]), daily: envelope([]) });
    const result = await loadGauges({ fetchImpl, now: NOW });
    expect(result.state).toBe('OK');
    expect(result.rows).toEqual([]);
    expect(result.counts).toMatchObject({ rows: 0, gauges: 0, gaugesReporting: 0 });
    expect(fetchImpl.calls).toHaveLength(2);
    expect(result.reads.names.state).toBe('SKIPPED');
  });

  it('asks for the names in chunks of NAMES_CHUNK identifiers, so no address grows with the island', async () => {
    const rows = Array.from({ length: 450 }, (_, i) => row({ monitoring_location_id: `USGS-${String(50000000 + i)}`, time_series_id: `s${i}` }));
    const namesFor = (url) => {
      const ids = new URL(url).searchParams.get('id').split(',');
      return envelope(ids.map((id) => ({ type: 'Feature', geometry: null, properties: { id, monitoring_location_name: `Gauge ${id}`, site_type_code: 'ST', site_type: 'Stream' } })));
    };
    const fetchImpl = plan({ latest: envelope(rows), daily: envelope([]), names: namesFor });
    const result = await loadGauges({ fetchImpl, now: NOW });
    expect(NAMES_CHUNK).toBe(200);
    const nameCalls = fetchImpl.calls.filter((c) => c.url.includes('/monitoring-locations/'));
    expect(nameCalls.map((c) => new URL(c.url).searchParams.get('id').split(',').length)).toEqual([200, 200, 50]);
    expect(result.urls.names).toHaveLength(3);
    expect(result.rows).toHaveLength(450);
    expect(result.rows.every((r) => r.name !== null)).toBe(true);
  });

  describe('when a read fails', () => {
    it('shows no table when the latest read cannot be reached, says why, and makes no names read', async () => {
      const fetchImpl = plan({ latest: new TypeError('Failed to fetch') });
      const result = await loadGauges({ fetchImpl, now: NOW });
      expect(result.state).toBe('UNAVAILABLE');
      expect(result.rows).toBeNull();
      expect(result.counts).toBeNull();
      expect(result.reads.latest.state).toBe('UNAVAILABLE');
      expect(result.reads.latest.reason).toMatch(/could not be reached/i);
      expect(fetchImpl.calls.some((c) => c.url.includes('/monitoring-locations/'))).toBe(false);
      expect(result.reads.names.state).toBe('SKIPPED');
    });

    it('names an HTTP failure, a body that is not JSON, and an answer of another shape', async () => {
      const http = await load({ latest: failWith(503, 'Service Unavailable') });
      expect(http.reads.latest).toMatchObject({ state: 'UNAVAILABLE' });
      expect(http.reads.latest.reason).toMatch(/HTTP 503 Service Unavailable/);
      const text = await load({ latest: notJson() });
      expect(text.reads.latest.state).toBe('UNAVAILABLE');
      expect(text.reads.latest.reason).toMatch(/not JSON/i);
      const shape = await load({ latest: { type: 'FeatureCollection' } });
      expect(shape.state).toBe('UNAVAILABLE');
      expect(shape.reads.latest.state).toBe('SHAPE');
      expect(shape.reads.latest.reason).toMatch(/no list of readings/i);
    });

    it('says RATE LIMITED on an HTTP 429, with the Retry-After it gave when it is readable, and does not ask again', async () => {
      const fetchImpl = plan({ latest: failWith(429, 'Too Many Requests', { 'retry-after': '30' }) });
      const result = await loadGauges({ fetchImpl, now: NOW });
      expect(result.state).toBe('UNAVAILABLE');
      expect(result.reads.latest).toMatchObject({ state: 'RATE_LIMITED', retryAfter: '30' });
      expect(fetchImpl.calls).toHaveLength(2);
      expect(result.reads.latest.reason).toBe('The service answered HTTP 429 (too many requests); it asked for 30 seconds before another.');
      const bare = await load({ latest: failWith(429, 'Too Many Requests') });
      expect(bare.reads.latest).toMatchObject({ state: 'RATE_LIMITED', retryAfter: null });
      const dated = await load({ latest: failWith(429, 'Too Many Requests', { 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }) });
      expect(dated.reads.latest).toMatchObject({ state: 'RATE_LIMITED', retryAfter: 'Wed, 21 Oct 2026 07:28:00 GMT' });
      expect(dated.reads.latest.reason).toBe('The service answered HTTP 429 (too many requests); it gave “Wed, 21 Oct 2026 07:28:00 GMT” as the time to wait.');
      expect(headerOf(await load({ latest: failWith(429, 'x', { 'retry-after': 'z'.repeat(500) }) }))).toHaveLength(64);
      expect(headerOf(await load({ latest: failWith(429, 'x', { 'retry-after': '   ' }) }))).toBeNull();
      const headerless = await load({ latest: { ok: false, status: 429, statusText: 'x', json: async () => ({}) } });
      expect(headerless.reads.latest).toMatchObject({ state: 'RATE_LIMITED', retryAfter: null });
    });

    it('still shows the instantaneous readings when only the daily read fails, and says the daily means were not read', async () => {
      const result = await load({ daily: failWith(500, 'Internal Server Error') });
      expect(result.state).toBe('OK');
      expect(result.rows).toHaveLength(21);
      expect(result.rows.every((r) => r.daily === null)).toBe(true);
      expect(result.reads.daily.state).toBe('UNAVAILABLE');
      expect(result.reads.daily.reason).toMatch(/HTTP 500/);
    });

    it('still shows the rows with their identifiers when only the names read fails, and when it lacks some', async () => {
      const failed = await load({ names: failWith(500, 'Internal Server Error') });
      expect(failed.state).toBe('OK');
      expect(failed.rows.every((r) => r.name === null && r.siteType === null)).toBe(true);
      expect(failed.reads.names.state).toBe('UNAVAILABLE');
      const partial = clone(usg.names);
      partial.features = partial.features.filter((f) => f.properties.id !== 'USGS-50075000');
      const lacking = await load({ names: partial });
      expect(lacking.reads.names).toMatchObject({ state: 'OK', missing: 1 });
      expect(rowOf(lacking, 'USGS-50075000', '00060').name).toBeNull();
      expect(rowOf(lacking, 'USGS-50010500', '00060').name).toBe('Rio Guajataca at Lares, PR');
    });

    it('says the list may be cut short when the latest answer is as long as its limit', async () => {
      const rows = Array.from({ length: LATEST_LIMIT }, (_, i) => row({ monitoring_location_id: `USGS-${String(50000000 + i)}`, time_series_id: `s${i}` }));
      const result = await load({ latest: envelope(rows), daily: envelope([]), names: () => envelope([]) });
      expect(result.state).toBe('OK');
      expect(result.reads.latest.truncated).toBe(true);
    });

    it('reports a reading in a unit it does not read, in the read\'s own count', async () => {
      const bad = envelope([row({ unit_of_measure: 'm^3/s' }), ...usg.latest.features.slice(0, 1)]);
      const result = await load({ latest: bad });
      expect(result.reads.latest.unexpectedUnits).toEqual(['m^3/s']);
    });

    it('lets a cancelled read through as it is, and does not turn it into a failure', async () => {
      const controller = new AbortController();
      controller.abort();
      const aborted = new DOMException('The operation was aborted.', 'AbortError');
      await expect(loadGauges({ fetchImpl: plan({ latest: aborted }), now: NOW, signal: controller.signal })).rejects.toThrow(/aborted/i);
      const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
      await expect(loadGauges({ fetchImpl, now: NOW, signal: controller.signal })).rejects.toThrow();
    });
  });
});

describe('what the page says about all this', () => {
  it('says gage height belongs to its own gauge, what provisional means, and that nothing is stored or concluded', () => {
    const text = GAUGE_NOTES.join(' ');
    expect(Object.isFrozen(GAUGE_NOTES)).toBe(true);
    expect(text).toMatch(/gage height/i);
    expect(text).toMatch(/datum/i);
    expect(text).toMatch(/provisional/i);
    expect(text).toMatch(/not a forecast|observations/i);
  });
});

// ---- what the mutation checks found: boundaries and hostile shapes the first tests did not reach -----------------------------------------------------------------------------
const FLOW_CODE = '00060';
const idOf = (i) => `USGS-${String(50000000 + i)}`;
const rowsFor = (n) => Array.from({ length: n }, (_, i) => row({ monitoring_location_id: idOf(i), time_series_id: `s${i}` }));
const namesFor = (url) => {
  const ids = new URL(url).searchParams.get('id').split(',');
  return envelope(ids.map((id) => ({ type: 'Feature', geometry: null, properties: { id, monitoring_location_name: `Gauge ${id}`, site_type_code: 'ST', site_type: 'Stream' } })));
};
const namesCalls = (fetchImpl) => fetchImpl.calls.filter((c) => c.url.includes('/monitoring-locations/'));
const idsOfCall = (call) => new URL(call.url).searchParams.get('id').split(',');
const nameEntry = (name, extra = {}) => ({ name, siteTypeCode: 'ST', siteType: 'Stream', latitude: null, longitude: null, ...extra });
const put = (latestRows, names = {}, dailyRows = []) => assemble(
  { latest: parseLatest(envelope(latestRows)), daily: parseDaily(envelope(dailyRows)), names: { names, rejected: 0, duplicates: 0 } }, NOW.getTime(),
);
const isoAt = (ms) => new Date(NOW.getTime() + ms).toISOString().replace('.000Z', '+00:00');

describe('an identifier is a USGS monitoring location of 8 to 15 digits', () => {
  it('reads 8 and 15 digits and refuses 7 and 16, in a reading, a daily mean, a name and an address', () => {
    const fifteen = 'USGS-123456789012345';
    expect(parseLatest(envelope([row({ monitoring_location_id: 'USGS-12345678' })])).rows).toHaveLength(1);
    expect(parseLatest(envelope([row({ monitoring_location_id: fifteen })])).rows).toHaveLength(1);
    expect(parseLatest(envelope([row({ monitoring_location_id: 'USGS-1234567' })])).rejected).toBe(1);
    expect(parseLatest(envelope([row({ monitoring_location_id: 'USGS-1234567890123456' })])).rejected).toBe(1);
    expect(parseDaily(envelope([drow({ monitoring_location_id: 'USGS-1234567890123456' })])).rejected).toBe(1);
    const feature = (id) => ({ type: 'Feature', geometry: null, properties: { id, monitoring_location_name: 'A', site_type_code: 'ST', site_type: 'Stream' } });
    expect(Object.keys(parseNames(envelope([feature(fifteen)])).names)).toEqual([fifteen]);
    expect(parseNames(envelope([feature('USGS-1234567890123456')])).rejected).toBe(1);
    expect(() => namesUrl([fifteen])).not.toThrow();
    expect(() => namesUrl(['USGS-1234567890123456'])).toThrow(RangeError);
  });
});

describe('a value that is not a plain number', () => {
  const one = (props) => parseLatest(envelope([row(props)])).rows[0];
  it('is unreadable when it is a number that is not finite, or the service\'s "no data" number, and is never a value', () => {
    for (const bad of [NaN, Infinity, -Infinity, -999999, -999999.0]) {
      const r = one({ value: bad });
      expect(r.valueState, String(bad)).toBe('UNREADABLE');
      expect(r.value).toBeNull();
    }
    expect(one({ value: 12.5 })).toMatchObject({ valueState: 'VALUE', value: 12.5, raw: '12.5' });
  });

  it('names the unit it did not read as the service gave it, or says none was given, whatever else was given in its place', () => {
    expect(one({ unit_of_measure: 'm^3/s' }).unitUnexpected).toBe('m^3/s');
    for (const none of ['', null, undefined, 5, {}, ['ft']]) {
      const r = one({ unit_of_measure: none });
      expect(r.valueState, JSON.stringify(none)).toBe('UNIT_UNEXPECTED');
      expect(r.unitUnexpected).toBe('(none given)');
    }
  });

  it('lists the units it did not read once each, in order', () => {
    // read as m, cm, ft, m: neither the order they came in nor its reverse is the sorted one
    const a = row({ unit_of_measure: 'm', time_series_id: 'a' });
    const b = row({ unit_of_measure: 'cm', time_series_id: 'b' });
    const c = row({ unit_of_measure: 'ft', time_series_id: 'c' });
    const d = row({ unit_of_measure: 'm', time_series_id: 'd' });
    expect(parseLatest(envelope([a, b, c, d])).unexpectedUnits).toEqual(['cm', 'ft', 'm']);
    const daily = (unit, i) => drow({ unit_of_measure: unit, monitoring_location_id: idOf(i) });
    expect(parseDaily(envelope([daily('m', 1), daily('cm', 2), daily('ft', 3), daily('m', 4)])).unexpectedUnits).toEqual(['cm', 'ft', 'm']);
  });
});

describe('a row that is not a row', () => {
  const hostile = (good) => [{ type: 'Feature', geometry: null, properties: null }, null, 7, { properties: 'x' }, { properties: ['a'] }, good];
  it('is rejected, and counted, in every decoder, and does not stop the rows beside it from being read', () => {
    const latest = parseLatest(envelope(hostile(row())));
    expect(latest.rows).toHaveLength(1);
    expect(latest.rejected).toBe(5);
    const daily = parseDaily(envelope(hostile(drow())));
    expect(daily.rows).toHaveLength(1);
    expect(daily.rejected).toBe(5);
    const names = parseNames(envelope(hostile({ type: 'Feature', geometry: null, properties: { id: idOf(1), monitoring_location_name: 'A', site_type_code: 'ST', site_type: 'Stream' } })));
    expect(Object.keys(names.names)).toEqual([idOf(1)]);
    expect(names.rejected).toBe(5);
  });

  it('is rejected when a qualifier list holds anything that is not a string, even beside strings, in a reading and in a daily mean', () => {
    expect(parseLatest(envelope([row({ qualifier: ['EQUIP', 1] })])).rejected).toBe(1);
    expect(parseDaily(envelope([drow({ qualifier: ['EQUIP', null] })])).rejected).toBe(1);
    expect(parseDaily(envelope([drow({ qualifier: ['EQUIP', 'ESTIMATED'] })])).rows[0].qualifiers).toEqual(['EQUIP', 'ESTIMATED']);
  });

  it('reads the approval of a daily mean as it reads that of a reading: a label it knows, or UNKNOWN with what was given, and never approved', () => {
    expect(parseDaily(envelope([drow({ approval_status: 'Approved' })])).rows[0]).toMatchObject({ approval: 'APPROVED', approvalGiven: 'Approved' });
    expect(parseDaily(envelope([drow({ approval_status: 'Estimated' })])).rows[0]).toMatchObject({ approval: 'UNKNOWN', approvalGiven: 'Estimated' });
    for (const odd of [5, null, undefined, {}]) expect(parseDaily(envelope([drow({ approval_status: odd })])).rows[0]).toMatchObject({ approval: 'UNKNOWN', approvalGiven: null });
  });

  it('is rejected in a daily mean when its date is one that does not exist, including a year before 0100 (which a Date would read as 19xx)', () => {
    for (const date of ['0050-01-01', '0099-12-31', '2026-02-29', '2026-04-31', '2026-06-31', '2026-00-10', '2026-10-00']) expect(parseDaily(envelope([drow({ time: date })])).rejected, date).toBe(1);
    for (const date of ['2028-02-29', '2026-12-31', '2026-01-01', '0100-01-01']) expect(parseDaily(envelope([drow({ time: date })])).rows, date).toHaveLength(1);
  });
});

describe('the clock of this browser, and the order of the rows', () => {
  it('says a reading is ahead of the clock only when it is more than 15 minutes ahead: exactly 15 minutes is not', () => {
    const ahead = (ms) => put([row({ time: isoAt(ms) })]).rows[0].instantaneous.ahead;
    expect(ahead(15 * 60_000)).toBe(false);
    expect(ahead(15 * 60_000 + 1000)).toBe(true);
    expect(ahead(15 * 60_000 - 1000)).toBe(false);
    expect(ahead(-15 * 60_000)).toBe(false);
    expect(ahead(0)).toBe(false);
  });

  it('orders rows by name without regard to case, then by identifier, then flow before gage height, whatever order they were read in', () => {
    const stageOfA = row({ monitoring_location_id: idOf(1), parameter_code: '00065', unit_of_measure: 'ft', time_series_id: 'a2' });
    const flowOfA = row({ monitoring_location_id: idOf(1), time_series_id: 'a1' });
    const flowOfB = row({ monitoring_location_id: idOf(2), time_series_id: 'b1' });
    const same = put([flowOfB, stageOfA, flowOfA], { [idOf(1)]: nameEntry('Same'), [idOf(2)]: nameEntry('Same') });
    expect(same.rows.map((r) => `${r.id}|${r.code}`)).toEqual([`${idOf(1)}|00060`, `${idOf(1)}|00065`, `${idOf(2)}|00060`]);
    const cased = put([flowOfA, flowOfB], { [idOf(1)]: nameEntry('Zed'), [idOf(2)]: nameEntry('alpha') });
    expect(cased.rows.map((r) => r.name)).toEqual(['alpha', 'Zed']);
  });

  it('puts a row with no name where its identifier sorts, among the others', () => {
    const named = row({ monitoring_location_id: idOf(1), time_series_id: 'a' });
    const bare = row({ monitoring_location_id: idOf(5), time_series_id: 'b' });
    const result = put([named, bare], { [idOf(1)]: nameEntry('Zed') });
    expect(result.rows.map((r) => r.id)).toEqual([idOf(5), idOf(1)]);
    expect(result.rows[0].name).toBeNull();
  });

  it('gives a row the position of its latest reading, else the position of its location, else none', () => {
    const geo = { type: 'Point', coordinates: [-66.5, 18.25] };
    const here = put([row({}, undefined, { geometry: geo })], { [idOf(0)]: nameEntry('A') });
    expect(here.rows[0]).toMatchObject({ latitude: 18.25, longitude: -66.5 });
    const base = row();
    const id = base.properties.monitoring_location_id;
    const fromName = put([row({}, undefined, { geometry: null })], { [id]: nameEntry('A', { latitude: 18.5, longitude: -66.75 }) });
    expect(fromName.rows[0]).toMatchObject({ latitude: 18.5, longitude: -66.75 });
    const neither = put([row({}, undefined, { geometry: null })], { [id]: nameEntry('A') });
    expect(neither.rows[0]).toMatchObject({ latitude: null, longitude: null });
    const own = put([base], { [id]: nameEntry('A', { latitude: 1, longitude: 2 }) });
    expect(own.rows[0].latitude).toBe(base.geometry.coordinates[1]);
    const onlyDaily = put([], { [id]: nameEntry('A', { latitude: 18.5, longitude: -66.75 }) }, [drow()]);
    expect(onlyDaily.rows[0]).toMatchObject({ state: 'NO_INSTANTANEOUS', latitude: 18.5, longitude: -66.75 });
  });
});

describe('what a failed or skipped read says of itself', () => {
  it('has exactly the same shape for every read that was made, was refused, or was not made', async () => {
    const down = await load({ latest: failWith(503, 'Service Unavailable') });
    expect(down.reads).toEqual({
      latest: { state: 'UNAVAILABLE', reason: 'The service answered HTTP 503 Service Unavailable.', retryAfter: null, truncated: false, rejected: 0, duplicates: 0, unexpectedUnits: [] },
      daily: { state: 'OK', truncated: false, rejected: 0, duplicates: 0, unexpectedUnits: [] },
      names: { state: 'SKIPPED', failed: 0, missing: 0, rejected: 0, duplicates: 0 },
    });
    expect(down.urls.names).toEqual([]);
    const whole = await load();
    expect(whole.reads.names).toEqual({ state: 'OK', failed: 0, missing: 0, rejected: 0, duplicates: 0 });
    expect(whole.reads.names.reason).toBeUndefined();
    const nothing = await load({ latest: envelope([]), daily: envelope([]) });
    expect(nothing.reads.names).toEqual({ state: 'SKIPPED', failed: 0, missing: 0, rejected: 0, duplicates: 0 });
    expect(nothing.urls.names).toEqual([]);
    const dailyDown = await load({ daily: failWith(500, 'Internal Server Error') });
    expect(dailyDown.reads.daily).toEqual({ state: 'UNAVAILABLE', reason: 'The service answered HTTP 500 Internal Server Error.', retryAfter: null, truncated: false, rejected: 0, duplicates: 0, unexpectedUnits: [] });
  });

  it('counts the rows it could not read and the rows that repeated, in the names, over every chunk', async () => {
    const withNoise = (url) => {
      const body = namesFor(url);
      body.features.push({ type: 'Feature', geometry: null, properties: { id: 'not-a-site', monitoring_location_name: 'x' } }, body.features[0]);
      return body;
    };
    const result = await load({ latest: envelope(rowsFor(450)), daily: envelope([]), names: withNoise });
    expect(result.reads.names).toMatchObject({ state: 'OK', rejected: 3, duplicates: 3, missing: 0, failed: 0 });
  });
});

describe('the names, in chunks', () => {
  const run = async (n, names = namesFor) => {
    const fetchImpl = plan({ latest: envelope(rowsFor(n)), daily: envelope([]), names });
    const result = await loadGauges({ fetchImpl, now: NOW });
    return { fetchImpl, result };
  };

  it('asks for 200 identifiers in one request, and for 201 in two, and never for none', async () => {
    expect(namesCalls((await run(200)).fetchImpl)).toHaveLength(1);
    expect(namesCalls((await run(201)).fetchImpl).map((c) => idsOfCall(c).length)).toEqual([200, 1]);
    expect(namesCalls((await run(400)).fetchImpl).map((c) => idsOfCall(c).length)).toEqual([200, 200]);
    expect(namesCalls((await run(1)).fetchImpl)).toHaveLength(1);
  });

  it('puts the smallest identifiers in the first request, and the next in the next', async () => {
    const { fetchImpl } = await run(450);
    const calls = namesCalls(fetchImpl);
    expect(idsOfCall(calls[0])).toEqual(Array.from({ length: 200 }, (_, i) => idOf(i)));
    expect(idsOfCall(calls[1])[0]).toBe(idOf(200));
    expect(idsOfCall(calls[2])).toEqual(Array.from({ length: 50 }, (_, i) => idOf(400 + i)));
  });

  it('says PARTIAL when one request of three fails, names the rows of the others, and leaves the failed request\'s rows with their identifiers', async () => {
    const failing = (url) => (idsOfCall({ url }).includes(idOf(250)) ? failWith(500, 'Internal Server Error') : namesFor(url));
    const { result } = await run(450, failing);
    expect(result.reads.names).toMatchObject({ state: 'PARTIAL', failed: 1, missing: 200, reason: 'The service answered HTTP 500 Internal Server Error.' });
    expect(rowOf(result, idOf(5), FLOW_CODE).name).toBe(`Gauge ${idOf(5)}`);
    expect(rowOf(result, idOf(250), FLOW_CODE).name).toBeNull();
    expect(rowOf(result, idOf(420), FLOW_CODE).name).toBe(`Gauge ${idOf(420)}`);
    expect(result.state).toBe('OK');
  });

  it('says UNAVAILABLE when every request fails, and counts them', async () => {
    const { result } = await run(450, () => failWith(500, 'Internal Server Error'));
    expect(result.reads.names).toMatchObject({ state: 'UNAVAILABLE', failed: 3, missing: 450 });
    expect(result.rows.every((r) => r.name === null)).toBe(true);
  });
});

describe('a read cancelled while its answer is being read', () => {
  const reading = (onJson) => async () => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: onJson });
  it('is cancelled with the reason it was given, and is not turned into a failure of the service', async () => {
    const reason = new Error('the person went away');
    const first = new AbortController();
    await expect(loadGauges({ fetchImpl: reading(async () => { first.abort(reason); return usg.latest; }), now: NOW, signal: first.signal })).rejects.toBe(reason);
    const second = new AbortController();
    await expect(loadGauges({ fetchImpl: reading(async () => { second.abort(reason); throw new SyntaxError('Unexpected end of JSON input'); }), now: NOW, signal: second.signal })).rejects.toBe(reason);
  });
});
