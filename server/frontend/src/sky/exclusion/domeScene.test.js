import { describe, expect, it } from 'vitest';
import { Cartesian3, Cartographic, Matrix4, Transforms } from 'cesium';
import aircraftReference from './fixtures/aircraftReference.json';
import { parseTrackCsv } from './aircraftTracks';
import { DEFAULT_RAY_METRES, DOME_SCENE_CONTRACT, MAX_RAY_METRES, MIN_RAY_METRES, buildDomeScene } from './domeScene';
import { angularSeparation, geodeticToEcef } from './geometry';
import { parseObservation } from './observation';
import { reconstructAt } from './scrub';

// TWIN-120, the 3D view: the scene is the chart's sky put in space, so it is held to two things that are not this code:
// Skyfield's looks at the reference aircraft (the frozen fixture) and Cesium's own geodetic arithmetic, which draws the
// scene. Cesium turns the scene's positions back into a direction and range from the observer; those must be the ones the
// chart shows. The rows are the reference fixture's invented aircraft (SYNTHETIC), not anyone's flight.
const OBSERVER = aircraftReference.observer;
const csv = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const DECLARED = { source: 'synthetic tracks of the reference fixture', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' };
const tracks = () => parseTrackCsv(csv, DECLARED);
const scenario = (name) => aircraftReference.scenarios.find((s) => s.name === name);

const observationFor = (s, extra = {}) => parseObservation({
  time: s.time, timeUncertaintySeconds: s.uncertainty_s, observer: OBSERVER,
  direction: { azimuth: s.azimuth, elevation: s.elevation, azimuthReference: 'TRUE', toleranceDegrees: s.tolerance_deg }, ...extra,
});
// the whole of the reference tracks inside the window, for the trail tests
const wholeWindow = (extra = {}) => parseObservation({
  time: '2026-11-04T12:01:00Z', timeUncertaintySeconds: 300, observer: OBSERVER,
  direction: { azimuth: 10, elevation: 20, azimuthReference: 'TRUE', toleranceDegrees: 3 }, ...extra,
});
const sceneOf = (observation, ms, { candidates = [], extra = [] } = {}) => {
  const aircraft = tracks();
  const r = reconstructAt(observation, ms, { aircraft });
  return { scene: buildDomeScene(observation, { ...r, objects: [...r.objects, ...extra] }, { tracks: aircraft, candidates }), reconstruction: r };
};

// What Cesium reads from a point of the scene, with the observer put where Cesium's own WGS84 puts it.
function cesiumLook(ecef) {
  const origin = Cartesian3.fromDegrees(OBSERVER.lon, OBSERVER.lat, OBSERVER.height);
  const toLocal = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(origin), new Matrix4());
  const local = Matrix4.multiplyByPoint(toLocal, new Cartesian3(...ecef), new Cartesian3());
  const range = Cartesian3.magnitude(local);
  return { azimuth: (((Math.atan2(local.x, local.y) * 180) / Math.PI) + 360) % 360, elevation: (Math.asin(local.z / range) * 180) / Math.PI, range };
}

describe('the observer', () => {
  it('stands where Cesium puts the same latitude, longitude and height', () => {
    const { scene } = sceneOf(observationFor(scenario('A pass through the sight line')), Date.parse(scenario('A pass through the sight line').time));
    const cesium = Cartesian3.fromDegrees(OBSERVER.lon, OBSERVER.lat, OBSERVER.height);
    expect(scene.contract).toBe(DOME_SCENE_CONTRACT);
    expect(scene.observer.position[0]).toBeCloseTo(cesium.x, 3);
    expect(scene.observer.position[1]).toBeCloseTo(cesium.y, 3);
    expect(scene.observer.position[2]).toBeCloseTo(cesium.z, 3);
    expect(scene.observer).toMatchObject({ lat: OBSERVER.lat, lon: OBSERVER.lon, height: OBSERVER.height });
  });
});

