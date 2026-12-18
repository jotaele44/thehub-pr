import { describe, expect, it } from 'vitest';
import nws from './fixtures/nwsObservations.json';
import { qualityOf } from './quality';
import { assess, parseObservation } from './weather';
import {
  availabilityText, availabilityWord, elevationText, flagText, positionText, stationCountText, timeZoneText,
} from './registryView';

// P7-C: what the registry and a check say, as pure functions, so the words can be checked without a browser.
const STATION = { id: 'TJSJ', name: 'San Juan', provider: 'OTHER-MTR', subProvider: null, latitude: 18.4325, longitude: -66.0108, elevationM: 3.048, timeZone: 'America/Puerto_Rico' };
const F = (value, qc = 'S', unit = 'wmoUnit:degC') => ({ unitCode: unit, value, qualityControl: qc });
const props = (fields = {}, raw = null, stamp = '2026-12-15T12:00:00+00:00') => ({
  timestamp: stamp, rawMessage: raw, cloudLayers: [],
  temperature: F(null, 'Z'), dewpoint: F(null, 'Z'), windDirection: F(null, 'Z', 'wmoUnit:degree_(angle)'), windSpeed: F(null, 'Z', 'wmoUnit:km_h-1'),
  windGust: F(null, 'Z', 'wmoUnit:km_h-1'), barometricPressure: F(null, 'Z', 'wmoUnit:Pa'), seaLevelPressure: F(null, 'Z', 'wmoUnit:Pa'), ...fields,
});
const read = (properties, nowMs) => {
  const observation = parseObservation({ properties });
  return { state: 'OK', observation, assessment: assess(observation, nowMs) };
};
const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-15T12:00:00+00:00');
const textOf = (result, key) => flagText(qualityOf(result).flags.find((f) => f.key === key));

describe('a station as the list gives it', () => {
  it('writes its position, its elevation as listed and its time zone, and says when one is not given', () => {
    expect(positionText(STATION)).toBe('18.4325, -66.0108');
    expect(elevationText(STATION)).toBe('3.0 m (as the list gives it)');
    expect(timeZoneText(STATION)).toBe('America/Puerto_Rico');
    expect(positionText({ ...STATION, latitude: null })).toBe('position not given');
    expect(positionText({ ...STATION, longitude: null })).toBe('position not given');
    expect(elevationText({ ...STATION, elevationM: null })).toBe('elevation not given');
    expect(timeZoneText({ ...STATION, timeZone: null })).toBe('time zone not given');
    expect(timeZoneText({ ...STATION, timeZone: '' })).toBe('time zone not given');
  });

  it('writes an elevation of 0 as 0, not as not given', () => {
    expect(elevationText({ ...STATION, elevationM: 0 })).toBe('0.0 m (as the list gives it)');
    expect(positionText({ ...STATION, latitude: 0, longitude: 0 })).toBe('0.0000, 0.0000');
  });
});

describe('how many stations are shown', () => {
  it('says how many of the list are shown, and that a list the pages did not finish is the first of what the service has', () => {
    expect(stationCountText({ state: 'OK', stations: new Array(157) }, 157)).toBe('Showing 157 of 157 stations.');
    expect(stationCountText({ state: 'OK', stations: new Array(157) }, 3)).toBe('Showing 3 of 157 stations.');
    expect(stationCountText({ state: 'OK', stations: new Array(157) }, 0)).toBe('Showing 0 of 157 stations.');
    expect(stationCountText({ state: 'OK', stations: new Array(1) }, 1)).toBe('Showing 1 of 1 station.');
    expect(stationCountText({ state: 'TRUNCATED', stations: new Array(2000) }, 12)).toBe('Showing 12 of the first 2000 stations the service listed (it has more than this page limit reads).');
  });
});

describe('what the table says of a station that has not been checked, and of one that has', () => {
  const check = (result) => ({ status: 'done', result, quality: qualityOf(result) });
  it('says "not read" until it is checked, and "reading" while it is', () => {
    expect(availabilityWord(undefined)).toBe('not read');
    expect(availabilityWord({ status: 'reading' })).toBe('reading…');
  });

  it('says what the read found, in a word', () => {
    expect(availabilityWord(check(read(props({ temperature: F(25) }), T0 + HOUR)))).toBe('report found');
    expect(availabilityWord(check({ state: 'NO_REPORT', observation: null, assessment: null }))).toBe('no report');
    expect(availabilityWord(check({ state: 'UNAVAILABLE', reason: 'x', observation: null, assessment: null }))).toBe('read failed');
    expect(availabilityWord(check({ state: 'REFUSED', message: 'x' }))).toBe('refused');
    // a state this page does not know is never read as a report found
    expect(availabilityWord({ status: 'done', quality: { availability: 'SOMETHING_ELSE' } })).toBe('read failed');
  });
});

