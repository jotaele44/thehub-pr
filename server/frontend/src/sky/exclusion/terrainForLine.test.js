import { describe, expect, it, vi } from 'vitest';
import { CUDEM_PR } from '../../gis/cudem';
import { MAX_GRID_CELLS, terrainForLine } from './terrain';

// Terrain for a sight line between two places (FDX-032): fine ground at both ends, where an obstruction matters most,
// and a coarse grid across the whole span. A reader is injected so the grids' sizes and order are what is tested.
const A = { lon: -66.1057, lat: 18.4663 };
const east = (km) => ({ lon: A.lon + km / (111.32 * Math.cos((A.lat * Math.PI) / 180)), lat: A.lat });

// a grid whose every cell is `value`, so the layer that answered is visible in the height it returns
const constantReader = (valueFor) => vi.fn(async (bbox, width, height) => ({
  heights: new Float32Array(width * height).fill(valueFor(bbox, width, height)),
  tilesRead: [`tile-${Math.round(bbox[0] * 100)}`],
}));
const spacingOf = (bbox, width) => (bbox[2] - bbox[0]) / (width - 1);

describe('terrainForLine', () => {
  it('reads a fine grid at each end and a coarse one across the span, and lets the fine ones answer first', async () => {
    const to = east(30);
    const read = constantReader((bbox, width) => (spacingOf(bbox, width) < 0.001 ? 1 : 2));
    const terrain = await terrainForLine(A, to, {}, { heightGrid: read });
    expect(read).toHaveBeenCalledTimes(3);
    expect(terrain.heightAt(A.lon, A.lat)).toBe(1);
    expect(terrain.heightAt(to.lon, to.lat)).toBe(1);
    const mid = east(15);
    expect(terrain.heightAt(mid.lon, mid.lat)).toBe(2);
    expect(terrain.datum).toBe(CUDEM_PR.verticalDatum);
    expect(terrain.source).toBe(CUDEM_PR.sourceId);
  });

  it('makes the coarse grid cover both places with a margin, and no more than the span needs', async () => {
    const to = east(30);
    const read = constantReader(() => 0);
    await terrainForLine(A, to, { marginKm: 2 }, { heightGrid: read });
    const [, , far] = read.mock.calls;
    const [west, , eastEdge] = far[0];
    expect(west).toBeLessThan(A.lon);
    expect(eastEdge).toBeGreaterThan(to.lon);
    const widthKm = (eastEdge - west) * 111.32 * Math.cos((A.lat * Math.PI) / 180);
    expect(widthKm).toBeGreaterThan(30 + 2 * 2 - 0.5);
    expect(widthKm).toBeLessThan(30 + 2 * 2 + 1);
  });

  it('reads one fine grid, not two, when the places are close enough for one to cover both', async () => {
    const read = constantReader(() => 0);
    await terrainForLine(A, east(1.5), { nearRadiusKm: 3 }, { heightGrid: read });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('declares the datum, the bare-earth limit and the grids it read, and says no data is no data', async () => {
    const read = vi.fn(async (_bbox, width, height) => ({ heights: new Float32Array(width * height).fill(Number.NaN), tilesRead: ['a'] }));
    const terrain = await terrainForLine(A, east(10), {}, { heightGrid: read });
    expect(terrain.heightAt(A.lon, A.lat)).toBeNull();
    expect(terrain.caveats.join(' ')).toMatch(/gravity-related, orthometric/);
    expect(terrain.caveats.join(' ')).toMatch(/a hill narrower than that is smoothed/);
    // the bare-earth limit is the engine's, said once there; the terrain does not repeat it
    expect(terrain.caveats.join(' ')).not.toMatch(/Bare earth/);
    expect(terrain.label).toMatch(/at each end/);
    expect(terrain.tilesRead).toEqual(['a']);
  });

  it('refuses a place outside CUDEM, a missing coordinate, a span that is too long, and a grid that is too large', async () => {
    const read = vi.fn();
    await expect(terrainForLine({ lon: 2, lat: 48 }, A, {}, { heightGrid: read })).rejects.toThrow(/outside the CUDEM coverage/);
    await expect(terrainForLine(A, { lon: 2, lat: 48 }, {}, { heightGrid: read })).rejects.toThrow(/outside the CUDEM coverage/);
    await expect(terrainForLine({ lon: Number.NaN, lat: 18 }, A, {}, { heightGrid: read })).rejects.toThrow(/longitude and a latitude/);
    // two places both inside CUDEM (its extent runs from -68.0 to -65.25 degrees east) but 264 km apart
    await expect(terrainForLine({ lon: -67.9, lat: 18.3 }, { lon: -65.4, lat: 18.3 }, { maxDistanceKm: 100 }, { heightGrid: read })).rejects.toThrow(/at most 100 km/);
    const small = vi.fn(async (_b, width, height) => ({ heights: new Float32Array(width * height), tilesRead: [] }));
    await expect(terrainForLine(A, east(80), { farSpacingDegrees: 0.0001 }, { heightGrid: small })).rejects.toThrow(new RegExp(`at most ${MAX_GRID_CELLS}`));
    expect(small).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('is the same terrain whichever end is called the first', async () => {
    const to = east(20);
    const heightOf = (bbox, width) => 100 + (bbox[0] * 0) + (spacingOf(bbox, width) < 0.001 ? 0 : 5);
    const forward = await terrainForLine(A, to, {}, { heightGrid: constantReader(heightOf) });
    const backward = await terrainForLine(to, A, {}, { heightGrid: constantReader(heightOf) });
    for (const km of [0, 4, 10, 16, 20]) {
      const p = east(km);
      expect(forward.heightAt(p.lon, p.lat)).toBe(backward.heightAt(p.lon, p.lat));
    }
  });
});
