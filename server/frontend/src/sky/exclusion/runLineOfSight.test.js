import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_REFRACTION_K, destination, radiusOfCurvature } from './horizon';
import { lineOfSight } from './lineOfSight';
import { EMPTY_LINE_DRAFT } from './lineOfSightForm';
import { runLineOfSight } from './runLineOfSight';
import { functionTerrain } from './terrain';

// The line-of-sight tool's run (FDX-032): the form, the terrain, the engine and a record of what was computed. The terrain
// reader is injected, so the geometry is a synthetic surface whose answer is known.
const A = { lon: -66.1057, lat: 18.4663 };
const M_PER_DEG_LON = 111320 * Math.cos((A.lat * Math.PI) / 180);
const eastOfA = (metres) => (metres / M_PER_DEG_LON) + A.lon;
const RADIUS_EAST = radiusOfCurvature(A.lat, 90);
const terrainOf = (heightAt, extra = {}) => ({
  ...functionTerrain({ heightAt, datum: 'PRVD02', label: 'synthetic' }),
  source: 'synthetic', tilesRead: Object.freeze(['t1']), caveats: Object.freeze(['Bare earth: buildings, trees and other structures are not in this model.']), ...extra,
});
const draftFor = (km, over = {}) => ({
  ...EMPTY_LINE_DRAFT,
  fromLat: String(A.lat), fromLon: String(A.lon), fromHeight: '10', fromBasis: 'AGL',
  toLat: String(A.lat), toLon: String(eastOfA(km * 1000)), toHeight: '10', toBasis: 'AGL',
  ...over,
});
const reader = (terrain) => vi.fn(async () => terrain);
const SEA = () => terrainOf(() => 0);

