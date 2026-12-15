import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { applyKey, dragView, eyeView, frameView } from '@/sky/exclusion/domeView';
import { button } from './format';

// TWIN-120, the 3D view: the sky of the check, drawn in space over the terrain. The scene (domeScene.js) is the chart's own sky with real
// positions, the camera model (domeView.js) is pure, and the drawing (domeRenderer.js, the only file that imports Cesium) is loaded when
// this component is mounted, which is when the person opens the view. Without WebGL, or if the engine fails to start, the chart above and the
// list below say the same things.
export function webglAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

const loadDomeRenderer = () => import('@/sky/exclusion/domeRenderer');

const REASONS = Object.freeze({
  BELOW_HORIZON: 'below the horizon',
  NO_RANGE: 'its range is not known',
  GAP: 'the track has a gap at this instant',
  OUTSIDE_TRACK: 'this instant is outside the track\'s reports',
  NOT_ELIGIBLE: 'the track has too few valid reports',
  NO_DATA_IN_WINDOW: 'the track has no report in the window',
  ELEMENTS_NOT_LOADED: 'its orbital elements are not loaded',
  ELEMENTS_TOO_OLD: 'its orbital elements are too old to use',
});
const reasonText = (reason) => REASONS[reason] ?? String(reason).toLowerCase().replaceAll('_', ' ');
const deg = (value) => `${value.toFixed(1)}°`;
const km = (metres) => `${(metres / 1000).toFixed(1)} km`;

// What the view holds, as text: the same objects the chart accounts for, each drawn or listed with why it is not.
function listRows(scene) {
  const rows = [];
  for (const a of scene.aircraft) {
    rows.push(a.position
      ? { key: `a:${a.id}`, name: a.label, kind: a.candidate ? 'aircraft, candidate' : 'aircraft', az: deg(a.azimuth), el: deg(a.elevation), range: km(a.rangeM), height: `${Math.round(a.heightM)} m`, drawn: `yes, ${a.state.toLowerCase()}${a.segments.length ? ', with its track' : ''}` }
      : { key: `a:${a.id}`, name: a.label, kind: a.candidate ? 'aircraft, candidate' : 'aircraft', az: '—', el: '—', range: '—', height: '—', drawn: `its track only: ${reasonText(a.state)}` });
  }
  for (const s of scene.satellites) rows.push({ key: `s:${s.id}`, name: s.name, kind: 'satellite', az: deg(s.azimuth), el: deg(s.elevation), range: km(s.rangeM), height: '—', drawn: 'yes, along its apparent direction' });
  for (const d of scene.directions) rows.push({ key: `d:${d.name}`, name: d.name, kind: d.kind, az: deg(d.azimuth), el: deg(d.elevation), range: 'direction only', height: '—', drawn: 'yes, as a direction' });
  const stars = scene.notDrawn.filter((n) => n.reason === 'STAR_NOT_IN_SIGHT_LINE').length;
  // stars and bodies below the horizon are one row that names them all (there are dozens), so the rows that matter are not buried
  const below = scene.notDrawn.filter((n) => n.category === 'celestial' && n.reason === 'BELOW_HORIZON');
  if (below.length) {
    rows.push({ key: 'n:below', name: `${below.length} stars and bodies below the horizon`, names: below.map((n) => n.name).join(', '), kind: 'celestial', az: '—', el: '—', range: '—', height: '—', drawn: 'no: below the horizon' });
  }
  for (const n of scene.notDrawn.filter((x) => x.reason !== 'STAR_NOT_IN_SIGHT_LINE' && !(x.category === 'celestial' && x.reason === 'BELOW_HORIZON'))) {
    rows.push({ key: `n:${n.category}:${n.id ?? n.name}`, name: n.name, kind: n.category, az: '—', el: '—', range: '—', height: '—', drawn: `no: ${reasonText(n.reason)}` });
  }
  return { rows, stars };
}

