import { describe, expect, it } from 'vitest';
import { DEFAULT_REFRACTION_K, destination, radiusOfCurvature } from './horizon';
import { bearingAndDistance, lineOfSight } from './lineOfSight';
import { functionTerrain } from './terrain';

// The profile the line-of-sight tool draws is the engine's own sample table, not a second computation of the same
// geometry: these tests hold it to the engine's answer and to the sea's closed form.
const A = { lon: -66.1057, lat: 18.4663 };
const RADIUS_EAST = radiusOfCurvature(A.lat, 90);
const R_EFF = RADIUS_EAST / (1 - DEFAULT_REFRACTION_K);
const terrainOf = (f) => functionTerrain({ heightAt: f, datum: 'TEST', label: 'synthetic' });
const SEA = terrainOf(() => 0);
const eastOf = (metres, heightMetres) => ({ ...destination(A.lon, A.lat, 90, metres, RADIUS_EAST), heightMetres });
const from = { ...A, heightMetres: 10 };

describe('the profile option', () => {
  it('adds nothing unless it is asked for', () => {
    const result = lineOfSight(SEA, from, eastOf(10000, 10));
    expect(result.profile).toBeUndefined();
  });

  it('lists every sample the engine evaluated, in order, with the numbers the clearance is made of', () => {
    const to = eastOf(20000, 10);
    const result = lineOfSight(SEA, from, to, { profile: true, stepMetres: 100 });
    expect(result.profile).toHaveLength(result.samples);
    const distances = result.profile.map((row) => row.distanceMetres);
    expect([...distances].sort((a, b) => a - b)).toEqual(distances);
    expect(distances[0]).toBeGreaterThan(0);
    expect(distances[distances.length - 1]).toBeLessThan(result.distanceMetres);
    for (const row of result.profile) {
      // clearance = line - surface - bulge, with the same bulge the engine used
      expect(row.clearanceMetres).toBeCloseTo(row.lineMetres - row.terrainMetres - row.bulgeMetres, 9);
      expect(row.lineMetres).toBeCloseTo(10 + ((to.heightMetres - 10) * row.distanceMetres) / result.distanceMetres, 9);
    }
  });

  it('puts the sea\'s bulge under the middle of the line, as the closed form does', () => {
    const D = 20000;
    const result = lineOfSight(SEA, from, eastOf(D, 10), { profile: true, stepMetres: 50 });
    const middle = result.profile.reduce((best, row) => (Math.abs(row.distanceMetres - result.distanceMetres / 2) < Math.abs(best.distanceMetres - result.distanceMetres / 2) ? row : best));
    const expected = (middle.distanceMetres * (result.distanceMetres - middle.distanceMetres)) / (2 * R_EFF);
    expect(middle.bulgeMetres).toBeCloseTo(expected, 6);
    expect(middle.terrainMetres).toBe(0);
  });

  it('agrees with the verdict: the smallest clearance in the table is the one reported, and the blocking sample is in it', () => {
    const wall = terrainOf((lon) => ((lon - A.lon) * 111320 * Math.cos((A.lat * Math.PI) / 180) > 7000 && (lon - A.lon) * 111320 * Math.cos((A.lat * Math.PI) / 180) < 7100 ? 40 : 0));
    const result = lineOfSight(wall, from, eastOf(20000, 10), { profile: true, stepMetres: 50 });
    expect(result.state).toBe('OBSTRUCTED');
    const smallest = Math.min(...result.profile.filter((row) => row.clearanceMetres !== null).map((row) => row.clearanceMetres));
    expect(smallest).toBeCloseTo(result.minClearanceMetres, 9);
    const blocking = result.profile.find((row) => row.distanceMetres === result.blockedAt.distanceMetres);
    expect(blocking).toBeDefined();
    expect(blocking.clearanceMetres).toBeCloseTo(result.blockedAt.clearanceMetres, 9);
    expect(blocking.terrainMetres).toBe(40);
  });

  it('keeps a place with no data as no data: a null terrain and a null clearance, never zero', () => {
    const hole = terrainOf((lon) => ((lon - A.lon) * 111320 * 0.948 > 5000 ? null : 0));
    const result = lineOfSight(hole, from, eastOf(10000, 10), { profile: true, stepMetres: 100 });
    expect(result.state).toBe('UNKNOWN');
    const missing = result.profile.filter((row) => row.terrainMetres === null);
    expect(missing.length).toBe(result.samplesWithoutData);
    for (const row of missing) {
      expect(row.clearanceMetres).toBeNull();
      expect(row.lineMetres).toBeGreaterThan(0);
    }
  });

  it('draws the water surface as zero where the height is at or below zero, as the verdict does', () => {
    const bay = terrainOf(() => -30);
    const result = lineOfSight(bay, from, eastOf(8000, 10), { profile: true });
    expect(result.profile.every((row) => row.terrainMetres === 0)).toBe(true);
  });
});

describe('the distance model', () => {
  it('says what its distance is, and how far that is from the WGS84 geodesic (measured over 20,000 pairs in Puerto Rico)', () => {
    const result = lineOfSight(SEA, from, eastOf(5000, 10));
    const text = result.limits.join(' ');
    expect(text).toMatch(/sphere of the local radius of curvature/);
    expect(text).toMatch(/at most 2\.5 m/);
    expect(text).toMatch(/20,000 pairs/);
  });
});

describe('bearingAndDistance', () => {
  it('is exported so the tool can size the terrain it reads, and gives the distance and the forward azimuth', () => {
    const there = eastOf(12345, 0);
    const { azimuth, distance } = bearingAndDistance(A, there, RADIUS_EAST);
    expect(distance).toBeCloseTo(12345, 1);
    expect(azimuth).toBeGreaterThan(89.9);
    expect(azimuth).toBeLessThan(90.1);
  });
});
