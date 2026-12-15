import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import elementsText from '@/sky/fixtures/satellite-elements.json?raw';
import aircraftReference from '@/sky/exclusion/fixtures/aircraftReference.json';
import { aircraftLookAt } from '@/sky/exclusion/aircraftExclusion';
import { parseTrackCsv } from '@/sky/exclusion/aircraftTracks';
import { loadSatelliteElements } from '@/sky/satelliteElements';
import { gpUrl } from '@/sky/satellites';
import ExclusionPanel from './ExclusionPanel';

// The terrain reader is the one network dependency of the panel; it is replaced here and exercised live in liveProviders.test.js.
const terrainFromCudem = vi.fn();
vi.mock('@/sky/exclusion/terrain', async (importOriginal) => ({ ...(await importOriginal()), terrainFromCudem: (...args) => terrainFromCudem(...args) }));
// The run itself is the real one unless a test holds it: the stale-run tests below stand in for it to decide when and how it ends.
const runExclusionSpy = vi.fn();
vi.mock('@/sky/exclusion/runExclusion', async (importOriginal) => ({ ...(await importOriginal()), runExclusion: (...args) => runExclusionSpy(...args) }));

const frozen = JSON.parse(elementsText).items;
const respond = (payload) => ({ ok: true, status: 200, json: async () => payload });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const loaded = () => loadSatelliteElements({ fetchImpl: async (url) => respond(answers[url]), now: new Date('2026-11-04T08:00:00Z') });
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const OBSERVER = aircraftReference.observer;
const csvText = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const trackA = () => parseTrackCsv(csvText, { source: 'x', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' }).tracks.find((t) => t.id === 'A');
const workspace = { observer: { lat: OBSERVER.lat, lon: OBSERVER.lon, elevation: 30, tzHours: -4 }, instant: new Date(EPOCH + 300000) };

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
function fillObservation({ time = new Date(EPOCH + 300000).toISOString(), azimuth = '200', elevation = '60', tolerance = '0.5', uncertainty = '5' } = {}) {
  fill('Reported at (UTC)', time);
  fill(/Uncertainty in that time/, uncertainty);
  fill(/Observer latitude/, String(OBSERVER.lat));
  fill(/Observer longitude/, String(OBSERVER.lon));
  fill(/Height above the WGS84 ellipsoid/, String(OBSERVER.height));
  fill('Sight line azimuth (°)', azimuth);
  fill('Sight line elevation (°)', elevation);
  fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: 'TRUE' } });
  fill(/Tolerance/, tolerance);
}
async function uploadTracks(text = csvText, name = 'tracks.csv') {
  const file = new File([text], name, { type: 'text/csv' });
  fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files: [file] } });
  await waitFor(() => expect(document.querySelector('[data-exclusion-file]')).toHaveTextContent(name));
}
function declareTracks({ source = 'reference tracks', reference = 'ELLIPSOID', unit = 'm' } = {}) {
  fill('Where the tracks came from', source);
  fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: reference } });
  fireEvent.change(screen.getByLabelText('Altitude unit'), { target: { value: unit } });
}
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Check against ordinary explanations' }));

let satelliteData;
beforeEach(async () => {
  terrainFromCudem.mockReset();
  const actual = await vi.importActual('@/sky/exclusion/runExclusion');
  runExclusionSpy.mockReset();
  runExclusionSpy.mockImplementation((...args) => actual.runExclusion(...args));
  satelliteData = await loaded();
});
afterEach(() => { vi.restoreAllMocks(); });

const renderPanel = (props = {}) => render(<ExclusionPanel {...workspace} satelliteData={satelliteData} {...props} />);

