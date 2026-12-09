// The sources on one timeline as numbers (P6-D, FDX-038). The alignment engine's own events and declared gaps (clockAlignment.js)
// scaled onto one UTC axis together with the reported window. It adds no event, fills no gap and shifts no time: a source with
// nothing in the window is drawn with nothing in it, which is missing data and not a quiet period.

export const TIMELINE = Object.freeze({
  width: 640, left: 150, right: 14, top: 14, rowHeight: 28, axisHeight: 34,
});
export const MAX_TICKS_PER_ROW = 2000;
const MIN_BAND_PX = 3;
const STEPS_SECONDS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800];
const LABEL_CHARS = 24;

const round = (value) => Math.round(value * 100) / 100;
const pad = (n) => String(n).padStart(2, '0');

function tickLabel(ms, stepSeconds, spanDays) {
  const d = new Date(ms);
  const time = stepSeconds >= 60 ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return spanDays > 1 ? `${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${time}` : time;
}

// alignment: the engine's result. window: { start, end } in ms or Dates. Returns the rows, the window band, the axis and its
// ticks in chart units (y grows downward).
export function timelineGeometry({ alignment, window }, chart = TIMELINE) {
  const wStart = window.start instanceof Date ? window.start.getTime() : window.start;
  const wEnd = window.end instanceof Date ? window.end.getTime() : window.end;
  const plotW = chart.width - chart.left - chart.right;
  const eventMs = alignment.events.map((e) => Date.parse(e.time));
  const gapMs = alignment.gaps.flatMap((g) => [Date.parse(g.startUtc), Date.parse(g.endUtc)]);
  const all = [wStart, wEnd, ...eventMs, ...gapMs];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (hi === lo) { lo -= 1000; hi += 1000; }
  const padMs = (hi - lo) * 0.03;
  lo -= padMs;
  hi += padMs;
  const x = (ms) => round(chart.left + ((ms - lo) / (hi - lo)) * plotW);

  const truncated = [];
  const rows = alignment.sources.map((s, i) => {
    const mine = alignment.events.filter((e) => e.sourceId === s.sourceId).map((e) => ({ ms: Date.parse(e.time), id: e.id }));
    const gaps = alignment.gaps.filter((g) => g.sourceId === s.sourceId).map((g) => ({ startMs: Date.parse(g.startUtc), endMs: Date.parse(g.endUtc), reason: g.reason }));
    let shown = mine;
    if (mine.length > MAX_TICKS_PER_ROW) {
      // evenly spaced, with the first and the last, never an event that was not there
      shown = Array.from({ length: MAX_TICKS_PER_ROW }, (_, k) => mine[Math.round((k * (mine.length - 1)) / (MAX_TICKS_PER_ROW - 1))]);
      truncated.push({ sourceId: s.sourceId, shown: shown.length, total: mine.length });
    }
    const label = s.sourceId.length > LABEL_CHARS ? `${s.sourceId.slice(0, LABEL_CHARS)}…` : s.sourceId;
    return {
      sourceId: s.sourceId, sensorType: s.sensorType, label, title: s.sourceId, y: chart.top + i * chart.rowHeight + chart.rowHeight / 2,
      ticks: shown.map((e) => ({ x: x(e.ms), ms: e.ms, id: e.id, inDeclaredGap: gaps.some((g) => e.ms >= g.startMs && e.ms < g.endMs) })),
      gaps: gaps.map((g) => ({ x0: x(g.startMs), x1: Math.max(x(g.endMs), x(g.startMs) + 1), reason: g.reason, startMs: g.startMs, endMs: g.endMs })),
    };
  });
  const plotBottom = chart.top + rows.length * chart.rowHeight;
  const height = plotBottom + chart.axisHeight;

  const bandX0 = x(wStart);
  const bandX1 = Math.max(x(wEnd), bandX0 + MIN_BAND_PX);
  const windowBand = { x0: bandX0, x1: bandX1, startMs: wStart, endMs: wEnd };

  const spanSeconds = (hi - lo) / 1000;
  const step = STEPS_SECONDS.find((s) => spanSeconds / s <= 6) ?? STEPS_SECONDS[STEPS_SECONDS.length - 1];
  const xTicks = [];
  for (let t = Math.ceil(lo / (step * 1000)) * step * 1000; t <= hi; t += step * 1000) {
    xTicks.push({ x: x(t), ms: t, label: tickLabel(t, step, spanSeconds / 86400) });
  }
  return {
    viewBox: `0 0 ${chart.width} ${height}`, chart, height, plotTop: chart.top, plotBottom, rows, windowBand, xTicks, truncated,
    axis: { startMs: lo, endMs: hi, msPerPixel: (hi - lo) / plotW, stepSeconds: step },
  };
}