describe('what a check says of the read', () => {
  it('gives the time of the report and its age for a report found, with a full stop', () => {
    const result = read(props({ temperature: F(25) }), T0 + 71 * 60_000);
    expect(availabilityText(qualityOf(result), result)).toBe('Observed 2026-12-15 12:00:00 UTC (1 h 11 min before it was read).');
  });

  it('says in the service\'s own terms that there is no report, and that the read failed with nothing shown as a value', () => {
    const none = { state: 'NO_REPORT', observation: null, assessment: null };
    expect(availabilityText(qualityOf(none), none)).toBe('The service returned Not Found for this station’s latest report: there is no report to check.');
    const failed = { state: 'UNAVAILABLE', reason: 'The service answered HTTP 503.', observation: null, assessment: null };
    expect(availabilityText(qualityOf(failed), failed)).toBe('The read failed (The service answered HTTP 503.): nothing is shown as a value.');
    const noReason = { state: 'UNAVAILABLE', observation: null, assessment: null };
    expect(availabilityText(qualityOf(noReason), noReason)).toBe('The read failed (no reason given): nothing is shown as a value.');
    const refused = { state: 'REFUSED', message: 'Choose a station.' };
    expect(availabilityText(qualityOf(refused), refused)).toBe('Choose a station.');
    const refusedNoWords = { state: 'REFUSED' };
    expect(availabilityText(qualityOf(refusedNoWords), refusedNoWords)).toBe('The station was refused: nothing was asked.');
  });
});