describe('the form', () => {
  it('says what it is and is not, and that nothing is stored or sent, before anything is entered', () => {
    const { container } = renderPanel();
    const note = container.querySelector('[data-exclusion-note]');
    expect(note).toHaveTextContent('a geometric coincidence, not an identification');
    expect(note).toHaveTextContent('Absence of an identified ordinary explanation is not evidence of an extraordinary one.');
    expect(note).toHaveTextContent('Nothing you type or load here is stored, sent anywhere or made a case');
    expect(note).toHaveTextContent('not certified and is not a finding');
    expect(container.querySelector('[data-exclusion-satellites]')).toHaveTextContent('3 of 3 element sets loaded above');
    expect(container.querySelector('[data-exclusion-satellites]')).toHaveTextContent('not all satellites');
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
  });

  it('starts from the workspace\'s observer and time on request, without copying the elevation as an ellipsoidal height', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Start from the observer and time above' }));
    expect(screen.getByLabelText('Reported at (UTC)')).toHaveValue(new Date(EPOCH + 300000).toISOString().replace('.000Z', 'Z'));
    expect(screen.getByLabelText(/Observer latitude/)).toHaveValue(String(OBSERVER.lat));
    expect(screen.getByLabelText(/Height above the WGS84 ellipsoid/)).toHaveValue('');
  });

  it('refuses to run with the time missing, names the field, marks it invalid and moves focus to it', async () => {
    renderPanel();
    run();
    const alert = await screen.findByText(/The time \(UTC\) is required/, { selector: 'p' });
    expect(alert).toBeInTheDocument();
    const time = screen.getByLabelText('Reported at (UTC)');
    expect(time).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(time).toHaveFocus());
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
  });

  it('does not assume the azimuth reference, and asks for the magnetic declination when the bearing is magnetic', async () => {
    renderPanel();
    fillObservation();
    fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: '' } });
    run();
    expect(await screen.findByText(/Say whether the azimuth is from true north or from magnetic north/, { selector: 'p' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: 'MAGNETIC' } });
    expect(screen.getByLabelText(/Magnetic declination/)).toBeInTheDocument();
    run();
    expect(await screen.findByText('Magnetic declination is required.', { selector: 'p' })).toBeInTheDocument();
  });

  it('switches between a tolerance and a camera field of view', () => {
    renderPanel();
    expect(screen.getByLabelText(/Tolerance/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('A camera field of view'));
    expect(screen.queryByLabelText(/Tolerance/)).toBeNull();
    for (const name of [/Horizontal field of view/, /Vertical field of view/, /Roll/]) expect(screen.getByLabelText(name)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('The sight line moved during the observation'));
    for (const name of ['End azimuth (°)', 'End elevation (°)', 'Ended at (UTC)']) expect(screen.getByLabelText(name)).toBeInTheDocument();
  });

  it('says so when the satellite elements are not loaded', () => {
    const { container } = renderPanel({ satelliteData: null });
    expect(container.querySelector('[data-exclusion-satellites]')).toHaveTextContent('the element sets are not loaded, so no satellite will be checked');
  });
});

