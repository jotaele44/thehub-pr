import { describe, expect, it } from 'vitest';
import {
  amountText, baseText, cToF, compassPoint, directionText, kmhToKt, layerText, mToFt, observedText, paToHpa, paToInHg, pressureText, providerText, qcText, rawStateText,
  statusText, stationLabel, stationListText, temperatureText, windSpeedText,
} from './weatherView';
import { decodeMetar } from './metar';
import { assess, parseObservation } from './weather';
import nws from './fixtures/nwsObservations.json';

// P7-B: what the weather panel says, as pure functions. The conversions are held to closed forms that are not this code's own arithmetic.
describe('conversions, held to closed forms', () => {
  it('Celsius to Fahrenheit: water freezes at 32, boils at 212, and the two scales meet at minus 40', () => {
    expect(cToF(0)).toBe(32);
    expect(cToF(100)).toBe(212);
    expect(cToF(-40)).toBe(-40);
    expect(cToF(37)).toBeCloseTo(98.6, 9);
  });

  it('a knot is 1.852 km/h by definition (a nautical mile an hour), and 10 knots is 18.52', () => {
    expect(kmhToKt(1.852)).toBeCloseTo(1, 12);
    expect(kmhToKt(18.52)).toBeCloseTo(10, 12);
    expect(kmhToKt(0)).toBe(0);
  });

  it('a standard atmosphere is 101325 Pa, 1013.25 hPa and 29.9213 inches of mercury', () => {
    expect(paToHpa(101325)).toBe(1013.25);
    expect(paToInHg(101325)).toBeCloseTo(29.9213, 4);
    expect(paToInHg(3386.389)).toBeCloseTo(1, 12);
  });

  it('a foot is 0.3048 m by definition: 1000 ft is 304.8 m', () => {
    expect(mToFt(0.3048)).toBeCloseTo(1, 12);
    expect(mToFt(304.8)).toBeCloseTo(1000, 9);
  });
});

describe('the compass point a wind blows from, to 16 points', () => {
  it('names the 16 points at their centres and changes at the edges between them (11.25 degrees is the edge of north)', () => {
    const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
    points.forEach((name, i) => expect(compassPoint(i * 22.5)).toBe(name));
    expect(compassPoint(11.24)).toBe('N');
    expect(compassPoint(11.25)).toBe('NNE');
    expect(compassPoint(348.74)).toBe('NNW');
    expect(compassPoint(348.75)).toBe('N');
  });

  it('puts 100 degrees at east (the real wind of San Juan that day), 225 at south-west, 360 at north, and a negative angle on the circle', () => {
    expect(compassPoint(100)).toBe('E');
    expect(compassPoint(225)).toBe('SW');
    expect(compassPoint(360)).toBe('N');
    expect(compassPoint(-90)).toBe('W');
    expect(compassPoint(450)).toBe('E');
  });
});

