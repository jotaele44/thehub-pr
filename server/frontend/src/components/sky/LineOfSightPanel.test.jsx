import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { functionTerrain } from '@/sky/exclusion/terrain';
import LineOfSightPanel from './LineOfSightPanel';

// The terrain reader is the one network dependency of the panel; it is replaced here and exercised live in liveProviders.test.js.
const terrainForLine = vi.fn();
vi.mock('@/sky/exclusion/terrain', async (importOriginal) => ({ ...(await importOriginal()), terrainForLine: (...args) => terrainForLine(...args) }));
// The run itself is the real one unless a test holds it: the stale-run tests below stand in for it to decide when and how it ends.
const runLineOfSightSpy = vi.fn();
vi.mock('@/sky/exclusion/runLineOfSight', async (importOriginal) => ({ ...(await importOriginal()), runLineOfSight: (...args) => runLineOfSightSpy(...args) }));

const A = { lat: 18.4663, lon: -66.1057 };
const M_PER_DEG_LON = 111320 * Math.cos((A.lat * Math.PI) / 180);
const eastOfA = (metres) => A.lon + metres / M_PER_DEG_LON;
const terrainOf = (heightAt) => ({
  ...functionTerrain({ heightAt, datum: 'PRVD02', label: 'synthetic terrain' }),
  source: 'synthetic', tilesRead: Object.freeze(['t1']), caveats: Object.freeze(['Bare earth: buildings, trees and other structures are not in this model.']),
});
const SEA = () => terrainOf(() => 0);

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
function fillLine({ km = 30, h1 = '10', h2 = '10', basis = 'AGL' } = {}) {
  fill('First place: latitude (° north)', String(A.lat));
  fill('First place: longitude (° east)', String(A.lon));
  fill('First place: height (m)', h1);
  fireEvent.change(screen.getByLabelText('First place: height measured from'), { target: { value: basis } });
  fill('Second place: latitude (° north)', String(A.lat));
  fill('Second place: longitude (° east)', String(eastOfA(km * 1000)));
  fill('Second place: height (m)', h2);
  fireEvent.change(screen.getByLabelText('Second place: height measured from'), { target: { value: basis } });
}
const check = () => fireEvent.click(screen.getByRole('button', { name: 'Check the line' }));
const renderPanel = (props = {}) => render(<LineOfSightPanel observer={{ lat: 18.4, lon: -66.0, elevation: 30, tzHours: -4 }} {...props} />);