describe('a run with nothing in the sight line', () => {
  it('says NO ORDINARY CANDIDATE IDENTIFIED with what was checked, the reminder and NOT_CERTIFIED', async () => {
    const { container } = renderPanel();
    fillObservation();
    await uploadTracks();
    declareTracks();
    run();
    expect(await screen.findByTestId('conclusion-headline')).toHaveTextContent('NO ORDINARY CANDIDATE IDENTIFIED');
    expect(screen.getByTestId('conclusion-text')).toHaveTextContent('3 of 3 satellites (ISS, HST, CSS)');
    expect(screen.getByTestId('conclusion-text')).toHaveTextContent('2 of 2 supplied aircraft tracks');
    expect(screen.getByTestId('conclusion-text')).toHaveTextContent('Absence of an identified ordinary explanation is not evidence of an extraordinary one.');
    expect(screen.getByTestId('certification')).toHaveTextContent('NOT_CERTIFIED');
    expect(screen.getByTestId('no-candidates')).toBeInTheDocument();
    expect(container.querySelector('[data-exclusion-conclusion="NO_ORDINARY_CANDIDATE_IDENTIFIED"]')).toBeTruthy();
    // the tracks, in the Skywatcher vocabulary, with their coverage
    const quality = screen.getByTestId('track-quality');
    expect(within(quality).getByText('continuous')).toBeInTheDocument();
    expect(quality.querySelector('[data-track="B"]')).toHaveTextContent('gapped');
    expect(quality.querySelector('[data-track="B"]')).toHaveTextContent('1');
    // terrain was not asked for, and the receipt says it was not checked
    expect(container.querySelector('[data-exclusion-not-checked]')).toHaveTextContent('The terrain option was not turned on.');
    expect(container.querySelector('[data-exclusion-blind-spots]')).toHaveTextContent('What this check can never rule in or out (8)');
    expect(screen.getByTestId('digest').textContent).toMatch(/^[0-9a-f]{64}$/);
  });

  it('draws the sky at the reported instant with the sight line, and describes it in words', async () => {
    const { container } = renderPanel();
    fillObservation();
    run();
    await screen.findByTestId('conclusion-headline');
    const svg = container.querySelector('[data-exclusion-chart] svg');
    expect(svg).toHaveAttribute('role', 'img');
    expect(svg.getAttribute('aria-label')).toMatch(/Sky at the reported instant, .*UTC: north at the top, east at the left, zenith at the centre/);
    expect(svg.getAttribute('aria-label')).toMatch(/The reported sight line is at azimuth 200\.0°, elevation 60\.0°/);
    expect(svg.querySelector('[data-exclusion-sightline="cone"] [data-exclusion-outline="start"]')).toBeTruthy();
    expect(svg.querySelector('[data-exclusion-sightline="cone"] [data-exclusion-centre]')).toBeTruthy();
    expect(svg.querySelectorAll('[data-exclusion-object]').length).toBeGreaterThan(10);
    expect(container.querySelector('[data-exclusion-chart-key]')).toHaveTextContent('Four ticks mark the centre of the reported sight line, and the dashed outline is its tolerance');
    expect(container.querySelector('[data-exclusion-chart-key]')).toHaveTextContent('only candidates and the nearest Sun, Moon, planets, satellites and aircraft are named');
    expect(container.querySelector('[data-exclusion-below]')).toHaveTextContent('Below the horizon, not drawn');
  });

  it('lists what was not checked and why when no tracks and no satellites are available', async () => {
    const { container } = renderPanel({ satelliteData: null });
    fillObservation();
    run();
    await screen.findByTestId('conclusion-headline');
    const list = container.querySelector('[data-exclusion-not-checked]');
    expect(list).toHaveTextContent('The satellite element sets are not loaded (see Satellites above).');
    expect(list).toHaveTextContent('No aircraft tracks were supplied.');
    expect(screen.getByTestId('conclusion-text')).toHaveTextContent('3 items were not checked or only partly checked');
  });
});

describe('a run with a candidate in the sight line', () => {
  it('lists it as a geometric coincidence with its basis, rings it on the chart and never calls it an identification', async () => {
    const look = aircraftLookAt(OBSERVER, trackA(), EPOCH + 124000);
    const { container } = renderPanel();
    fillObservation({ time: new Date(EPOCH + 124000).toISOString(), azimuth: String(look.azimuth), elevation: String(look.elevation), tolerance: '1', uncertainty: '10' });
    await uploadTracks();
    declareTracks();
    run();
    expect(await screen.findByTestId('conclusion-headline')).toHaveTextContent(/^\d+ ORDINARY CANDIDATES? LISTED$/);
    const row = screen.getByTestId('candidates').querySelector('[data-candidate="A"]');
    expect(row).toBeTruthy();
    expect(within(row).getByTestId('candidate-basis')).toHaveTextContent(/OBSERVED|INTERPOLATED/);
    expect(row).toHaveTextContent('not evidence of intent');
    expect(row).toHaveTextContent('aircraft track');
    expect(container.querySelector('[data-exclusion-object="A"][data-candidate="true"]')).toBeTruthy();
    expect(screen.getByTestId('conclusion-text')).toHaveTextContent('geometric coincidence, not an identification');
    expect(container.textContent).not.toMatch(/anomal|UFO|UAP|extraterrestrial|unexplained/i);
  });
});

