// TWIN-120, the 3D view: where the camera is and how the controls move it. Pure (no Cesium, no DOM), so the buttons, the keys and the
// framing can be checked without a browser. The renderer only applies a view; it never keeps one of its own.
//
// Two ways of looking:
//   eye   - from the observer, turning in place (heading and pitch) with a field of view: what the observer could see, terrain
//           in the way included.
//   orbit - around a point (the middle of what is being framed) at a range, heading and pitch: the scene seen from outside.

export const EYE_FOV_DEGREES = Object.freeze({ initial: 60, min: 15, max: 100 });
export const ORBIT_RANGE_METRES = Object.freeze({ min: 100, max: 5_000_000 });
export const TURN_STEP_DEGREES = 10;
export const ZOOM_STEP = 1.25;
export const FRAME_MARGIN = 2.6;
export const FRAME_MIN_RANGE_METRES = 2_000;
const ORBIT_PITCH = Object.freeze({ min: -89, max: 10 });
const EYE_PITCH = Object.freeze({ min: -89, max: 89 });

const wrap = (degrees) => ((degrees % 360) + 360) % 360;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// A sphere that holds the points: the middle of their bounding box and the distance to the farthest one.
export function boundingSphere(points) {
  if (!points.length) return null;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const p of points) for (let i = 0; i < 3; i += 1) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  const center = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2);
  const radius = Math.max(...points.map((p) => Math.hypot(p[0] - center[0], p[1] - center[1], p[2] - center[2])));
  return { center, radius };
}

// What to frame: the observer, the ray and the aircraft (with their trails), or everything the scene draws.
function pointsToFrame(scene, preset) {
  const points = [scene.observer.position, scene.sightline.end];
  for (const a of scene.aircraft) {
    if (a.position) points.push(a.position);
    for (const piece of a.segments) points.push(...piece);
  }
  if (preset === 'everything') {
    for (const s of scene.satellites) points.push(s.position);
    for (const d of scene.directions) points.push(d.position);
  }
  return points;
}

// The view from the observer, turned along the sight line.
export function eyeView(scene) {
  return { mode: 'eye', heading: wrap(scene.sightline.azimuth), pitch: clamp(scene.sightline.elevation, EYE_PITCH.min, EYE_PITCH.max), fov: EYE_FOV_DEGREES.initial, target: scene.observer.position, range: 0 };
}

// The view from outside, looking along the sight line at what the preset holds.
export function frameView(scene, preset = 'aircraft') {
  const sphere = boundingSphere(pointsToFrame(scene, preset));
  return {
    mode: 'orbit', heading: wrap(scene.sightline.azimuth), pitch: -20, fov: EYE_FOV_DEGREES.initial,
    target: sphere.center, range: clamp(Math.max(FRAME_MIN_RANGE_METRES, sphere.radius * FRAME_MARGIN), ORBIT_RANGE_METRES.min, ORBIT_RANGE_METRES.max),
  };
}

export const turn = (view, degrees) => ({ ...view, heading: wrap(view.heading + degrees) });

export function tilt(view, degrees) {
  const limit = view.mode === 'eye' ? EYE_PITCH : ORBIT_PITCH;
  return { ...view, pitch: clamp(view.pitch + degrees, limit.min, limit.max) };
}

// factor > 1 brings things closer: a narrower field of view from the eye, a shorter range from outside.
export function zoom(view, factor) {
  if (!(factor > 0)) return view;
  if (view.mode === 'eye') return { ...view, fov: clamp(view.fov / factor, EYE_FOV_DEGREES.min, EYE_FOV_DEGREES.max) };
  return { ...view, range: clamp(view.range / factor, ORBIT_RANGE_METRES.min, ORBIT_RANGE_METRES.max) };
}

export const DRAG_DEGREES_PER_PIXEL = 0.25;

// Dragging moves the scene under the pointer: from the eye, a drag to the right turns the head to the left and a drag down looks up; from
// outside, the camera goes the other way round what is framed. (dx, dy) are pixels, y growing downward.
export function dragView(view, dx, dy) {
  const eye = view.mode === 'eye';
  return tilt(turn(view, (eye ? -dx : dx) * DRAG_DEGREES_PER_PIXEL), (eye ? dy : -dy) * DRAG_DEGREES_PER_PIXEL);
}

// The keys of the 3D view. From the eye the arrows turn the head; from outside they move the camera around what is framed, so the
// scene turns the way the key points.
export function applyKey(view, key) {
  const eye = view.mode === 'eye';
  switch (key) {
    case 'ArrowLeft': return turn(view, eye ? -TURN_STEP_DEGREES : TURN_STEP_DEGREES);
    case 'ArrowRight': return turn(view, eye ? TURN_STEP_DEGREES : -TURN_STEP_DEGREES);
    case 'ArrowUp': return tilt(view, eye ? TURN_STEP_DEGREES : -TURN_STEP_DEGREES);
    case 'ArrowDown': return tilt(view, eye ? -TURN_STEP_DEGREES : TURN_STEP_DEGREES);
    case '+': case '=': return zoom(view, ZOOM_STEP);
    case '-': case '_': return zoom(view, 1 / ZOOM_STEP);
    default: return null;
  }
}