describe('aircraft, against Skyfield and Cesium', () => {
  it('puts aircraft A at every reference report where Skyfield sees it, as Cesium reads the scene (SYNTHETIC aircraft)', () => {
    expect(aircraftReference.looks.reports.length).toBeGreaterThanOrEqual(12);
    let worstAngle = 0;
    let worstRange = 0;
    for (const ref of aircraftReference.looks.reports) {
      const ms = Date.parse(ref.time);
      const s = { time: ref.time, uncertainty_s: 30, azimuth: 10, elevation: 45, tolerance_deg: 1 };
      const { scene } = sceneOf(observationFor(s), ms);
      const a = scene.aircraft.find((x) => x.id === 'A');
      expect(a.state).toBe('OBSERVED');
      const read = cesiumLook(a.position);
      worstAngle = Math.max(worstAngle, angularSeparation(read.azimuth, read.elevation, ref.azimuth, ref.elevation));
      worstRange = Math.max(worstRange, Math.abs(read.range - ref.range_m));
    }
    expect(worstAngle).toBeLessThan(1e-7);
    expect(worstRange).toBeLessThan(1e-3);
  });

  it('puts an aircraft between two reports on the straight line between them, and says INTERPOLATED', () => {
    const between = aircraftReference.looks.between[0];
    const ms = Date.parse(between.time);
    const { scene } = sceneOf(observationFor({ time: between.time, uncertainty_s: 30, azimuth: 10, elevation: 45, tolerance_deg: 1 }), ms);
    const a = scene.aircraft.find((x) => x.id === (between.track ?? 'A'));
    expect(a.state).toBe('INTERPOLATED');
    const read = cesiumLook(a.position);
    expect(angularSeparation(read.azimuth, read.elevation, between.azimuth, between.elevation)).toBeLessThan(1e-7);
  });

  it('shows the same direction and range the chart reads from the reconstruction', () => {
    const s = scenario('A pass through the sight line');
    const { scene, reconstruction } = sceneOf(observationFor(s), Date.parse(s.time));
    const chart = reconstruction.objects.find((o) => o.category === 'aircraft' && o.id === 'A');
    const a = scene.aircraft.find((x) => x.id === 'A');
    const read = cesiumLook(a.position);
    expect(angularSeparation(read.azimuth, read.elevation, chart.azimuth, chart.elevation)).toBeLessThan(1e-7);
    expect(read.range).toBeCloseTo(chart.rangeKm * 1000, 3);
    expect(a.azimuth).toBeCloseTo(chart.azimuth, 9);
    expect(a.elevation).toBeCloseTo(chart.elevation, 9);
    expect(a.rangeM).toBeCloseTo(chart.rangeKm * 1000, 6);
  });

  it('gives the height above the ellipsoid as Cesium reads it, which is the height the track reported (less the sag of a straight line between two reports), not a height above the observer', () => {
    const s = scenario('A pass through the sight line');
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time));
    const a = scene.aircraft.find((x) => x.id === 'A');
    expect(a.heightM).toBeCloseTo(Cartographic.fromCartesian(new Cartesian3(...a.position)).height, 3);
    // every report of A is at 3,000 m; a point on the chord between two of them is a little below that, by the curvature, never above
    const reported = aircraftReference.tracks.A.rows.map((r) => r.altitude_m);
    expect(new Set(reported).size).toBe(1);
    expect(a.heightM).toBeLessThanOrEqual(reported[0] + 1e-6);
    expect(reported[0] - a.heightM).toBeLessThan(1);
    expect(Math.abs(a.heightM - OBSERVER.height)).toBeGreaterThan(2000);
  });

  it('marks the candidates it is given, and no other aircraft', () => {
    const s = scenario('A pass through the sight line');
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time), { candidates: [{ category: 'aircraft', id: 'A', name: 'A' }] });
    expect(scene.aircraft.find((x) => x.id === 'A').candidate).toBe(true);
    for (const other of scene.aircraft.filter((x) => x.id !== 'A')) expect(other.candidate).toBe(false);
  });
});