describe('the tracks file and its declaration', () => {
  it('refuses a file with no declared source, naming the field, and does not run', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks();
    fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: 'ELLIPSOID' } });
    fireEvent.change(screen.getByLabelText('Altitude unit'), { target: { value: 'm' } });
    run();
    expect(await screen.findByText(/Say where the tracks came from/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByLabelText('Where the tracks came from')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
  });

  it('asks for the geoid separation for a height above sea level and for an uncertainty for a barometric altitude', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks();
    declareTracks({ reference: 'MSL', unit: 'ft' });
    run();
    expect(await screen.findByText(/needs the geoid separation at the place/, { selector: 'p' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: 'BAROMETRIC' } });
    run();
    expect(await screen.findByText(/barometric \(pressure\) altitude is not a geometric height/, { selector: 'p' })).toBeInTheDocument();
  });

  it('shows the reason a file cannot be read, and a file that is too large', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks('time,lat,lon\n1,2,3');
    declareTracks();
    run();
    expect(await screen.findByText(/"altitude" is missing/, { selector: 'p' })).toBeInTheDocument();
    const big = new File(['x'], 'big.csv');
    Object.defineProperty(big, 'size', { value: 9 * 1048576 });
    fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files: [big] } });
    expect(await screen.findByText(/this check takes at most 8 MB/)).toBeInTheDocument();
    expect(document.querySelector('[data-exclusion-file]')).toBeNull();
  });
});

describe('terrain', () => {
  const sea = { datum: 'TEST', label: 'flat sea', heightAt: () => 0, caveats: ['test caveat'], tilesRead: ['a.tif'] };

  it('reads the terrain when asked and uses it', async () => {
    terrainFromCudem.mockResolvedValue(sea);
    const { container } = renderPanel();
    fillObservation();
    fireEvent.click(screen.getByLabelText(/Use the terrain horizon/));
    expect(screen.getByLabelText(/Eye height above the ground/)).toHaveValue('2');
    expect(screen.getByLabelText('Refraction coefficient')).toHaveValue('0.13');
    run();
    await screen.findByTestId('conclusion-headline');
    expect(terrainFromCudem).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-exclusion-not-checked]')).not.toHaveTextContent('terrain horizon and line of sight');
    // the horizon is drawn on the chart and described in words; over flat sea there is no band above the horizontal
    expect(container.querySelector('[data-exclusion-chart] [data-exclusion-horizon]')).toBeTruthy();
    expect(container.querySelector('[data-exclusion-chart-key]')).toHaveTextContent('Shaded band: ground that rises above the horizontal (bare earth; there is none here');
    expect(container.querySelector('[data-exclusion-horizon-nodata]')).toBeNull();
  });

  it('goes on without terrain when it cannot be read, and says so', async () => {
    terrainFromCudem.mockRejectedValue(new Error('NOAA did not answer'));
    const { container } = renderPanel();
    fillObservation();
    fireEvent.click(screen.getByLabelText(/Use the terrain horizon/));
    run();
    await screen.findByTestId('conclusion-headline');
    expect(container.querySelector('[data-exclusion-not-checked]')).toHaveTextContent('The terrain could not be used: NOAA did not answer');
  });

  it('refuses a blank terrain option by name', async () => {
    renderPanel();
    fillObservation();
    fireEvent.click(screen.getByLabelText(/Use the terrain horizon/));
    fill('Refraction coefficient', '');
    run();
    expect(await screen.findByText('Refraction coefficient is required.', { selector: 'p' })).toBeInTheDocument();
    expect(terrainFromCudem).not.toHaveBeenCalled();
  });
});

