// The "other sources" form, as data (P6-D, FDX-038): what a person types about a camera, a witness or a sensor, turned into
// what the alignment engine takes (clockAlignment.js), or into the first thing that is wrong and where. Times are written
// with a zone and read strictly; a clock offset is declared with its basis and is never inferred; a gap is declared with its
// reason. These are times the person types or pastes, not video or sensor files: nothing is stored, sent or guessed.
import { MAX_EVENTS, MAX_SOURCES } from './clockAlignment.js';
import { parseInstant } from './aircraftTracks.js';

export const TRACKS_SOURCE_NAME = 'Tracks file';
export const MAX_DRAFT_SOURCES = MAX_SOURCES - 1; // one place is kept for the tracks file
export const SOURCE_TYPES = Object.freeze([
  ['', 'Choose…'], ['observer_report', 'A witness or report'], ['camera_frame', 'A camera (frames)'], ['sensor_series', 'A sensor (readings)'],
]);
const TYPES = new Set(['observer_report', 'camera_frame', 'sensor_series']);
const MAX_OFFSET_SECONDS = 86400;

export const EMPTY_SOURCE_DRAFT = Object.freeze({
  name: '', sensorType: '', clockOffset: '', clockOffsetBasis: '', times: '', gaps: '',
});

const lines = (text) => String(text ?? '').split(/\r?\n/).map((raw, i) => ({ n: i + 1, text: raw.trim() })).filter((l) => l.text !== '' && !l.text.startsWith('#'));

// A time per line, with an optional label after a comma: "2026-11-04T12:00:03Z, frame 2".
export function parseEventLines(text) {
  const rows = lines(text);
  if (rows.length > MAX_EVENTS) return { ok: false, message: `A source takes at most ${MAX_EVENTS} times; this has ${rows.length}.` };
  const events = [];
  const labels = new Set();
  for (const row of rows) {
    const comma = row.text.indexOf(',');
    const when = (comma === -1 ? row.text : row.text.slice(0, comma)).trim();
    const label = comma === -1 ? '' : row.text.slice(comma + 1).trim();
    const parsed = parseInstant(when, 'ISO');
    if (parsed.error) return { ok: false, message: `Line ${row.n}: ${parsed.error}.` };
    if (label) {
      if (labels.has(label)) return { ok: false, message: `Line ${row.n}: the label ${label} is already used on another line.` };
      labels.add(label);
    }
    events.push(label ? { time: when, id: label } : { time: when });
  }
  return { ok: true, events };
}

// A declared gap per line: "start, end, reason" (the reason may contain commas).
export function parseGapLines(text) {
  const gaps = [];
  for (const row of lines(text)) {
    const first = row.text.indexOf(',');
    const second = first === -1 ? -1 : row.text.indexOf(',', first + 1);
    if (first === -1) return { ok: false, message: `Line ${row.n}: a gap is written as start, end, reason.` };
    const reason = second === -1 ? '' : row.text.slice(second + 1).trim();
    if (!reason) return { ok: false, message: `Line ${row.n}: a declared gap needs its reason (why there is no report): a gap is declared, never inferred.` };
    const start = row.text.slice(0, first).trim();
    const end = row.text.slice(first + 1, second).trim();
    const s = parseInstant(start, 'ISO');
    const e = parseInstant(end, 'ISO');
    if (s.error || e.error) return { ok: false, message: `Line ${row.n}: ${s.error ?? e.error}.` };
    if (!(s.ms < e.ms)) return { ok: false, message: `Line ${row.n}: a gap must start before it ends.` };
    gaps.push({ startUtc: start, endUtc: end, reason });
  }
  return { ok: true, gaps };
}