describe('the trail', () => {
  it('joins only reports inside the window, and every point is a report the track holds', () => {
    const s = scenario('A pass through the sight line');
    const observation = observationFor(s);
    const { scene } = sceneOf(observation, Date.parse(s.time));
    const a = scene.aircraft.find((x) => x.id === 'A');
    const reports = new Set(tracks().tracks.find((t) => t.id === 'A').observations
      .filter((o) => o.ms >= observation.window.start.getTime() && o.ms <= observation.window.end.getTime())
      .map((o) => o.ecef.x.toFixed(3)));
    expect(a.segments.length).toBeGreaterThanOrEqual(1);
    const points = a.segments.flat();
    expect(points.length).toBe(reports.size);
    for (const p of points) expect(reports.has(p[0].toFixed(3))).toBe(true);
  });

  it('is cut where the track has a gap: the two pieces are never joined, and the pieces are one more than the gaps the engine counted', () => {
    const observation = wholeWindow();
    const { scene } = sceneOf(observation, Date.parse('2026-11-04T12:01:00Z'));
    const b = scene.aircraft.find((x) => x.id === 'B');
    const track = tracks().tracks.find((t) => t.id === 'B');
    expect(track.quality.gap_count).toBeGreaterThanOrEqual(1);
    expect(b.segments).toHaveLength(track.quality.gap_count + 1);
    expect(b.gaps).toBe(track.quality.gap_count);
    // the last report of one piece and the first of the next are further apart in time than the gap rule allows
    const ms = (ecef) => track.observations.find((o) => o.ecef.x.toFixed(3) === ecef[0].toFixed(3)).ms;
    for (let i = 0; i + 1 < b.segments.length; i += 1) {
      const lastOfPiece = b.segments[i][b.segments[i].length - 1];
      const firstOfNext = b.segments[i + 1][0];
      expect(ms(firstOfNext) - ms(lastOfPiece)).toBeGreaterThan(30_000);
    }
  });

  it('keeps the trail of a track that has no position at the instant, and gives it no marker (no data is not no aircraft)', () => {
    const observation = wholeWindow();
    // the reference instant at which B is inside its gap
    const gapScenario = scenario('B window inside a gap');
    const { scene, reconstruction } = sceneOf(observation, Date.parse(gapScenario.time));
    const b = scene.aircraft.find((x) => x.id === 'B');
    expect(reconstruction.unavailable.some((u) => u.id === 'B' && u.reason === 'GAP')).toBe(true);
    expect(b.position).toBeNull();
    expect(b.state).toBe('GAP');
    expect(b.segments.length).toBeGreaterThanOrEqual(1);
  });
});