describe('the receipt and the page\'s memory', () => {
  it('downloads the receipt as JSON under its own name, and the digest can be checked from the file', async () => {
    renderPanel();
    fillObservation();
    run();
    await screen.findByTestId('conclusion-headline');
    let blob;
    const created = vi.fn((b) => { blob = b; return 'blob:test'; });
    const revoked = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { value: created, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revoked, configurable: true });
    const clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push({ href: this.href, download: this.download }); });
    fireEvent.click(screen.getByRole('button', { name: 'Download the receipt (JSON)' }));
    expect(created).toHaveBeenCalledTimes(1);
    expect(blob.type).toBe('application/json');
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toMatch(/^sky-exclusion-\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/);
    const text = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(blob); });
    const receipt = JSON.parse(text);
    expect(receipt).toMatchObject({ contract: 'sky-exclusion-v1', certification: { status: 'NOT_CERTIFIED' } });
    expect(receipt.contentDigest).toBe(screen.getByTestId('digest').textContent);
    expect(clicked[0].download).toContain(receipt.contentDigest.slice(0, 12));
  });

  it('stores nothing and sends nothing: no storage write, no request, and the tracks file stays in memory', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this test'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderPanel();
    fillObservation();
    await uploadTracks();
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).toString()).toBe('');
  });

  it('clears everything on request: the form, the file and the result', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks();
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
    expect(screen.getByLabelText('Reported at (UTC)')).toHaveValue('');
    expect(document.querySelector('[data-exclusion-file]')).toBeNull();
  });
});

// A run can finish after the person has cleared the form or started another run (the terrain read is a network call).
// What it brings back belongs to the form it was made from, so it is dropped when that form is gone.
describe('a run that was cleared or superseded while it was still running', () => {
  const sea = { datum: 'TEST', label: 'flat sea', heightAt: () => 0, caveats: ['test caveat'], tilesRead: ['a.tif'] };
  const deferred = () => {
    let resolve; let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };
  // after the terrain read the run still builds the receipt and its digest; a macrotask later all of it has happened
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  const idle = () => {
    expect(screen.getByRole('button', { name: 'Check against ordinary explanations' })).toBeEnabled();
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('Reported at (UTC)')).toHaveValue('');
  };
  async function startWithTerrain(held) {
    terrainFromCudem.mockReturnValueOnce(held.promise);
    fillObservation();
    fireEvent.click(screen.getByLabelText(/Use the terrain horizon/));
    run();
    expect(await screen.findByRole('button', { name: 'Checking…' })).toBeDisabled();
  }

  it('does not bring back the result of a run that was cleared while it was running', async () => {
    const first = deferred();
    renderPanel();
    await startWithTerrain(first);
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    idle();
    await act(async () => { first.resolve(sea); });
    await settle();
    idle();
  });

  it('does not bring back a result when the terrain read of a cleared run fails', async () => {
    const first = deferred();
    renderPanel();
    await startWithTerrain(first);
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    await act(async () => { first.reject(new Error('NOAA did not answer')); });
    await settle();
    idle();
  });

  it('keeps the newer run\'s result when an older run finishes after it', async () => {
    const older = deferred();
    renderPanel();
    await startWithTerrain(older);
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    // a second run, on a different sight line, without the terrain option, which finishes at once
    fillObservation({ azimuth: '120', elevation: '30' });
    run();
    await screen.findByTestId('conclusion-headline');
    const digest = screen.getByTestId('digest').textContent;
    await act(async () => { older.resolve(sea); });
    await settle();
    expect(screen.getByTestId('digest')).toHaveTextContent(digest);
    expect(screen.getByLabelText('Sight line azimuth (°)')).toHaveValue('120');
    expect(screen.getByRole('button', { name: 'Check against ordinary explanations' })).toBeEnabled();
  });

  it('does not bring back a refusal or a failure that arrives after the form was cleared', async () => {
    for (const ending of [
      (held) => held.resolve({ ok: false, field: 'azimuth', message: 'The azimuth is not a number.' }),
      (held) => held.reject(new Error('boom')),
    ]) {
      const held = deferred();
      runExclusionSpy.mockImplementationOnce(() => held.promise);
      const { unmount } = renderPanel();
      fillObservation();
      run();
      await screen.findByRole('button', { name: 'Checking…' });
      fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
      await act(async () => { ending(held); });
      await settle();
      idle();
      expect(document.activeElement?.id).not.toBe('ex-azimuth');
      unmount();
    }
  });

  it('shows the refusal or the failure of a run that was not cleared (control)', async () => {
    runExclusionSpy.mockResolvedValueOnce({ ok: false, field: 'azimuth', message: 'The azimuth is not a number.' });
    const { unmount } = renderPanel();
    fillObservation();
    run();
    // a refusal that names a field shows twice: in the summary and beside the field
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.some((a) => a.textContent.includes('The azimuth is not a number.'))).toBe(true);
    unmount();
    runExclusionSpy.mockRejectedValueOnce(new Error('boom'));
    renderPanel();
    fillObservation();
    run();
    expect(await screen.findByRole('alert')).toHaveTextContent('The check could not be completed: boom');
  });

  it('lets the newest run win when a second one is started while the first is still running, without clearing', async () => {
    const older = deferred();
    const { container } = renderPanel();
    await startWithTerrain(older);
    // the button is disabled, so this is a submit by another route (the form's own submit, as a script or an assistive tool can do)
    fireEvent.click(screen.getByLabelText(/Use the terrain horizon/));
    fill('Sight line azimuth (°)', '120');
    fireEvent.submit(container.querySelector('form'));
    await screen.findByTestId('conclusion-headline');
    const digest = screen.getByTestId('digest').textContent;
    await act(async () => { older.resolve(sea); });
    await settle();
    expect(screen.getByTestId('digest')).toHaveTextContent(digest);
  });

  it('still shows the result of a run that was not cleared (control)', async () => {
    const only = deferred();
    renderPanel();
    await startWithTerrain(only);
    await act(async () => { only.resolve(sea); });
    expect(await screen.findByTestId('conclusion-headline')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check against ordinary explanations' })).toBeEnabled();
  });
});

