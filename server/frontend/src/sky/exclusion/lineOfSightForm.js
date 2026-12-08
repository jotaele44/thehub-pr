// The line-of-sight form, as data (P6-D, FDX-032): what a person types, turned into the two places and the settings the
// engine takes, or into the first thing that is wrong with it and the field it is in. Nothing here is stored or sent, and
// nothing is guessed: both heights, and what each is measured from, decide the answer, so they are required.
import { bearingAndDistance } from './lineOfSight.js';

export const MAX_DISTANCE_KM = 100;
export const MIN_DISTANCE_METRES = 10;
const MEAN_EARTH_RADIUS_M = 6371008.8;

export const HEIGHT_BASES = Object.freeze([['', 'Choose…'], ['AGL', 'Above the ground there'], ['DATUM', 'Above the vertical datum (PRVD02, orthometric)']]);

export const EMPTY_LINE_DRAFT = Object.freeze({
  fromLat: '', fromLon: '', fromHeight: '', fromBasis: '',
  toLat: '', toLon: '', toHeight: '', toBasis: '',
  refractionK: '0.13', stepMetres: '50',
});

class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const blank = (value) => value === undefined || value === null || String(value).trim() === '';

function number(draft, field, label) {
  const raw = draft[field];
  if (blank(raw)) throw new FieldError(field, `${label} is required.`);
  const value = Number(String(raw).trim());
  if (!Number.isFinite(value)) throw new FieldError(field, `${label} is not a number: ${String(raw).trim()}`);
  return value;
}

function place(draft, prefix, name) {
  const lat = number(draft, `${prefix}Lat`, `The ${name} place's latitude`);
  if (lat < -90 || lat > 90) throw new FieldError(`${prefix}Lat`, `The ${name} place's latitude must be between -90 and 90 degrees.`);
  const lon = number(draft, `${prefix}Lon`, `The ${name} place's longitude`);
  if (lon < -180 || lon > 180) throw new FieldError(`${prefix}Lon`, `The ${name} place's longitude must be between -180 and 180 degrees.`);
  const height = number(draft, `${prefix}Height`, `The ${name} place's height`);
  const basis = draft[`${prefix}Basis`];
  if (basis !== 'AGL' && basis !== 'DATUM') throw new FieldError(`${prefix}Basis`, `Say whether the ${name} place's height is above the ground there or above the vertical datum (PRVD02). It is not assumed.`);
  if (basis === 'AGL' && (height < 0 || height > 20000)) throw new FieldError(`${prefix}Height`, `A height above the ground must be between 0 and 20000 m: the ${name} place cannot be below the ground it stands on.`);
  if (basis === 'DATUM' && (height < -500 || height > 20000)) throw new FieldError(`${prefix}Height`, `A height above the datum must be between -500 and 20000 m.`);
  return { lat, lon, height, basis };
}

// `{ ok: true, from, to, refractionK, stepMetres, distanceKmApprox }` or `{ ok: false, field, message }`. The distance is a
// spherical estimate used to size the terrain read and to refuse a line that is too long or no line at all; the engine
// computes the distance it reports.
export function lineFromDraft(draft) {
  try {
    const from = place(draft, 'from', 'first');
    const to = place(draft, 'to', 'second');
    const refractionK = number(draft, 'refractionK', 'The refraction coefficient');
    if (refractionK < -0.5 || refractionK >= 0.5) throw new FieldError('refractionK', 'The refraction coefficient must be at least -0.5 and below 0.5 (0.13 is the standard).');
    const stepMetres = number(draft, 'stepMetres', 'The step');
    if (stepMetres < 5 || stepMetres > 1000) throw new FieldError('stepMetres', 'The step must be between 5 and 1000 m.');
    const { distance } = bearingAndDistance(from, to, MEAN_EARTH_RADIUS_M);
    if (distance < MIN_DISTANCE_METRES) throw new FieldError('toLat', `The two places are the same point, or within ${MIN_DISTANCE_METRES} m of each other: there is no line to check.`);
    if (distance / 1000 > MAX_DISTANCE_KM) throw new FieldError('toLon', `The two places are ${(distance / 1000).toFixed(0)} km apart; this reads terrain for at most ${MAX_DISTANCE_KM} km.`);
    return { ok: true, from, to, refractionK, stepMetres, distanceKmApprox: distance / 1000 };
  } catch (error) {
    if (error instanceof FieldError) return { ok: false, field: error.field, message: error.message };
    throw error;
  }
}
