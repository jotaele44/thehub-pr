import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT_TRACK_CONTRACT, MAX_ROWS, TRACK_POLICY, TRACK_QUALITY, assessTrack, describeTracksFile, parseInstant, parseTrackCsv, parseTrackGeoJson, validateDeclaration,
} from './aircraftTracks';

const DECLARED = { source: 'unit-test file', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
const row = (time, lat, lon, altitude, extra = '') => `${time},${lat},${lon},${altitude}${extra}`;
const csv = (...rows) => ['time,lat,lon,altitude', ...rows].join('\n');
const at = (seconds) => new Date(Date.UTC(2026, 10, 4, 12, 0, seconds)).toISOString();

describe('the declaration', () => {
  it('requires a source, an altitude reference and a unit, and guesses none of them', () => {
    expect(() => validateDeclaration({})).toThrow(/where the tracks came from/);
    expect(() => validateDeclaration({ source: 'x' })).toThrow(/altitude reference/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'GPS' })).toThrow(/altitude reference/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'ELLIPSOID' })).toThrow(/altitude unit/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'ELLIPSOID', altitudeUnits: 'km' })).toThrow(/altitude unit/);
  });

  it('needs the geoid separation for a height above mean sea level and an uncertainty for a barometric altitude', () => {
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'MSL', altitudeUnits: 'm' })).toThrow(/geoid separation/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'MSL', altitudeUnits: 'm', geoidSeparationMetres: 500 })).toThrow(/geoid separation/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft' })).toThrow(/barometric \(pressure\) altitude is not a geometric height/);
    expect(() => validateDeclaration({ source: 'x', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft', altitudeUncertaintyMetres: 0 })).toThrow(/more than 0/);
    const baro = validateDeclaration({ source: 'x', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft', altitudeUncertaintyMetres: 150 });
    expect(baro.notes.join(' ')).toMatch(/not a height above the ellipsoid/);
  });

  it('records an undeclared clock as UTC as written, and a declared one as a shift', () => {
    expect(validateDeclaration(DECLARED).clockOffsetDeclared).toBe(false);
    expect(validateDeclaration(DECLARED).notes.join(' ')).toMatch(/No clock offset was declared/);
    const shifted = validateDeclaration({ ...DECLARED, clockOffsetSeconds: -2.5 });
    expect(shifted).toMatchObject({ clockOffsetSeconds: -2.5, clockOffsetDeclared: true });
    expect(() => validateDeclaration({ ...DECLARED, clockOffsetSeconds: 90000 })).toThrow(/within a day/);
    expect(() => validateDeclaration({ ...DECLARED, horizontalUncertaintyMetres: -1 })).toThrow(/horizontalUncertaintyMetres/);
  });
});

describe('timestamps', () => {
  it('reads ISO 8601 with a zone and nothing else', () => {
    expect(parseInstant('2026-11-04T12:00:00Z').ms).toBe(Date.UTC(2026, 10, 4, 12));
    expect(parseInstant('2026-11-04T12:00:00.250Z').ms).toBe(Date.UTC(2026, 10, 4, 12, 0, 0, 250));
    expect(parseInstant('2026-11-04 14:00:00+02:00').ms).toBe(Date.UTC(2026, 10, 4, 12));
    expect(parseInstant('2026-11-04T07:30-04:30').ms).toBe(Date.UTC(2026, 10, 4, 12));
    for (const bad of ['2026-11-04T12:00:00', 'Nov 4 2026 12:00', '2026-02-31T12:00:00Z', '2026-13-01T12:00:00Z', '2026-11-04T25:00:00Z', '12:00:00Z', '']) {
      expect(parseInstant(bad).error, bad).toBeTruthy();
    }
    expect(parseInstant(1789000000).error).toMatch(/not text/);
  });

  it('reads epoch seconds only when told to, and refuses milliseconds', () => {
    expect(parseInstant('1793448000', 'EPOCH_SECONDS').ms).toBe(1793448000000);
    expect(parseInstant(1793448000.5, 'EPOCH_SECONDS').ms).toBe(1793448000500);
    expect(parseInstant('1793448000000', 'EPOCH_SECONDS').error).toMatch(/milliseconds/);
    expect(parseInstant('12', 'EPOCH_SECONDS').error).toMatch(/outside 2001 to 2096/);
    expect(parseInstant('abc', 'EPOCH_SECONDS').error).toBeTruthy();
  });
});

describe('parseTrackCsv', () => {
  it('reads a track, converts feet and a geoid separation to a height above the ellipsoid, and shifts a declared clock', () => {
    const text = csv(row(at(0), 18.5, -66.2, 10000), row(at(10), 18.5, -66.19, 10000));
    const parsed = parseTrackCsv(text, { ...DECLARED, altitudeReference: 'MSL', altitudeUnits: 'ft', geoidSeparationMetres: -43.1, clockOffsetSeconds: 2 });
    expect(parsed.contract).toBe(AIRCRAFT_TRACK_CONTRACT);
    const [track] = parsed.tracks;
    expect(track.id).toBe('track-1');
    expect(track.observations[0].height).toBeCloseTo(3048 - 43.1, 6);
    expect(track.observations[0].ms).toBe(Date.UTC(2026, 10, 4, 12, 0, 2));
    expect(parsed.notes.join(' ')).toMatch(/geoid separation given \(-43.1 m\)/);
  });

  it('groups rows by id, labels a track by its callsign without treating it as an identity, and handles quotes, CRLF and a byte-order mark', () => {
    const text = `﻿Time,Lat,Lon,Altitude,ID,Callsign\r\n${at(0)},18.5,-66.2,3000,a,"LOVE, AIR 1"\r\n${at(5)},18.5,-66.19,3000,a,\r\n${at(0)},18.4,-66.1,2000,b,\r\n${at(5)},18.4,-66.09,2000,b,\r\n`;
    const parsed = parseTrackCsv(text, DECLARED);
    expect(parsed.tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(parsed.tracks[0].label).toBe('LOVE, AIR 1');
    expect(parsed.tracks[1].label).toBeNull();
    expect(parsed.notes.join(' ')).toMatch(/callsign or identifier in a file is a label/);
  });

  it('counts and lists every row it could not read, with the reason, and never reads a missing altitude as ground level', () => {
    const text = csv(
      row(at(0), 18.5, -66.2, 3000), row(at(5), 18.5, -66.19, ''), row(at(10), 91, -66.18, 3000), row(at(15), 18.5, -66.17, 3000),
      row('2026-11-04T12:00:20', 18.5, -66.16, 3000), row(at(15), 18.6, -66.17, 3000), row(at(25), 18.5, -66.14, 3000),
    );
    const parsed = parseTrackCsv(text, DECLARED);
    expect(parsed.rows).toBe(7);
    expect(parsed.tracks[0].observations).toHaveLength(3);
    expect(parsed.rejected.count).toBe(4);
    const reasons = parsed.rejected.listed.map((r) => r.reason).join(' | ');
    expect(reasons).toMatch(/altitude is missing \(it is not assumed to be ground level\)/);
    expect(reasons).toMatch(/latitude is missing or not between -90 and 90/);
    expect(reasons).toMatch(/UTC designator/);
    expect(reasons).toMatch(/second report at the same instant/);
    // the file's row numbers, counting the header as row 1
    expect(parsed.rejected.listed.map((r) => r.index)).toEqual([3, 4, 6, 7]);
  });

  it('sorts reports that arrive out of order', () => {
    const parsed = parseTrackCsv(csv(row(at(10), 18.5, -66.19, 3000), row(at(0), 18.5, -66.2, 3000)), DECLARED);
    expect(parsed.tracks[0].observations.map((o) => o.ms)).toEqual([Date.UTC(2026, 10, 4, 12), Date.UTC(2026, 10, 4, 12, 0, 10)]);
  });

  it('refuses a file that is empty, has no header columns, or is too large, and says what it needs', () => {
    expect(() => parseTrackCsv('', DECLARED)).toThrow(/empty/);
    expect(() => parseTrackCsv('time,lat,lon\n1,2,3', DECLARED)).toThrow(/"altitude" is missing/);
    expect(() => parseTrackCsv('time,lat,lon,altitude', DECLARED)).toThrow(/no rows/);
    expect(() => parseTrackCsv(`time,lat,lon,altitude\n"${at(0)}`, DECLARED)).toThrow(/never closes/);
    expect(() => parseTrackCsv(csv(...Array.from({ length: MAX_ROWS + 1 }, (_, i) => row(at(i), 18.5, -66.2, 3000))), DECLARED)).toThrow(/at most 50000/);
    expect(() => parseTrackCsv(csv(row(at(0), 18.5, -66.2, 3000)), { source: 'x' })).toThrow(/altitude reference/);
  });

  it('says plainly what the file is not: all air traffic', () => {
    const parsed = parseTrackCsv(csv(row(at(0), 18.5, -66.2, 3000), row(at(5), 18.5, -66.19, 3000)), DECLARED);
    expect(parsed.limits.join(' ')).toMatch(/not all air traffic/);
    expect(parsed.limits.join(' ')).toMatch(/nothing is extrapolated/);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.tracks[0])).toBe(true);
  });
});

// The provider playback layout: the per-flight CSV export a subscriber can download from a flight-tracking provider,
// header Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction (documented in skywatcher-pr's FR24 runbook and written by its
// harvester). Every row below is invented (callsign N0SYN, a point near San Juan): no real capture is used anywhere.
describe('the provider playback layout (SYNTHETIC rows)', () => {
  const P_HEAD = 'Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction';
  const T0 = Date.UTC(2026, 3, 9, 14, 8, 39);
  const iso = (s) => new Date(T0 + s * 1000).toISOString().replace('.000Z', 'Z');
  const prow = (s, position = '"18.4663, -66.1057"', altitude = 1000, o = {}) => `${o.ts ?? (T0 / 1000 + s)},${o.utc ?? iso(s)},${o.call ?? 'N0SYN'},${position},${altitude},${o.speed ?? 120},${o.dir ?? 90}`;
  const pcsv = (...rows) => [P_HEAD, ...rows].join('\n');
  const BARO = { source: 'SYNTHETIC provider file', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft', altitudeUncertaintyMetres: 150 };
  const reasons = (parsed) => parsed.rejected.listed.map((r) => r.reason);

  it('reads the time from UTC, the position as latitude then longitude, the altitude in the declared unit and the callsign as a label', () => {
    const parsed = parseTrackCsv(pcsv(prow(0, '"18.4663, -66.1057"', 1000), prow(10, '"18.4700, -66.1000"', 1100)), BARO);
    expect(parsed.format).toBe('CSV');
    expect(parsed.rows).toBe(2);
    expect(parsed.rejected.count).toBe(0);
    const [track] = parsed.tracks;
    expect(track.id).toBe('track-1');
    expect(track.label).toBe('N0SYN');
    expect(track.observations.map((o) => [o.ms, o.lat, o.lon])).toEqual([[T0, 18.4663, -66.1057], [T0 + 10000, 18.47, -66.1]]);
    expect(track.observations[0].height).toBeCloseTo(1000 * 0.3048, 9);
    expect(track.observations[1].height).toBeCloseTo(1100 * 0.3048, 9);
  });

  it('gives exactly what the same rows give in the plain layout', () => {
    const provider = parseTrackCsv(pcsv(prow(0, '"18.4663, -66.1057"', 1000), prow(10, '"18.4700, -66.1000"', 1100), prow(20, '"18.4740, -66.0950"', 1200)), BARO);
    const plain = parseTrackCsv(csv(row(iso(0), 18.4663, -66.1057, 1000), row(iso(10), 18.47, -66.1, 1100), row(iso(20), 18.474, -66.095, 1200)), BARO);
    expect(provider.tracks[0].observations).toEqual(plain.tracks[0].observations);
    expect(provider.tracks[0].quality).toEqual(plain.tracks[0].quality);
  });

  it('says how it read the file, and says nothing of the kind for the plain layout (so earlier receipts are unchanged)', () => {
    const provider = parseTrackCsv(pcsv(prow(0), prow(10)), BARO);
    expect(provider.notes.join(' ')).toMatch(/provider playback layout/);
    expect(provider.notes.join(' ')).toMatch(/UTC column/);
    expect(provider.notes.join(' ')).toMatch(/Position column/);
    expect(provider.notes.join(' ')).toMatch(/Speed and Direction are not used/);
    expect(provider.notes.join(' ')).toMatch(/declared above/);
    const plain = parseTrackCsv(csv(row(iso(0), 18.5, -66.1, 1000), row(iso(10), 18.5, -66.1, 1000)), BARO);
    expect(plain.notes.join(' ')).not.toMatch(/provider playback/);
  });

  it('still needs the declaration and never takes an altitude unit or reference from the file', () => {
    expect(() => parseTrackCsv(pcsv(prow(0)), { source: 'x' })).toThrow(/altitude reference/);
    expect(() => parseTrackCsv(pcsv(prow(0)), { source: 'x', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft' })).toThrow(/barometric \(pressure\) altitude is not a geometric height/);
    const feet = parseTrackCsv(pcsv(prow(0, '"18.5, -66.1"', 1000)), BARO).tracks[0].observations[0].height;
    const metres = parseTrackCsv(pcsv(prow(0, '"18.5, -66.1"', 1000)), { ...BARO, altitudeUnits: 'm' }).tracks[0].observations[0].height;
    expect(feet).toBeCloseTo(304.8, 6);
    expect(metres).toBe(1000);
  });

  it('does not swap latitude and longitude', () => {
    const [o] = parseTrackCsv(pcsv(prow(0, '"18.5, -66.2"')), BARO).tracks[0].observations;
    expect(o.lat).toBe(18.5);
    expect(o.lon).toBe(-66.2);
  });

  it('reads a Position with or without a space, in parentheses or in square brackets, and nothing else', () => {
    for (const position of ['"18.5,-66.2"', '"18.5, -66.2"', '"(18.5, -66.2)"', '"[18.5, -66.2]"', '"  18.5 ,  -66.2  "']) {
      const parsed = parseTrackCsv(pcsv(prow(0, position), prow(10, position)), BARO);
      expect(parsed.rejected.count, position).toBe(0);
      expect(parsed.tracks[0].observations[0]).toMatchObject({ lat: 18.5, lon: -66.2 });
    }
    for (const position of ['"18.5, -66.2, 100"', '"18.5"', '""', '"18.5; -66.2"', '"abc, def"', '"(18.5, -66.2]"', '"18.5 -66.2"']) {
      const parsed = parseTrackCsv(pcsv(prow(0, position), prow(10), prow(20)), BARO);
      expect(parsed.rejected.count, position).toBe(1);
      expect(reasons(parsed)[0], position).toMatch(/position is not "latitude, longitude"/);
      expect(parsed.tracks[0].observations).toHaveLength(2);
    }
  });

  it('keeps the range checks: a latitude or longitude that is not one is rejected, and counted', () => {
    const parsed = parseTrackCsv(pcsv(prow(0, '"91.0, -66.1"'), prow(10, '"18.5, -181.0"'), prow(20)), BARO);
    expect(parsed.rejected.count).toBe(2);
    expect(reasons(parsed)).toEqual([expect.stringMatching(/latitude/), expect.stringMatching(/longitude/)]);
    expect(parsed.tracks[0].observations).toHaveLength(1);
  });

  it('reads UTC as ISO 8601 with a zone and refuses a time with none, naming the row', () => {
    const naive = parseTrackCsv(pcsv(prow(0, undefined, 1000, { utc: '2026-04-09T14:08:39' }), prow(10)), BARO);
    expect(naive.rejected.count).toBe(1);
    expect(naive.rejected.listed[0]).toMatchObject({ index: 2, track: 'track-1' });
    expect(reasons(naive)[0]).toMatch(/ISO 8601 with a UTC designator/);
    const offset = parseTrackCsv(pcsv(prow(0, undefined, 1000, { utc: '2026-04-09T16:08:39+02:00' }), prow(10)), BARO);
    expect(offset.tracks[0].observations[0].ms).toBe(T0);
    const spaced = parseTrackCsv(pcsv(prow(0, undefined, 1000, { utc: '2026-04-09 14:08:39Z' }), prow(10)), BARO);
    expect(spaced.tracks[0].observations[0].ms).toBe(T0);
    const empty = parseTrackCsv(pcsv(prow(0, undefined, 1000, { utc: '' }), prow(10)), BARO);
    expect(empty.rejected.count).toBe(1);
  });

  it('uses Timestamp only to check UTC: a disagreement of more than a second rejects the row, anything else is not compared', () => {
    const disagree = parseTrackCsv(pcsv(prow(0, undefined, 1000, { ts: T0 / 1000 + 5 }), prow(10)), BARO);
    expect(disagree.rejected.count).toBe(1);
    expect(reasons(disagree)[0]).toMatch(/UTC and Timestamp disagree by 5 s/);
    expect(disagree.tracks[0].observations).toHaveLength(1);
    // the other direction: a Timestamp earlier than UTC is just as wrong
    const earlier = parseTrackCsv(pcsv(prow(0, undefined, 1000, { ts: T0 / 1000 - 5 }), prow(10)), BARO);
    expect(earlier.rejected.count).toBe(1);
    expect(reasons(earlier)[0]).toMatch(/UTC and Timestamp disagree by 5 s/);
    const within = parseTrackCsv(pcsv(prow(0, undefined, 1000, { utc: '2026-04-09T14:08:39.500Z' }), prow(10)), BARO);
    expect(within.rejected.count).toBe(0);
    expect(within.tracks[0].observations[0].ms).toBe(T0 + 500);
    const exactlyOneSecond = parseTrackCsv(pcsv(prow(0, undefined, 1000, { ts: T0 / 1000 + 1 }), prow(10)), BARO);
    expect(exactlyOneSecond.rejected.count).toBe(0);
    for (const ts of ['1', '', 'abc', String(T0), '99999999999']) {
      const parsed = parseTrackCsv(pcsv(prow(0, undefined, 1000, { ts }), prow(10)), BARO);
      expect(parsed.rejected.count, `Timestamp ${ts}`).toBe(0);
    }
  });

  it('never reads a missing or non-numeric altitude as ground level, and rejects an impossible one', () => {
    const parsed = parseTrackCsv(pcsv(prow(0, undefined, ''), prow(10, undefined, 'ground'), prow(20, undefined, 2000000), prow(30)), BARO);
    expect(parsed.rejected.count).toBe(3);
    expect(reasons(parsed)[0]).toMatch(/altitude is missing/);
    expect(reasons(parsed)[1]).toMatch(/altitude is missing/);
    expect(reasons(parsed)[2]).toMatch(/altitude is outside/);
    expect(parsed.tracks[0].observations).toHaveLength(1);
  });

  it('does not use Speed or Direction, so a value that is not a number there changes nothing', () => {
    const parsed = parseTrackCsv(pcsv(prow(0, undefined, 1000, { speed: 'fast', dir: '' }), prow(10, undefined, 1000, { speed: '', dir: 'north' })), BARO);
    expect(parsed.rejected.count).toBe(0);
    expect(parsed.tracks[0].observations).toHaveLength(2);
  });

  it('finds the layout by its column names, whatever their case or spacing, and ignores other columns', () => {
    const header = 'timestamp, UTC ,CALLSIGN,position,ALTITUDE,speed,direction,Squawk';
    const parsed = parseTrackCsv([header, ...[prow(0), prow(10)].map((r) => `${r},SYN`)].join('\r\n'), BARO);
    expect(parsed.rejected.count).toBe(0);
    expect(parsed.tracks[0].observations).toHaveLength(2);
    const bom = parseTrackCsv(`﻿${pcsv(prow(0), prow(10))}`, BARO);
    expect(bom.tracks[0].observations).toHaveLength(2);
  });

  it('takes the plain layout when both are present, and does not need a Callsign column', () => {
    const both = parseTrackCsv(['time,lat,lon,altitude,UTC,Position', `${iso(0)},18.5,-66.1,1000,2020-01-01T00:00:00Z,"1, 2"`, `${iso(10)},18.5,-66.1,1000,2020-01-01T00:00:10Z,"1, 2"`].join('\n'), BARO);
    expect(both.tracks[0].observations[0]).toMatchObject({ ms: T0, lat: 18.5 });
    expect(both.notes.join(' ')).not.toMatch(/provider playback/);
    const bare = parseTrackCsv(['UTC,Position,Altitude', `${iso(0)},"18.5, -66.1",1000`, `${iso(10)},"18.5, -66.1",1000`].join('\n'), BARO);
    expect(bare.tracks[0].label).toBeNull();
    expect(bare.tracks[0].observations).toHaveLength(2);
  });

  it('says what it needs when the header is neither layout, naming both', () => {
    expect(() => parseTrackCsv('UTC,Position\n2026-04-09T14:08:39Z,"1, 2"', BARO)).toThrow(/"altitude" is missing/);
    expect(() => parseTrackCsv('UTC,Position\n2026-04-09T14:08:39Z,"1, 2"', BARO)).toThrow(/provider playback export/);
    expect(() => parseTrackCsv('Timestamp,Position,Altitude\n1,"1, 2",3', BARO)).toThrow(/needs a header row/);
  });
});

describe('what a person is told about how their tracks file was read', () => {
  const P_HEAD = 'Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction';
  const T0 = Date.UTC(2026, 3, 9, 14, 8, 39);
  const iso = (s) => new Date(T0 + s * 1000).toISOString().replace('.000Z', 'Z');
  const prow = (s, o = {}) => `${o.ts ?? (T0 / 1000 + s)},${iso(s)},N0SYN,"18.4663, -66.1057",${o.alt ?? 1000},120,90`;
  const BARO = { source: 'SYNTHETIC provider file', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft', altitudeUncertaintyMetres: 150 };

  it('names the layout that was read: provider playback for that header, plain for the other, none for GeoJSON', () => {
    expect(parseTrackCsv([P_HEAD, prow(0), prow(10)].join('\n'), BARO).layout).toBe('provider-playback');
    expect(parseTrackCsv(csv(row(at(0), 18.5, -66.2, 1000), row(at(10), 18.5, -66.2, 1000)), DECLARED).layout).toBe('plain');
    const point = { type: 'Feature', properties: { time: at(0) }, geometry: { type: 'Point', coordinates: [-66.2, 18.5, 1000] } };
    expect(parseTrackGeoJson({ type: 'FeatureCollection', features: [point] }, DECLARED).layout).toBeNull();
  });

  it('says nothing for a plain file in which every row was read (there is nothing to add)', () => {
    expect(describeTracksFile(parseTrackCsv(csv(row(at(0), 18.5, -66.2, 1000), row(at(10), 18.5, -66.2, 1000)), DECLARED))).toBeNull();
  });

  it('says how a provider file was read, even when every row was read', () => {
    const info = describeTracksFile(parseTrackCsv([P_HEAD, prow(0), prow(10)].join('\n'), BARO));
    expect(info).toMatchObject({ format: 'CSV', layout: 'provider-playback', rows: 2, rejected: { count: 0, listed: [] } });
    expect(info.note).toMatch(/provider playback layout/);
    expect(info.note).toMatch(/declared above/);
  });

  it('counts and lists the rows that were not read, with the row number and the reason, for any layout', () => {
    const provider = describeTracksFile(parseTrackCsv([P_HEAD, prow(0), prow(10, { ts: T0 / 1000 + 15 }), prow(20, { alt: '' })].join('\n'), BARO));
    expect(provider.rejected.count).toBe(2);
    expect(provider.rejected.listed).toEqual([
      { index: 3, track: 'track-1', reason: 'UTC and Timestamp disagree by 5 s' },
      { index: 4, track: 'track-1', reason: 'the altitude is missing (it is not assumed to be ground level)' },
    ]);
    const plain = describeTracksFile(parseTrackCsv(csv(row(at(0), 18.5, -66.2, 1000), row(at(5), 18.5, -66.2, ''), row(at(10), 18.5, -66.2, 1000)), DECLARED));
    expect(plain).toMatchObject({ layout: 'plain', note: null, rows: 3, rejected: { count: 1 } });
    expect(plain.rejected.listed[0]).toMatchObject({ index: 3, reason: expect.stringMatching(/altitude is missing/) });
    const geo = describeTracksFile(parseTrackGeoJson({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [] } }] }, DECLARED));
    expect(geo).toMatchObject({ format: 'GeoJSON', layout: null, note: null });
    expect(geo.rejected.count).toBe(1);
  });

  describe('names a row that was not read by its place in the file, as a spreadsheet counts it', () => {
    const MISSING = (seconds) => row(at(seconds), 18.5, -66.2, '');
    const rejectedRows = (text, declared = DECLARED) => parseTrackCsv(text, declared).rejected.listed.map((r) => r.index);

    it('counts a blank row as a row: a header, a good row, a blank line and a bad row is row 4, not row 3', () => {
      expect(rejectedRows(['time,lat,lon,altitude', row(at(0), 18.5, -66.2, 1000), '', MISSING(5)].join('\n'))).toEqual([4]);
      expect(rejectedRows(['time,lat,lon,altitude', '', '', MISSING(5), '', MISSING(10)].join('\n'))).toEqual([4, 6]);
    });

    it('counts the blank rows before the header, so the header is where the file has it', () => {
      expect(rejectedRows(['', '', 'time,lat,lon,altitude', MISSING(0)].join('\n'))).toEqual([4]);
    });

    it('counts a blank row and one with only commas and spaces the same way, whatever ends the lines (LF, CRLF or a lone CR)', () => {
      const lines = ['time,lat,lon,altitude', row(at(0), 18.5, -66.2, 1000), ' , , , ', '', MISSING(5)];
      for (const eol of ['\n', '\r\n', '\r']) expect(rejectedRows(lines.join(eol))).toEqual([5]);
      expect(rejectedRows(`${lines.join('\r\n')}\r\n\r\n`)).toEqual([5]);
    });

    it('is not moved by a byte-order mark, nor by blank rows at the end', () => {
      expect(rejectedRows(`\ufeff${['time,lat,lon,altitude', MISSING(0)].join('\n')}\n\n\n`)).toEqual([2]);
    });

    it('counts a line break inside a quoted cell as part of its row, not as another row', () => {
      const text = ['time,lat,lon,altitude,callsign', `${row(at(0), 18.5, -66.2, 1000)},"N1\nSYN"`, `${row(at(5), 18.5, -66.2, '')},ABC`].join('\n');
      expect(rejectedRows(text)).toEqual([3]);
    });

    it('numbers the same way in the provider playback layout', () => {
      const body = [P_HEAD, prow(0), '', prow(10, { alt: '' })].join('\n');
      expect(parseTrackCsv(body, BARO).rejected.listed).toEqual([{ index: 4, track: 'track-1', reason: 'the altitude is missing (it is not assumed to be ground level)' }]);
    });

    it('reads the same observations with blank rows in the file as without them: only the numbers differ', () => {
      const plain = parseTrackCsv(csv(row(at(0), 18.5, -66.2, 1000), row(at(5), 18.5, -66.2, 1100)), DECLARED);
      const blank = parseTrackCsv(['time,lat,lon,altitude', '', row(at(0), 18.5, -66.2, 1000), '', '', row(at(5), 18.5, -66.2, 1100), ''].join('\n'), DECLARED);
      expect(blank.tracks.map((t) => t.observations.map((o) => [o.ms, o.latitude, o.longitude, o.altitudeM]))).toEqual(plain.tracks.map((t) => t.observations.map((o) => [o.ms, o.latitude, o.longitude, o.altitudeM])));
      expect(blank.rows).toBe(plain.rows);
    });

    it('keeps the number a row has when no row is blank (the same as before blank rows were counted)', () => {
      expect(rejectedRows(csv(row(at(0), 18.5, -66.2, 1000), MISSING(5), row(at(10), 18.5, -66.2, 1000), MISSING(15)))).toEqual([3, 5]);
    });
  });

  it('lists at most as many rows as the reader lists, and says how many there were', () => {
    const rows = Array.from({ length: 80 }, (_, i) => row(at(i), 18.5, -66.2, ''));
    const info = describeTracksFile(parseTrackCsv(csv(...rows), DECLARED));
    expect(info.rejected.count).toBe(80);
    expect(info.rejected.listed).toHaveLength(50);
    expect(info.rejected.listedCount).toBe(50);
  });
});

describe('track quality, in the Skywatcher vocabulary', () => {
  const build = (seconds, { lonStep = 0.00001 } = {}) => {
    const parsed = parseTrackCsv(csv(...seconds.map((s, i) => row(at(s), 18.5, -66.2 + i * lonStep, 3000))), DECLARED);
    return parsed.tracks[0].quality;
  };

  it('uses exactly the four classes of the Skywatcher flight session schema and its two-observation rule', () => {
    expect(TRACK_QUALITY).toEqual(['continuous', 'gapped', 'sparse_evidence', 'single_point']);
    expect(TRACK_POLICY.minimumValidObservations).toBe(2);
    expect(TRACK_POLICY.note).toMatch(/Policy, not physics/);
  });

  it('is single_point and not eligible with one valid report, and not eligible with none', () => {
    expect(build([0])).toMatchObject({ validObservations: 1, eligible: false, track_quality: 'single_point', gap_count: 0, reason: 'FEWER_THAN_TWO_VALID_OBSERVATIONS' });
    const none = parseTrackCsv(csv(row(at(0), 18.5, -66.2, '')), DECLARED).tracks[0].quality;
    expect(none).toMatchObject({ validObservations: 0, eligible: false, track_quality: null, reason: 'NO_VALID_OBSERVATIONS' });
  });

  it('is continuous when every interval is within the gap length', () => {
    expect(build([0, 10, 20, 30, 40])).toMatchObject({ eligible: true, track_quality: 'continuous', gap_count: 0, medianIntervalSeconds: 10, maxIntervalSeconds: 10 });
  });

  it('is gapped, with the gap counted and listed, when some intervals are longer than the gap length', () => {
    const q = build([0, 10, 20, 120, 130, 140]);
    expect(q).toMatchObject({ eligible: true, track_quality: 'gapped', gap_count: 1, maxIntervalSeconds: 100 });
    expect(q.gaps[0]).toMatchObject({ seconds: 100, reason: 'LONG_INTERVAL', from: at(20), to: at(120) });
  });

  it('is sparse_evidence when most intervals are gaps', () => {
    expect(build([0, 100, 200, 300])).toMatchObject({ track_quality: 'sparse_evidence', gap_count: 3, medianIntervalSeconds: 100 });
  });

  it('treats a jump faster than any aircraft as a gap, not as a position to trust', () => {
    // 1 degree of longitude (about 105 km) in 10 s is 10 km/s
    const q = build([0, 10, 20], { lonStep: 1 });
    expect(q.gap_count).toBe(2);
    expect(q.gaps[0]).toMatchObject({ reason: 'IMPLAUSIBLE_SPEED' });
    expect(q.gaps[0].speedMetresPerSecond).toBeGreaterThan(10000);
  });

  it('takes a gap length the user declared, and records that it did', () => {
    const parsed = parseTrackCsv(csv(...[0, 10, 20, 60, 70].map((s, i) => row(at(s), 18.5, -66.2 + i * 0.00001, 3000))), { ...DECLARED, gapSeconds: 60 });
    expect(parsed.tracks[0].quality).toMatchObject({ track_quality: 'continuous', gap_count: 0 });
    expect(parsed.declaration.policy.gapSeconds).toBe(60);
    expect(parsed.notes.join(' ')).toMatch(/gap length was set to 60 s instead of the default 30 s/);
    expect(() => validateDeclaration({ ...DECLARED, gapSeconds: 0 })).toThrow(/gap length/);
  });

  it('assessTrack works on its own for an empty list', () => {
    expect(assessTrack([])).toMatchObject({ validObservations: 0, eligible: false, track_quality: null, spanStart: null });
  });
});

describe('parseTrackGeoJson', () => {
  const point = (time, lon, lat, alt, props = {}) => ({ type: 'Feature', properties: { time, ...props }, geometry: { type: 'Point', coordinates: [lon, lat, alt] } });

  it('reads Point features with a time, grouped by id, with the callsign as a label', () => {
    const doc = { type: 'FeatureCollection', features: [point(at(0), -66.2, 18.5, 3000, { id: 'a', callsign: 'AB1' }), point(at(5), -66.19, 18.5, 3000, { id: 'a' }), point(at(0), -66.1, 18.4, 2000, { id: 'b' })] };
    const parsed = parseTrackGeoJson(doc, DECLARED);
    expect(parsed.format).toBe('GeoJSON');
    expect(parsed.tracks.map((t) => [t.id, t.label, t.observations.length])).toEqual([['a', 'AB1', 2], ['b', null, 1]]);
    expect(parsed.tracks[1].quality.track_quality).toBe('single_point');
  });

  it('reads a LineString whose properties.times has one time per coordinate, and sets aside one that does not', () => {
    const good = { type: 'Feature', properties: { id: 'l', times: [at(0), at(5), at(10)] }, geometry: { type: 'LineString', coordinates: [[-66.2, 18.5, 3000], [-66.19, 18.5, 3000], [-66.18, 18.5, 3000]] } };
    const bad = { type: 'Feature', properties: { id: 'm', times: [at(0)] }, geometry: { type: 'LineString', coordinates: [[-66.2, 18.5, 3000], [-66.19, 18.5, 3000]] } };
    const parsed = parseTrackGeoJson(JSON.stringify({ type: 'FeatureCollection', features: [good, bad] }), DECLARED);
    expect(parsed.tracks).toHaveLength(1);
    expect(parsed.tracks[0].quality.track_quality).toBe('continuous');
    expect(parsed.rejected.count).toBe(1);
    expect(parsed.rejected.listed[0].reason).toMatch(/needs properties.times with one time per coordinate \(2\)/);
  });

  it('rejects other geometries and an altitude-less coordinate by reason, and refuses what is not GeoJSON', () => {
    const doc = { type: 'FeatureCollection', features: [point(at(0), -66.2, 18.5, 3000), point(at(5), -66.19, 18.5, undefined), { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [] } }] };
    const parsed = parseTrackGeoJson(doc, DECLARED);
    expect(parsed.rejected.count).toBe(2);
    const reasons = parsed.rejected.listed.map((r) => r.reason).join(' | ');
    expect(reasons).toMatch(/Polygon geometry is not a Point or a LineString/);
    expect(reasons).toMatch(/altitude is missing/);
    expect(() => parseTrackGeoJson('not json', DECLARED)).toThrow(/not valid JSON/);
    expect(() => parseTrackGeoJson({ type: 'Polygon' }, DECLARED)).toThrow(/FeatureCollection or a Feature/);
    expect(() => parseTrackGeoJson({ type: 'FeatureCollection', features: [] }, DECLARED)).toThrow(/no positions/);
  });
});
