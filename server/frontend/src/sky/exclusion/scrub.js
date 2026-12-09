// Moving through the observation window (P6-D, FDX-040): the reconstruction of the sky at any instant of the window, not
// only the reported one, so a person can watch the sight line and what is near it change. This is a VIEW. It adds nothing to
// the receipt and changes nothing in it: the receipt and its candidates cover the whole window, whichever instant is shown.
//
// Pure. The instants it offers are a regular grid over the window (no coarser than MAX_GRID_POSITIONS positions), the reported
// instant itself, and any extra instants asked for (the closest approach of each candidate, so every candidate can be reached).
// The picture at an instant is `reconstructSky` at that instant, with the sight line where it points then; a result is
// remembered per instant (a few at a time) so moving back and forth costs nothing.
import { windowSamples } from './observation.js';
import { reconstructSky } from './reconstruction.js';

export const MAX_GRID_POSITIONS = 600;
export const CACHE_LIMIT = 64;

const finite = Number.isFinite;
const pad = (n, width = 2) => String(n).padStart(width, '0');

// Seconds between positions on the grid: a second for a window of ten minutes or less, wider for a longer one.
export function scrubStepSeconds(observation) {
  const seconds = (observation.window.end.getTime() - observation.window.start.getTime()) / 1000;
  return Math.max(1, Math.ceil(seconds / MAX_GRID_POSITIONS));
}

// Every instant (whole milliseconds, ascending, no repeats) the scrubber can be at: the grid, the reported instant, and the
// extra instants that fall inside the window. Both ends of the window are always there.
export function scrubInstants(observation, extra = []) {
  const start = observation.window.start.getTime();
  const end = observation.window.end.getTime();
  const wanted = [...windowSamples(observation, scrubStepSeconds(observation)), observation.time.getTime(), ...extra];
  const unique = new Set();
  for (const ms of wanted) {
    if (!finite(ms)) continue;
    const whole = Math.round(ms);
    if (whole >= start && whole <= end) unique.add(whole);
  }
  return [...unique].sort((a, b) => a - b);
}

// The sky at one instant of the window. `inputs` are what the run used: { satellites, aircraft, horizon, starLimitMagnitude }.
export function reconstructAt(observation, ms, inputs = {}) {
  if (!finite(ms)) throw new RangeError('The instant must be a number of milliseconds.');
  const at = Math.round(ms);
  if (at < observation.window.start.getTime() || at > observation.window.end.getTime()) throw new RangeError('The instant is outside the observation window.');
  return reconstructSky(observation, { ...inputs, at });
}

export function createScrubber(observation, inputs = {}, { extraInstants = [], cacheLimit = CACHE_LIMIT } = {}) {
  const instants = scrubInstants(observation, extraInstants);
  const reportedMs = observation.time.getTime();
  const cache = new Map();
  const at = (ms) => {
    const key = Math.round(ms);
    if (cache.has(key)) {
      const hit = cache.get(key);
      cache.delete(key);
      cache.set(key, hit);
      return hit;
    }
    const made = reconstructAt(observation, key, inputs);
    cache.set(key, made);
    while (cache.size > cacheLimit) cache.delete(cache.keys().next().value);
    return made;
  };
  const nearestIndex = (ms) => {
    let best = 0;
    for (let i = 1; i < instants.length; i += 1) if (Math.abs(instants[i] - ms) < Math.abs(instants[best] - ms)) best = i;
    return best;
  };
  return {
    instants, reportedMs, reportedIndex: instants.indexOf(reportedMs), stepSeconds: scrubStepSeconds(observation), at, nearestIndex, cacheSize: () => cache.size,
  };
}

// ---- how an instant is said in words ----------------------------------------------------------------------------------

export function clockText(ms) {
  const d = new Date(ms);
  const base = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  return d.getUTCMilliseconds() ? `${base}.${pad(d.getUTCMilliseconds(), 3)}` : base;
}

export function offsetText(ms, observation) {
  const delta = (ms - observation.time.getTime()) / 1000;
  if (delta === 0) return 'the reported time';
  return `${delta > 0 ? '+' : '-'}${Number(Math.abs(delta).toFixed(3))} s from the reported time`;
}

// "12:02:04 UTC, +3 s from the reported time": the value the slider announces.
export const valueText = (ms, observation) => `${clockText(ms)} UTC, ${offsetText(ms, observation)}`;

// What the picture at an instant says about the sight line, as data: what is inside it now, and what has no place.
export function describeInstant(reconstruction) {
  const inside = reconstruction.objects.filter((o) => o.insideSightline);
  return {
    inside: inside.map((o) => ({ name: o.name, category: o.category, state: o.state, separationDegrees: o.separationFromSightlineDegrees })),
    placed: reconstruction.objects.length,
    unavailable: reconstruction.unavailable.map((u) => ({ name: u.name, reason: u.reason })),
  };
}