describe('the words of a value', () => {
  it('writes each reading to the places its source can mean, with the second unit beside it', () => {
    expect(temperatureText(30.6)).toBe('30.6 °C (87.1 °F)');
    expect(temperatureText(-31)).toBe('-31.0 °C (-23.8 °F)');
    expect(windSpeedText(25.928)).toBe('25.9 km/h (14.0 kt)');
    expect(windSpeedText(0)).toBe('0.0 km/h (0.0 kt)');
    expect(directionText(100)).toBe('100° (from the E)');
    expect(directionText(0)).toBe('0° (from the N)');
    expect(pressureText(101690)).toBe('1016.9 hPa (30.03 inHg)');
    expect(pressureText(101325)).toBe('1013.3 hPa (29.92 inHg)');
    expect(baseText(1070)).toBe('1070 m (3,510 ft)');
    expect(baseText(0)).toBe('0 m (0 ft)');
    expect(baseText(1070.6)).toBe('1071 m (3,512 ft)');
    expect(baseText(1070.4)).toBe('1070 m (3,512 ft)');
    expect(directionText(100.6)).toBe('101° (from the E)');
    expect(directionText(100.4)).toBe('100° (from the E)');
  });

  it('names a cloud amount in the standard coding (eighths of the sky), and a layer with its base; an unknown amount says it is not known', () => {
    expect(amountText('FEW')).toBe('few (1 to 2 oktas)');
    expect(amountText('SCT')).toBe('scattered (3 to 4 oktas)');
    expect(amountText('BKN')).toBe('broken (5 to 7 oktas)');
    expect(amountText('OVC')).toBe('overcast (8 oktas)');
    expect(amountText('CLR')).toMatch(/clear.*automated station saw none/);
    expect(amountText('NSC')).toBe('no significant cloud');
    expect(amountText('ZZZ')).toBe('ZZZ (not a coding this page knows)');
    expect(amountText(null)).toMatch(/unknown amount/);
    expect(layerText({ amount: 'SCT', baseM: 1070 })).toBe('scattered (3 to 4 oktas) at 1070 m (3,510 ft)');
    expect(layerText({ amount: 'CLR', baseM: null })).toBe(amountText('CLR'));
  });

  it('explains every quality flag the service can give, as the Meteorological Assimilation Data Ingest System defines it, and says so for a flag it does not know or none', () => {
    const codes = { Z: /preliminary, no quality control/, C: /level 1/, S: /levels 1 and 2/, V: /levels 1, 2 and 3/, X: /rejected/, Q: /questioned/, G: /good/, B: /bad/, T: /virtual temperature/ };
    for (const [code, words] of Object.entries(codes)) {
      expect(qcText(code)).toMatch(new RegExp(`^${code}: `));
      expect(qcText(code)).toMatch(words);
    }
    expect(qcText('K')).toBe('K: a flag this page does not know');
    expect(qcText(null)).toBe('no quality-control flag');
    expect(qcText(undefined)).toBe('no quality-control flag');
  });

  it('says what each status means in words a reader can act on', () => {
    expect(statusText('AGREE')).toMatch(/agree/);
    expect(statusText('DISAGREE')).toMatch(/DISAGREE.*neither is chosen/);
    expect(statusText('FIELD_ONLY')).toMatch(/field only/);
    expect(statusText('RAW_ONLY')).toMatch(/decoded from the raw report.*empty/);
    expect(statusText('NOT_REPORTED')).toBe('not reported');
    expect(statusText('SOMETHING')).toBe('SOMETHING');
  });

  it('names a provider with its own identifier kept, explains only the ones it is sure of, and says when there is none', () => {
    expect(providerText('APRSWXNET')).toBe('APRSWXNET (amateur radio weather stations)');
    expect(providerText('HADS')).toMatch(/Hydrometeorological Automated Data System/);
    expect(providerText('RAWS')).toMatch(/remote automatic weather stations/);
    expect(providerText('NOS-NWLON')).toMatch(/water-level/);
    expect(providerText('ASOS')).toMatch(/automated airport/);
    expect(providerText('OTHER-MTR')).toBe('OTHER-MTR');
    expect(providerText('MesoWest')).toBe('MesoWest');
    expect(providerText(null)).toBe('no provider given');
    expect(stationLabel({ id: 'TJSJ', name: 'San Juan' })).toBe('San Juan (TJSJ)');
    expect(stationLabel({ id: '41053', name: null })).toBe('41053 (41053)');
  });

  it('says when it was observed and how long before the read, and says nothing of the age when it is not known', () => {
    const t = Date.parse('2026-12-15T16:56:00Z');
    expect(observedText({ timestamp: t }, 71 * 60_000 + 22_000)).toBe('Observed 2026-12-15 16:56:00 UTC (1 h 11 min before it was read)');
    expect(observedText({ timestamp: t }, null)).toBe('Observed 2026-12-15 16:56:00 UTC');
  });
});

