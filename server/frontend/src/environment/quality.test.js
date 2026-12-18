import { describe, expect, it } from 'vitest';
import nws from './fixtures/nwsObservations.json';
import { assess, parseObservation } from './weather';
import {
  DEPRESSION_LIMIT_C, DEW_POINT_ABOVE_LIMIT_C, FLAG_KEYS, STALE_AFTER_MS, qualityOf,
} from './quality';

// P7-C (FDX-044): the quality flags of one station's latest report. Each is either GIVEN by the source (the service's own quality codes), LISTED or FLAGGED by a rule whose method
// is stated, CLEAR (not flagged by that rule: never "verified"), NOT_CHECKED (an input is missing: never "clear"), or NOT_COVERED (no source read says).
const HOUR = 3_600_000;
const STAMP = '2026-12-15T12:00:00+00:00';
const STAMP_MS = Date.parse(STAMP);
const F = (unit, value, qc = 'S') => ({ unitCode: unit, value, qualityControl: qc });
const C = 'wmoUnit:degC';
const base = (fields = {}, raw = null, stamp = STAMP) => ({
  timestamp: stamp, rawMessage: raw, cloudLayers: [],
  temperature: F(C, null, 'Z'), dewpoint: F(C, null, 'Z'), windDirection: F('wmoUnit:degree_(angle)', null, 'Z'), windSpeed: F('wmoUnit:km_h-1', null, 'Z'),
  windGust: F('wmoUnit:km_h-1', null, 'Z'), barometricPressure: F('wmoUnit:Pa', null, 'Z'), seaLevelPressure: F('wmoUnit:Pa', null, 'Z'), ...fields,
});
const resultOf = (properties, nowMs = STAMP_MS + HOUR) => {
  const observation = parseObservation({ properties });
  return { state: 'OK', observation, assessment: assess(observation, nowMs) };
};
const pair = (t, td, { raw = null, nowMs } = {}) => resultOf(base({ temperature: F(C, t), dewpoint: F(C, td) }, raw), nowMs);
const flagOf = (quality, key) => quality.flags.find((f) => f.key === key);

describe('the flags, and what each one is', () => {
  it('holds the limits as numbers: three hours, 25 degrees of dew-point depression, 1 degree of dew point above the temperature', () => {
    expect(STALE_AFTER_MS).toBe(10_800_000);
    expect(DEPRESSION_LIMIT_C).toBe(25);
    expect(DEW_POINT_ABOVE_LIMIT_C).toBe(1);
  });

  it('gives the same six flags in the same order for every read, and calibration is never covered', () => {
    expect(FLAG_KEYS).toEqual(['SOURCE_QC', 'NOT_REPORTED', 'STALE', 'DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION', 'CALIBRATION']);
    for (const result of [pair(28, 24), { state: 'NO_REPORT', observation: null, assessment: null }, { state: 'UNAVAILABLE', reason: 'x', observation: null, assessment: null }, { state: 'REFUSED' }]) {
      const quality = qualityOf(result);
      expect(quality.flags.map((f) => f.key)).toEqual(FLAG_KEYS);
      expect(flagOf(quality, 'CALIBRATION')).toMatchObject({ status: 'NOT_COVERED' });
      expect(flagOf(quality, 'CALIBRATION').reason).toMatch(/no source/i);
    }
  });

  it('is frozen, so a flag cannot be changed after it is read', () => {
    const quality = qualityOf(pair(28, 24));
    expect(Object.isFrozen(quality)).toBe(true);
    expect(Object.isFrozen(quality.flags)).toBe(true);
    expect(Object.isFrozen(quality.flags[0])).toBe(true);
  });

  it('says what the read was: reported, no report, unavailable or refused, and checks nothing but calibration when there is no report', () => {
    expect(qualityOf(pair(28, 24)).availability).toBe('REPORTED');
    for (const [state, availability] of [['NO_REPORT', 'NO_REPORT'], ['UNAVAILABLE', 'UNAVAILABLE'], ['REFUSED', 'REFUSED']]) {
      const quality = qualityOf({ state, observation: null, assessment: null });
      expect(quality.availability).toBe(availability);
      expect(quality.ageMs).toBeNull();
      for (const f of quality.flags.filter((x) => x.key !== 'CALIBRATION')) expect(f.status, `${state} ${f.key}`).toBe('NOT_CHECKED');
      expect(flagOf(quality, 'STALE').reason).toMatch(/no report was read/);
    }
  });
});

