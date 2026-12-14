// One run of the line-of-sight tool (P6-D, FDX-032): the form's two places, the terrain around them, the engine, and a record
// of what was computed. The answer is the engine's own (lineOfSight.js) for the heights this resolves, and the profile the
// chart draws is the engine's own sample table. Nothing is stored or sent. The record is NOT_CERTIFIED: it is a computed
// record of a geometric check over a bare-earth height model, not a survey and not evidence of anything.
import { sha256StableJson } from '../../gis/integrity.js';
import { LINE_OF_SIGHT_CONTRACT, lineOfSight } from './lineOfSight.js';
import { lineFromDraft } from './lineOfSightForm.js';

export const LINE_OF_SIGHT_RECORD_CONTRACT = 'sky-line-of-sight-record-v1';
export const LINE_OF_SIGHT_CERTIFICATION = Object.freeze({
  status: 'NOT_CERTIFIED',
  meaning: 'A computed record of a geometric check over a bare-earth height model. It is not a survey, it is not certified by any authority, and it is not evidence of anything.',
});
const RULES = Object.freeze([
  'MISSING DATA is not ZERO: where the terrain has no data under the line the answer is UNKNOWN, never CLEAR.',
  'BARE EARTH: buildings, trees and other structures are not in the height model, so a line that is CLEAR here can still be blocked on site.',
  'A height above the ground is turned into a height above the datum with the terrain at that place; water is read as its surface at 0 m.',
]);

const dedupe = (lists) => [...new Set(lists.flat())];

function resolvePlace(terrain, place, prefix, name) {
  const raw = terrain.heightAt(place.lon, place.lat);
  const known = raw !== null && raw !== undefined;
  const surface = known ? (raw > 0 ? raw : 0) : null;
  const water = known && raw <= 0;
  const notes = [];
  if (place.basis === 'AGL' && !known) {
    return { error: { ok: false, field: `${prefix}Height`, message: `There is no terrain data at the ${name} place, so a height above the ground there cannot be turned into a height above the datum. Give the height above the datum instead.` } };
  }
  const aboveDatum = place.basis === 'AGL' ? surface + place.height : place.height;
  if (place.basis === 'DATUM' && known && place.height < surface) {
    notes.push(`The height given for the ${name} place (${place.height} m above the datum) is below the terrain surface there (${surface.toFixed(1)} m): the line starts inside the ground.`);
  }
  return {
    resolved: {
      lat: place.lat, lon: place.lon, basis: place.basis,
      heightAboveGroundMetres: place.basis === 'AGL' ? place.height : (known ? place.height - surface : null),
      heightAboveDatumMetres: aboveDatum,
      groundMetres: surface,
      groundNote: !known ? 'No terrain data at this place.' : (water ? 'Water: the surface is read as 0 m (the height there is at or below 0 m).' : 'Terrain surface at this place (bare earth).'),
      point: { lon: place.lon, lat: place.lat, heightMetres: aboveDatum },
    },
    notes,
  };
}

function describeTerrain(terrain) {
  return { label: terrain.label, datum: terrain.datum, source: terrain.source ?? null, tilesRead: [...(terrain.tilesRead ?? [])], caveats: [...(terrain.caveats ?? [])] };
}

async function buildRecord({ request, resolved, terrain, result, notes, generatedAt }) {
  const body = JSON.parse(JSON.stringify({
    contract: LINE_OF_SIGHT_RECORD_CONTRACT,
    certification: LINE_OF_SIGHT_CERTIFICATION,
    request,
    resolved: { from: { ...resolved.from, point: undefined }, to: { ...resolved.to, point: undefined } },
    terrain,
    result,
    notes,
    privacy: 'This record holds the two places exactly as entered. It was generated in this browser and has not been sent anywhere; it is yours to keep or discard.',
    rules: RULES,
    limits: dedupe([result.limits, terrain.caveats]),
    engines: { lineOfSight: LINE_OF_SIGHT_CONTRACT },
  }));
  const contentDigest = await sha256StableJson(body);
  return Object.freeze({
    ...body, generatedAt: generatedAt.toISOString(), contentDigest,
    digestNote: contentDigest ? 'SHA-256 of the record body as stable JSON (sorted keys, compact), without generatedAt and without this digest.' : 'The browser gave no SHA-256 (no secure context), so no digest was computed; nothing was made up.',
  });
}

export function lineOfSightRecordJson(record) {
  if (!record || record.contract !== LINE_OF_SIGHT_RECORD_CONTRACT) throw new RangeError('That is not a sky-line-of-sight-record-v1 record.');
  return `${JSON.stringify(record, null, 2)}\n`;
}

export function lineOfSightRecordFileName(record) {
  const stamp = String(record.generatedAt).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `sky-line-of-sight-${stamp}-${(record.contentDigest ?? 'nodigest').slice(0, 12)}.json`;
}

// `{ ok: true, request, resolved, terrain, result, profile, notes, record }` or `{ ok: false, field, message }`. A form that
// is wrong, or terrain that cannot be read, is a refusal and never a verdict: nothing is assumed clear.
export async function runLineOfSight({ draft, generatedAt = new Date() }, deps = {}) {
  const parsed = lineFromDraft(draft);
  if (!parsed.ok) return parsed;
  const { from, to, refractionK, stepMetres } = parsed;
  const read = deps.terrainForLine ?? (await import('./terrain.js')).terrainForLine;
  let terrain;
  try {
    terrain = await read({ lon: from.lon, lat: from.lat }, { lon: to.lon, lat: to.lat });
  } catch (error) {
    return { ok: false, field: null, message: `The terrain could not be read: ${error.message}` };
  }
  const first = resolvePlace(terrain, from, 'from', 'first');
  if (first.error) return first.error;
  const second = resolvePlace(terrain, to, 'to', 'second');
  if (second.error) return second.error;
  const full = lineOfSight(terrain, first.resolved.point, second.resolved.point, { refractionK, stepMetres, profile: true });
  const { profile, ...result } = full;
  const request = { from: { ...from }, to: { ...to }, refractionK, stepMetres };
  const resolved = { from: first.resolved, to: second.resolved };
  const notes = [...first.notes, ...second.notes];
  const terrainDescription = describeTerrain(terrain);
  const record = await buildRecord({ request, resolved, terrain: terrainDescription, result, notes, generatedAt });
  return { ok: true, request, resolved, terrain: terrainDescription, result, profile, notes, record };
}