function TerrainStatus({ terrain }) {
  if (!terrain) return <p data-sky-dome-terrain className="text-xs">Reading the terrain…</p>;
  if (terrain.geoid === 'applied') {
    return (
      <p data-sky-dome-terrain className="text-xs">
        Terrain: {terrain.terrainLabel}. Its heights (PRVD02) are put on the ellipsoid with {terrain.geoidModel}, so they are in the same frame as the aircraft;{' '}
        {terrain.tilesRead} {terrain.tilesRead === 1 ? 'tile' : 'tiles'} read so far. Where it has no data the ground is drawn flat at sea level, which is not a reading.
        {terrain.error ? <span role="alert" className="text-destructive"> Some terrain could not be read: {terrain.error}</span> : null}
      </p>
    );
  }
  return <p data-sky-dome-terrain role="status" className="text-xs">{terrain.reason || 'No terrain is drawn.'} The ground is the bare WGS84 ellipsoid, not the terrain.</p>;
}

export default function SkyDome({ scene, supportsWebGL = webglAvailable, loadRenderer = loadDomeRenderer }) {
  const id = useId();
  const container = useRef(null);
  const renderer = useRef(null);
  const viewRef = useRef(null);
  const drag = useRef(null);
  const [status, setStatus] = useState('loading');
  const [failure, setFailure] = useState('');
  const [terrain, setTerrain] = useState(null);
  const [view, setView] = useState(null);
  const [camera, setCamera] = useState(null);
  const [entities, setEntities] = useState(0);
  const latest = useRef(scene);
  latest.current = scene;
  // the scene the engine holds now, so the same scene is never handed over twice
  const drawn = useRef(null);

  const apply = useCallback((next) => {
    viewRef.current = next;
    setView(next);
    if (renderer.current) setCamera(renderer.current.setView(next));
  }, []);

  const draw = useCallback((next) => {
    if (!renderer.current || drawn.current === next) return;
    drawn.current = next;
    renderer.current.setScene(next);
    setEntities(renderer.current.entityCount());
  }, []);

  useEffect(() => {
    if (!supportsWebGL()) { setStatus('unsupported'); return undefined; }
    // Set when this component goes away while the engine is still starting, so a late start destroys itself and sets nothing.
    let cancelled = false;
    let created = null;
    (async () => {
      try {
        const { createDomeRenderer } = await loadRenderer();
        const made = await createDomeRenderer(container.current, { onStatus: (next) => { if (!cancelled) setTerrain(next); } });
        if (cancelled) { made.destroy(); return; }
        created = made;
        renderer.current = made;
        // "ready" means the scene is in the engine and the camera is at the observer, not one render before
        draw(latest.current);
        apply(eyeView(latest.current));
        setStatus('ready');
      } catch (error) {
        if (!cancelled) { setFailure(error?.message ?? String(error)); setStatus('failed'); }
      }
    })();
    return () => { cancelled = true; renderer.current = null; created?.destroy(); };
    // The engine is started once per mount; the scene and the view reach it through the effects and `apply` below.
  }, []);

  useEffect(() => {
    if (status === 'ready') draw(scene);
  }, [status, scene, draw]);

  const onKeyDown = (event) => {
    if (!viewRef.current || event.altKey || event.ctrlKey || event.metaKey) return;
    const next = applyKey(viewRef.current, event.key);
    if (next) { event.preventDefault(); apply(next); }
  };
  const press = (key) => () => { if (viewRef.current) apply(applyKey(viewRef.current, key)); };
  const onPointerDown = (event) => {
    if (!viewRef.current) return;
    drag.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (!drag.current || !viewRef.current) return;
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    drag.current = { x: event.clientX, y: event.clientY };
    if (dx || dy) apply(dragView(viewRef.current, dx, dy));
  };
  const endDrag = () => { drag.current = null; };

  const ready = status === 'ready';
  const { rows, stars } = listRows(scene);
  const unavailable = status === 'unsupported' || status === 'failed';
  return (
    <section
      data-sky-dome data-status={status} data-ready={ready ? 'true' : 'false'} data-terrain={terrain?.terrain ?? 'pending'} data-geoid={terrain?.geoid ?? 'pending'}
      data-entity-count={entities} data-view-mode={view?.mode ?? 'none'} data-heading={view ? view.heading.toFixed(3) : ''} data-pitch={view ? view.pitch.toFixed(3) : ''}
      data-fov={view ? view.fov.toFixed(3) : ''} data-range={view ? view.range.toFixed(1) : ''}
      data-camera-heading={camera ? camera.heading.toFixed(3) : ''} data-camera-pitch={camera ? camera.pitch.toFixed(3) : ''}
      className="space-y-2 rounded-md border border-border p-2" aria-labelledby={`${id}-heading`}
    >
      <h5 id={`${id}-heading`} className="text-sm font-semibold">The sky of this check in 3D, over the terrain</h5>
      {status === 'unsupported' ? <p data-sky-dome-fallback role="status" className="text-sm">This browser cannot draw 3D (WebGL is not available), so the 3D view is not shown. The chart above and the list below hold the same objects.</p> : null}
      {status === 'failed' ? <p data-sky-dome-fallback role="alert" className="text-sm text-destructive">The 3D view could not start: {failure}. The chart above and the list below hold the same objects.</p> : null}
      <div
        ref={container} role="group" tabIndex={unavailable ? -1 : 0} aria-label="3D view of the sky of this check over the terrain. Arrow keys move the camera; plus and minus zoom." aria-describedby={`${id}-help`}
        onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
        className={unavailable ? 'hidden' : 'relative h-96 w-full touch-none overflow-hidden rounded-md border border-border bg-muted'}
      />
      {unavailable ? null : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a view">
            <button type="button" className={button} disabled={!ready} onClick={() => apply(eyeView(scene))}>Look along the sight line</button>
            <button type="button" className={button} disabled={!ready} onClick={() => apply(frameView(scene, 'aircraft'))}>Frame the aircraft</button>
            <button type="button" className={button} disabled={!ready} onClick={() => apply(frameView(scene, 'everything'))}>Frame everything, satellites too</button>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Move the camera">
            {[['ArrowLeft', 'Left'], ['ArrowRight', 'Right'], ['ArrowUp', 'Up'], ['ArrowDown', 'Down'], ['+', 'Closer'], ['-', 'Farther']].map(([key, name]) => (
              <button key={key} type="button" className={button} disabled={!ready} onClick={press(key)}>{name}</button>
            ))}
          </div>
          <p id={`${id}-help`} className="text-xs text-muted-foreground">
            From the observer, Left and Right turn the head, Up and Down tilt it and Closer narrows the field of view; from outside, the same keys move the camera round what is
            framed. You can also drag in the view, or focus it and use the arrow keys, + and −. The terrain hides what is behind it.
            The Sun, Moon, planets and stars have no range here: they are directions, drawn on a sphere at the length of the sight line, not at a distance.
          </p>
          <TerrainStatus terrain={terrain} />
        </>
      )}
      <div className="overflow-x-auto">
        <table data-sky-dome-list className="w-full text-left text-xs">
          <caption className="text-left text-sm font-semibold">What the 3D view holds</caption>
          <thead>
            <tr className="border-b border-border"><th className="pr-2">Object</th><th className="pr-2">Kind</th><th className="pr-2">Azimuth</th><th className="pr-2">Elevation</th><th className="pr-2">Range</th><th className="pr-2">Height above the ellipsoid</th><th>In the 3D view</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} data-sky-dome-row={r.name} className="border-b border-border align-top">
                <td className="pr-2">{r.name}{r.names ? <span className="block text-muted-foreground">{r.names}</span> : null}</td><td className="pr-2">{r.kind}</td><td className="pr-2">{r.az}</td><td className="pr-2">{r.el}</td><td className="pr-2">{r.range}</td><td className="pr-2">{r.height}</td><td>{r.drawn}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {stars ? <p data-sky-dome-stars className="text-xs">{stars} {stars === 1 ? 'star' : 'stars'} outside the sight line {stars === 1 ? 'is' : 'are'} not drawn; the list under the chart has them.</p> : null}
      {scene.omitted ? <p data-sky-dome-omitted className="text-xs">{scene.omitted} further {scene.omitted === 1 ? 'object' : 'objects'}, the farthest from the sight line, {scene.omitted === 1 ? 'is' : 'are'} left out of the check itself and so of this view.</p> : null}
      <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
        {scene.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}