beforeEach(async () => {
  terrainForLine.mockReset();
  terrainForLine.mockResolvedValue(SEA());
  const actual = await vi.importActual('@/sky/exclusion/runLineOfSight');
  runLineOfSightSpy.mockReset();
  runLineOfSightSpy.mockImplementation((...args) => actual.runLineOfSight(...args));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('the form', () => {
  it('says what it is and is not, and that nothing is stored or sent, before anything is entered', () => {
    const { container } = renderPanel();
    const note = container.querySelector('[data-los-note]');
    expect(note).toHaveTextContent('straight line between two places');
    expect(note).toHaveTextContent('Bare earth');
    expect(note).toHaveTextContent('Puerto Rico only');
    expect(note).toHaveTextContent('CLEAR here is not the same as visible');
    expect(note).toHaveTextContent('Nothing you type here is stored, sent anywhere or made a case');
    expect(screen.queryByTestId('los-state')).toBeNull();
  });

  it('starts the first place from the workspace\'s observer on request, copying the place and not a height', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Start the first place from the observer above' }));
    expect(screen.getByLabelText('First place: latitude (° north)')).toHaveValue('18.4');
    expect(screen.getByLabelText('First place: longitude (° east)')).toHaveValue('-66');
    expect(screen.getByLabelText('First place: height (m)')).toHaveValue('');
    expect(screen.getByLabelText('First place: height measured from')).toHaveValue('');
  });

  it('refuses a form with something missing: it names the field, puts focus there, and gives no verdict', async () => {
    renderPanel();
    fillLine();
    fill('First place: height (m)', '');
    check();
    const alert = await screen.findByText('The first place\'s height is required.');
    expect(alert).toHaveAttribute('role', 'alert');
    const input = screen.getByLabelText('First place: height (m)');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(screen.queryByTestId('los-state')).toBeNull();
    expect(terrainForLine).not.toHaveBeenCalled();
  });

  it('requires the height\'s reference to be chosen, and does not assume one', async () => {
    renderPanel();
    fillLine();
    fireEvent.change(screen.getByLabelText('Second place: height measured from'), { target: { value: '' } });
    check();
    expect(await screen.findByText(/Say whether the second place's height is above the ground/)).toBeInTheDocument();
    expect(terrainForLine).not.toHaveBeenCalled();
  });
});

describe('the answer', () => {
  it('says CLEAR in the words of a bare-earth check, with the clearance and where it is smallest', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByTestId('los-state')).toHaveTextContent('CLEAR');
    const headline = screen.getByTestId('los-headline');
    expect(headline).toHaveTextContent('No sample of the ground rose into the line');
    expect(headline).toHaveTextContent('smallest clearance');
    expect(headline).toHaveTextContent('not the same as visible');
    expect(document.querySelector('[data-los-blocked]')).toBeNull();
  });

  it('says OBSTRUCTED where the curve of the sea rises into the line, and where', async () => {
    renderPanel();
    fillLine({ km: 30 });
    check();
    expect(await screen.findByTestId('los-state')).toHaveTextContent('OBSTRUCTED');
    expect(screen.getByTestId('los-headline')).toHaveTextContent(/The ground rises into the line .* km from the first place/);
    expect(document.querySelector('[data-los-blocked]')).not.toBeNull();
    const facts = screen.getByTestId('los-facts');
    expect(within(facts).getByText('Distance')).toBeInTheDocument();
    expect(facts).toHaveTextContent(/30\.\d* km/);
  });

  it('says UNKNOWN, and that it is not clear, where the terrain has no data under the line', async () => {
    terrainForLine.mockResolvedValue(terrainOf((lon) => (lon > eastOfA(4000) && lon < eastOfA(7000) ? null : 0)));
    renderPanel();
    fillLine({ km: 10, h1: '200', h2: '200' });
    check();
    expect(await screen.findByTestId('los-state')).toHaveTextContent('UNKNOWN');
    expect(screen.getByTestId('los-headline')).toHaveTextContent('not clear');
    expect(document.querySelector('[data-los-nodata]')).not.toBeNull();
    expect(screen.getByTestId('los-facts')).toHaveTextContent(/without terrain data/i);
    // the table says "no data" and "unknown" where there is none, and never a height of 0 in its place
    const table = document.querySelector('[data-los-table] tbody');
    const missing = [...table.querySelectorAll('tr')].filter((tr) => tr.textContent.includes('no data'));
    expect(missing.length).toBeGreaterThan(0);
    for (const tr of missing) {
      const cells = [...tr.querySelectorAll('td')].map((td) => td.textContent);
      expect(cells[1]).toBe('no data');
      expect(cells[2]).toBe('no data');
      expect(cells[4]).toBe('unknown');
    }
  });

  it('takes the old verdict away when the next run is refused, so a stale answer never stands beside an error', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByTestId('los-state')).toHaveTextContent('CLEAR');
    fill('Second place: height (m)', '');
    check();
    expect(await screen.findByText('The second place\'s height is required.')).toBeInTheDocument();
    expect(screen.queryByTestId('los-state')).toBeNull();
    expect(document.querySelector('[data-los-chart]')).toBeNull();
  });

  it('draws the engine\'s profile as a chart with a name, and gives the same numbers as a table', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByTestId('los-state');
    const chart = screen.getByRole('img', { name: /Profile of the line between the two places/ });
    expect(chart).toHaveAccessibleName(/12\.\d* km/);
    expect(chart).toHaveAccessibleName(/CLEAR/);
    const details = document.querySelector('[data-los-table]');
    expect(details).not.toBeNull();
    const rows = details.querySelectorAll('tbody tr');
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.length).toBeLessThanOrEqual(61);
    expect(details.querySelector('caption')).toHaveTextContent('metres above the datum');
  });

  it('shows the heights it used: the ground it read, and the height above the datum each place got', async () => {
    terrainForLine.mockResolvedValue(terrainOf((lon) => (lon < eastOfA(500) ? 30 : 0)));
    renderPanel();
    fillLine({ km: 5, h1: '10', h2: '2' });
    check();
    await screen.findByTestId('los-state');
    const used = screen.getByTestId('los-places');
    expect(used).toHaveTextContent('ground 30');
    expect(used).toHaveTextContent('40 m above the datum');
    expect(used).toHaveTextContent('2 m above the datum');
    expect(screen.getByTestId('los-terrain')).toHaveTextContent('synthetic terrain');
    expect(screen.getByTestId('los-terrain')).toHaveTextContent('PRVD02');
  });

  it('lists the limits of the check and the terrain\'s own, always', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByTestId('los-state');
    const limits = screen.getByTestId('los-limits');
    expect(limits).toHaveTextContent('buildings, trees and structures are not in a DEM');
    expect(limits).toHaveTextContent('narrower than the step can be missed');
    expect(limits).toHaveTextContent('UNKNOWN means');
  });
});

