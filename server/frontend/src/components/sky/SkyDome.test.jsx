import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import aircraftReference from '@/sky/exclusion/fixtures/aircraftReference.json';
import { parseTrackCsv } from '@/sky/exclusion/aircraftTracks';
import { buildDomeScene } from '@/sky/exclusion/domeScene';
import { eyeView, frameView } from '@/sky/exclusion/domeView';
import { parseObservation } from '@/sky/exclusion/observation';
import { reconstructAt } from '@/sky/exclusion/scrub';
import SkyDome from './SkyDome';

// TWIN-120, the 3D view's page: what it does around the drawing. The drawing itself (Cesium, WebGL) is replaced by a fake that records what it is
// told, so this holds the behaviour of the page: what is requested and when, the fallback, the keys and buttons, the scrubber, the clean-up and the text.
// The aircraft are the reference fixture's invented ones (SYNTHETIC).
const PASS = aircraftReference.scenarios.find((s) => s.name === 'A pass through the sight line');
const csv = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const tracks = () => parseTrackCsv(csv, { source: 'synthetic tracks of the reference fixture', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' });
const observation = () => parseObservation({
  time: PASS.time, timeUncertaintySeconds: 300, observer: aircraftReference.observer,
  direction: { azimuth: PASS.azimuth, elevation: PASS.elevation, azimuthReference: 'TRUE', toleranceDegrees: PASS.tolerance_deg },
});
const sceneAt = (ms, { extra = [] } = {}) => {
  const aircraft = tracks();
  const o = observation();
  const r = reconstructAt(o, ms, { aircraft });
  return buildDomeScene(o, { ...r, objects: [...r.objects, ...extra] }, { tracks: aircraft, candidates: [{ category: 'aircraft', id: 'A', name: 'A' }] });
};
const scene = () => sceneAt(Date.parse(PASS.time));

// A renderer that records what it is told. `status` is what it reports to the page about the terrain.
function fakeRenderer({ status = { terrain: 'noaa-ncei-cudem-pr-ninth-m9525', geoid: 'applied', reason: '', tilesRead: 3, error: null, terrainLabel: 'NOAA NCEI CUDEM Puerto Rico', geoidModel: 'GEOID18' } } = {}) {
  const calls = { setScene: [], setView: [], destroy: 0, created: 0, scenesAtFirstView: null };
  const renderer = {
    setScene: (s) => calls.setScene.push(s),
    setView: (v) => { if (calls.scenesAtFirstView === null) calls.scenesAtFirstView = calls.setScene.length; calls.setView.push(v); return { heading: v.heading, pitch: v.pitch }; },
    entityCount: () => 7,
    destroy: () => { calls.destroy += 1; },
  };
  const loadRenderer = async () => ({
    createDomeRenderer: async (container, { onStatus }) => { calls.created += 1; calls.container = container; onStatus(status); return renderer; },
  });
  return { calls, loadRenderer };
}
const ready = () => waitFor(() => expect(document.querySelector('[data-sky-dome]')).toHaveAttribute('data-ready', 'true'));
const view = () => screen.getByRole('group', { name: /3D view of the sky/ });

describe('without WebGL', () => {
  it('says so, loads nothing, hides the empty view and its controls, and still lists everything', async () => {
    const loadRenderer = vi.fn();
    const { container } = render(<SkyDome scene={scene()} supportsWebGL={() => false} loadRenderer={loadRenderer} />);
    await waitFor(() => expect(document.querySelector('[data-sky-dome-fallback]')).toHaveTextContent('This browser cannot draw 3D (WebGL is not available)'));
    expect(loadRenderer).not.toHaveBeenCalled();
    expect(container.querySelector('[data-sky-dome]')).toHaveAttribute('data-status', 'unsupported');
    expect(screen.queryByRole('button', { name: 'Frame the aircraft' })).toBeNull();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('with WebGL', () => {
  it('starts the drawing once, hands it the scene, looks along the sight line from the observer, and shows what the terrain is', async () => {
    const { calls, loadRenderer } = fakeRenderer();
    const s = scene();
    const { container } = render(<SkyDome scene={s} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    expect(container.querySelector('[data-sky-dome]')).toHaveAttribute('data-ready', 'false');
    await ready();
    expect(calls.created).toBe(1);
    expect(calls.container).toBe(view());
    expect(calls.setScene).toEqual([s]);
    // the scene is in the engine before the camera is put anywhere, and before the page says it is ready
    expect(calls.scenesAtFirstView).toBe(1);
    expect(calls.setView[0]).toEqual(eyeView(s));
    const root = container.querySelector('[data-sky-dome]');
    expect(root).toHaveAttribute('data-entity-count', '7');
    expect(root).toHaveAttribute('data-terrain', 'noaa-ncei-cudem-pr-ninth-m9525');
    expect(root).toHaveAttribute('data-geoid', 'applied');
    expect(root).toHaveAttribute('data-view-mode', 'eye');
    expect(root).toHaveAttribute('data-camera-heading', eyeView(s).heading.toFixed(3));
    expect(root.querySelector('[data-sky-dome-terrain]')).toHaveTextContent(/NOAA NCEI CUDEM Puerto Rico.*GEOID18.*3 tiles read/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says plainly that no terrain is drawn, and why, when the geoid is not applied: the ground is then the bare ellipsoid', async () => {
    const reason = 'No terrain is drawn: the GEOID18 grid could not be read (network down).';
    const { loadRenderer } = fakeRenderer({ status: { terrain: 'ellipsoid', geoid: 'not-applied', reason, tilesRead: 0, error: null, terrainLabel: 'x', geoidModel: 'GEOID18' } });
    render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    const status = document.querySelector('[data-sky-dome-terrain]');
    expect(status).toHaveTextContent(reason);
    expect(status).toHaveTextContent('bare WGS84 ellipsoid');
    expect(document.querySelector('[data-sky-dome]')).toHaveAttribute('data-terrain', 'ellipsoid');
  });

  it('shows a terrain tile that could not be read as an alert, and says the ground there is flat', async () => {
    const { loadRenderer } = fakeRenderer({ status: { terrain: 'cudem', geoid: 'applied', reason: '', tilesRead: 1, error: 'HTTP 503 for a tile', terrainLabel: 'CUDEM', geoidModel: 'GEOID18' } });
    render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    expect(screen.getByRole('alert')).toHaveTextContent('Some terrain could not be read: HTTP 503 for a tile');
    expect(document.querySelector('[data-sky-dome-terrain]')).toHaveTextContent('flat at sea level, which is not a reading');
  });

  it('says that the 3D view could not start, with the reason, and still lists everything, when the drawing fails to start', async () => {
    const loadRenderer = async () => ({ createDomeRenderer: async () => { throw new Error('the graphics context was lost'); } });
    render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The 3D view could not start: the graphics context was lost.'));
    expect(screen.queryByRole('button', { name: 'Frame the aircraft' })).toBeNull();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('keeps the controls off until the engine is ready, and the view can be reached with the keyboard once it is', async () => {
    const late = fakeRenderer();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const slow = async () => { await gate; return late.loadRenderer(); };
    render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={slow} />);
    for (const name of ['Look along the sight line', 'Frame the aircraft', 'Frame everything, satellites too', 'Left', 'Right', 'Up', 'Down', 'Closer', 'Farther']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(fireEvent.keyDown(view(), { key: 'ArrowLeft' })).toBe(true);
    expect(late.calls.setView).toEqual([]);
    await act(async () => { release(); });
    await ready();
    for (const name of ['Look along the sight line', 'Frame the aircraft', 'Left', 'Farther']) expect(screen.getByRole('button', { name })).toBeEnabled();
    expect(view()).toHaveAttribute('tabindex', '0');
  });

  it('turns on the arrow keys as the eye, leaves a key it does not use alone, and ignores a key chord', async () => {
    const { calls, loadRenderer } = fakeRenderer();
    const s = scene();
    render(<SkyDome scene={s} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    const start = eyeView(s);
    expect(fireEvent.keyDown(view(), { key: 'ArrowLeft' })).toBe(false);
    expect(calls.setView.at(-1).heading).toBeCloseTo(start.heading - 10, 9);
    expect(fireEvent.keyDown(view(), { key: 'ArrowUp' })).toBe(false);
    expect(calls.setView.at(-1).pitch).toBeCloseTo(start.pitch + 10, 9);
    expect(fireEvent.keyDown(view(), { key: '+' })).toBe(false);
    expect(calls.setView.at(-1).fov).toBeLessThan(start.fov);
    const count = calls.setView.length;
    expect(fireEvent.keyDown(view(), { key: 'a' })).toBe(true);
    expect(fireEvent.keyDown(view(), { key: 'Tab' })).toBe(true);
    expect(fireEvent.keyDown(view(), { key: 'ArrowLeft', ctrlKey: true })).toBe(true);
    expect(fireEvent.keyDown(view(), { key: 'ArrowLeft', metaKey: true })).toBe(true);
    expect(fireEvent.keyDown(view(), { key: 'ArrowLeft', altKey: true })).toBe(true);
    expect(calls.setView).toHaveLength(count);
  });

  it('has buttons that do what the keys do, from the eye and from outside', async () => {
    const { calls, loadRenderer } = fakeRenderer();
    const s = scene();
    render(<SkyDome scene={s} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    const click = (name) => fireEvent.click(screen.getByRole('button', { name }));
    click('Left');
    expect(calls.setView.at(-1).heading).toBeCloseTo(eyeView(s).heading - 10, 9);
    click('Frame the aircraft');
    expect(calls.setView.at(-1)).toEqual(frameView(s, 'aircraft'));
    click('Left');
    // the reference sight line points almost due north (359.8 degrees), so ten degrees more wraps past north
    expect(calls.setView.at(-1).heading).toBeCloseTo((frameView(s, 'aircraft').heading + 10) % 360, 9);
    click('Farther');
    expect(calls.setView.at(-1).range).toBeGreaterThan(frameView(s, 'aircraft').range);
    click('Frame everything, satellites too');
    expect(calls.setView.at(-1)).toEqual(frameView(s, 'everything'));
    click('Look along the sight line');
    expect(calls.setView.at(-1)).toEqual(eyeView(s));
    for (const [name, key] of [['Right', 'ArrowRight'], ['Up', 'ArrowUp'], ['Down', 'ArrowDown'], ['Closer', '+']]) {
      expect(screen.getByRole('button', { name })).toBeEnabled();
      expect(key).toBeTruthy();
    }
  });

  it('puts the camera where the view says, and shows what the engine reads back', async () => {
    const { loadRenderer } = fakeRenderer();
    const s = scene();
    const { container } = render(<SkyDome scene={s} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Frame the aircraft' }));
    const root = container.querySelector('[data-sky-dome]');
    const framed = frameView(s, 'aircraft');
    expect(root).toHaveAttribute('data-view-mode', 'orbit');
    expect(root).toHaveAttribute('data-heading', framed.heading.toFixed(3));
    expect(root).toHaveAttribute('data-pitch', framed.pitch.toFixed(3));
    expect(root).toHaveAttribute('data-range', framed.range.toFixed(1));
    expect(root).toHaveAttribute('data-camera-heading', framed.heading.toFixed(3));
  });

  it('follows the scrubber: a new scene is drawn, the engine is not started again, and the camera does not jump', async () => {
    const { calls, loadRenderer } = fakeRenderer();
    const first = scene();
    const { rerender } = render(<SkyDome scene={first} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Frame the aircraft' }));
    const views = calls.setView.length;
    const later = sceneAt(Date.parse(PASS.time) + 5000);
    rerender(<SkyDome scene={later} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await waitFor(() => expect(calls.setScene.at(-1)).toBe(later));
    expect(calls.created).toBe(1);
    expect(calls.setView).toHaveLength(views);
    expect(calls.setScene).toEqual([first, later]);
  });

  it('destroys the drawing once when it goes away, and sets nothing when it goes away while the drawing is still starting', async () => {
    const { calls, loadRenderer } = fakeRenderer();
    const view1 = render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={loadRenderer} />);
    await ready();
    view1.unmount();
    expect(calls.destroy).toBe(1);

    // gone before the engine finished starting: it is destroyed as soon as it exists, and nothing is set on the unmounted page
    const late = fakeRenderer();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const slow = async () => { await gate; return late.loadRenderer(); };
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const view2 = render(<SkyDome scene={scene()} supportsWebGL={() => true} loadRenderer={slow} />);
    view2.unmount();
    await act(async () => { release(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(late.calls.created).toBe(1);
    expect(late.calls.destroy).toBe(1);
    expect(late.calls.setScene).toEqual([]);
    expect(late.calls.setView).toEqual([]);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('what the page says in words', () => {
  const extra = [
    { category: 'satellite', name: 'ISS', id: 'ISS', azimuth: 200, elevation: 30, rangeKm: 900, state: 'MODELLED', insideSightline: false },
    { category: 'satellite', name: 'Below', id: 'HST', azimuth: 80, elevation: -5, rangeKm: 2500, state: 'MODELLED', insideSightline: false },
    { category: 'celestial', kind: 'sun', name: 'Test Sun', azimuth: 120, elevation: 30, state: 'MODELLED', insideSightline: false },
  ];

  it('lists each object with where it is and what the view does with it: drawn, drawn as a direction, only its track, or not drawn and why', async () => {
    const s = sceneAt(Date.parse('2026-11-04T12:02:25Z'), { extra });
    render(<SkyDome scene={s} supportsWebGL={() => false} />);
    const row = (name) => document.querySelector(`[data-sky-dome-row="${name}"]`);
    expect(within(row('A')).getByText('yes, observed, with its track')).toBeInTheDocument();
    expect(row('A')).toHaveTextContent('aircraft, candidate');
    expect(row('A').textContent).toMatch(/\d+\.\d km/);
    expect(row('B')).toHaveTextContent('its track only: the track has a gap at this instant');
    expect(row('ISS')).toHaveTextContent('yes, along its apparent direction');
    expect(row('ISS')).toHaveTextContent('900.0 km');
    expect(row('Test Sun')).toHaveTextContent('direction only');
    expect(row('Test Sun')).toHaveTextContent('yes, as a direction');
    expect(row('Below')).toHaveTextContent('no: below the horizon');
  });

  it('groups the stars and bodies below the horizon into one row that still names every one of them', () => {
    const s = sceneAt(Date.parse(PASS.time), { extra });
    const below = s.notDrawn.filter((n) => n.category === 'celestial' && n.reason === 'BELOW_HORIZON');
    expect(below.length).toBeGreaterThan(10);
    render(<SkyDome scene={s} supportsWebGL={() => false} />);
    const rows = [...document.querySelectorAll('[data-sky-dome-row]')].filter((r) => /stars and bodies below the horizon/.test(r.textContent));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent(`${below.length} stars and bodies below the horizon`);
    for (const n of below) expect(rows[0].textContent).toContain(n.name);
    // and they are not also listed one by one
    expect(document.querySelector(`[data-sky-dome-row="${below[0].name}"]`)).toBeNull();
    // a satellite below the horizon keeps its own row: there are few, and they are named in the check
    expect(document.querySelector('[data-sky-dome-row="Below"]')).toHaveTextContent('no: below the horizon');
  });

  it('says how many stars outside the sight line are not drawn, and how many objects the check itself left out', () => {
    const s = sceneAt(Date.parse(PASS.time));
    const stars = s.notDrawn.filter((n) => n.reason === 'STAR_NOT_IN_SIGHT_LINE').length;
    expect(stars).toBeGreaterThan(0);
    render(<SkyDome scene={{ ...s, omitted: 4 }} supportsWebGL={() => false} />);
    expect(document.querySelector('[data-sky-dome-stars]')).toHaveTextContent(`${stars} stars outside the sight line are not drawn`);
    expect(document.querySelector('[data-sky-dome-omitted]')).toHaveTextContent('4 further objects');
  });

  it('carries the conventions the scene is drawn under, in the page', () => {
    const s = scene();
    render(<SkyDome scene={s} supportsWebGL={() => false} />);
    for (const note of s.notes) expect(screen.getByText(note)).toBeInTheDocument();
  });
});
