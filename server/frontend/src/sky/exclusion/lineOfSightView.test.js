import { describe, expect, it } from 'vitest';
import { destination, radiusOfCurvature } from './horizon';
import { lineOfSight } from './lineOfSight';
import { CHART, downsampleProfile, profileGeometry } from './lineOfSightView';
import { functionTerrain } from './terrain';

// The profile chart as numbers (FDX-032): the engine's own sample table turned into paths and ticks. Nothing here computes
// geometry again; it only scales the engine's rows, keeps a place with no data as a gap, and marks where the line is blocked.
const A = { lon: -66.1057, lat: 18.4663 };
const RADIUS_EAST = radiusOfCurvature(A.lat, 90);
const terrainOf = (f) => functionTerrain({ heightAt: f, datum: 'TEST', label: 'synthetic' });
const M_PER_DEG_LON = 111320 * Math.cos((A.lat * Math.PI) / 180);
const eastOfA = (metres) => (metres / M_PER_DEG_LON) + A.lon;
const place = (metres, heightMetres) => ({ ...destination(A.lon, A.lat, 90, metres, RADIUS_EAST), heightMetres });
const run = (terrain, km, h1 = 10, h2 = 10, opts = {}) => {
  const from = { ...A, heightMetres: h1 };
  const to = place(km * 1000, h2);
  const result = lineOfSight(terrain, from, to, { profile: true, ...opts });
  const { profile, ...rest } = result;
  return { result: rest, profile, resolved: { from: { point: from }, to: { point: to } } };
};
const SEA = terrainOf(() => 0);
const geometryOf = (r) => profileGeometry({ profile: r.profile, result: r.result, resolved: r.resolved });

describe('profileGeometry', () => {
  it('scales the engine\'s rows into a chart whose x runs from the first place to the second and whose y holds the line, the ground and 0', () => {
    const g = geometryOf(run(SEA, 20));
    expect(g.viewBox).toBe(`0 0 ${CHART.width} ${CHART.height}`);
    expect(g.xScale.metresMax).toBeCloseTo(run(SEA, 20).result.distanceMetres, 6);
    expect(g.lineXY[0].x).toBeCloseTo(CHART.left, 6);
    expect(g.lineXY[1].x).toBeCloseTo(CHART.width - CHART.right, 6);
    // equal heights, so the straight line is level
    expect(g.lineXY[0].y).toBeCloseTo(g.lineXY[1].y, 6);
    // 0 m (the sea) is on the chart, below the line (a larger y is lower)
    expect(g.yScale.min).toBeLessThanOrEqual(0);
    expect(g.yScale.max).toBeGreaterThan(10);
    expect(g.baseline).toBeGreaterThan(g.lineXY[0].y);
    expect(g.noData).toEqual([]);
    expect(g.blocked).toBeNull();
  });

  it('draws each end of the line at its own height: the higher end is higher on the chart', () => {
    const r = run(SEA, 10, 10, 60);
    const g = geometryOf(r);
    // y grows downward, so a higher place has a smaller y; the difference is the height difference at the chart's scale
    expect(g.lineXY[1].y).toBeLessThan(g.lineXY[0].y);
    expect((g.lineXY[0].y - g.lineXY[1].y) / g.yScale.pixelsPerMetre).toBeCloseTo(50, 1);
  });

  it('draws the Earth\'s bulge under the middle of the line, so the obstacle rises from the ends towards the middle', () => {
    const r = run(SEA, 20);
    const g = geometryOf(r);
    const [segment] = g.obstacleSegments;
    const first = segment[0];
    const middle = segment[Math.floor(segment.length / 2)];
    expect(middle.y).toBeLessThan(first.y);
    // the bulge at the middle is d(D-d)/(2 R_eff), about 6.8 m, which is that many metres of y
    const bulgeMetres = (middle.y === undefined) ? 0 : (first.y - middle.y) / g.yScale.pixelsPerMetre;
    expect(bulgeMetres).toBeGreaterThan(6);
    expect(bulgeMetres).toBeLessThan(7.5);
    // the ground itself is flat at 0
    const ground = g.terrainSegments[0];
    expect(new Set(ground.map((p) => p.y)).size).toBe(1);
  });

  it('breaks the ground where there is no data, lists the stretch with none, and does not draw it as flat', () => {
    const hole = terrainOf((lon) => (lon > eastOfA(6000) && lon < eastOfA(9000) ? null : 0));
    const r = run(hole, 12, 200, 200, { stepMetres: 50 });
    const g = geometryOf(r);
    expect(r.result.state).toBe('UNKNOWN');
    expect(g.terrainSegments.length).toBe(2);
    expect(g.noData).toHaveLength(1);
    expect(g.noData[0].fromMetres).toBeGreaterThan(5900);
    expect(g.noData[0].toMetres).toBeLessThan(9100);
    expect(g.noData[0].x1).toBeGreaterThan(g.noData[0].x0);
    // no segment spans the gap
    for (const segment of g.terrainSegments) {
      const xs = segment.map((p) => p.x);
      expect(xs.every((x) => x <= g.noData[0].x0 + 1e-6) || xs.every((x) => x >= g.noData[0].x1 - 1e-6)).toBe(true);
    }
  });

  it('marks where the line is blocked at the engine\'s own place and not otherwise', () => {
    const wall = terrainOf((lon) => (Math.abs(lon - eastOfA(7000)) * M_PER_DEG_LON < 50 ? 60 : 0));
    const r = run(wall, 14, 10, 10, { stepMetres: 25 });
    expect(r.result.state).toBe('OBSTRUCTED');
    const g = geometryOf(r);
    expect(g.blocked).not.toBeNull();
    const xOf = (metres) => CHART.left + (metres / r.result.distanceMetres) * (CHART.width - CHART.left - CHART.right);
    expect(g.blocked.x).toBeCloseTo(xOf(r.result.blockedAt.distanceMetres), 4);
    expect(g.blocked.distanceMetres).toBe(r.result.blockedAt.distanceMetres);
  });

  it('copes with a line over terrain with no data at all, and a level line over level ground', () => {
    const none = terrainOf(() => null);
    const g = geometryOf(run(none, 8));
    expect(g.terrainSegments).toEqual([]);
    expect(g.obstacleSegments).toEqual([]);
    expect(g.noData).toHaveLength(1);
    expect(g.yScale.max).toBeGreaterThan(g.yScale.min);
    const flat = geometryOf(run(terrainOf(() => 10), 2, 10, 10));
    expect(flat.yScale.max).toBeGreaterThan(flat.yScale.min);
    expect(Number.isFinite(flat.lineXY[0].y)).toBe(true);
  });

  it('does not squash a line between two hilltops to make room for sea level', () => {
    const hills = terrainOf(() => 500);
    const g = geometryOf(run(hills, 4, 520, 520));
    // the line is at 520 m above the datum, the ground at 500: the chart's range is around those, not down to 0
    expect(g.yScale.min).toBeGreaterThan(400);
    expect(g.yScale.max).toBeLessThan(600);
    expect(g.yScale.pixelsPerMetre).toBeGreaterThan(3);
  });

  it('puts ticks at round numbers inside the chart, in kilometres and metres', () => {
    const g = geometryOf(run(SEA, 20));
    // kilometres at round numbers; the 20 km mark itself is only drawn if the line reaches it to the metre
    const labels = g.xTicks.map((t) => t.label);
    expect(labels.slice(0, 4)).toEqual(['0', '5', '10', '15']);
    expect(Number(labels[labels.length - 1])).toBeLessThanOrEqual(20);
    expect(labels.length).toBeLessThanOrEqual(5);
    expect(g.xTicks.every((t) => t.x >= CHART.left - 1e-6 && t.x <= CHART.width - CHART.right + 1e-6)).toBe(true);
    expect(g.yTicks.length).toBeGreaterThanOrEqual(3);
    for (const t of g.yTicks) {
      expect(Number.isInteger(t.metres) || Number.isInteger(t.metres * 2)).toBe(true);
      expect(t.y).toBeGreaterThanOrEqual(CHART.top - 1e-6);
      expect(t.y).toBeLessThanOrEqual(CHART.height - CHART.bottom + 1e-6);
    }
  });
});