describe('when the terrain cannot be used', () => {
  it('says so and gives no verdict, never "clear"', async () => {
    terrainForLine.mockRejectedValue(new RangeError('A place is outside the CUDEM coverage (Puerto Rico and its waters), so there is no terrain to read.'));
    renderPanel();
    fillLine({ km: 12 });
    check();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The terrain could not be read');
    expect(alert).toHaveTextContent('outside the CUDEM coverage');
    expect(screen.queryByTestId('los-state')).toBeNull();
  });

  it('will not turn a height above the ground into a height above the datum where the ground has no data, and says what to do', async () => {
    terrainForLine.mockResolvedValue(terrainOf((lon) => (lon > eastOfA(11000) ? null : 0)));
    renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByText(/There is no terrain data at the second place/)).toBeInTheDocument();
    expect(screen.getByLabelText('Second place: height (m)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('los-state')).toBeNull();
  });
});

describe('the record and the page\'s memory', () => {
  it('downloads the record as JSON under its own name, and the digest can be checked from the file', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByTestId('los-state');
    let blob;
    const created = vi.fn((b) => { blob = b; return 'blob:test'; });
    Object.defineProperty(URL, 'createObjectURL', { value: created, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    const clicked = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() { clicked.push({ download: this.download }); });
    fireEvent.click(screen.getByRole('button', { name: 'Download the record (JSON)' }));
    expect(created).toHaveBeenCalledTimes(1);
    expect(blob.type).toBe('application/json');
    expect(clicked[0].download).toMatch(/^sky-line-of-sight-\d{8}T\d{6}Z-[0-9a-f]{12}\.json$/);
    const text = await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(blob); });
    const record = JSON.parse(text);
    expect(record).toMatchObject({ contract: 'sky-line-of-sight-record-v1', certification: { status: 'NOT_CERTIFIED' } });
    expect(record.contentDigest).toBe(screen.getByTestId('los-digest').textContent);
  });

  it('stores nothing and sends nothing: no storage write, no request, nothing in the address', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this test'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByTestId('los-state');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).toString()).toBe('');
  });

  it('clears everything on request: the form and the result', async () => {
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByTestId('los-state');
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    expect(screen.queryByTestId('los-state')).toBeNull();
    expect(screen.getByLabelText('First place: latitude (° north)')).toHaveValue('');
    expect(screen.getByLabelText('Refraction coefficient')).toHaveValue('0.13');
  });
});

