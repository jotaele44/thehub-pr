import { describe, expect, it } from 'vitest';
import {
  barGeometry, depthText, floorText, headline, magnitudeText, placeText, spanText, stateNote, strongestScope, trendLabel, utcText,
} from './seismicView';

// P7-A: what the earthquake panel says and draws, as pure functions.
const request = { latitude: 18.2, longitude: -66.5, radiusKm: 300, days: 7, minMagnitude: 2.5 };

describe('times', () => {
  it('writes an instant in UTC to the second', () => {
    expect(utcText(Date.parse('2026-12-15T17:30:33.987Z'))).toBe('2026-12-15 17:30:33 UTC');
  });

  it('says how long between two instants in the two largest units that matter', () => {
    expect(spanText(0)).toBe('less than a minute');
    expect(spanText(59_999)).toBe('less than a minute');
    expect(spanText(60_000)).toBe('1 min');
    expect(spanText(45 * 60_000)).toBe('45 min');
    expect(spanText(60 * 60_000)).toBe('1 h');
    expect(spanText((3 * 60 + 12) * 60_000)).toBe('3 h 12 min');
    expect(spanText(24 * 3600_000)).toBe('1 day');
    expect(spanText(26 * 3600_000)).toBe('1 day 2 h');
    expect(spanText((2 * 24 + 4) * 3600_000)).toBe('2 days 4 h');
    expect(spanText(-5)).toBe('less than a minute');
    // a day is 1440 minutes: 23 h 40 min is not yet a day, and 23 h 59 min is the last minute before one
    expect(spanText((23 * 60 + 40) * 60_000)).toBe('23 h 40 min');
    expect(spanText(1439 * 60_000)).toBe('23 h 59 min');
    expect(spanText(1440 * 60_000)).toBe('1 day');
    expect(spanText(-3 * 3600_000)).toBe('less than a minute');
  });
});

describe('an event', () => {
  it('writes a magnitude with its type, and says so when there is none, never "M 0.0"', () => {
    expect(magnitudeText({ magnitude: 2.37, magnitudeType: 'md' })).toBe('M 2.4 md');
    expect(magnitudeText({ magnitude: 3, magnitudeType: null })).toBe('M 3.0');
    expect(magnitudeText({ magnitude: 0, magnitudeType: 'ml' })).toBe('M 0.0 ml');
    expect(magnitudeText({ magnitude: null, magnitudeType: 'md' })).toBe('magnitude not given');
  });

  it('writes a depth, and says so when there is none, never "0.0 km deep"', () => {
    expect(depthText({ depthKm: 15.65 })).toBe('15.7 km deep');
    expect(depthText({ depthKm: 0 })).toBe('0.0 km deep');
    expect(depthText({ depthKm: null })).toBe('depth not given');
  });
});

describe('the question', () => {
  it('names the floor, or every magnitude', () => {
    expect(floorText(2.5)).toBe('magnitude 2.5 or more');
    expect(floorText(0)).toBe('magnitude 0 or more');
    expect(floorText(null)).toBe('every magnitude');
    expect(placeText(request)).toBe('18.2, -66.5');
  });

  it('carries the count with what, how big, how near and how long, and agrees in number', () => {
    expect(headline({ request, counts: { withFloor: 23 } })).toBe('23 earthquakes of magnitude 2.5 or more within 300 km of 18.2, -66.5 in the last 7 days');
    expect(headline({ request: { ...request, days: 1, minMagnitude: null }, counts: { withFloor: 1 } })).toBe('1 earthquake of every magnitude within 300 km of 18.2, -66.5 in the last 1 day');
    expect(headline({ request, counts: { withFloor: 0 } })).toMatch(/^0 earthquakes of /);
  });

  it('has nothing to add when the read is plain, and explains the two cases where the numbers are not simply the list', () => {
    expect(stateNote({ state: 'OK', counts: { withFloor: 3, listed: 3 } })).toBeNull();
    expect(stateNote({ state: 'INCONSISTENT', counts: { withFloor: 25, listed: 23 } })).toMatch(/list holds 23 events but its own count is 25.*Read again/);
    expect(stateNote({ state: 'TRUNCATED', counts: { withFloor: 3000, listed: 2000 } })).toMatch(/3000 events.*newest 2000/);
  });
});

describe('the strongest event', () => {
  it('is the strongest of the answer only when the list is the whole answer, and is plain then', () => {
    expect(strongestScope({ state: 'OK', counts: { withFloor: 23, listed: 23 } })).toEqual({ heading: 'Strongest', note: null, none: 'None in this window.' });
  });

  it('says it is the strongest of those retrieved when the catalogue holds more than the list, and that an older, stronger event may not be in it', () => {
    const s = strongestScope({ state: 'TRUNCATED', counts: { withFloor: 3000, listed: 2000 } });
    expect(s.heading).toBe('Strongest of those retrieved');
    expect(s.note).toBe('Only the newest 2000 of the 3000 events were retrieved; an older, stronger event may not be among them.');
    expect(s.none).toBe('None among those retrieved.');
  });

  it('says the same when the list and the service\'s own count disagree, with both numbers', () => {
    const s = strongestScope({ state: 'INCONSISTENT', counts: { withFloor: 25, listed: 23 } });
    expect(s.heading).toBe('Strongest of those retrieved');
    expect(s.note).toBe('The list holds 23 events but the service counts 25, so a stronger event may be missing from it.');
    expect(s.none).toBe('None among those retrieved.');
  });
});

describe('the chart', () => {
  const bins = [{ from: 0, to: 1, count: 2 }, { from: 1, to: 2, count: 4 }, { from: 2, to: 3, count: 0 }, { from: 3, to: 4, count: 1 }];

  it('draws the tallest bar to the top and the others in proportion, all standing on the baseline', () => {
    const g = barGeometry(bins, { width: 100, height: 40, gap: 4 });
    expect(g.max).toBe(4);
    expect(g.bars.map((b) => b.height)).toEqual([20, 40, 0, 10]);
    for (const b of g.bars) expect(b.y + b.height).toBe(40);
    expect(g.bars[1].y).toBe(0);
  });

  it('spaces the bars evenly across the width with the gap between them', () => {
    const g = barGeometry(bins, { width: 100, height: 40, gap: 4 });
    expect(g.bars[0].width).toBe(22);
    expect(g.bars[0].x).toBe(0);
    expect(g.bars[3].x + g.bars[3].width).toBe(100);
    expect(g.bars[1].x - (g.bars[0].x + g.bars[0].width)).toBe(4);
  });

  it('draws every bar flat, not a division by zero, when there is no event at all', () => {
    const g = barGeometry(bins.map((b) => ({ ...b, count: 0 })), { width: 100, height: 40, gap: 4 });
    expect(g.max).toBe(0);
    for (const b of g.bars) { expect(b.height).toBe(0); expect(b.y).toBe(40); expect(Number.isFinite(b.x)).toBe(true); }
  });

  it('describes the chart in words, oldest first, for someone who cannot see it', () => {
    expect(trendLabel(bins)).toBe('Earthquakes in each 24 hours of the last 4 days, oldest first: 2, 4, 0, 1.');
    expect(trendLabel(bins.slice(0, 1))).toMatch(/last 1 day,/);
  });
});
