// The line-of-sight profile chart as numbers (P6-D, FDX-032). The engine's own sample table (lineOfSight.js with
// `profile: true`) scaled into paths and ticks: nothing here computes the geometry again. Ground with no data is a gap in
// the drawing, never a flat line at zero, and the place where the line is blocked is the engine's own.

export const CHART = Object.freeze({
  width: 640, height: 280, left: 56, right: 14, top: 14, bottom: 38,
});
const MAX_ROWS = 400;

const round = (value) => Math.round(value * 100) / 100;

// At most `limit` rows, in order and only rows that were given: the ends, the tightest clearance, the rows on each side of
// every stretch with no data (so a gap keeps its true extent), and evenly spaced rows for the rest.
export function downsampleProfile(profile, limit = MAX_ROWS) {
  const n = profile.length;
  if (n <= limit) return [...profile];
  const must = new Set([0, n - 1]);
  let tightest = -1;
  for (let i = 0; i < n; i += 1) {
    const c = profile[i].clearanceMetres;
    if (c !== null && (tightest === -1 || c < profile[tightest].clearanceMetres)) tightest = i;
  }
  if (tightest !== -1) must.add(tightest);
  const edges = [];
  for (let i = 1; i < n; i += 1) {
    if ((profile[i].terrainMetres === null) !== (profile[i - 1].terrainMetres === null)) edges.push(i - 1, i);
  }
  // a very ragged edge list would use up the whole limit: keep the ends of the first ones and let the rest be sampled
  for (const i of edges.slice(0, Math.max(0, Math.floor(limit / 2)))) must.add(i);
  const rest = Math.max(0, limit - must.size);
  const chosen = new Set(must);
  for (let k = 1; k <= rest; k += 1) chosen.add(Math.round((k * (n - 1)) / (rest + 1)));
  const indices = [...chosen].sort((a, b) => a - b);
  while (indices.length > limit) {
    // drop sampled rows (never the mandatory ones) from the middle until it fits
    const drop = indices.findIndex((i, at) => at > 0 && at < indices.length - 1 && !must.has(i));
    if (drop === -1) break;
    indices.splice(drop, 1);
  }
  return indices.map((i) => profile[i]);
}

function niceStep(target) {
  const power = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 2, 5, 10]) if (m * power >= target) return m * power;
  return 10 * power;
}

function ticks(min, max, count) {
  const step = niceStep((max - min) / count || 1);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

function groups(rows, keep) {
  const out = [];
  let current = [];
  for (const row of rows) {
    const point = keep(row);
    if (point) current.push(point);
    else if (current.length) { out.push(current); current = []; }
  }
  if (current.length) out.push(current);
  return out;
}

// profile: the engine's rows. result: its answer (distance, spacing, where it is blocked). resolved: the two places with
// their heights above the datum. Returns the paths' points in chart units (y grows downward), the stretches with no data,
// the blocked place, and round-number ticks.
export function profileGeometry({ profile, result, resolved }, chart = CHART) {
  const rows = downsampleProfile(profile, MAX_ROWS);
  const D = result.distanceMetres;
  const plotW = chart.width - chart.left - chart.right;
  const plotH = chart.height - chart.top - chart.bottom;
  const h1 = resolved.from.point.heightMetres;
  const h2 = resolved.to.point.heightMetres;
  // The height range is what is drawn (the line, the ground and the ground raised by the Earth's curve). Sea level is not
  // forced into it: a line between two hilltops would otherwise be squashed to a stripe at the top of the chart.
  let lo = Math.min(h1, h2);
  let hi = Math.max(h1, h2);
  for (const r of rows) {
    if (r.terrainMetres !== null) { lo = Math.min(lo, r.terrainMetres); hi = Math.max(hi, r.terrainMetres + r.bulgeMetres); }
    hi = Math.max(hi, r.lineMetres);
    lo = Math.min(lo, r.lineMetres);
  }
  const pad = Math.max(1, (hi - lo) * 0.06);
  lo -= pad;
  hi += pad;
  const ppm = plotH / (hi - lo);
  const x = (metres) => round(chart.left + (metres / D) * plotW);
  const y = (height) => round(chart.top + (hi - height) * ppm);
  const spacing = D / (result.samples + 1);

  const terrainSegments = groups(rows, (r) => (r.terrainMetres === null ? null : { x: x(r.distanceMetres), y: y(r.terrainMetres), metres: r.distanceMetres }));
  const obstacleSegments = groups(rows, (r) => (r.terrainMetres === null ? null : { x: x(r.distanceMetres), y: y(r.terrainMetres + r.bulgeMetres), metres: r.distanceMetres }));

  const noData = [];
  let open = null;
  for (const r of rows) {
    if (r.terrainMetres === null) {
      if (!open) open = { fromMetres: r.distanceMetres, toMetres: r.distanceMetres };
      else open.toMetres = r.distanceMetres;
    } else if (open) { noData.push(open); open = null; }
  }
  if (open) noData.push(open);
  const noDataRanges = noData.map((g) => ({
    fromMetres: g.fromMetres, toMetres: g.toMetres, x0: x(Math.max(0, g.fromMetres - spacing / 2)), x1: x(Math.min(D, g.toMetres + spacing / 2)),
  }));

  let blocked = null;
  if (result.blockedAt) {
    const row = profile.find((r) => r.distanceMetres === result.blockedAt.distanceMetres);
    blocked = {
      x: x(result.blockedAt.distanceMetres), y: y(row ? row.lineMetres : h1 + ((h2 - h1) * result.blockedAt.distanceMetres) / D),
      distanceMetres: result.blockedAt.distanceMetres, clearanceMetres: result.blockedAt.clearanceMetres, terrainMetres: result.blockedAt.terrainMetres,
    };
  }

  const kmStep = niceStep(D / 1000 / 5);
  const xTicks = [];
  for (let km = 0; km * 1000 <= D + 1e-6; km += kmStep) xTicks.push({ x: x(km * 1000), label: String(Math.round(km * 1000) / 1000), km });
  const yTicks = ticks(lo, hi, 4).map((metres) => ({ metres, y: y(metres), label: String(metres) }));

  return {
    viewBox: `0 0 ${chart.width} ${chart.height}`, chart,
    xScale: { metresMax: D, pixelsPerMetre: plotW / D }, yScale: { min: lo, max: hi, pixelsPerMetre: ppm },
    baseline: y(lo), plotTop: chart.top, plotBottom: chart.height - chart.bottom,
    lineXY: [{ x: x(0), y: y(h1) }, { x: x(D), y: y(h2) }],
    terrainSegments, obstacleSegments, noData: noDataRanges, blocked, xTicks, yTicks,
  };
}

// An SVG path for a list of segments (each a list of points): a polyline per segment.
export function polylinePath(segments) {
  return segments.map((s) => `M${s.map((p) => `${p.x} ${p.y}`).join(' L')}`).join(' ');
}

// The ground as filled areas: each segment closed down to the bottom of the chart.
export function areaPath(segments, baseline) {
  return segments.map((s) => `M${s[0].x} ${baseline} L${s.map((p) => `${p.x} ${p.y}`).join(' L')} L${s[s.length - 1].x} ${baseline} Z`).join(' ');
}
