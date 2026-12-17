import { describe, expect, it } from 'vitest';
import nws from './fixtures/nwsObservations.json';
import { FT_TO_M, INHG_TO_PA, KT_TO_KMH, decodeMetar } from './metar';
import { TOLERANCE } from './weather';

// P7-B: the METAR decoder. It is held to two things that are not its own arithmetic: the values read BY HAND off real reports (the expected values below were decoded
// by eye from the strings, by the standard coding), and the service's own parsed fields, which NWS derived by another implementation, over all the real reports frozen
// in the fixture. Reports built here to exercise a rule the real ones do not contain are named SYNTHETIC.
const decode = (raw) => {
  const r = decodeMetar(raw);
  expect(r.ok).toBe(true);
  return r.report;
};

describe('real reports, decoded by hand', () => {
  it('reads a gusting report that the service wrote twice: wind, cloud, whole and tenths of a degree, altimeter and sea-level pressure', () => {
    const r = decode('TJSJ 151656Z 10014G24KT 10SM SCT035 31/22 A3003 TJSJ 151656Z 10014G24KT 10SM SCT035 31/22 A3003 RMK AO2 PK WND 09027/1610 SLP169 VCSH S T03060217 $');
    expect(r).toMatchObject({ station: 'TJSJ', day: 15, hour: 16, minute: 56, automatic: false, corrected: false, nil: false });
    expect(r.wind).toEqual({ directionDegrees: 100, variable: false, speedKt: 14, gustKt: 24 });
    expect(r.clouds).toEqual([{ amount: 'SCT', baseFt: 3500, type: null }]);
    expect(r).toMatchObject({ temperatureWholeC: 31, dewpointWholeC: 22, temperatureTenthsC: 30.6, dewpointTenthsC: 21.7, altimeterInHg: 30.03, seaLevelHpa: 1016.9 });
    expect(r).toMatchObject({ copies: 2, copiesAgree: true });
    expect(r.ignored).toEqual(['10SM']);
  });

  it('reads a report with two layers, no gust, no remarks (the whole of it is the body)', () => {
    const r = decode('TJBQ 151650Z 10008KT 10SM FEW050 SCT060 29/23 A3005');
    expect(r.wind).toEqual({ directionDegrees: 100, variable: false, speedKt: 8, gustKt: null });
    expect(r.clouds).toEqual([{ amount: 'FEW', baseFt: 5000, type: null }, { amount: 'SCT', baseFt: 6000, type: null }]);
    expect(r).toMatchObject({ day: 15, hour: 16, minute: 50, temperatureWholeC: 29, dewpointWholeC: 23, temperatureTenthsC: null, dewpointTenthsC: null, altimeterInHg: 30.05, seaLevelHpa: null, copies: 1 });
  });

  it('reads an automatic report of a clear sky, and a dew point below zero written with M (31/M31 is 31 and minus 31)', () => {
    const r = decode('TJPS 151735Z AUTO 12018G25KT 8SM CLR 31/M31 A2999 RMK AO2');
    expect(r).toMatchObject({ automatic: true, skyClear: 'CLR', clouds: [], temperatureWholeC: 31, dewpointWholeC: -31, altimeterInHg: 29.99 });
    expect(r.wind).toEqual({ directionDegrees: 120, variable: false, speedKt: 18, gustKt: 25 });
    expect(r.ignored).toEqual(['8SM']);
  });

  it('reads variable wind as variable, with its speed and no direction', () => {
    const r = decode('TJPS 151135Z AUTO VRB04KT 10SM FEW070 SCT090 26/M35 A3002 RMK AO2');
    expect(r.wind).toEqual({ directionDegrees: null, variable: true, speedKt: 4, gustKt: null });
    expect(r.clouds.map((c) => [c.amount, c.baseFt])).toEqual([['FEW', 7000], ['SCT', 9000]]);
    expect(r).toMatchObject({ temperatureWholeC: 26, dewpointWholeC: -35, altimeterInHg: 30.02 });
  });

  it('reads the remarks of a report written twice with extra spaces between the copies', () => {
    const r = decode('TJNR 151653Z AUTO 10013G20KT 10SM FEW028 FEW041 SCT050 29/23 A3005      TJNR 151653Z AUTO 10013G20KT 10SM FEW028 FEW041 SCT050 29/23 A3005 RMK AO2 SLP176 T02940233 $');
    expect(r).toMatchObject({ automatic: true, copies: 2, copiesAgree: true, seaLevelHpa: 1017.6, temperatureTenthsC: 29.4, dewpointTenthsC: 23.3, altimeterInHg: 30.05 });
    expect(r.clouds.map((c) => c.baseFt)).toEqual([2800, 4100, 5000]);
    expect(r.wind).toEqual({ directionDegrees: 100, variable: false, speedKt: 13, gustKt: 20 });
  });

  it('reads a corrected report with three layers', () => {
    const r = decode('TJSJ 151256Z COR 11008KT 10SM FEW026 SCT060 BKN085 27/23 A3009  TJSJ 151256Z COR 11008KT 10SM FEW026 SCT060 BKN085 27/23 A3009 RMK AO2 SLP189 VCSH E-SE T02720233 $');
    expect(r).toMatchObject({ corrected: true, copies: 2, seaLevelHpa: 1018.9, temperatureTenthsC: 27.2, dewpointTenthsC: 23.3, altimeterInHg: 30.09 });
    expect(r.clouds.map((c) => [c.amount, c.baseFt])).toEqual([['FEW', 2600], ['SCT', 6000], ['BKN', 8500]]);
  });

  it('finds the second copy when the service glued it to the group before ("A3000TJPS 151055Z"), and does not read the glued token as a group', () => {
    const r = decode('TJPS 151055Z AUTO 07006KT 10SM FEW042 FEW049 BKN065 25/M35 A3000TJPS 151055Z AUTO 07006KT 10SM FEW042 FEW049 BKN065 25/M35 A3000 RMK AO2');
    expect(r).toMatchObject({ copies: 2, copiesAgree: true, altimeterInHg: 30 });
    expect(r.clouds.map((c) => c.baseFt)).toEqual([4200, 4900, 6500]);
    expect(r.ignored).toEqual(['10SM']);
  });

  it('does not read a group it does not know as a value, and lists it: a typed BNK060 is not a broken layer, CLT is not clear sky', () => {
    const bnk = decode('TJIG 151545Z 10015G23KT 10SM BNK060 31/23 A3004 RMK ATIS F');
    expect(bnk.clouds).toEqual([]);
    expect(bnk.skyClear).toBeNull();
    expect(bnk.ignored).toEqual(['10SM', 'BNK060']);
    const clt = decode('TJBQ 140250Z 12007KT 10SM CLT 25/22 A3008');
    expect(clt).toMatchObject({ clouds: [], skyClear: null });
    expect(clt.ignored).toEqual(['10SM', 'CLT']);
  });

  it('leaves visibility and present weather out of the values and lists them', () => {
    const r = decode('TJSJ 141956Z 08015KT 9SM -RA FEW027 SCT042 SCT085 29/23 A3000   TJSJ 141956Z 08015KT 9SM -RA FEW027 SCT042 SCT085 29/23 A3000 RMK AO2 RAB54 SLP159 P0000 T02890233 $');
    expect(r.ignored).toEqual(['9SM', '-RA']);
    expect(r.clouds.map((c) => c.baseFt)).toEqual([2700, 4200, 8500]);
    expect(r).toMatchObject({ seaLevelHpa: 1015.9, temperatureTenthsC: 28.9, dewpointTenthsC: 23.3 });
  });

  it('reads a report that starts with its type word', () => {
    const r = decode('METAR TJSJ 151656Z 10014KT 10SM SCT035 31/22 A3003');
    expect(r).toMatchObject({ station: 'TJSJ', day: 15, hour: 16, minute: 56 });
    expect(decode('SPECI TJSJ 151700Z 10014KT 10SM SCT035 31/22 A3003').minute).toBe(0);
  });
});

