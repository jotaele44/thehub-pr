import { describe, expect, it } from 'vitest';
import { alignSources } from './clockAlignment';
import { MAX_TICKS_PER_ROW, TIMELINE, timelineGeometry } from './alignmentView';

// The sources on one timeline as numbers (P6-D, FDX-038): the alignment engine's own events and declared gaps scaled onto one
// UTC axis with the reported window. It only scales what the engine produced: it adds no event, fills no gap and shifts no time.
const T0 = Date.parse('2026-11-04T12:00:00Z');
const iso = (seconds) => new Date(T0 + seconds * 1000).toISOString();
const src = (id, seconds, extra = {}) => ({ sourceId: id, sensorType: 'sensor_series', events: seconds.map((s) => ({ time: iso(s) })), ...extra });
const window = (from, to) => ({ start: T0 + from * 1000, end: T0 + to * 1000 });
const geometryOf = (sources, w) => timelineGeometry({ alignment: alignSources(sources), window: w });
const plotW = TIMELINE.width - TIMELINE.left - TIMELINE.right;

describe('timelineGeometry', () => {
  it('puts every event on one axis in proportion to its time, inside the plot', () => {
    const g = geometryOf([src('A', [0, 10, 40])], window(0, 40));
    const xs = g.rows[0].ticks.map((t) => t.x);
    expect(xs).toHaveLength(3);
    for (const x of xs) {
      expect(x).toBeGreaterThanOrEqual(TIMELINE.left - 1e-6);
      expect(x).toBeLessThanOrEqual(TIMELINE.width - TIMELINE.right + 1e-6);
    }
    // 0, 10 and 40 s: the second is a quarter of the way from the first to the third
    expect((xs[1] - xs[0]) / (xs[2] - xs[0])).toBeCloseTo(0.25, 2);
    expect(g.viewBox).toBe(`0 0 ${TIMELINE.width} ${g.height}`);
  });

  it('draws the reported window as a band, wide enough to see even when it is an instant', () => {
    const g = geometryOf([src('A', [-60, 0, 60])], window(-30, 30));
    expect(g.windowBand.x1).toBeGreaterThan(g.windowBand.x0);
    const instant = geometryOf([src('A', [-60, 60])], window(0, 0));
    expect(instant.windowBand.x1 - instant.windowBand.x0).toBeGreaterThanOrEqual(3);
  });

  it('keeps every event and the whole window on the axis, however far apart they are, and never clips one', () => {
    const g = geometryOf([src('A', [-3600, 7200]), src('B', [10])], window(0, 5));
    for (const row of g.rows) for (const t of row.ticks) expect(t.x).toBeGreaterThanOrEqual(TIMELINE.left - 1e-6);
    expect(g.windowBand.x0).toBeGreaterThanOrEqual(TIMELINE.left);
    expect(g.windowBand.x1).toBeLessThanOrEqual(TIMELINE.width - TIMELINE.right);
    expect(g.axis.startMs).toBeLessThan(T0 - 3600 * 1000);
    expect(g.axis.endMs).toBeGreaterThan(T0 + 7200 * 1000);
    // a window that nothing falls in is still drawn
    const away = geometryOf([src('A', [600, 700])], window(0, 10));
    expect(away.windowBand.x0).toBeGreaterThanOrEqual(TIMELINE.left);
    expect(away.axis.startMs).toBeLessThanOrEqual(T0);
  });

  it('draws a declared gap as a span with its reason, and marks an event inside a gap its own source declared', () => {
    const g = geometryOf([src('A', [0, 20], { gaps: [{ startUtc: iso(10), endUtc: iso(30), reason: 'recording paused' }] })], window(0, 30));
    expect(g.rows[0].gaps).toHaveLength(1);
    expect(g.rows[0].gaps[0]).toMatchObject({ reason: 'recording paused' });
    expect(g.rows[0].gaps[0].x1).toBeGreaterThan(g.rows[0].gaps[0].x0);
    expect(g.rows[0].ticks.map((t) => t.inDeclaredGap)).toEqual([false, true]);
  });

  it('gives each source its own row, in the engine\'s order, with a name that fits and the whole name kept for the tooltip', () => {
    const long = 'A camera on the roof of the building next door';
    const g = geometryOf([src('One', [0]), src(long, [5])], window(0, 5));
    expect(g.rows.map((r) => r.sourceId)).toEqual(['One', long]);
    expect(g.rows[1].y).toBeGreaterThan(g.rows[0].y);
    expect(g.rows[1].label.length).toBeLessThanOrEqual(26);
    expect(g.rows[1].label.endsWith('…')).toBe(true);
    expect(g.rows[1].title).toBe(long);
    expect(g.height).toBeGreaterThan(g.rows[1].y);
  });

  it('puts ticks at round times, in UTC, with seconds for a short span and minutes for a long one, and the date when it spans days', () => {
    const short = geometryOf([src('A', [0, 90])], window(0, 90));
    expect(short.xTicks.length).toBeGreaterThanOrEqual(3);
    expect(short.xTicks[0].label).toMatch(/^\d\d:\d\d:\d\d$/);
    const long = geometryOf([src('A', [0, 3 * 3600])], window(0, 3 * 3600));
    expect(long.xTicks[0].label).toMatch(/^\d\d:\d\d$/);
    const days = geometryOf([src('A', [0, 3 * 86400])], window(0, 60));
    expect(days.xTicks[0].label).toMatch(/^\d\d-\d\d \d\d:\d\d$/);
    for (const t of short.xTicks) expect(t.x).toBeGreaterThanOrEqual(TIMELINE.left - 1e-6);
  });

  it('says how many events it left off a row that has too many to draw, and keeps the first and last', () => {
    const many = Array.from({ length: MAX_TICKS_PER_ROW + 500 }, (_, i) => i);
    const g = geometryOf([src('A', many)], window(0, 100));
    expect(g.rows[0].ticks).toHaveLength(MAX_TICKS_PER_ROW);
    expect(g.truncated).toEqual([{ sourceId: 'A', shown: MAX_TICKS_PER_ROW, total: many.length }]);
    expect(g.rows[0].ticks[0].ms).toBe(T0);
    expect(g.rows[0].ticks[g.rows[0].ticks.length - 1].ms).toBe(T0 + many[many.length - 1] * 1000);
  });

  it('gives each row its own source\'s reports and gaps and no one else\'s', () => {
    const g = geometryOf([
      src('A', [0, 10, 20], { gaps: [{ startUtc: iso(30), endUtc: iso(40), reason: 'A paused' }] }),
      src('B', [5], { gaps: [{ startUtc: iso(50), endUtc: iso(60), reason: 'B paused' }, { startUtc: iso(70), endUtc: iso(80), reason: 'B again' }] }),
    ], window(0, 80));
    const [a, b] = g.rows;
    expect(a.ticks.map((t) => t.ms - T0)).toEqual([0, 10000, 20000]);
    expect(b.ticks.map((t) => t.ms - T0)).toEqual([5000]);
    expect(a.gaps.map((x) => x.reason)).toEqual(['A paused']);
    expect(b.gaps.map((x) => x.reason)).toEqual(['B paused', 'B again']);
    // a gap of one source never marks a report of another as inside a gap
    const mixed = geometryOf([src('A', [35]), src('B', [], { gaps: [{ startUtc: iso(30), endUtc: iso(40), reason: 'B paused' }] })], window(0, 40));
    expect(mixed.rows[0].ticks[0].inDeclaredGap).toBe(false);
  });

  it('fills the plot from one end of the data to the other, with a little room at each end', () => {
    const g = geometryOf([src('A', [0, 40])], window(0, 40));
    const [first, last] = g.rows[0].ticks.map((t) => t.x);
    // the axis is the data plus 3% of its span at each end, so 0 s sits at 3/106 of the plot and 40 s at 103/106
    expect(first).toBeCloseTo(TIMELINE.left + (3 / 106) * plotW, 1);
    expect(last).toBeCloseTo(TIMELINE.left + (103 / 106) * plotW, 1);
    expect(g.windowBand.x0).toBeCloseTo(first, 1);
    expect(g.windowBand.x1).toBeCloseTo(last, 1);
  });

  it('takes the window as dates or as milliseconds, the same', () => {
    const alignment = alignSources([src('A', [0, 40])]);
    const asMs = timelineGeometry({ alignment, window: window(5, 30) });
    const asDates = timelineGeometry({ alignment, window: { start: new Date(T0 + 5000), end: new Date(T0 + 30000) } });
    expect(asDates).toEqual(asMs);
  });

  it('lays rows out one after another at a fixed height, and the chart ends below the last row and its axis', () => {
    const g = geometryOf([src('A', [0]), src('B', [1]), src('C', [2])], window(0, 2));
    expect(g.rows.map((r) => r.y)).toEqual([0, 1, 2].map((i) => TIMELINE.top + i * TIMELINE.rowHeight + TIMELINE.rowHeight / 2));
    expect(g.plotTop).toBe(TIMELINE.top);
    expect(g.plotBottom).toBe(TIMELINE.top + 3 * TIMELINE.rowHeight);
    expect(g.height).toBe(g.plotBottom + TIMELINE.axisHeight);
  });

  it('draws one report at the very instant of an instant window without dividing by zero', () => {
    const g = geometryOf([src('A', [0])], window(0, 0));
    const numbers = [g.axis.startMs, g.axis.endMs, g.windowBand.x0, g.windowBand.x1, ...g.rows[0].ticks.map((t) => t.x), ...g.xTicks.map((t) => t.x)];
    expect(numbers.every(Number.isFinite)).toBe(true);
    expect(g.axis.endMs).toBeGreaterThan(g.axis.startMs);
    expect(g.rows[0].ticks[0].x).toBeGreaterThan(TIMELINE.left);
    expect(g.rows[0].ticks[0].x).toBeLessThan(TIMELINE.width - TIMELINE.right);
  });

  it('keeps a declared gap on the axis however far from the reports it is, and gives even a very short one a width to see', () => {
    const far = geometryOf([src('A', [0, 10], { gaps: [{ startUtc: iso(5000), endUtc: iso(6000), reason: 'later' }] })], window(0, 10));
    expect(far.rows[0].gaps[0].x1).toBeLessThanOrEqual(TIMELINE.width - TIMELINE.right);
    expect(far.rows[0].gaps[0].x0).toBeGreaterThan(far.rows[0].ticks[1].x);
    const short = geometryOf([src('A', [0, 3600], { gaps: [{ startUtc: iso(100), endUtc: new Date(T0 + 100001).toISOString(), reason: 'a blink' }] })], window(0, 3600));
    expect(short.rows[0].gaps[0].x1 - short.rows[0].gaps[0].x0).toBeGreaterThanOrEqual(1);
  });

  it('agrees with the engine on which reports are inside a gap their own source declared: the start counts, the end does not', () => {
    const gap = { startUtc: iso(10), endUtc: iso(20), reason: 'paused' };
    const seconds = [9.999, 10, 15, 19.999, 20, 20.001];
    const alignment = alignSources([src('A', seconds, { gaps: [gap] })]);
    const g = timelineGeometry({ alignment, window: window(0, 30) });
    const warned = new Set(alignment.warnings.map((w) => Date.parse(alignment.events.find((e) => e.id === w.eventId).time)));
    expect(g.rows[0].ticks.map((t) => t.inDeclaredGap)).toEqual(g.rows[0].ticks.map((t) => warned.has(t.ms)));
    expect(g.rows[0].ticks.map((t) => t.inDeclaredGap)).toEqual([false, true, true, true, false, false]);
  });

  it('labels a span of a few minutes in minutes, and a span of seconds in seconds', () => {
    const minutes = geometryOf([src('A', [0, 300])], window(0, 300));
    expect(minutes.axis.stepSeconds).toBe(60);
    expect(minutes.xTicks.every((t) => /^\d\d:\d\d$/.test(t.label))).toBe(true);
    const seconds = geometryOf([src('A', [0, 100])], window(0, 100));
    expect(seconds.axis.stepSeconds).toBeLessThan(60);
    expect(seconds.xTicks.every((t) => /^\d\d:\d\d:\d\d$/.test(t.label))).toBe(true);
  });

  it('draws a source with only a declared gap, and a window with nothing else, without failing', () => {
    const g = geometryOf([src('A', [], { gaps: [{ startUtc: iso(5), endUtc: iso(15), reason: 'no recording' }] })], window(0, 30));
    expect(g.rows[0].ticks).toEqual([]);
    expect(g.rows[0].gaps).toHaveLength(1);
    expect(plotW).toBeGreaterThan(0);
  });
});