describe('a read that is not well formed', () => {
  it('is unavailable, never reported, and checks nothing, when the read has no assessment, an unknown state or is not there at all', () => {
    for (const result of [{ state: 'OK' }, { state: 'OK', observation: null, assessment: null }, { state: 'SOMETHING_ELSE' }, {}, null, undefined]) {
      const quality = qualityOf(result);
      expect(quality.availability, String(JSON.stringify(result))).toBe('UNAVAILABLE');
      expect(quality.ageMs).toBeNull();
      for (const f of quality.flags.filter((x) => x.key !== 'CALIBRATION')) expect(f.status).toBe('NOT_CHECKED');
      expect(flagOf(quality, 'CALIBRATION').status).toBe('NOT_COVERED');
    }
  });

  it('does not know the age of a report when the moment of the read is not a number, and says so', () => {
    const observation = parseObservation({ properties: base({ temperature: F(C, 25), dewpoint: F(C, 20) }) });
    const quality = qualityOf({ state: 'OK', observation, assessment: assess(observation, Number.NaN) });
    expect(quality.availability).toBe('REPORTED');
    expect(quality.ageMs).toBeNull();
    expect(flagOf(quality, 'STALE')).toMatchObject({ status: 'NOT_CHECKED', reason: 'the age of the report is not known' });
  });
});

describe('the service\'s own quality codes, as given', () => {
  it('counts each code the service gave, with the quantities it was given for, and does not judge them', () => {
    const quality = qualityOf(resultOf(base({
      temperature: F(C, 25, 'V'), dewpoint: F(C, 20, 'V'), windSpeed: F('wmoUnit:km_h-1', 10, 'S'), barometricPressure: F('wmoUnit:Pa', 101300, 'Z'),
    })));
    const flag = flagOf(quality, 'SOURCE_QC');
    expect(flag.status).toBe('GIVEN');
    expect(flag.codes).toEqual([
      { code: 'S', count: 1, quantities: ['windSpeed'] },
      { code: 'V', count: 2, quantities: ['temperature', 'dewpoint'] },
      { code: 'Z', count: 1, quantities: ['barometricPressure'] },
    ]);
    expect(flag.withoutCode).toEqual([]);
  });

  it('keeps a value the service gave with no code apart from a code, and a value the service did not give is not counted at all', () => {
    const p = base({ temperature: { unitCode: C, value: 25 }, dewpoint: F(C, 20, 'S') });
    const flag = flagOf(qualityOf(resultOf(p)), 'SOURCE_QC');
    expect(flag.codes).toEqual([{ code: 'S', count: 1, quantities: ['dewpoint'] }]);
    expect(flag.withoutCode).toEqual(['temperature']);
  });

  it('counts a value taken from the raw report as no code of the service\'s: it has none', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200';
    const flag = flagOf(qualityOf(resultOf(base({}, raw))), 'SOURCE_QC');
    expect(flag.status).toBe('NOT_CHECKED');
    expect(flag.reason).toMatch(/no value with a code/);
  });
});