describe('runLineOfSight', () => {
  it('gives the engine\'s own answer for the two places it resolved, with their own different heights, and nothing else', async () => {
    // a hill near the first place and 30 m of ground at the second: the two ends differ, so exchanging them would show
    const terrain = terrainOf((lon) => (Math.abs(lon - eastOfA(3000)) < 0.0005 ? 45 : (lon > eastOfA(12000) ? 30 : 0)));
    const run = await runLineOfSight({ draft: draftFor(15, { fromHeight: '8', toHeight: '70' }) }, { terrainForLine: reader(terrain) });
    expect(run.ok).toBe(true);
    expect(run.resolved.from.point.heightMetres).toBe(8);
    expect(run.resolved.to.point.heightMetres).toBe(100);
    const direct = lineOfSight(terrain, { ...run.resolved.from.point }, { ...run.resolved.to.point }, { refractionK: DEFAULT_REFRACTION_K, stepMetres: 50 });
    expect(run.result.state).toBe(direct.state);
    expect(run.result.distanceMetres).toBe(direct.distanceMetres);
    expect(run.result.minClearanceMetres).toBe(direct.minClearanceMetres);
    expect(run.result.blockedAt).toEqual(direct.blockedAt);
    expect(run.result.contract).toBe('sky-line-of-sight-v1');
    // and it is not the answer for the heights the other way round
    const exchanged = lineOfSight(terrain, { ...run.resolved.from.point, heightMetres: 100 }, { ...run.resolved.to.point, heightMetres: 8 }, { refractionK: DEFAULT_REFRACTION_K, stepMetres: 50 });
    expect(exchanged.minClearanceMetres).not.toBe(direct.minClearanceMetres);
  });

  it('passes the step to the engine: a ridge narrower than a coarse step is missed by it and found by a fine one', async () => {
    // a wall 30 m wide, 40 m high, half-way along 4 km of otherwise flat ground, against a line at 10 m
    const wall = terrainOf((lon) => (Math.abs(lon - eastOfA(2013.7)) * M_PER_DEG_LON < 15 ? 40 : 0));
    const fine = await runLineOfSight({ draft: draftFor(4, { stepMetres: '5' }) }, { terrainForLine: reader(wall) });
    const coarse = await runLineOfSight({ draft: draftFor(4, { stepMetres: '1000' }) }, { terrainForLine: reader(wall) });
    expect(fine.result.state).toBe('OBSTRUCTED');
    expect(coarse.result.state).toBe('CLEAR');
    expect(fine.result.parameters.stepMetres).toBe(5);
    expect(coarse.result.parameters.stepMetres).toBe(1000);
    expect(coarse.result.limits.join(' ')).toMatch(/narrower than the step can be missed/);
  });

  it('turns a height above the ground into a height above the datum with the ground it read, and a height above the datum stays as given', async () => {
    const hill = terrainOf((lon) => (lon < A.lon + 0.0001 ? 30 : 5));
    const agl = await runLineOfSight({ draft: draftFor(4, { fromHeight: '10', toHeight: '2' }) }, { terrainForLine: reader(hill) });
    expect(agl.resolved.from).toMatchObject({ groundMetres: 30, heightAboveGroundMetres: 10, heightAboveDatumMetres: 40, basis: 'AGL' });
    expect(agl.resolved.to).toMatchObject({ groundMetres: 5, heightAboveGroundMetres: 2, heightAboveDatumMetres: 7 });
    const datum = await runLineOfSight({ draft: draftFor(4, { fromBasis: 'DATUM', fromHeight: '60', toBasis: 'DATUM', toHeight: '12' }) }, { terrainForLine: reader(hill) });
    expect(datum.resolved.from).toMatchObject({ basis: 'DATUM', heightAboveDatumMetres: 60, groundMetres: 30 });
    expect(datum.resolved.to).toMatchObject({ heightAboveDatumMetres: 12 });
  });

  it('sees across the sea up to the closed-form distance and not past it, so the refraction coefficient reaches the engine', async () => {
    const R_EFF = RADIUS_EAST / (1 - DEFAULT_REFRACTION_K);
    const critical = (2 * Math.sqrt(2 * R_EFF * 10)) / 1000;
    const inside = await runLineOfSight({ draft: draftFor(critical * 0.97) }, { terrainForLine: reader(SEA()) });
    const outside = await runLineOfSight({ draft: draftFor(critical * 1.03) }, { terrainForLine: reader(SEA()) });
    expect(inside.result.state).toBe('CLEAR');
    expect(outside.result.state).toBe('OBSTRUCTED');
    // with no refraction at all the same distance is already blocked: k is not ignored
    const noRefraction = await runLineOfSight({ draft: draftFor(critical * 0.97, { refractionK: '0' }) }, { terrainForLine: reader(SEA()) });
    expect(noRefraction.result.state).toBe('OBSTRUCTED');
  });

  it('is the same looking back as looking out, with the places and their own heights exchanged', async () => {
    const ridge = terrainOf((lon) => (Math.abs(lon - eastOfA(7000)) < 0.0004 ? 60 : 0));
    const out = await runLineOfSight({ draft: draftFor(14, { fromHeight: '10', toHeight: '40' }) }, { terrainForLine: reader(ridge) });
    const back = await runLineOfSight({
      draft: draftFor(14, {
        fromLon: String(eastOfA(14000)), fromHeight: '40', toLon: String(A.lon), toHeight: '10',
      }),
    }, { terrainForLine: reader(ridge) });
    expect(out.result.state).toBe('OBSTRUCTED');
    expect(back.result.state).toBe(out.result.state);
    expect(back.result.distanceMetres).toBeCloseTo(out.result.distanceMetres, 3);
    expect(back.result.minClearanceMetres).toBeCloseTo(out.result.minClearanceMetres, 0);
  });

  it('says UNKNOWN, not clear, where the terrain has no data under the line', async () => {
    const hole = terrainOf((lon) => (lon > eastOfA(6000) && lon < eastOfA(9000) ? null : 0));
    const run = await runLineOfSight({ draft: draftFor(12, { fromHeight: '200', toHeight: '200' }) }, { terrainForLine: reader(hole) });
    expect(run.result.state).toBe('UNKNOWN');
    expect(run.result.samplesWithoutData).toBeGreaterThan(0);
    expect(run.profile.some((row) => row.terrainMetres === null && row.clearanceMetres === null)).toBe(true);
  });

  it('will not turn a height above the ground into a height above the datum where it has no ground data', async () => {
    const hole = terrainOf((lon) => (lon > eastOfA(9000) ? null : 0));
    const run = await runLineOfSight({ draft: draftFor(12) }, { terrainForLine: reader(hole) });
    expect(run.ok).toBe(false);
    expect(run.field).toBe('toHeight');
    expect(run.message).toMatch(/no terrain data/i);
    // the same place with a height above the datum is allowed: the person supplied what the ground could not
    const datum = await runLineOfSight({ draft: draftFor(12, { toBasis: 'DATUM', toHeight: '12' }) }, { terrainForLine: reader(hole) });
    expect(datum.ok).toBe(true);
    expect(datum.resolved.to.groundMetres).toBeNull();
  });

  it('reads water as the surface at zero, as the engine does, and a height above the datum under the ground is a stated warning', async () => {
    const bay = terrainOf(() => -30);
    const run = await runLineOfSight({ draft: draftFor(5) }, { terrainForLine: reader(bay) });
    expect(run.resolved.from).toMatchObject({ groundMetres: 0, heightAboveDatumMetres: 10 });
    expect(run.resolved.from.groundNote).toMatch(/water/i);
    const hill = terrainOf(() => 50);
    const buried = await runLineOfSight({ draft: draftFor(5, { fromBasis: 'DATUM', fromHeight: '20' }) }, { terrainForLine: reader(hill) });
    expect(buried.notes.join(' ')).toMatch(/below the terrain surface/);
  });

  it('is a refusal, not a verdict, when the form is wrong or the terrain cannot be read', async () => {
    const never = reader(SEA());
    const bad = await runLineOfSight({ draft: draftFor(5, { fromHeight: '' }) }, { terrainForLine: never });
    expect(bad).toMatchObject({ ok: false, field: 'fromHeight' });
    expect(never).not.toHaveBeenCalled();
    const failing = vi.fn(async () => { throw new RangeError('A place is outside the CUDEM coverage (Puerto Rico and its waters), so there is no terrain to read.'); });
    const outside = await runLineOfSight({ draft: draftFor(5) }, { terrainForLine: failing });
    expect(outside.ok).toBe(false);
    expect(outside.field).toBeNull();
    expect(outside.message).toMatch(/terrain could not be read.*outside the CUDEM coverage/);
    expect(outside.result).toBeUndefined();
  });

  it('asks the terrain reader for the two places and the span, not for heights', async () => {
    const read = reader(SEA());
    await runLineOfSight({ draft: draftFor(9) }, { terrainForLine: read });
    expect(read).toHaveBeenCalledTimes(1);
    const [from, to] = read.mock.calls[0];
    expect(from).toEqual({ lon: A.lon, lat: A.lat });
    expect(to.lat).toBeCloseTo(A.lat, 9);
    expect(to.lon).toBeCloseTo(destination(A.lon, A.lat, 90, 9000, RADIUS_EAST).lon, 3);
  });
});