// The tracks file as one more source on the timeline: every report of every track, with the track it belongs to, at the time
// it was aligned when the file was read (the file's own declared clock offset is already applied, so none is applied again).
// `room` is how many reports the alignment can still take; with too many the tracks file is left out and the reason is given.
export function tracksAsSource(parsedTracks, { room = MAX_EVENTS } = {}) {
  const total = parsedTracks.tracks.reduce((n, t) => n + t.observations.length, 0);
  if (total > room) return { ok: false, reason: `The tracks file has ${total} reports, more reports than the alignment takes with the other sources (${room} left), so it is not on this timeline.` };
  const events = [];
  for (const track of parsedTracks.tracks) {
    track.observations.forEach((o, k) => events.push({ id: `${track.id}#${k + 1}`, time: new Date(o.ms).toISOString() }));
  }
  const applied = parsedTracks.declaration?.clockOffsetSeconds ?? 0;
  const note = `Its reports are used as they were aligned when the file was read (its declared clock offset${applied ? `, ${applied} s,` : ' of 0 s'} is already applied), not shifted again.`;
  return {
    ok: true, note,
    source: {
      sourceId: TRACKS_SOURCE_NAME, label: TRACKS_SOURCE_NAME, sensorType: 'aircraft_track', clockOffsetSeconds: 0, events, note,
    },
  };
}

// `{ ok: true, sources }` (the engine's input for each typed source) or `{ ok: false, field, message }` where the field is
// `sources` or `source.<index>.<name|sensorType|clockOffset|clockOffsetBasis|times|gaps>`.
export function sourcesFromDrafts(drafts) {
  if (drafts.length > MAX_DRAFT_SOURCES) return { ok: false, field: 'sources', message: `At most ${MAX_DRAFT_SOURCES} other sources are aligned together (one place is kept for the tracks file).` };
  const names = new Set([TRACKS_SOURCE_NAME.toLowerCase()]);
  const sources = [];
  for (let i = 0; i < drafts.length; i += 1) {
    const d = drafts[i];
    const at = (field) => `source.${i}.${field}`;
    const name = String(d.name ?? '').trim();
    if (!name) return { ok: false, field: at('name'), message: `Source ${i + 1} needs a name.` };
    if (name.length > 60) return { ok: false, field: at('name'), message: `${name.slice(0, 20)}…: a name is at most 60 characters.` };
    if (names.has(name.toLowerCase())) return { ok: false, field: at('name'), message: `${name}: another source already has this name (the tracks file is called ${TRACKS_SOURCE_NAME}).` };
    names.add(name.toLowerCase());
    if (!TYPES.has(d.sensorType)) {
      return { ok: false, field: at('sensorType'), message: d.sensorType === 'aircraft_track' ? `${name}: aircraft tracks come from the tracks file above; choose what this source is.` : `${name}: say what this source is. It is not assumed.` };
    }
    let offset;
    if (String(d.clockOffset ?? '').trim() !== '') {
      offset = Number(String(d.clockOffset).trim());
      if (!Number.isFinite(offset) || Math.abs(offset) > MAX_OFFSET_SECONDS) return { ok: false, field: at('clockOffset'), message: `${name}: the clock offset must be a number of seconds within a day (the amount to add to this source's times to reach UTC).` };
    }
    const basis = String(d.clockOffsetBasis ?? '').trim();
    if (offset !== undefined && offset !== 0 && !basis) return { ok: false, field: at('clockOffsetBasis'), message: `${name}: a clock offset needs its basis, how it is known. An offset is declared, never inferred or guessed.` };
    const events = parseEventLines(d.times);
    if (!events.ok) return { ok: false, field: at('times'), message: `${name}: ${events.message}` };
    const gaps = parseGapLines(d.gaps);
    if (!gaps.ok) return { ok: false, field: at('gaps'), message: `${name}: ${gaps.message}` };
    if (events.events.length === 0 && gaps.gaps.length === 0) return { ok: false, field: at('times'), message: `${name}: give at least one time, or a declared gap, or remove this source.` };
    sources.push({
      sourceId: name, label: name, sensorType: d.sensorType,
      ...(offset !== undefined ? { clockOffsetSeconds: offset, ...(basis ? { clockOffsetBasis: basis } : {}) } : {}),
      events: events.events, gaps: gaps.gaps,
    });
  }
  return { ok: true, sources };
}