describe('what neither source gives', () => {
  it('lists the quantities that neither the service nor the raw report give, and does not judge them', () => {
    const gusting = 'TJXX 151200Z 10010G20KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200';
    const none = flagOf(qualityOf(resultOf(base({}, gusting))), 'NOT_REPORTED');
    expect(none).toMatchObject({ status: 'NONE', missing: [] });
    // an ordinary report states no gust, so a gust is listed as not reported: the list does not judge, it says what neither source gives
    const calm = flagOf(qualityOf(resultOf(base({}, 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200'))), 'NOT_REPORTED');
    expect(calm).toMatchObject({ status: 'LISTED', missing: ['Wind gust'] });
    const some = flagOf(qualityOf(resultOf(base({}, 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000'))), 'NOT_REPORTED');
    expect(some.status).toBe('LISTED');
    expect(some.missing).toEqual(['Wind gust', 'Sea-level pressure']);
    expect(some.method).toMatch(/does not know which quantities a station is meant to report/);
  });

  it('lists the cloud layers too, and every quantity when there is nothing at all', () => {
    const empty = flagOf(qualityOf(resultOf(base({}, null))), 'NOT_REPORTED');
    expect(empty.missing).toEqual(['Temperature', 'Dew point', 'Wind direction', 'Wind speed', 'Wind gust', 'Barometric pressure (the service\'s field)', 'Sea-level pressure', 'Cloud layers']);
  });
});

describe('a report that is old', () => {
  const at = (ageMs) => qualityOf(resultOf(base({ temperature: F(C, 25), dewpoint: F(C, 20) }), STAMP_MS + ageMs));

  it('is stale only when it is older than three hours: exactly three hours is not', () => {
    expect(flagOf(at(3 * HOUR), 'STALE')).toMatchObject({ status: 'CLEAR', ageMs: 3 * HOUR, limitMs: 10_800_000 });
    expect(flagOf(at(3 * HOUR + 1), 'STALE')).toMatchObject({ status: 'FLAGGED', ageMs: 3 * HOUR + 1 });
    expect(flagOf(at(0), 'STALE').status).toBe('CLEAR');
    expect(flagOf(at(26 * HOUR), 'STALE').status).toBe('FLAGGED');
  });

  it('is not checked when the report is dated after the read, because the clocks differ and its age is not known', () => {
    const flag = flagOf(at(-1), 'STALE');
    expect(flag.status).toBe('NOT_CHECKED');
    expect(flag.reason).toMatch(/dated after the time of the read/);
    expect(at(-1).ageMs).toBe(-1);
  });

  it('states its rule as the page\'s own: the station\'s schedule is not known', () => {
    expect(flagOf(at(HOUR), 'STALE').method).toMatch(/this page's own limit/);
    expect(flagOf(at(HOUR), 'STALE').method).toMatch(/schedule is not known/);
  });
});

describe('a dew point that cannot be right, by a rule that is stated', () => {
  it('flags a dew-point depression above 25 degrees, and not 25 itself (a screening rule, not a finding about the instrument)', () => {
    expect(flagOf(qualityOf(pair(28, 3)), 'DEW_POINT_DEPRESSION')).toMatchObject({ status: 'CLEAR', depressionC: 25, limitC: 25 });
    expect(flagOf(qualityOf(pair(28, 2.9)), 'DEW_POINT_DEPRESSION')).toMatchObject({ status: 'FLAGGED' });
    expect(flagOf(qualityOf(pair(28, 2.9)), 'DEW_POINT_DEPRESSION').depressionC).toBeCloseTo(25.1, 6);
    expect(flagOf(qualityOf(pair(28, -35)), 'DEW_POINT_DEPRESSION')).toMatchObject({ status: 'FLAGGED', depressionC: 63 });
    expect(flagOf(qualityOf(pair(28, 24)), 'DEW_POINT_DEPRESSION').status).toBe('CLEAR');
  });

  it('flags a dew point more than 1 degree above the temperature, and not 1 itself (two whole-degree values can differ by that much by rounding alone)', () => {
    expect(flagOf(qualityOf(pair(25, 26)), 'DEW_POINT_ABOVE_TEMPERATURE')).toMatchObject({ status: 'CLEAR', depressionC: -1, limitC: 1 });
    expect(flagOf(qualityOf(pair(25, 26.1)), 'DEW_POINT_ABOVE_TEMPERATURE').status).toBe('FLAGGED');
    expect(flagOf(qualityOf(pair(25, 25)), 'DEW_POINT_ABOVE_TEMPERATURE').status).toBe('CLEAR');
    expect(flagOf(qualityOf(pair(25, 20)), 'DEW_POINT_ABOVE_TEMPERATURE').status).toBe('CLEAR');
    // the two rules never flag the same pair
    expect(flagOf(qualityOf(pair(25, 26.1)), 'DEW_POINT_DEPRESSION').status).toBe('CLEAR');
    expect(flagOf(qualityOf(pair(28, -35)), 'DEW_POINT_ABOVE_TEMPERATURE').status).toBe('CLEAR');
  });

  it('shows the values it used and where each came from, as the report gave them, and does not correct them', () => {
    const flag = flagOf(qualityOf(pair(28, -35)), 'DEW_POINT_DEPRESSION');
    expect(flag.values).toEqual({ temperature: { value: 28, source: 'FIELD' }, dewpoint: { value: -35, source: 'FIELD' } });
  });

  it('takes a value the service left empty from the raw report when the report says it, and says so', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM FEW020 28/M35 A3000 RMK AO2';
    const flag = flagOf(qualityOf(resultOf(base({}, raw))), 'DEW_POINT_DEPRESSION');
    expect(flag.status).toBe('FLAGGED');
    expect(flag.values).toEqual({ temperature: { value: 28, source: 'RAW' }, dewpoint: { value: -35, source: 'RAW' } });
  });

  it('is not checked, and never "clear", when the temperature or the dew point is missing', () => {
    const noDew = qualityOf(resultOf(base({ temperature: F(C, 28) })));
    for (const key of ['DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION']) {
      expect(flagOf(noDew, key)).toMatchObject({ status: 'NOT_CHECKED' });
      expect(flagOf(noDew, key).reason).toMatch(/Dew point is not reported/);
    }
    const noTemp = qualityOf(resultOf(base({ dewpoint: F(C, -35) })));
    expect(flagOf(noTemp, 'DEW_POINT_DEPRESSION').reason).toMatch(/Temperature is not reported/);
    const neither = qualityOf(resultOf(base()));
    expect(flagOf(neither, 'DEW_POINT_DEPRESSION').status).toBe('NOT_CHECKED');
  });

  it('is not checked when the service and the raw report disagree about a value, because neither is chosen', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200';
    const result = resultOf(base({ temperature: F(C, 31), dewpoint: F(C, 20) }, raw));
    expect(result.assessment.quantities.find((q) => q.key === 'temperature').status).toBe('DISAGREE');
    const flag = flagOf(qualityOf(result), 'DEW_POINT_DEPRESSION');
    expect(flag.status).toBe('NOT_CHECKED');
    expect(flag.reason).toMatch(/the service and the raw report disagree about the temperature/);
  });

  it('states each rule\'s method, with the limit, and that it is not a finding about the instrument', () => {
    const q = qualityOf(pair(28, 24));
    expect(flagOf(q, 'DEW_POINT_DEPRESSION').method).toMatch(/more than 25/);
    expect(flagOf(q, 'DEW_POINT_DEPRESSION').method).toMatch(/not a finding about the instrument/);
    expect(flagOf(q, 'DEW_POINT_ABOVE_TEMPERATURE').method).toMatch(/more than 1/);
    expect(flagOf(q, 'DEW_POINT_ABOVE_TEMPERATURE').method).toMatch(/not a finding about the instrument/);
  });
});

// ---- the real reports ---------------------------------------------------------------------------------------------------------------------------------
// 164 real reports of the National Weather Service (150 in the corpus of five airport stations and 14 latest reports of every provider kind). The reference is not the code under
// test: the dew-point depression is read by hand-written pattern from the raw report's own `T/Td` group (whole degrees, `M` for minus), and the implied relative humidity by the
// Magnus closed form.
const REAL = [];
for (const [station, v] of Object.entries(nws.corpus)) for (const o of v.observations) REAL.push({ station, properties: o });
for (const [station, v] of Object.entries(nws.latest)) if (v.status === 200) REAL.push({ station: `${station} (latest)`, properties: v.answer.properties });
const NOW_REAL = Date.parse(nws.retrievedAt);
const signed = (s) => (s.startsWith('M') ? -Number(s.slice(1)) : Number(s));
const refPair = (properties) => {
  const m = typeof properties.rawMessage === 'string' ? properties.rawMessage.match(/\s(M?\d{2})\/(M?\d{2})\s/) : null;
  if (m) return [signed(m[1]), signed(m[2])];
  const t = properties.temperature?.value;
  const td = properties.dewpoint?.value;
  return Number.isFinite(t) && Number.isFinite(td) ? [t, td] : null;
};
const magnusRH = (t, td) => 100 * Math.exp((17.625 * td) / (243.04 + td)) / Math.exp((17.625 * t) / (243.04 + t));

describe('the real reports', () => {
  const rows = REAL.map(({ station, properties }) => {
    const result = resultOf(properties, NOW_REAL);
    return { station, properties, quality: qualityOf(result), ref: refPair(properties) };
  });
  const depressionFlagged = rows.filter((r) => flagOf(r.quality, 'DEW_POINT_DEPRESSION').status === 'FLAGGED');

  it('has all 164 real reports', () => {
    expect(REAL).toHaveLength(164);
  });

  it('flags the dew-point depression of exactly the reports whose own raw group says it is more than 25 degrees, and no other', () => {
    const expectedByHand = rows.filter((r) => r.ref && r.ref[0] - r.ref[1] > 25);
    expect(expectedByHand.length).toBeGreaterThan(0);
    for (const r of expectedByHand) expect(flagOf(r.quality, 'DEW_POINT_DEPRESSION').status, `${r.station} ${r.properties.timestamp}`).toBe('FLAGGED');
    expect(depressionFlagged.map((r) => r.properties.timestamp).sort()).toEqual(expectedByHand.map((r) => r.properties.timestamp).sort());
  });

  it('flags them all at one station, Ponce (TJPS), 24 reports of the corpus and its latest, and not one report of any other station', () => {
    expect(new Set(depressionFlagged.map((r) => r.station.replace(' (latest)', '')))).toEqual(new Set(['TJPS']));
    expect(depressionFlagged).toHaveLength(25);
  });

  it('shows the values as the report gave them: minus 31 to minus 36 degrees beside 25 to 32 degrees, none corrected or dropped', () => {
    for (const r of depressionFlagged) {
      const { temperature, dewpoint } = flagOf(r.quality, 'DEW_POINT_DEPRESSION').values;
      expect(dewpoint.value).toBeGreaterThanOrEqual(-36);
      expect(dewpoint.value).toBeLessThanOrEqual(-31);
      expect(temperature.value).toBeGreaterThanOrEqual(25);
      expect(temperature.value).toBeLessThanOrEqual(32);
    }
  });

  it('puts the limit in a wide gap: every other report is within 10 degrees and the flagged ones are above 55, so any limit between 10 and 55 flags the same reports', () => {
    const depressions = rows.filter((r) => r.ref).map((r) => ({ flagged: depressionFlagged.includes(r), d: r.ref[0] - r.ref[1] }));
    const others = depressions.filter((x) => !x.flagged).map((x) => x.d);
    const flagged = depressions.filter((x) => x.flagged).map((x) => x.d);
    expect(Math.max(...others)).toBeLessThan(10);
    expect(Math.min(...flagged)).toBeGreaterThan(55);
    expect(DEPRESSION_LIMIT_C).toBeGreaterThan(Math.max(...others));
    expect(DEPRESSION_LIMIT_C).toBeLessThan(Math.min(...flagged));
  });

  it('agrees with the relative humidity the two values imply, by the Magnus closed form: under 2 percent where flagged, over 50 percent everywhere else', () => {
    for (const r of rows.filter((x) => x.ref)) {
      const rh = magnusRH(r.ref[0], r.ref[1]);
      if (depressionFlagged.includes(r)) expect(rh, `${r.station} ${r.properties.timestamp}`).toBeLessThan(2);
      else expect(rh, `${r.station} ${r.properties.timestamp}`).toBeGreaterThan(50);
    }
  });

  it('flags no real report for a dew point above the temperature', () => {
    expect(rows.filter((r) => flagOf(r.quality, 'DEW_POINT_ABOVE_TEMPERATURE').status === 'FLAGGED')).toEqual([]);
  });

  it('checks the rule on exactly the 146 reports that give a temperature and a dew point, as an independent count finds, and says why for the other 18, never calling them clear', () => {
    const tally = {};
    for (const r of rows) {
      const status = flagOf(r.quality, 'DEW_POINT_DEPRESSION').status;
      tally[status] = (tally[status] ?? 0) + 1;
    }
    expect(tally).toEqual({ CLEAR: 121, FLAGGED: 25, NOT_CHECKED: 18 });
    // the independent count: a report that gives both values in its raw group, or in the service's fields
    expect(rows.filter((r) => r.ref)).toHaveLength(146);
    const unchecked = rows.filter((r) => flagOf(r.quality, 'DEW_POINT_DEPRESSION').status === 'NOT_CHECKED');
    const reasons = {};
    for (const r of unchecked) {
      const reason = flagOf(r.quality, 'DEW_POINT_DEPRESSION').reason;
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      expect(r.ref, `${r.station} ${r.properties.timestamp}`).toBeNull();
    }
    expect(reasons).toEqual({ 'Temperature is not reported; Dew point is not reported': 14, 'Dew point is not reported': 4 });
  });

  it('has the six Ponce reports that give neither value unchecked, not clear: the flag covers 25 of its 31 reports, not all of them', () => {
    const ponce = rows.filter((r) => r.station.startsWith('TJPS'));
    expect(ponce).toHaveLength(31);
    expect(ponce.filter((r) => flagOf(r.quality, 'DEW_POINT_DEPRESSION').status === 'FLAGGED')).toHaveLength(25);
    expect(ponce.filter((r) => flagOf(r.quality, 'DEW_POINT_DEPRESSION').status === 'NOT_CHECKED')).toHaveLength(6);
  });

  it('flags a report as stale exactly when its age at the read is more than three hours', () => {
    for (const r of rows) {
      const age = NOW_REAL - Date.parse(r.properties.timestamp);
      const flag = flagOf(r.quality, 'STALE');
      expect(flag.status, `${r.station} ${r.properties.timestamp}`).toBe(age < 0 ? 'NOT_CHECKED' : age > STALE_AFTER_MS ? 'FLAGGED' : 'CLEAR');
    }
    // the corpus reaches back about 30 hours from the moment it was read, so most of it is older than the limit: the count is of the corpus, not a finding about any station
    const tally = {};
    for (const r of rows) { const st = flagOf(r.quality, 'STALE').status; tally[st] = (tally[st] ?? 0) + 1; }
    expect(tally).toEqual({ CLEAR: 29, FLAGGED: 135 });
  });

  it('gives the service\'s quality codes of the real reports as the service gave them: only codes it uses, counted per quantity', () => {
    const known = new Set(['Z', 'C', 'S', 'V', 'X', 'Q', 'G', 'B', 'T']);
    for (const r of rows) {
      const flag = flagOf(r.quality, 'SOURCE_QC');
      if (flag.status !== 'GIVEN') continue;
      for (const c of flag.codes) {
        expect(known.has(c.code), `${r.station} code ${c.code}`).toBe(true);
        expect(c.count).toBe(c.quantities.length);
      }
    }
    // the service's parsed fields are often empty for a report (see the document): 100 of the 164 give no value with a code
    expect(rows.filter((r) => flagOf(r.quality, 'SOURCE_QC').status === 'GIVEN')).toHaveLength(64);
    expect(rows.filter((r) => flagOf(r.quality, 'SOURCE_QC').status === 'NOT_CHECKED')).toHaveLength(100);
  });
});