describe('the sight line', () => {
  const s = scenario('A pass through the sight line');

  it('is a ray from the observer along the reported azimuth and elevation, to the length Cesium reads back', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time));
    const read = cesiumLook(scene.sightline.end);
    expect(angularSeparation(read.azimuth, read.elevation, s.azimuth, s.elevation)).toBeLessThan(1e-7);
    expect(read.range).toBeCloseTo(scene.sightline.lengthM, 3);
    expect(scene.sightline).toMatchObject({ azimuth: expect.closeTo(s.azimuth, 9), elevation: expect.closeTo(s.elevation, 9) });
  });

  it('is 1.2 times the range of the farthest candidate, and of the farthest aircraft when there is no candidate', () => {
    const { scene, reconstruction } = sceneOf(observationFor(s), Date.parse(s.time), { candidates: [{ category: 'aircraft', id: 'A', name: 'A' }] });
    const aRange = reconstruction.objects.find((o) => o.category === 'aircraft' && o.id === 'A').rangeKm * 1000;
    expect(scene.sightline.lengthM).toBeCloseTo(Math.min(MAX_RAY_METRES, Math.max(MIN_RAY_METRES, 1.2 * aRange)), 6);
    const none = sceneOf(observationFor(s), Date.parse(s.time));
    const ranges = none.reconstruction.objects.filter((o) => o.category === 'aircraft').map((o) => o.rangeKm * 1000);
    expect(none.scene.sightline.lengthM).toBeCloseTo(Math.min(MAX_RAY_METRES, Math.max(MIN_RAY_METRES, 1.2 * Math.max(...ranges))), 6);
  });

  it('is sized by the candidate, not by a farther aircraft that is not one', () => {
    const observation = observationFor(s);
    const aircraft = (id, rangeKm) => ({ category: 'aircraft', id, name: id, azimuth: 10, elevation: 5, rangeKm, state: 'OBSERVED', insideSightline: false });
    const r = { time: new Date(s.time).toISOString(), objects: [aircraft('NEAR', 10), aircraft('FAR', 50)], unavailable: [] };
    expect(buildDomeScene(observation, r, { tracks: null, candidates: [{ category: 'aircraft', id: 'NEAR', name: 'NEAR' }] }).sightline.lengthM).toBeCloseTo(12_000, 6);
    expect(buildDomeScene(observation, r, { tracks: null, candidates: [] }).sightline.lengthM).toBeCloseTo(60_000, 6);
  });

  it('is the default length with no aircraft, never less than the minimum or more than the maximum', () => {
    const observation = observationFor(s);
    const empty = buildDomeScene(observation, { time: new Date(s.time).toISOString(), objects: [], unavailable: [] }, { tracks: null });
    expect(empty.sightline.lengthM).toBe(DEFAULT_RAY_METRES);
    const near = buildDomeScene(observation, { time: s.time, objects: [{ category: 'aircraft', id: 'N', name: 'N', azimuth: 10, elevation: 5, rangeKm: 0.5, state: 'OBSERVED' }], unavailable: [] }, { tracks: null });
    expect(near.sightline.lengthM).toBe(MIN_RAY_METRES);
    const far = buildDomeScene(observation, { time: s.time, objects: [{ category: 'aircraft', id: 'F', name: 'F', azimuth: 10, elevation: 5, rangeKm: 900, state: 'OBSERVED' }], unavailable: [] }, { tracks: null });
    expect(far.sightline.lengthM).toBe(MAX_RAY_METRES);
  });

  it('is a cone: every point of its rim is the tolerance from the centre as Cesium reads it', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time));
    expect(scene.sightline.frustum).toBeNull();
    expect(scene.sightline.cone.halfAngleDegrees).toBe(s.tolerance_deg);
    expect(scene.sightline.cone.rim.length).toBeGreaterThanOrEqual(12);
    for (const p of scene.sightline.cone.rim) {
      const read = cesiumLook(p);
      expect(angularSeparation(read.azimuth, read.elevation, s.azimuth, s.elevation)).toBeCloseTo(s.tolerance_deg, 6);
      expect(read.range).toBeCloseTo(scene.sightline.lengthM, 3);
    }
  });

  it('is the camera\'s field of view when the report gives one, and then has no cone', () => {
    const observation = observationFor(s, {});
    const withCamera = parseObservation({
      time: s.time, timeUncertaintySeconds: s.uncertainty_s, observer: OBSERVER,
      direction: { azimuth: s.azimuth, elevation: s.elevation, azimuthReference: 'TRUE', frustum: { horizontalFovDegrees: 60, verticalFovDegrees: 40, rollDegrees: 0 } },
    });
    const aircraft = tracks();
    const r = reconstructAt(withCamera, Date.parse(s.time), { aircraft });
    const scene = buildDomeScene(withCamera, r, { tracks: aircraft });
    expect(observation.direction.frustum).toBeFalsy();
    expect(scene.sightline.cone).toBeNull();
    expect(scene.sightline.frustum.outline.length).toBeGreaterThanOrEqual(4);
    for (const p of scene.sightline.frustum.outline) expect(cesiumLook(p).range).toBeCloseTo(scene.sightline.lengthM, 3);
  });

  it('follows a moving sight line: at the end of the window it points where the report says it ends', () => {
    const moving = parseObservation({
      time: s.time, timeUncertaintySeconds: 30, observer: OBSERVER,
      direction: { azimuth: 100, elevation: 20, azimuthReference: 'TRUE', toleranceDegrees: 2 },
      motion: { endTime: new Date(Date.parse(s.time) + 20_000).toISOString(), endAzimuth: 140, endElevation: 30 },
    });
    const aircraft = tracks();
    const end = reconstructAt(moving, Date.parse(s.time) + 20_000, { aircraft });
    const scene = buildDomeScene(moving, end, { tracks: aircraft });
    expect(scene.sightline.azimuth).toBeCloseTo(140, 6);
    expect(scene.sightline.elevation).toBeCloseTo(30, 6);
  });
});

