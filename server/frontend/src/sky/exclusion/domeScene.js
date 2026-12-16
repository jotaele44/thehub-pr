// TWIN-120, the 3D view: the chart's sky put in space. Pure (no Cesium, no DOM): it turns what the check already holds, the
// observation, the reconstruction at an instant and the loaded tracks, into positions in Earth-fixed coordinates (metres,
// WGS84 ellipsoid), so the scene can be checked without a browser and Cesium only has to draw it.
//
// What is placed and what is not:
//   - An aircraft at its reported, or interpolated, position (a real position in space, with a real height). Its trail joins
//     the reports inside the observation window and is cut wherever the engine's own gap rule says the track has a gap: a gap is
//     never joined by a line. A track that has no position at the instant keeps its trail and gets no marker.
//   - A satellite along the direction the chart shows (its apparent direction) at its modelled range.
//   - The Sun, Moon, planets and the stars inside the sight line as DIRECTIONS ONLY: they have no range here, so they sit on one
//     sphere about the observer and say so. A star outside the sight line is not drawn (the list under the chart has it).
//   - Whatever is below the horizon, has no range, or has no position is listed as not drawn, with the reason. Nothing is placed
//     at zero, on the ground, or at the observer for want of data.
import { coneOutline } from './exclusionView';
import { segmentUsable } from './aircraftExclusion';
import { frustumOutline } from './frustum';
import { ecefToGeodetic, enuToEcef, geodeticToEcef, unitVector } from './geometry';
import { sightlineAt } from './observation';

export const DOME_SCENE_CONTRACT = 'sky-dome-scene-v1';
export const DEFAULT_RAY_METRES = 20_000;
export const MIN_RAY_METRES = 5_000;
export const MAX_RAY_METRES = 200_000;
const RAY_MARGIN = 1.2;
const CONE_STEPS = 24;
const FRUSTUM_PER_EDGE = 4;

const NOTES = Object.freeze([
  'Aircraft are where their reports put them (a point between two reports is on the straight line between them), at their real height above the ellipsoid.',
  'A trail joins the reports inside the observation window. A gap in a track is never joined: the line stops and starts again.',
  'A satellite is placed along the apparent direction the chart shows (with standard refraction) at its modelled range, so it is where it would be seen, not a geometric position.',
  'The Sun, Moon, planets and stars have no range here: they are direction only, drawn on one sphere about the observer at the length of the sight line. That is a direction, not a distance.',
  'Objects below the horizon, objects with no range and tracks with no position are not drawn; each is listed with the reason.',
]);

const vector = (p) => [p.x, p.y, p.z];
const keyOf = (o) => `${o.category}|${o.id ?? o.name}`;

// The point at an azimuth, elevation and range from the observer, in Earth-fixed metres.
function along(observer, azimuth, elevation, rangeMetres) {
  const v = unitVector(azimuth, elevation);
  return vector(enuToEcef({ e: v.e * rangeMetres, n: v.n * rangeMetres, u: v.u * rangeMetres }, observer));
}

const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
};

// The pieces of a track's trail: its reports inside the window, in order, cut wherever the gap rule says two neighbours are
// not to be joined.
function trailOf(track, window, policy) {
  if (!track) return { segments: [], gaps: 0 };
  const start = window.start.getTime();
  const end = window.end.getTime();
  const inside = track.observations.filter((o) => o.ms >= start && o.ms <= end);
  const segments = [];
  let current = [];
  let gaps = 0;
  inside.forEach((o, i) => {
    if (i > 0 && !segmentUsable(inside[i - 1], o, policy)) {
      segments.push(current);
      current = [];
      gaps += 1;
    }
    current.push(vector(o.ecef));
  });
  if (current.length) segments.push(current);
  return { segments, gaps };
}