// A run is a network read that can finish after the person has cleared the form or started another run.
// What it brings back belongs to the form it was made from, so it is dropped when that form is gone.
describe('a run that was cleared or superseded while it was still running', () => {
  const deferred = () => {
    let resolve; let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };
  // runLineOfSight finishes with a few microtasks and a digest after the terrain read; a macrotask later all of it has happened
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  const finish = async (held, value) => { await act(async () => { held.resolve(value); }); await settle(); };
  const idle = () => {
    expect(screen.getByRole('button', { name: 'Check the line' })).toBeEnabled();
    expect(screen.queryByTestId('los-state')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('First place: latitude (° north)')).toHaveValue('');
  };

  it('does not bring back the answer of a run that was cleared while it was running', async () => {
    const first = deferred();
    terrainForLine.mockReturnValueOnce(first.promise);
    renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByRole('button', { name: 'Checking…' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    idle();
    await finish(first, SEA());
    idle();
  });

  it('does not bring back the error of a run that was cleared while it was running', async () => {
    const first = deferred();
    terrainForLine.mockReturnValueOnce(first.promise);
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByRole('button', { name: 'Checking…' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    await act(async () => { first.reject(new Error('NOAA did not answer')); });
    await settle();
    idle();
  });

  it('keeps the newer run\'s answer when an older run finishes after it', async () => {
    const older = deferred();
    terrainForLine.mockReturnValueOnce(older.promise);
    renderPanel();
    fillLine({ km: 12, h1: '10', h2: '10' });
    check();
    await screen.findByRole('button', { name: 'Checking…' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    // a second run, with a different line, which finishes at once
    terrainForLine.mockResolvedValueOnce(SEA());
    fillLine({ km: 20, h1: '15', h2: '15' });
    check();
    const state = await screen.findByTestId('los-state');
    const digest = screen.getByTestId('los-digest').textContent;
    expect(state).toBeTruthy();
    // the older run finishes last, with terrain that would give another answer (a ridge across the line)
    await finish(older, terrainOf((lon) => (lon > eastOfA(4000) && lon < eastOfA(7000) ? 400 : 0)));
    expect(screen.getByTestId('los-digest')).toHaveTextContent(digest);
    expect(screen.getByLabelText('Second place: height (m)')).toHaveValue('15');
    expect(screen.getByRole('button', { name: 'Check the line' })).toBeEnabled();
  });

  it('does not bring back a refusal or a failure that arrives after the form was cleared', async () => {
    for (const ending of [
      (held) => held.resolve({ ok: false, field: 'fromLat', message: 'The first place is outside the terrain.' }),
      (held) => held.reject(new Error('boom')),
    ]) {
      const held = deferred();
      runLineOfSightSpy.mockImplementationOnce(() => held.promise);
      const { unmount } = renderPanel();
      fillLine({ km: 12 });
      check();
      await screen.findByRole('button', { name: 'Checking…' });
      fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
      await act(async () => { ending(held); });
      await settle();
      idle();
      expect(document.activeElement?.id).not.toBe('los-fromLat');
      unmount();
    }
  });

  it('shows the refusal or the failure of a run that was not cleared (control)', async () => {
    runLineOfSightSpy.mockResolvedValueOnce({ ok: false, field: 'fromLat', message: 'The first place is outside the terrain.' });
    const { unmount } = renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByRole('alert')).toHaveTextContent('The first place is outside the terrain.');
    unmount();
    runLineOfSightSpy.mockRejectedValueOnce(new Error('boom'));
    renderPanel();
    fillLine({ km: 12 });
    check();
    expect(await screen.findByRole('alert')).toHaveTextContent('The check could not be completed: boom');
  });

  it('lets the newest run win when a second one is started while the first is still running, without clearing', async () => {
    const older = deferred();
    terrainForLine.mockReturnValueOnce(older.promise);
    const { container } = renderPanel();
    fillLine({ km: 12, h1: '10', h2: '10' });
    check();
    await screen.findByRole('button', { name: 'Checking…' });
    // the button is disabled, so this is a submit by another route (the form's own submit, as a script or an assistive tool can do)
    fill('Second place: height (m)', '15');
    terrainForLine.mockResolvedValueOnce(SEA());
    fireEvent.submit(container.querySelector('form'));
    await screen.findByTestId('los-state');
    const digest = screen.getByTestId('los-digest').textContent;
    await finish(older, terrainOf((lon) => (lon > eastOfA(4000) && lon < eastOfA(7000) ? 400 : 0)));
    expect(screen.getByTestId('los-digest')).toHaveTextContent(digest);
  });

  it('still shows the answer of a run that was not cleared (control)', async () => {
    const only = deferred();
    terrainForLine.mockReturnValueOnce(only.promise);
    renderPanel();
    fillLine({ km: 12 });
    check();
    await screen.findByRole('button', { name: 'Checking…' });
    await finish(only, SEA());
    expect(await screen.findByTestId('los-state')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check the line' })).toBeEnabled();
  });
});

describe('accessibility', () => {
  it('has no detectable violations in the empty form, with an error, or in a result of each kind', async () => {
    const { container } = renderPanel();
    expect(await axe(container)).toHaveNoViolations();
    check();
    await screen.findByRole('alert');
    expect(await axe(container)).toHaveNoViolations();
    fillLine({ km: 30 });
    check();
    await screen.findByTestId('los-state');
    expect(await axe(container)).toHaveNoViolations();
    terrainForLine.mockResolvedValue(terrainOf((lon) => (lon > eastOfA(4000) && lon < eastOfA(7000) ? null : 0)));
    fillLine({ km: 10, h1: '200', h2: '200' });
    check();
    await waitFor(() => expect(screen.getByTestId('los-state')).toHaveTextContent('UNKNOWN'));
    expect(await axe(container)).toHaveNoViolations();
  });
});