describe('what is said of the raw report', () => {
  const about = (id) => rawStateText(assess(parseObservation(nws.latest[id].answer), Date.parse(nws.retrievedAt)));
  it('says there is no raw report to check against, and what could not be read', () => {
    expect(about('41053')).toBe('The service gave no raw report for this station, so its fields cannot be checked against one.');
    const garbled = assess({ rawMessage: 'garbled', timestamp: 0, fields: nws.latest ? parseObservation(nws.latest.TJSJ.answer).fields : {}, cloudLayers: [] }, 0);
    expect(rawStateText(garbled)).toMatch(/could not be read \(The raw report has no station and time group\.\)/);
  });

  it('says a report written twice was written twice, and which groups were not read', () => {
    expect(about('TJSJ')).toBe('Decoded from the raw report; the service\'s raw message holds the report 2 times; the first is read; not read: 10SM.');
    expect(about('TJBQ')).toBe('Decoded from the raw report; not read: 10SM.');
    expect(about('TJIG')).toBe('Decoded from the raw report; not read: 10SM.');
  });

  it('says plainly when a report is decoded and has nothing to note', () => {
    const d = decodeMetar('TJXX 151200Z 10010KT CLR 25/20 A3000');
    expect(rawStateText({ rawState: 'DECODED', report: d.report, timeAgrees: true })).toBe('Decoded from the raw report.');
  });

  it('says when the report\'s own time is not the observation\'s, and when copies differ', () => {
    const d = decodeMetar('TJXX 151200Z 10010KT CLR 25/20 A3000 TJXX 151200Z 10011KT CLR 25/20 A3000');
    expect(rawStateText({ rawState: 'DECODED', report: d.report, timeAgrees: false })).toBe('Decoded from the raw report; the service\'s raw message holds the report 2 times, and the copies differ; the first is read; the report\'s own time is not the time of the observation.');
  });
});

describe('the sentence about the list of stations', () => {
  const stations = new Array(157).fill(null);
  const CLEAN = '157 stations in Puerto Rico, of different kinds: the provider of each is shown beside its name.';

  it('says how many stations there are, as before, when every entry of the service\'s list was a station', () => {
    expect(stationListText({ state: 'OK', stations, rejected: 0, duplicates: 0 })).toBe(CLEAN);
  });

  it('says how many entries of the list were not listed, and why, so a count is never quietly short', () => {
    expect(stationListText({ state: 'OK', stations, rejected: 1, duplicates: 0 })).toBe(`${CLEAN} 1 entry of the service's list had no usable identifier and is not listed.`);
    expect(stationListText({ state: 'OK', stations, rejected: 2, duplicates: 0 })).toBe(`${CLEAN} 2 entries of the service's list had no usable identifier and are not listed.`);
    expect(stationListText({ state: 'OK', stations, rejected: 0, duplicates: 1 })).toBe(`${CLEAN} 1 entry of the service's list repeated an identifier and is listed once.`);
    expect(stationListText({ state: 'OK', stations, rejected: 0, duplicates: 3 })).toBe(`${CLEAN} 3 entries of the service's list repeated an identifier and are listed once.`);
    expect(stationListText({ state: 'OK', stations, rejected: 2, duplicates: 3 })).toBe(
      `${CLEAN} 2 entries of the service's list had no usable identifier and are not listed. 3 entries of the service's list repeated an identifier and are listed once.`,
    );
  });

  it('says that the pages ran out before the list did, and what was not listed as well', () => {
    const cut = 'The first 157 stations are listed; the service has more than this page limit reads.';
    expect(stationListText({ state: 'TRUNCATED', stations, rejected: 0, duplicates: 0 })).toBe(cut);
    expect(stationListText({ state: 'TRUNCATED', stations, rejected: 1, duplicates: 1 })).toBe(
      `${cut} 1 entry of the service's list had no usable identifier and is not listed. 1 entry of the service's list repeated an identifier and is listed once.`,
    );
  });

  it('says why there is no list, and that the default station is offered, and says nothing while it is being read', () => {
    expect(stationListText({ state: 'UNAVAILABLE', reason: 'The service answered HTTP 503.', stations: null, rejected: 0, duplicates: 0 })).toBe(
      'The list of stations could not be read (The service answered HTTP 503.); the default station is offered.',
    );
    expect(stationListText(null)).toBe('Reading the list of stations…');
  });
});
