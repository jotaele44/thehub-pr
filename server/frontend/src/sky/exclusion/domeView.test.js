import { describe, expect, it } from 'vitest';
import {
  DRAG_DEGREES_PER_PIXEL, EYE_FOV_DEGREES, FRAME_MARGIN, FRAME_MIN_RANGE_METRES, ORBIT_RANGE_METRES, TURN_STEP_DEGREES, ZOOM_STEP,
  applyKey, boundingSphere, dragView, eyeView, frameView, tilt, turn, zoom,
} from './domeView';

const R = 6_378_137;
// A hand-made scene (positions in metres): the observer, a ray, one aircraft with a trail, one with no position, a satellite and a direction.
const scene = Object.freeze({
  observer: { position: [0, 0, R] },
  sightline: { azimuth: 45, elevation: 10, end: [10_000, 10_000, R + 1_000] },
  aircraft: [
    { id: 'A', position: [5_000, 0, R + 2_000], segments: [[[4_000, 0, R + 2_000], [6_000, 0, R + 2_000]]] },
    { id: 'G', position: null, segments: [[[1_000, 3_000, R + 500], [40_000, 3_500, R + 500]]] },
    { id: 'N', position: null, segments: [] },
  ],
  satellites: [{ id: 'ISS', position: [0, 900_000, R + 400_000] }],
  directions: [{ name: 'Sun', position: [20_000, 20_000, R + 5_000] }],
});

describe('boundingSphere', () => {
  it('holds every point, with its middle in the middle of their box', () => {
    const points = [[0, 0, 0], [10, 0, 0], [0, 20, 0], [0, 0, 30], [5, 5, 5]];
    const { center, radius } = boundingSphere(points);
    expect(center).toEqual([5, 10, 15]);
    for (const p of points) expect(Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2])).toBeLessThanOrEqual(radius + 1e-9);
    expect(radius).toBeCloseTo(Math.hypot(5, 10, 15), 9);
  });

  it('is a point for one point, and nothing for none', () => {
    expect(boundingSphere([[1, 2, 3]])).toEqual({ center: [1, 2, 3], radius: 0 });
    expect(boundingSphere([])).toBeNull();
  });
});

describe('the views', () => {
  it('starts at the observer, turned along the sight line, with the default field of view', () => {
    expect(eyeView(scene)).toEqual({ mode: 'eye', heading: 45, pitch: 10, fov: EYE_FOV_DEGREES.initial, target: [0, 0, R], range: 0 });
  });

  it('keeps the heading in 0 to 360 and the pitch inside what a head can do', () => {
    const view = eyeView({ ...scene, sightline: { ...scene.sightline, azimuth: 359.5, elevation: 95 } });
    expect(view.heading).toBeCloseTo(359.5, 9);
    expect(view.pitch).toBe(89);
    expect(eyeView({ ...scene, sightline: { ...scene.sightline, azimuth: -10, elevation: -95 } })).toMatchObject({ heading: 350, pitch: -89 });
  });

  it('frames the observer, the ray and the aircraft with their trails from outside, looking along the sight line, and leaves out the satellites and directions', () => {
    const view = frameView(scene, 'aircraft');
    const sphere = boundingSphere([[0, 0, R], [10_000, 10_000, R + 1_000], [5_000, 0, R + 2_000], [4_000, 0, R + 2_000], [6_000, 0, R + 2_000], [1_000, 3_000, R + 500], [40_000, 3_500, R + 500]]);
    expect(view.mode).toBe('orbit');
    expect(view.heading).toBe(45);
    expect(view.pitch).toBe(-20);
    expect(view.target).toEqual(sphere.center);
    expect(view.range).toBeCloseTo(Math.max(FRAME_MIN_RANGE_METRES, sphere.radius * FRAME_MARGIN), 6);
  });

  it('frames everything, satellites and directions too, from further away', () => {
    const near = frameView(scene, 'aircraft');
    const all = frameView(scene, 'everything');
    expect(all.range).toBeGreaterThan(near.range * 10);
    const sphere = boundingSphere([[0, 0, R], [10_000, 10_000, R + 1_000], [5_000, 0, R + 2_000], [4_000, 0, R + 2_000], [6_000, 0, R + 2_000], [1_000, 3_000, R + 500], [40_000, 3_500, R + 500], [0, 900_000, R + 400_000], [20_000, 20_000, R + 5_000]]);
    expect(all.target).toEqual(sphere.center);
  });

  it('never gives a number that is not a number, and never a range under the minimum, even with nothing but the observer', () => {
    // the ray ends one metre from the observer, so what is framed is about a metre across
    const bare = { ...scene, sightline: { ...scene.sightline, end: [0, 0, R + 1] }, aircraft: [], satellites: [], directions: [] };
    const view = frameView(bare, 'aircraft');
    expect(view.range).toBe(FRAME_MIN_RANGE_METRES);
    for (const value of [...view.target, view.range, view.heading, view.pitch, view.fov]) expect(Number.isFinite(value)).toBe(true);
    for (const value of [...frameView(scene, 'aircraft').target, ...frameView(scene, 'everything').target]) expect(Number.isFinite(value)).toBe(true);
  });
});