describe('what is drawn and what is not', () => {
  const s = scenario('A pass through the sight line');
  const extra = [
    { category: 'celestial', kind: 'sun', name: 'Test Sun', azimuth: 120, elevation: 30, state: 'MODELLED', insideSightline: false },
    { category: 'celestial', kind: 'star', name: 'Star in the sight line', azimuth: 359.9, elevation: 11.7, state: 'MODELLED', insideSightline: true },
    { category: 'celestial', kind: 'star', name: 'Star elsewhere', azimuth: 200, elevation: 40, state: 'MODELLED', insideSightline: false },
    { category: 'celestial', kind: 'moon', name: 'Moon below the horizon', azimuth: 20, elevation: -10, state: 'MODELLED', insideSightline: false },
    { category: 'satellite', name: 'ISS', id: 'ISS', azimuth: 200, elevation: 30, rangeKm: 900, state: 'MODELLED', insideSightline: false },
    { category: 'satellite', name: 'Behind the Earth', id: 'HST', azimuth: 80, elevation: -5, rangeKm: 2500, state: 'MODELLED', insideSightline: false },
    { category: 'satellite', name: 'No range', id: 'CSS', azimuth: 90, elevation: 40, state: 'MODELLED', insideSightline: false },
  ];

  it('accounts for every object the chart has: each is drawn or listed as not drawn with a reason, none twice, none lost', () => {
    const { scene, reconstruction } = sceneOf(observationFor(s), Date.parse(s.time), { extra });
    const all = [...reconstruction.objects, ...extra];
    const drawn = [
      ...scene.aircraft.filter((a) => a.position).map((a) => `aircraft|${a.id}`),
      ...scene.satellites.map((x) => `satellite|${x.id}`),
      ...scene.directions.map((d) => `celestial|${d.name}`),
    ];
    const listed = scene.notDrawn.map((n) => `${n.category}|${n.id ?? n.name}`);
    const expected = all.map((o) => `${o.category}|${o.id ?? o.name}`);
    expect([...drawn, ...listed].sort()).toEqual([...new Set([...drawn, ...listed])].sort());
    for (const key of expected) expect([...drawn, ...listed]).toContain(key);
    for (const n of scene.notDrawn) expect(n.reason).toMatch(/^[A-Z_]+$/);
  });

  it('draws a body above the horizon, and a star only when it is in the sight line, as directions that have no range', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time), { extra });
    const names = scene.directions.map((d) => d.name);
    expect(names).toContain('Test Sun');
    expect(names).toContain('Star in the sight line');
    expect(names).not.toContain('Star elsewhere');
    expect(scene.notDrawn.find((n) => n.name === 'Star elsewhere').reason).toBe('STAR_NOT_IN_SIGHT_LINE');
    for (const d of scene.directions) {
      expect(d.directionOnly).toBe(true);
      // placed on one sphere about the observer, at the length of the sight line, and read back in the direction the chart gives
      const read = cesiumLook(d.position);
      expect(read.range).toBeCloseTo(scene.sightline.lengthM, 3);
      expect(angularSeparation(read.azimuth, read.elevation, d.azimuth, d.elevation)).toBeLessThan(1e-7);
    }
  });

  it('places a satellite along the direction the chart shows, at its modelled range', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time), { extra });
    const iss = scene.satellites.find((x) => x.id === 'ISS');
    const read = cesiumLook(iss.position);
    expect(read.range).toBeCloseTo(900_000, 2);
    expect(angularSeparation(read.azimuth, read.elevation, 200, 30)).toBeLessThan(1e-7);
    expect(iss.rangeM).toBe(900_000);
  });

  it('leaves out what is below the horizon and what has no range, and says which, rather than putting it at zero or on the ground', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time), { extra });
    expect(scene.satellites.map((x) => x.id)).toEqual(['ISS']);
    const reasons = Object.fromEntries(scene.notDrawn.map((n) => [n.name, n.reason]));
    expect(reasons['Moon below the horizon']).toBe('BELOW_HORIZON');
    expect(reasons['Behind the Earth']).toBe('BELOW_HORIZON');
    expect(reasons['No range']).toBe('NO_RANGE');
  });

  it('draws an aircraft that is below the observer\'s horizontal plane: it is a real position in space, which the chart can only list', () => {
    const observation = observationFor(s);
    const r = { time: new Date(s.time).toISOString(), objects: [{ category: 'aircraft', id: 'LOW', name: 'LOW', azimuth: 45, elevation: -3, rangeKm: 4, state: 'OBSERVED', insideSightline: false }], unavailable: [] };
    const scene = buildDomeScene(observation, r, { tracks: null });
    const low = scene.aircraft.find((x) => x.id === 'LOW');
    expect(low.position).not.toBeNull();
    expect(cesiumLook(low.position).elevation).toBeCloseTo(-3, 6);
  });

  it('says how many objects the reconstruction itself left out, and none when it left none out', () => {
    const observation = observationFor(s);
    const r = { time: new Date(s.time).toISOString(), objects: [], unavailable: [], objectsOmitted: 17 };
    expect(buildDomeScene(observation, r, { tracks: null }).omitted).toBe(17);
    expect(buildDomeScene(observation, { ...r, objectsOmitted: undefined }, { tracks: null }).omitted).toBe(0);
  });

  it('does not draw an aircraft that has no range: it is listed, never put at the observer', () => {
    const observation = observationFor(s);
    const r = { time: new Date(s.time).toISOString(), objects: [{ category: 'aircraft', id: 'NR', name: 'NR', azimuth: 45, elevation: 10, state: 'OBSERVED', insideSightline: false }], unavailable: [] };
    const scene = buildDomeScene(observation, r, { tracks: null });
    expect(scene.aircraft).toEqual([]);
    expect(scene.notDrawn).toEqual([{ category: 'aircraft', name: 'NR', id: 'NR', reason: 'NO_RANGE' }]);
  });

  it('carries what the chart says about each aircraft: its state, the separation from the sight line, whether it is inside it, the ground distance and the terrain', () => {
    const { scene, reconstruction } = sceneOf(observationFor(s), Date.parse(s.time));
    for (const o of reconstruction.objects.filter((x) => x.category === 'aircraft')) {
      const a = scene.aircraft.find((x) => x.id === o.id);
      expect(a).toMatchObject({ state: o.state, insideSightline: o.insideSightline, label: o.name });
      expect(a.terrain).toBe(o.terrain ?? null);
      expect(a.separationDegrees).toBe(o.separationFromSightlineDegrees);
      // the distance along the ground, as the engine takes it for its own terrain check: range times the cosine of the elevation
      expect(a.groundDistanceM).toBeCloseTo(o.rangeKm * 1000 * Math.cos((o.elevation * Math.PI) / 180), 6);
      expect(a.groundDistanceM).toBeGreaterThan(0);
    }
    expect(scene.aircraft.find((x) => x.id === 'A').insideSightline).toBe(true);
  });

  it('lists a track with no report in the window as not drawn, with the engine\'s reason', () => {
    const observation = parseObservation({
      time: '2026-11-04T18:00:00Z', timeUncertaintySeconds: 30, observer: OBSERVER,
      direction: { azimuth: 10, elevation: 20, azimuthReference: 'TRUE', toleranceDegrees: 3 },
    });
    const aircraft = tracks();
    const r = reconstructAt(observation, Date.parse('2026-11-04T18:00:00Z'), { aircraft });
    const scene = buildDomeScene(observation, r, { tracks: aircraft });
    expect(scene.aircraft).toEqual([]);
    expect(scene.notDrawn.filter((n) => n.category === 'aircraft').map((n) => n.id).sort()).toEqual(['A', 'B']);
  });
});