// Reading a picked file is asynchronous and can finish after the person cleared the form or picked another file.
// What it brings back belongs to the pick it was made for, so it is dropped when that pick is no longer the latest.
describe('a file read that finishes after Clear or after another pick', () => {
  const deferred = () => {
    let resolve; let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };
  // a File whose text() is held, so the test decides when (and how) the read ends; `size` is what the panel checks before reading
  const heldFile = (name, held, size = 100) => {
    const file = new File(['x'], name, { type: 'text/csv' });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(file, 'text', { value: () => held.promise });
    return file;
  };
  const pick = (...files) => fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files } });
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  const loadedLine = () => document.querySelector('[data-exclusion-file]');
  const alerts = () => document.querySelectorAll('[role="alert"]');

  it('does not bring back a file whose read finished after Clear', async () => {
    const held = deferred();
    renderPanel();
    pick(heldFile('late.csv', held));
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    await act(async () => { held.resolve(csvText); });
    await settle();
    expect(loadedLine()).toBeNull();
    expect(alerts()).toHaveLength(0);
  });

  it('does not bring back the failure of a read that was cleared', async () => {
    const held = deferred();
    renderPanel();
    pick(heldFile('late.csv', held));
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    await act(async () => { held.reject(new Error('disk gone')); });
    await settle();
    expect(loadedLine()).toBeNull();
    expect(alerts()).toHaveLength(0);
  });

  it('keeps the file picked last when an earlier, slower read finishes after it', async () => {
    const slow = deferred();
    renderPanel();
    pick(heldFile('slow.csv', slow));
    await uploadTracks(csvText, 'fast.csv');
    await act(async () => { slow.resolve(csvText); });
    await settle();
    expect(loadedLine()).toHaveTextContent('fast.csv');
    expect(loadedLine()).not.toHaveTextContent('slow.csv');
  });

  it('keeps the refusal of a file that is too large when an earlier read finishes after it', async () => {
    const held = deferred();
    renderPanel();
    pick(heldFile('slow.csv', held));
    pick(heldFile('huge.csv', deferred(), 9 * 1024 * 1024));
    expect(document.body).toHaveTextContent('this check takes at most 8 MB');
    await act(async () => { held.resolve(csvText); });
    await settle();
    expect(loadedLine()).toBeNull();
    expect(document.body).toHaveTextContent('this check takes at most 8 MB');
  });

  it('shows no file when the pick was emptied while an earlier read was running', async () => {
    const held = deferred();
    renderPanel();
    pick(heldFile('slow.csv', held));
    pick();
    await act(async () => { held.resolve(csvText); });
    await settle();
    expect(loadedLine()).toBeNull();
  });

  it('empties the file input itself on Clear, so the control does not go on showing a file the form has dropped', async () => {
    renderPanel();
    await uploadTracks();
    const input = screen.getByLabelText('Tracks file');
    const writes = [];
    Object.defineProperty(input, 'value', { configurable: true, get: () => '', set: (v) => { writes.push(v); } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    expect(loadedLine()).toBeNull();
    expect(writes).toEqual(['']);
  });

  it('still shows a file whose read finished, and still says when a read failed (control)', async () => {
    const ok = deferred();
    renderPanel();
    pick(heldFile('ok.csv', ok));
    await act(async () => { ok.resolve(csvText); });
    await waitFor(() => expect(loadedLine()).toHaveTextContent('ok.csv'));
    const bad = deferred();
    pick(heldFile('bad.csv', bad));
    await act(async () => { bad.reject(new Error('disk gone')); });
    await waitFor(() => expect(document.body).toHaveTextContent('The file could not be read: disk gone'));
    expect(loadedLine()).toBeNull();
  });
});