describe('SYNTHETIC reports, built to exercise a rule the real ones do not contain', () => {
  it('SYNTHETIC: calm wind is a direction of 0 and a speed of 0, not a missing wind; sea-level pressure counts from 900 at 500 and above and from 1000 below (SLP982 is 998.2, SLP015 is 1001.5)', () => {
    const r = decode('TJXX 011200Z 00000KT 10SM CLR 02/M01 A2992 RMK AO2 SLP982 T00201010');
    expect(r.wind).toEqual({ directionDegrees: 0, variable: false, speedKt: 0, gustKt: null });
    expect(r).toMatchObject({ seaLevelHpa: 998.2, temperatureTenthsC: 2, dewpointTenthsC: -1, temperatureWholeC: 2, dewpointWholeC: -1 });
    expect(decode('TJXX 011200Z 00000KT 10SM CLR 02/M01 A2992 RMK AO2 SLP015').seaLevelHpa).toBe(1001.5);
    expect(decode('TJXX 011200Z 00000KT 10SM CLR 02/M01 A2992 RMK AO2 SLP500').seaLevelHpa).toBe(950);
    expect(decode('TJXX 011200Z 00000KT 10SM CLR 02/M01 A2992 RMK AO2 SLP499').seaLevelHpa).toBe(1049.9);
  });

  it('SYNTHETIC: a T group with a sign digit of 1 is below zero, in tenths, for each of temperature and dew point on its own', () => {
    const r = decode('TJXX 011200Z 18005KT 10SM CLR 02/M03 A2992 RMK AO2 T10281039');
    expect(r).toMatchObject({ temperatureTenthsC: -2.8, dewpointTenthsC: -3.9 });
    const mixed = decode('TJXX 011200Z 18005KT 10SM CLR 02/M03 A2992 RMK AO2 T00281039');
    expect(mixed).toMatchObject({ temperatureTenthsC: 2.8, dewpointTenthsC: -3.9 });
  });

  it('SYNTHETIC: an altimeter in hectopascals (Q) is read as hectopascals, with the inches left empty', () => {
    const r = decode('LFXX 011200Z 24010KT 9999 FEW020 15/10 Q1013');
    expect(r).toMatchObject({ altimeterHpa: 1013, altimeterInHg: null, temperatureWholeC: 15, dewpointWholeC: 10 });
    expect(r.ignored).toEqual(['9999']);
  });

  it('SYNTHETIC: a missing dew point (25/) is missing, not 0; SLPNO is said, not read as a pressure; NIL is a report with nothing in it', () => {
    expect(decode('TJXX 011200Z 18005KT 10SM CLR 25/ A3000')).toMatchObject({ temperatureWholeC: 25, dewpointWholeC: null });
    expect(decode('TJXX 011200Z 18005KT 10SM CLR 25/20 A3000 RMK AO2 SLPNO')).toMatchObject({ seaLevelHpa: null, seaLevelNotAvailable: true });
    expect(decode('TJXX 011200Z NIL')).toMatchObject({ nil: true, wind: null, clouds: [], temperatureWholeC: null, altimeterInHg: null });
  });

  it('SYNTHETIC: a gust of three digits, and the other ways a clear sky is coded (SKC, NSC, NCD)', () => {
    expect(decode('TJXX 011200Z 270105G120KT 10SM CLR 25/20 A3000').wind).toEqual({ directionDegrees: 270, variable: false, speedKt: 105, gustKt: 120 });
    for (const code of ['SKC', 'NSC', 'NCD']) expect(decode(`TJXX 011200Z 18005KT 10SM ${code} 25/20 A3000`)).toMatchObject({ skyClear: code, clouds: [] });
    expect(decode('TJXX 011200Z 18005KT 10SM CLR 25/20 A3000').skyClear).toBe('CLR');
  });

  it('SYNTHETIC: a visibility in metres (10000) is not a wind: only a group that ends in KT is read as wind', () => {
    const r = decode('LFXX 011200Z 24010KT 10000 FEW020 15/10 Q1013');
    expect(r.wind).toEqual({ directionDegrees: 240, variable: false, speedKt: 10, gustKt: null });
    expect(r.ignored).toEqual(['10000']);
    expect(decode('LFXX 011200Z 10000 FEW020 15/10 Q1013').wind).toBeNull();
  });

  it('SYNTHETIC: an overcast layer is a layer', () => {
    expect(decode('TJXX 011200Z 18005KT 10SM OVC008 25/24 A3000').clouds).toEqual([{ amount: 'OVC', baseFt: 800, type: null }]);
  });

  it('SYNTHETIC: a layer with a cumulonimbus or towering cumulus suffix, and vertical visibility', () => {
    const r = decode('TJXX 011200Z 18005KT 3SM TS BKN015CB VV002 25/24 A3000');
    expect(r.clouds).toEqual([{ amount: 'BKN', baseFt: 1500, type: 'CB' }, { amount: 'VV', baseFt: 200, type: null }]);
    expect(decode('TJXX 011200Z 18005KT 3SM SCT020TCU 25/24 A3000').clouds[0]).toEqual({ amount: 'SCT', baseFt: 2000, type: 'TCU' });
  });

  it('SYNTHETIC: copies that differ are said to differ, and the first is the one read', () => {
    const r = decode('TJXX 011200Z 18005KT CLR 25/20 A3000 TJXX 011200Z 18006KT CLR 25/20 A3000');
    expect(r).toMatchObject({ copies: 2, copiesAgree: false });
    expect(r.wind.speedKt).toBe(5);
  });

  it('SYNTHETIC: three copies are three copies', () => {
    const one = 'TJXX 011200Z 18005KT CLR 25/20 A3000';
    expect(decode(`${one} ${one} ${one} RMK AO2`)).toMatchObject({ copies: 3, copiesAgree: true });
  });

  it('SYNTHETIC: a station name that appears inside the report without a time after it is not a second copy', () => {
    const r = decode('TJXX 011200Z 18005KT CLR 25/20 A3000 RMK AO2 TJXX');
    expect(r.copies).toBe(1);
  });

  it('SYNTHETIC: a wind in another unit is left out of the values and listed, not converted by guess', () => {
    const r = decode('LFXX 011200Z 24005MPS 9999 FEW020 15/10 Q1013');
    expect(r.wind).toBeNull();
    expect(r.ignored).toContain('24005MPS');
  });
});