describe('downsampleProfile', () => {
  it('keeps at most the limit, in order, only rows that were given, with the ends and the tightest clearance', () => {
    const wall = terrainOf((lon) => (Math.abs(lon - eastOfA(33333)) * M_PER_DEG_LON < 60 ? 50 : 0));
    const r = run(wall, 90, 10, 10, { stepMetres: 15 });
    expect(r.profile.length).toBeGreaterThan(1000);
    const rows = downsampleProfile(r.profile, 300);
    expect(rows.length).toBeLessThanOrEqual(300);
    const distances = rows.map((row) => row.distanceMetres);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    for (const row of rows) expect(r.profile).toContain(row);
    expect(rows[0]).toBe(r.profile[0]);
    expect(rows[rows.length - 1]).toBe(r.profile[r.profile.length - 1]);
    const tightest = r.profile.filter((row) => row.clearanceMetres !== null).reduce((m, row) => (row.clearanceMetres < m.clearanceMetres ? row : m));
    expect(rows).toContain(tightest);
  });

  it('keeps the rows on each side of a stretch with no data, so a gap does not shrink', () => {
    const hole = terrainOf((lon) => (lon > eastOfA(20000) && lon < eastOfA(20500) ? null : 0));
    const r = run(hole, 80, 300, 300, { stepMetres: 20 });
    const rows = downsampleProfile(r.profile, 200);
    const missing = rows.filter((row) => row.terrainMetres === null);
    const allMissing = r.profile.filter((row) => row.terrainMetres === null);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing[0]).toBe(allMissing[0]);
    expect(missing[missing.length - 1]).toBe(allMissing[allMissing.length - 1]);
  });

  it('thins a profile that is only just over the limit, and never returns more than the limit', () => {
    const rows = Array.from({ length: 301 }, (_, i) => ({ distanceMetres: (i + 1) * 10, terrainMetres: 0, lineMetres: 10, bulgeMetres: 0, clearanceMetres: 10 - (i % 7) }));
    const thinned = downsampleProfile(rows, 300);
    expect(thinned.length).toBeLessThanOrEqual(300);
    expect(thinned.length).toBeGreaterThan(250);
    for (const limit of [3, 10, 50]) expect(downsampleProfile(rows, limit).length).toBeLessThanOrEqual(limit);
  });

  it('returns the rows unchanged when there are fewer than the limit', () => {
    const r = run(SEA, 3, 10, 10, { stepMetres: 100 });
    expect(downsampleProfile(r.profile, 400)).toEqual([...r.profile]);
  });
});