// The provider playback layout (header Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction) made from the reference scenario's track A,
// so the points are the reference's and only the layout is the provider's. SYNTHETIC: no real capture.
describe('a provider playback file', () => {
  const providerCsv = (rows) => ['Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction',
    ...rows.map((r) => `${Math.floor(Date.parse(r.time) / 1000)},${r.time},N0SYN,"${r.lat}, ${r.lon}",${r.altitude_m},100,90`)].join('\n');
  const rowsA = aircraftReference.tracks.A.rows;
  const section = () => document.querySelector('[data-tracks-file]');

  it('is read as it is, and the result says how it was read and lists the rows that were not', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks(providerCsv(rowsA.map((r, i) => (i === 1 ? { ...r, altitude_m: '' } : r))), 'SYNTHETIC_provider_export.csv');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('How the tracks file was read');
    expect(section()).toHaveTextContent('provider playback layout');
    expect(section()).toHaveTextContent('1 was not read');
    expect(section()).toHaveTextContent('Row 3: the altitude is missing');
    expect(section()).toHaveTextContent('Row numbers are the file\'s: the first line is row 1, and a blank line is a row.');
    expect(screen.getByTestId('track-quality')).toHaveTextContent('label: N0SYN');
  });

  it('says how it was read even when every row was read', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks(providerCsv(rowsA), 'SYNTHETIC_provider_export.csv');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('provider playback layout');
    expect(section()).toHaveTextContent(`${rowsA.length} rows in the file; every row was read.`);
  });

  it('has no detectable accessibility violations with the section, with rows listed and without', async () => {
    const { container } = renderPanel();
    fillObservation();
    await uploadTracks(providerCsv(rowsA.map((r, i) => (i === 1 ? { ...r, altitude_m: '' } : r))), 'SYNTHETIC_provider_export.csv');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('1 was not read');
    expect(await axe(container)).toHaveNoViolations();
    await uploadTracks(providerCsv(rowsA), 'SYNTHETIC_provider_export_2.csv');
    run();
    await waitFor(() => expect(section()).toHaveTextContent('every row was read'));
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says the row number of a row after a blank line as the file has it (row 4, not row 3)', async () => {
    renderPanel();
    fillObservation();
    const lines = ['time,lat,lon,altitude', `${new Date(EPOCH + 300000).toISOString()},18.4,-66.1,1000`, '', `${new Date(EPOCH + 310000).toISOString()},18.4,-66.1,`];
    await uploadTracks(lines.join('\n'), 'SYNTHETIC.csv');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('Row 4: the altitude is missing');
    expect(section()).not.toHaveTextContent('Row 3:');
  });

  it('counts positions, not features, for a GeoJSON file: a LineString of three coordinates is three positions, and its two without an altitude are listed as 1.2 and 1.3', async () => {
    renderPanel();
    fillObservation();
    const time = (seconds) => new Date(EPOCH + 300000 + seconds * 1000).toISOString();
    const geo = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { times: [time(0), time(10), time(20)] }, geometry: { type: 'LineString', coordinates: [[-66.1, 18.4, 1000], [-66.1, 18.41], [-66.1, 18.42]] } }] };
    await uploadTracks(JSON.stringify(geo), 'SYNTHETIC_line.geojson');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('3 positions in the file; 2 entries were not read');
    expect(section()).not.toHaveTextContent('features in the file');
    expect(section()).toHaveTextContent('Feature 1.2:');
    expect(section()).toHaveTextContent('Feature 1.3:');
    expect(section()).toHaveTextContent('1.3 is the third coordinate of the first feature');
    expect(section()).toHaveTextContent('whole feature set aside counts once');
  });

  it('counts a whole LineString that was set aside as one entry, whatever its coordinates, and says so', async () => {
    renderPanel();
    fillObservation();
    const geo = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-66.1, 18.4, 1000], [-66.1, 18.41, 1000], [-66.1, 18.42, 1000]] } }] };
    await uploadTracks(JSON.stringify(geo), 'SYNTHETIC_noline.geojson');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('3 positions in the file; 1 entry was not read');
    expect(section()).toHaveTextContent('Feature 1: a LineString needs properties.times');
    expect(section()).toHaveTextContent('whole feature set aside counts once');
  });

  it('says positions, not rows, and lists a feature that was not read, for a GeoJSON file', async () => {
    renderPanel();
    fillObservation();
    const point = (seconds, lat) => ({ type: 'Feature', properties: { time: new Date(EPOCH + 300000 + seconds * 1000).toISOString() }, geometry: { type: 'Point', coordinates: [-66.1, lat, 1000] } });
    const geo = { type: 'FeatureCollection', features: [point(0, 18.4), point(10, 18.41), { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [] } }] };
    await uploadTracks(JSON.stringify(geo), 'SYNTHETIC.geojson');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('3 positions in the file; 1 entry was not read.');
    expect(section()).toHaveTextContent('Feature 3:');
    expect(section()).not.toHaveTextContent('header row');
    expect(section()).not.toHaveTextContent('Row 3');
  });

  it('says how many were not read, and that only the first 50 are listed, when there are many', async () => {
    renderPanel();
    fillObservation();
    const lines = ['time,lat,lon,altitude', ...Array.from({ length: 60 }, (_, i) => `${new Date(EPOCH + 300000 + i * 1000).toISOString()},18.4,-66.1,`)];
    await uploadTracks(lines.join('\n'), 'SYNTHETIC.csv');
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toHaveTextContent('60 were not read (the first 50 are listed).');
    expect(section().querySelectorAll('li')).toHaveLength(50);
    expect(section()).toHaveTextContent('Row numbers are the file\'s: the first line is row 1, and a blank line is a row.');
  });

  it('adds nothing for a plain file in which every row was read', async () => {
    renderPanel();
    fillObservation();
    await uploadTracks();
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(section()).toBeNull();
  });

  it('names the layout in the hint and still says the altitude is the person\'s to declare', () => {
    renderPanel();
    const note = document.querySelector('[data-exclusion-tracks-note]');
    expect(note).toHaveTextContent('Timestamp, UTC, Callsign, Position, Altitude, Speed, Direction');
    expect(note).toHaveTextContent('does not say whether its altitude');
    expect(note).toHaveTextContent('a height is not guessed');
  });
});

describe('accessibility', () => {
  it('has no detectable violations in the empty form or in a result', async () => {
    const { container } = renderPanel();
    expect(await axe(container)).toHaveNoViolations();
    fillObservation();
    await uploadTracks();
    declareTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(await axe(container)).toHaveNoViolations();
  });
});