describe('what each flag says', () => {
  it('gives the service\'s quality codes with their meaning and the quantities each was given for, and the values with no code', () => {
    const r = read(props({ temperature: F(25, 'V'), dewpoint: F(20, 'V'), windSpeed: F(10, 'S', 'wmoUnit:km_h-1'), seaLevelPressure: { unitCode: 'wmoUnit:Pa', value: 101300 } }), T0);
    const f = textOf(r, 'SOURCE_QC');
    expect(f.title).toBe('The service\'s quality codes');
    expect(f.state).toBe('given by the service');
    expect(f.text).toBe('S: screened, passed levels 1 and 2 for Wind speed; V: verified, passed levels 1, 2 and 3 for Temperature, Dew point; no code for Sea-level pressure.');
    expect(f.method).toMatch(/Meteorological Assimilation Data Ingest System/);
  });

  it('gives a flag it has no words for under its own key and status, never blank', () => {
    const w = flagText({ key: 'SOMETHING_NEW', status: 'ODD', reason: 'a reason', method: 'a method' });
    expect(w).toEqual({ title: 'SOMETHING_NEW', state: 'ODD', text: 'a reason', method: 'a method' });
  });

  it('does not write a tail about values with no code when every value had one', () => {
    const f = textOf(read(props({ temperature: F(25, 'V') }), T0), 'SOURCE_QC');
    expect(f.text).toBe('V: verified, passed levels 1, 2 and 3 for Temperature.');
    expect(f.text).not.toMatch(/no code/);
  });

  it('says a pair was partly decoded from the raw report when only one of its two values was', () => {
    const raw = 'TJXX 151200Z 10010KT 10SM FEW020 28/M35 A3000 RMK AO2';
    const r = read(props({ temperature: F(28) }, raw), T0);
    const flag = qualityOf(r).flags.find((x) => x.key === 'DEW_POINT_DEPRESSION');
    expect(flag.values).toEqual({ temperature: { value: 28, source: 'FIELD' }, dewpoint: { value: -35, source: 'RAW' } });
    expect(flagText(flag).text).toMatch(/Decoded from the raw report\.$/);
  });

  it('lists what neither source gives, and says when there is nothing to list', () => {
    const r = read(props({}, 'TJXX 151200Z 10010KT 10SM FEW020 25/20 A3000'), T0);
    const f = textOf(r, 'NOT_REPORTED');
    expect(f.title).toBe('Not reported');
    expect(f.state).toBe('listed');
    expect(f.text).toBe('Neither the service nor the raw report gives: Wind gust, Sea-level pressure.');
    const g = textOf(read(props({}, 'TJXX 151200Z 10010G20KT 10SM FEW020 25/20 A3000 RMK AO2 SLP160 T02500200'), T0), 'NOT_REPORTED');
    expect(g.state).toBe('none');
    expect(g.text).toBe('The service or the raw report gives every quantity.');
  });

  it('says how old a report is against the limit, as flagged or not flagged', () => {
    const at = (ms) => textOf(read(props({ temperature: F(25) }), T0 + ms), 'STALE');
    expect(at(26 * HOUR + 4 * 60_000)).toMatchObject({ title: 'Age of the report', state: 'flagged by this page\'s rule', text: 'The report is 1 day 2 h old, more than 3 h.' });
    expect(at(2 * HOUR)).toMatchObject({ state: 'not flagged by this rule', text: 'The report is 2 h old, not more than 3 h.' });
    expect(at(0).text).toBe('The report is less than a minute old, not more than 3 h.');
  });

  it('says why a flag was not checked, and never presents it as clear', () => {
    const f = textOf(read(props({ temperature: F(25) }), T0), 'DEW_POINT_DEPRESSION');
    expect(f.state).toBe('not checked');
    expect(f.text).toBe('Not checked: Dew point is not reported.');
    expect(textOf({ state: 'NO_REPORT', observation: null, assessment: null }, 'STALE').text).toBe('Not checked: no report was read.');
    expect(textOf(read(props({ temperature: F(25) }), T0 - 1), 'STALE').text).toBe('Not checked: the report is dated after the time of the read (the clocks differ), so its age is not known.');
  });

  it('writes the dew point far below the temperature with both values as the report gave them, and where they came from', () => {
    const f = textOf(read(props({ temperature: F(28), dewpoint: F(-35) }), T0), 'DEW_POINT_DEPRESSION');
    expect(f).toMatchObject({ title: 'Dew point far below the temperature', state: 'flagged by this page\'s rule' });
    expect(f.text).toBe('The dew point (-35.0 °C (-31.0 °F)) is 63.0 °C below the temperature (28.0 °C (82.4 °F)), more than 25 °C.');
    const fromRaw = textOf(read(props({}, 'TJXX 151200Z 10010KT 10SM FEW020 28/M35 A3000 RMK AO2'), T0), 'DEW_POINT_DEPRESSION');
    expect(fromRaw.text).toBe('The dew point (-35.0 °C (-31.0 °F)) is 63.0 °C below the temperature (28.0 °C (82.4 °F)), more than 25 °C. Decoded from the raw report.');
    const ok = textOf(read(props({ temperature: F(28), dewpoint: F(24) }), T0), 'DEW_POINT_DEPRESSION');
    expect(ok).toMatchObject({ state: 'not flagged by this rule', text: 'The temperature minus the dew point is 4.0 °C, not more than 25 °C.' });
  });

  it('writes the dew point above the temperature, and what it is when it is not flagged', () => {
    const f = textOf(read(props({ temperature: F(25), dewpoint: F(26.5) }), T0), 'DEW_POINT_ABOVE_TEMPERATURE');
    expect(f).toMatchObject({ title: 'Dew point above the temperature', state: 'flagged by this page\'s rule' });
    expect(f.text).toBe('The dew point (26.5 °C (79.7 °F)) is 1.5 °C above the temperature (25.0 °C (77.0 °F)), more than 1 °C.');
    const ok = textOf(read(props({ temperature: F(25), dewpoint: F(20) }), T0), 'DEW_POINT_ABOVE_TEMPERATURE');
    expect(ok).toMatchObject({ state: 'not flagged by this rule', text: 'The dew point is not more than 1 °C above the temperature (temperature minus dew point is 5.0 °C).' });
  });

  it('says that calibration is not covered by any source read, and carries no method of a rule', () => {
    const f = textOf(read(props({ temperature: F(25) }), T0), 'CALIBRATION');
    expect(f).toMatchObject({ title: 'Calibration', state: 'not covered by any source read' });
    expect(f.text).toMatch(/No source this page reads says whether a station's instruments are calibrated/);
  });

  it('carries the method of each rule, so the page can state how it was decided', () => {
    const r = read(props({ temperature: F(28), dewpoint: F(24) }), T0);
    for (const key of ['SOURCE_QC', 'NOT_REPORTED', 'STALE', 'DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION', 'CALIBRATION']) expect(textOf(r, key).method.length, key).toBeGreaterThan(20);
  });
});

describe('every flag of the real reports', () => {
  it('has words for each of the 164 real reports, six flags each, with no undefined, null or NaN in any of them', () => {
    const reports = [];
    for (const v of Object.values(nws.corpus)) for (const o of v.observations) reports.push(o);
    for (const v of Object.values(nws.latest)) if (v.status === 200) reports.push(v.answer.properties);
    expect(reports).toHaveLength(164);
    const now = Date.parse(nws.retrievedAt);
    for (const p of reports) {
      const result = read(p, now);
      const quality = qualityOf(result);
      expect(quality.flags).toHaveLength(6);
      for (const flag of quality.flags) {
        const w = flagText(flag);
        for (const part of [w.title, w.state, w.text, w.method]) {
          expect(typeof part, `${p.timestamp} ${flag.key}`).toBe('string');
          expect(part.length).toBeGreaterThan(0);
          expect(part, `${p.timestamp} ${flag.key}`).not.toMatch(/undefined|NaN|null/);
        }
      }
      expect(availabilityText(quality, result)).not.toMatch(/undefined|NaN|null/);
    }
  });
});