export function buildDomeScene(observation, reconstruction, { tracks = null, candidates = [] } = {}) {
  const { observer, window } = observation;
  const observerEcef = vector(geodeticToEcef(observer));
  const candidateKeys = new Set(candidates.map(keyOf));
  const at = reconstruction.time ? Date.parse(reconstruction.time) : observation.time.getTime();
  const centre = sightlineAt(observation, at);
  const policy = tracks?.declaration?.policy ?? null;

  // The length of the ray: 1.2 times the range of the farthest candidate aircraft, else of the farthest aircraft placed, else a default.
  const aircraftObjects = reconstruction.objects.filter((o) => o.category === 'aircraft' && Number.isFinite(o.rangeKm));
  const pool = aircraftObjects.filter((o) => candidateKeys.has(keyOf(o)));
  const ranged = (pool.length ? pool : aircraftObjects).map((o) => o.rangeKm * 1000);
  const lengthM = ranged.length ? Math.min(MAX_RAY_METRES, Math.max(MIN_RAY_METRES, RAY_MARGIN * Math.max(...ranged))) : DEFAULT_RAY_METRES;

  const aircraft = [];
  const satellites = [];
  const directions = [];
  const notDrawn = [];

  for (const o of reconstruction.objects) {
    const candidate = candidateKeys.has(keyOf(o));
    if (o.category === 'aircraft') {
      if (!Number.isFinite(o.rangeKm)) { notDrawn.push({ category: o.category, name: o.name, id: o.id, reason: 'NO_RANGE' }); continue; }
      const rangeM = o.rangeKm * 1000;
      const position = along(observer, o.azimuth, o.elevation, rangeM);
      const trail = trailOf(tracks?.tracks?.find((t) => t.id === o.id), window, policy);
      aircraft.push({
        id: o.id, label: o.name, candidate, state: o.state, azimuth: o.azimuth, elevation: o.elevation, rangeM, position,
        heightM: ecefToGeodetic({ x: position[0], y: position[1], z: position[2] }).height, groundDistanceM: rangeM * Math.cos((o.elevation * Math.PI) / 180),
        insideSightline: o.insideSightline === true, separationDegrees: o.separationFromSightlineDegrees ?? null, terrain: o.terrain ?? null,
        segments: trail.segments, gaps: trail.gaps,
      });
    } else if (o.category === 'satellite') {
      if (!(o.elevation >= 0)) { notDrawn.push({ category: o.category, name: o.name, id: o.id, reason: 'BELOW_HORIZON' }); continue; }
      if (!(o.rangeKm > 0)) { notDrawn.push({ category: o.category, name: o.name, id: o.id, reason: 'NO_RANGE' }); continue; }
      satellites.push({
        id: o.id ?? o.name, name: o.name, candidate, azimuth: o.azimuth, elevation: o.elevation, rangeM: o.rangeKm * 1000,
        position: along(observer, o.azimuth, o.elevation, o.rangeKm * 1000), insideSightline: o.insideSightline === true,
      });
    } else if (!(o.elevation >= 0)) {
      notDrawn.push({ category: o.category, name: o.name, id: o.id, reason: 'BELOW_HORIZON' });
    } else if (o.kind === 'star' && !candidate && o.insideSightline !== true) {
      notDrawn.push({ category: o.category, name: o.name, id: o.id, reason: 'STAR_NOT_IN_SIGHT_LINE' });
    } else {
      directions.push({
        name: o.name, kind: o.kind ?? 'body', azimuth: o.azimuth, elevation: o.elevation, candidate, insideSightline: o.insideSightline === true,
        directionOnly: true, position: along(observer, o.azimuth, o.elevation, lengthM),
      });
    }
  }

  // A track the reconstruction could not place at this instant keeps its trail (the reports are data), with no marker; one with no
  // report in the window has nothing to draw and is listed.
  for (const u of reconstruction.unavailable ?? []) {
    if (u.category !== 'aircraft') { notDrawn.push({ category: u.category, name: u.name, id: u.id, reason: u.reason }); continue; }
    const trail = trailOf(tracks?.tracks?.find((t) => t.id === u.id), window, policy);
    if (trail.segments.length) {
      aircraft.push({
        id: u.id, label: u.name, candidate: candidateKeys.has(keyOf(u)), state: u.reason, position: null, segments: trail.segments, gaps: trail.gaps,
      });
    } else {
      notDrawn.push({ category: u.category, name: u.name, id: u.id, reason: u.reason });
    }
  }
  const cone = observation.direction.frustum
    ? null
    : { halfAngleDegrees: observation.direction.toleranceDegrees, rim: coneOutline(centre, observation.direction.toleranceDegrees, CONE_STEPS).map((d) => along(observer, d.azimuth, d.elevation, lengthM)) };
  const frustum = observation.direction.frustum
    ? { outline: frustumOutline(observation.direction.frustum, centre, FRUSTUM_PER_EDGE).map((d) => along(observer, d.azimuth, d.elevation, lengthM)) }
    : null;

  return deepFreeze({
    contract: DOME_SCENE_CONTRACT,
    time: reconstruction.time ?? observation.time.toISOString(),
    observer: { lat: observer.lat, lon: observer.lon, height: observer.height, position: observerEcef },
    sightline: { azimuth: centre.azimuth, elevation: centre.elevation, lengthM, end: along(observer, centre.azimuth, centre.elevation, lengthM), cone, frustum },
    aircraft, satellites, directions, notDrawn,
    // objects the reconstruction itself left out (it keeps the 800 nearest the sight line): not in this scene either
    omitted: reconstruction.objectsOmitted ?? 0,
    notes: NOTES,
  });
}