describe('the record the tool downloads', () => {
  it('holds the request, the resolved heights, the terrain and the engine\'s result, says it is not certified, and carries a digest that ignores the time it was made', async () => {
    const a = await runLineOfSight({ draft: draftFor(9), generatedAt: new Date('2026-12-01T00:00:00Z') }, { terrainForLine: reader(SEA()) });
    const b = await runLineOfSight({ draft: draftFor(9), generatedAt: new Date('2026-12-02T09:30:00Z') }, { terrainForLine: reader(SEA()) });
    const c = await runLineOfSight({ draft: draftFor(10), generatedAt: new Date('2026-12-01T00:00:00Z') }, { terrainForLine: reader(SEA()) });
    expect(a.record.contract).toBe('sky-line-of-sight-record-v1');
    expect(a.record.certification.status).toBe('NOT_CERTIFIED');
    expect(a.record.request.refractionK).toBe(0.13);
    expect(a.record.terrain).toMatchObject({ datum: 'PRVD02', source: 'synthetic' });
    expect(a.record.terrain.caveats.join(' ')).toMatch(/Bare earth/);
    expect(a.record.result.state).toBe(a.result.state);
    expect(a.record.result.profile).toBeUndefined();
    expect(a.record.limits.length).toBeGreaterThanOrEqual(3);
    expect(a.record.privacy).toMatch(/not been sent anywhere/);
    expect(a.record.contentDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(b.record.contentDigest).toBe(a.record.contentDigest);
    expect(b.record.generatedAt).not.toBe(a.record.generatedAt);
    expect(c.record.contentDigest).not.toBe(a.record.contentDigest);
  });

  it('is plain JSON a file can hold, and uses no word that claims more than a geometric check', async () => {
    const run = await runLineOfSight({ draft: draftFor(9) }, { terrainForLine: reader(SEA()) });
    const text = JSON.stringify(run.record);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(run.record)));
    expect(text).not.toMatch(/anomal|identified|targeting|confirmed|proof/i);
  });
});
