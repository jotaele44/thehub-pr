import { describe, expect, it } from 'vitest';
import reference from './fixtures/providerPlaybackReference.json';
import { parseTrackCsv } from './aircraftTracks';

// The provider playback layout is the per-flight CSV a flight-tracking subscriber can export (header
// Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction). Skywatcher already reads that layout in its own code
// (skywatcher-pr src/skywatcher/flight_corpus_correlation_v1.py, load_fr24_csv). This holds the Hub's reader to Skywatcher's reading of
// the same files: where the two read a file they must read the same times, positions and heights, and where they differ the difference
// is listed here, with the reason, so that a change in either direction is noticed. Every file is SYNTHETIC (an invented callsign and
// points near San Juan); no real capture, registration or corpus row is used, and none may be added.

const FEET = 0.3048;
const DECLARED = { source: 'SYNTHETIC provider file', altitudeReference: 'BAROMETRIC', altitudeUnits: 'ft', altitudeUncertaintyMetres: 150 };

// AGREE: the same reports. HUB_STRICTER: the Hub reads fewer, because it refuses what it will not guess (and what is listed below it).
// HUB_MORE_LENIENT: the Hub reads more.
const EXPECTED = {
  'canonical layout, three reports': ['AGREE'],
  'Position without a space after the comma': ['AGREE'],
  'Position in parentheses': ['AGREE'],
  'Position in square brackets': ['AGREE'],
  'byte-order mark': ['AGREE'],
  'CRLF line endings': ['AGREE'],
  'fractional seconds in UTC': ['AGREE'],
  'UTC with an explicit +00:00 offset': ['AGREE'],
  'UTC with no zone designator': ['HUB_STRICTER', /ISO 8601 with a UTC designator/], // Skywatcher assumes UTC; the Hub does not
  'UTC with a space instead of T': ['AGREE'],
  'Timestamp disagrees with UTC by 5 s': ['HUB_STRICTER', /UTC and Timestamp disagree by 5 s/], // Skywatcher trusts UTC alone
  'Timestamp is not an epoch time (1, 2, 3)': ['AGREE'],
  'UTC empty, Timestamp a valid epoch': ['HUB_STRICTER', /ISO 8601 with a UTC designator/], // Skywatcher falls back to Timestamp; the Hub reads UTC only
  'latitude out of range': ['AGREE'],
  'longitude out of range': ['AGREE'],
  'altitude empty on the middle row': ['HUB_STRICTER', /altitude is missing/], // MISSING DATA is not ZERO
  'altitude not a number on the middle row': ['HUB_STRICTER', /altitude is missing/],
  'Position with three parts': ['HUB_STRICTER', /position is not "latitude, longitude"/], // Skywatcher takes the first two parts
  'Position missing on the middle row': ['AGREE'],
  'a blank line between rows': ['AGREE'],
  'rows out of time order': ['AGREE'],
  'two reports at the same instant': ['HUB_STRICTER', /a second report at the same instant/],
  'an extra column': ['AGREE'],
  'lower-case header': ['AGREE'],
  'spaces after the commas of the header': ['HUB_MORE_LENIENT'], // Skywatcher needs the exact header and reads nothing; the Hub trims header cells
  'a negative altitude': ['AGREE'],
  'an altitude no aircraft has (2,000,000 ft)': ['HUB_STRICTER', /altitude is outside/],
  'position at 0, 0': ['AGREE'],
};

const hubOf = (text) => {
  const parsed = parseTrackCsv(text, DECLARED);
  return { observations: parsed.tracks.flatMap((t) => t.observations.map((o) => ({ ms: o.ms, lat: o.lat, lon: o.lon, height: o.height }))), rejected: parsed.rejected };
};
const skyOf = (result) => result.points.map((p) => ({ ms: Date.parse(p.utc), lat: p.lat, lon: p.lon, height: p.altitude_ft === null ? null : p.altitude_ft * FEET }));
const same = (a, b) => a.ms === b.ms && a.lat === b.lat && a.lon === b.lon && a.height !== null && b.height !== null && Math.abs(a.height - b.height) < 1e-6;
const within = (small, large) => small.every((s) => large.some((l) => same(s, l)));

function relation(hub, sky) {
  if (hub.length === sky.length && hub.every((h, i) => same(h, sky[i]))) return 'AGREE';
  if (hub.length < sky.length && within(hub, sky)) return 'HUB_STRICTER';
  if (sky.length < hub.length && within(sky, hub)) return 'HUB_MORE_LENIENT';
  return 'DIFFERENT';
}

describe('the provider playback layout held to Skywatcher\'s own reading of it', () => {
  it('says where the reference comes from, and that every file in it is synthetic', () => {
    expect(reference.source).toMatchObject({ repository: 'skywatcher-pr', function: 'load_fr24_csv' });
    expect(reference.source.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(reference.layout.header).toBe('Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction');
    expect(reference.cases.length).toBeGreaterThanOrEqual(25);
    for (const c of reference.cases) expect(c.name).toMatch(/^SYNTHETIC: /);
    expect(JSON.stringify(reference)).not.toMatch(/N400AH/i);
  });

  it('lists every case, and every listed case exists', () => {
    const names = reference.cases.map((c) => c.name.replace(/^SYNTHETIC: /, ''));
    expect(names.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const c of reference.cases) {
    const name = c.name.replace(/^SYNTHETIC: /, '');
    const [expected, why] = EXPECTED[name] ?? ['UNLISTED'];
    it(`${name}: ${expected}${why ? ' (the Hub says why it refused)' : ''}`, () => {
      expect(c.skywatcher.error).toBeUndefined();
      const sky = skyOf(c.skywatcher);
      const hub = hubOf(c.csv);
      expect(relation(hub.observations, sky)).toBe(expected);
      if (expected === 'HUB_STRICTER') {
        // what the Hub did not read is counted and listed with its reason, never dropped silently
        expect(hub.rejected.count).toBe(sky.length - hub.observations.length);
        expect(hub.rejected.listed.some((r) => why.test(r.reason))).toBe(true);
      }
    });
  }
});