describe('turn, tilt and zoom', () => {
  const eye = eyeView(scene);
  const orbit = frameView(scene, 'aircraft');

  it('turn wraps around north in both directions and leaves everything else alone', () => {
    expect(turn({ ...eye, heading: 5 }, -10).heading).toBe(355);
    expect(turn({ ...eye, heading: 350 }, 20).heading).toBe(10);
    expect(turn(eye, 0)).toEqual(eye);
    expect(turn(eye, 30)).toMatchObject({ pitch: eye.pitch, fov: eye.fov, mode: 'eye' });
  });

  it('tilt stops at straight up and down from the eye, and at straight down and a little above level from outside', () => {
    expect(tilt({ ...eye, pitch: 80 }, 30).pitch).toBe(89);
    expect(tilt({ ...eye, pitch: -80 }, -30).pitch).toBe(-89);
    expect(tilt({ ...orbit, pitch: -80 }, -30).pitch).toBe(-89);
    expect(tilt({ ...orbit, pitch: 5 }, 30).pitch).toBe(10);
    expect(tilt(eye, 15).pitch).toBe(25);
  });

  it('zoom narrows the field of view from the eye and shortens the range from outside, each inside its limits', () => {
    expect(zoom(eye, 2).fov).toBe(30);
    expect(zoom(eye, 100).fov).toBe(EYE_FOV_DEGREES.min);
    expect(zoom(eye, 0.01).fov).toBe(EYE_FOV_DEGREES.max);
    expect(zoom(orbit, 2).range).toBeCloseTo(orbit.range / 2, 6);
    expect(zoom({ ...orbit, range: 150 }, 100).range).toBe(ORBIT_RANGE_METRES.min);
    expect(zoom({ ...orbit, range: 4_000_000 }, 0.01).range).toBe(ORBIT_RANGE_METRES.max);
    expect(zoom(orbit, 2).fov).toBe(orbit.fov);
  });

  it('zoom with a factor that is not positive changes nothing', () => {
    expect(zoom(eye, 0)).toBe(eye);
    expect(zoom(orbit, -2)).toBe(orbit);
    expect(zoom(orbit, Number.NaN)).toBe(orbit);
  });

  it('zooming in and then out by the same factor is where it began', () => {
    expect(zoom(zoom(orbit, ZOOM_STEP), 1 / ZOOM_STEP).range).toBeCloseTo(orbit.range, 6);
    expect(zoom(zoom(eye, ZOOM_STEP), 1 / ZOOM_STEP).fov).toBeCloseTo(eye.fov, 9);
  });
});

describe('the keys', () => {
  const eye = eyeView(scene);
  const orbit = frameView(scene, 'aircraft');

  it('from the eye the arrows turn the head: left and right turn it, up and down tilt it', () => {
    expect(applyKey(eye, 'ArrowLeft').heading).toBe(35);
    expect(applyKey(eye, 'ArrowRight').heading).toBe(55);
    expect(applyKey(eye, 'ArrowUp').pitch).toBe(20);
    expect(applyKey(eye, 'ArrowDown').pitch).toBe(0);
  });

  it('from outside the arrows move the camera around what is framed: left goes round to the left, up goes up', () => {
    expect(applyKey(orbit, 'ArrowLeft').heading).toBe(55);
    expect(applyKey(orbit, 'ArrowRight').heading).toBe(35);
    expect(applyKey(orbit, 'ArrowUp').pitch).toBe(-30);
    expect(applyKey(orbit, 'ArrowDown').pitch).toBe(-10);
  });

  it('plus and minus zoom in and out, in either of their common forms', () => {
    for (const key of ['+', '=']) expect(applyKey(orbit, key).range).toBeCloseTo(orbit.range / ZOOM_STEP, 6);
    for (const key of ['-', '_']) expect(applyKey(orbit, key).range).toBeCloseTo(orbit.range * ZOOM_STEP, 6);
    expect(applyKey(eye, '+').fov).toBeLessThan(eye.fov);
    expect(applyKey(eye, '-').fov).toBeGreaterThan(eye.fov);
  });

  it('answers a key it does not use with nothing, so the page leaves that key alone, and never changes the view it was given', () => {
    expect(applyKey(eye, 'a')).toBeNull();
    expect(applyKey(eye, 'Enter')).toBeNull();
    expect(applyKey(eye, 'Tab')).toBeNull();
    const before = JSON.stringify(eye);
    applyKey(eye, 'ArrowLeft');
    applyKey(eye, '+');
    expect(JSON.stringify(eye)).toBe(before);
    expect(TURN_STEP_DEGREES).toBe(10);
  });
});

describe('dragging', () => {
  const eye = eyeView(scene);
  const orbit = frameView(scene, 'aircraft');

  it('from the eye, a drag to the right turns the head left and a drag down looks up, a quarter of a degree a pixel', () => {
    expect(DRAG_DEGREES_PER_PIXEL).toBe(0.25);
    expect(dragView(eye, 40, 0).heading).toBe(35);
    expect(dragView(eye, -40, 0).heading).toBe(55);
    expect(dragView(eye, 0, 40).pitch).toBe(20);
    expect(dragView(eye, 0, -40).pitch).toBe(0);
  });

  it('from outside, a drag to the right takes the camera round to the left and a drag down takes it up', () => {
    expect(dragView(orbit, 40, 0).heading).toBe(55);
    expect(dragView(orbit, -40, 0).heading).toBe(35);
    expect(dragView(orbit, 0, 40).pitch).toBe(-30);
    expect(dragView(orbit, 0, -40).pitch).toBe(-10);
  });

  it('does both at once, keeps its limits, and a drag of nothing is the same view', () => {
    expect(dragView(eye, 40, 40)).toMatchObject({ heading: 35, pitch: 20 });
    expect(dragView(eye, 0, 10_000).pitch).toBe(89);
    expect(dragView(orbit, 0, -10_000).pitch).toBe(10);
    expect(dragView(orbit, 0, 0)).toEqual(orbit);
    const before = JSON.stringify(eye);
    dragView(eye, 12, 7);
    expect(JSON.stringify(eye)).toBe(before);
  });
});