describe('what is not a report', () => {
  it.each([[''], ['   '], [null], [undefined], [42]])('is not read (%j): there is no raw report', (raw) => {
    expect(decodeMetar(raw)).toEqual({ ok: false, reason: 'There is no raw report.' });
  });

  it.each([['no station here'], ['151656Z 10014KT'], ['TJSJ 15165Z 10014KT'], ['TJSJ 151656 10014KT']])('is not read (%j): it has no station and time group', (raw) => {
    expect(decodeMetar(raw)).toEqual({ ok: false, reason: 'The raw report has no station and time group.' });
  });
});

describe('held to the service\'s own parsed fields over the real reports', () => {
  const all = [];
  for (const [station, c] of Object.entries(nws.corpus)) for (const o of c.observations) all.push({ station, ...o });
  for (const [station, v] of Object.entries(nws.latest)) {
    if (v.status !== 200) continue;
    const p = v.answer.properties;
    all.push({ station: `${station} (latest)`, timestamp: p.timestamp, rawMessage: p.rawMessage, temperature: p.temperature, dewpoint: p.dewpoint, windDirection: p.windDirection, windSpeed: p.windSpeed, windGust: p.windGust, barometricPressure: p.barometricPressure, seaLevelPressure: p.seaLevelPressure, cloudLayers: p.cloudLayers });
  }
  const decoded = all.filter((o) => o.rawMessage).map((o) => ({ o, r: decodeMetar(o.rawMessage) }));
  const tally = {};
  const count = (key, status) => { tally[key] ??= { agree: 0, disagree: 0 }; tally[key][status] += 1; };
  const bad = [];
  for (const { o, r } of decoded) {
    if (!r.ok) continue;
    const d = r.report;
    const check = (key, field, raw, tolerance) => {
      if (field === null || field === undefined || raw === null) return;
      if (Math.abs(field - raw) <= tolerance) count(key, 'agree');
      else { count(key, 'disagree'); bad.push(`${key} ${o.station} ${o.timestamp}: service ${field}, report ${raw}`); }
    };
    const w = d.wind;
    check('temperature, tenths', o.temperature?.value, d.temperatureTenthsC, TOLERANCE.temperatureTenths);
    check('temperature, whole', o.temperature?.value, d.temperatureTenthsC === null ? d.temperatureWholeC : null, TOLERANCE.temperatureWhole);
    check('dew point, tenths', o.dewpoint?.value, d.dewpointTenthsC, TOLERANCE.temperatureTenths);
    check('wind speed', o.windSpeed?.value, w ? w.speedKt * KT_TO_KMH : null, TOLERANCE.windKmh);
    check('wind gust', o.windGust?.value, w && w.gustKt !== null ? w.gustKt * KT_TO_KMH : null, TOLERANCE.windKmh);
    check('wind direction', o.windDirection?.value, w && !w.variable && w.speedKt > 0 ? w.directionDegrees : null, TOLERANCE.direction);
    check('altimeter', o.barometricPressure?.value, d.altimeterInHg === null ? null : d.altimeterInHg * INHG_TO_PA, TOLERANCE.altimeterPa);
    check('sea-level pressure', o.seaLevelPressure?.value, d.seaLevelHpa === null ? null : d.seaLevelHpa * 100, TOLERANCE.seaLevelPa);
    const layers = (o.cloudLayers ?? []);
    const mine = d.clouds.length ? d.clouds : d.skyClear ? [{ amount: d.skyClear, baseFt: null }] : [];
    if (layers.length && mine.length) {
      const same = layers.length === mine.length && layers.every((l, i) => l.amount === mine[i].amount && ((l.base?.value ?? null) === null ? mine[i].baseFt === null : mine[i].baseFt !== null && Math.abs(l.base.value - mine[i].baseFt * FT_TO_M) <= TOLERANCE.cloudBaseM));
      count('clouds', same ? 'agree' : 'disagree');
      if (!same) bad.push(`clouds ${o.station} ${o.timestamp}`);
    }
  }

  it('decodes every real report that has a raw message, with a station and time group', () => {
    expect(decoded.length).toBeGreaterThan(130);
    expect(decoded.filter(({ r }) => !r.ok)).toEqual([]);
  });

  it('agrees with the service wherever both gave a value: no real report disagrees beyond the tolerance', () => {
    expect(bad).toEqual([]);
  });

  it('is not vacuous: each quantity was compared on real reports, many times', () => {
    expect(tally['wind speed'].agree).toBeGreaterThanOrEqual(20);
    expect(tally['wind gust'].agree).toBeGreaterThanOrEqual(20);
    expect(tally['wind direction'].agree).toBeGreaterThanOrEqual(20);
    expect(tally['temperature, tenths'].agree).toBeGreaterThanOrEqual(10);
    expect(tally['temperature, whole'].agree).toBeGreaterThanOrEqual(5);
    expect(tally['dew point, tenths'].agree).toBeGreaterThanOrEqual(10);
    expect(tally.altimeter.agree).toBeGreaterThanOrEqual(20);
    expect(tally['sea-level pressure'].agree).toBeGreaterThanOrEqual(10);
    expect(tally.clouds.agree).toBeGreaterThanOrEqual(50);
  });

  it('has the report\'s own time group at the time of the observation, on every report', () => {
    for (const { o, r } of decoded) {
      const t = new Date(o.timestamp);
      expect([r.report.day, r.report.hour, r.report.minute]).toEqual([t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes()]);
    }
  });

  it('leaves out of the values only what is visibility, present weather, or one of the typed groups the real reports contain', () => {
    const known = /^(\d+(\/\d+)?SM|[-+]?(VC)?[A-Z]{2,6}|BNK\d{3}|CLT)$/;
    const odd = decoded.flatMap(({ o, r }) => r.report.ignored.filter((t) => !known.test(t)).map((t) => `${o.station} ${o.timestamp}: ${t}`));
    expect(odd).toEqual([]);
  });

  it('has the service\'s own parsed fields EMPTY for most of these reports: the reason a raw report is decoded at all', () => {
    const emptyWind = decoded.filter(({ o }) => o.windSpeed?.value === null || o.windSpeed?.value === undefined).length;
    expect(emptyWind).toBeGreaterThan(decoded.length / 2);
    const lostGust = decoded.filter(({ o, r }) => r.ok && r.report.wind?.gustKt && (o.windGust?.value ?? null) === null).length;
    expect(lostGust).toBeGreaterThan(10);
    const lostClouds = decoded.filter(({ o, r }) => r.ok && r.report.clouds.length && !(o.cloudLayers ?? []).length).length;
    expect(lostClouds).toBeGreaterThan(40);
  });
});