describe('what the scene is', () => {
  const s = scenario('A pass through the sight line');

  it('is the instant of the reconstruction it was given, and carries the conventions it is drawn under', () => {
    const { scene, reconstruction } = sceneOf(observationFor(s), Date.parse(s.time));
    expect(scene.time).toBe(reconstruction.time);
    expect(scene.notes.join(' ')).toMatch(/direction only/i);
    expect(scene.notes.join(' ')).toMatch(/never joined/i);
    expect(scene.notes.join(' ')).toMatch(/apparent direction/i);
  });

  it('is at the instant the scrubber has moved to, not the reported one', () => {
    const observation = observationFor(s);
    const later = Date.parse(s.time) + 5000;
    const { scene } = sceneOf(observation, later);
    expect(scene.time).toBe(new Date(later).toISOString());
    expect(scene.time).not.toBe(observation.time.toISOString());
  });

  it('is frozen all the way down, and changes nothing it was given', () => {
    const observation = observationFor(s);
    const aircraft = tracks();
    const r = reconstructAt(observation, Date.parse(s.time), { aircraft });
    const before = JSON.stringify({ r, o: aircraft.tracks.map((t) => t.observations.length) });
    const scene = buildDomeScene(observation, r, { tracks: aircraft });
    const frozen = (value) => value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozen));
    expect(frozen(scene)).toBe(true);
    expect(JSON.stringify({ r, o: aircraft.tracks.map((t) => t.observations.length) })).toBe(before);
  });

  it('puts the observer at the geodetic position the engine uses (no second convention)', () => {
    const { scene } = sceneOf(observationFor(s), Date.parse(s.time));
    const e = geodeticToEcef(OBSERVER);
    expect(scene.observer.position).toEqual([e.x, e.y, e.z]);
  });
});
