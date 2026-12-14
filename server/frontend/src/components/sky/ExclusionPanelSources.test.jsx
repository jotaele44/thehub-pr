import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import elementsText from '@/sky/fixtures/satellite-elements.json?raw';
import aircraftReference from '@/sky/exclusion/fixtures/aircraftReference.json';
import { MAX_DRAFT_SOURCES } from '@/sky/exclusion/alignmentForm';
import { loadSatelliteElements } from '@/sky/satelliteElements';
import { gpUrl } from '@/sky/satellites';
import ExclusionPanel from './ExclusionPanel';

// P6-D, FDX-038: the "Other sources" section of the Rule-out panel and the timeline it adds to the result. The times are
// typed in; the page reads no video, image or sensor file, stores nothing and sends nothing.
const frozen = JSON.parse(elementsText).items;
const respond = (payload) => ({ ok: true, status: 200, json: async () => payload });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const loaded = () => loadSatelliteElements({ fetchImpl: async (url) => respond(answers[url]), now: new Date('2026-11-04T08:00:00Z') });
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const OBSERVER = aircraftReference.observer;
const csvText = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const workspace = { observer: { lat: OBSERVER.lat, lon: OBSERVER.lon, elevation: 30, tzHours: -4 }, instant: new Date(EPOCH + 300000) };
const at = (seconds) => new Date(EPOCH + 300000 + seconds * 1000).toISOString();

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
function fillObservation() {
  fill('Reported at (UTC)', at(0));
  fill(/Uncertainty in that time/, '5');
  fill(/Observer latitude/, String(OBSERVER.lat));
  fill(/Observer longitude/, String(OBSERVER.lon));
  fill(/Height above the WGS84 ellipsoid/, String(OBSERVER.height));
  fill('Sight line azimuth (°)', '200');
  fill('Sight line elevation (°)', '60');
  fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: 'TRUE' } });
  fill(/Tolerance/, '0.5');
}
const addSource = () => fireEvent.click(screen.getByRole('button', { name: /^Add (a|another) source$/ }));
const source = (index) => within(document.querySelector(`[data-exclusion-source="${index}"]`));
function fillSource(index, { name = 'Roof camera', type = 'camera_frame', offset = '', basis = '', times = `${at(-20)}\n${at(2)}\n${at(40)}`, gaps = '' } = {}) {
  const s = source(index);
  fireEvent.change(s.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(s.getByLabelText('What it is'), { target: { value: type } });
  fireEvent.change(s.getByLabelText(/Clock offset/), { target: { value: offset } });
  fireEvent.change(s.getByLabelText(/How the offset is known/), { target: { value: basis } });
  fireEvent.change(s.getByLabelText(/Times \(UTC, one per line\)/), { target: { value: times } });
  fireEvent.change(s.getByLabelText(/Declared gaps/), { target: { value: gaps } });
}
async function uploadTracks() {
  fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files: [new File([csvText], 'tracks.csv', { type: 'text/csv' })] } });
  await waitFor(() => expect(document.querySelector('[data-exclusion-file]')).toHaveTextContent('tracks.csv'));
  fill('Where the tracks came from', 'reference tracks');
  fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: 'ELLIPSOID' } });
  fireEvent.change(screen.getByLabelText('Altitude unit'), { target: { value: 'm' } });
}
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Check against ordinary explanations' }));
const renderPanel = () => render(<ExclusionPanel {...workspace} satelliteData={satelliteData} />);

let satelliteData;
beforeEach(async () => { satelliteData = await loaded(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('the Other sources section', () => {
  it('is optional and says what it takes: times typed in, no file read, and that a source with nothing in the window is missing data', () => {
    const { container } = renderPanel();
    const section = container.querySelector('[data-exclusion-sources]');
    expect(section).toHaveTextContent('Other sources (optional)');
    expect(section).toHaveTextContent('You type or paste the times: no video, image or sensor file is read');
    expect(section).toHaveTextContent('missing data, not a quiet period');
    expect(section).toHaveTextContent('A tracks file loaded above would join this timeline');
    expect(screen.getByRole('button', { name: 'Add a source' })).toBeEnabled();
    expect(container.querySelector('[data-exclusion-source]')).toBeNull();
  });

  it('adds a source with every field it needs, numbers it, and removes it by an accessible name', () => {
    renderPanel();
    addSource();
    addSource();
    expect(screen.getByRole('button', { name: 'Add another source' })).toBeEnabled();
    expect(document.querySelectorAll('[data-exclusion-source]')).toHaveLength(2);
    for (const label of ['Name', 'What it is', /Clock offset/, /How the offset is known/, /Times \(UTC, one per line\)/, /Declared gaps/]) expect(source(0).getByLabelText(label)).toBeInTheDocument();
    fireEvent.change(source(1).getByLabelText('Name'), { target: { value: 'Neighbour' } });
    expect(screen.getByRole('group', { name: 'Source 2: Neighbour' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove source 1' }));
    expect(document.querySelectorAll('[data-exclusion-source]')).toHaveLength(1);
    // the one left is the one named Neighbour, now the first
    expect(source(0).getByLabelText('Name')).toHaveValue('Neighbour');
    expect(screen.getByRole('button', { name: 'Remove source 1: Neighbour' })).toBeInTheDocument();
  });

  it('stops at the number of sources the alignment takes, and says so', () => {
    renderPanel();
    for (let i = 0; i < MAX_DRAFT_SOURCES; i += 1) addSource();
    expect(document.querySelectorAll('[data-exclusion-source]')).toHaveLength(MAX_DRAFT_SOURCES);
    expect(screen.getByRole('button', { name: 'Add another source' })).toBeDisabled();
    expect(document.querySelector('[data-exclusion-sources]')).toHaveTextContent(`At most ${MAX_DRAFT_SOURCES} other sources are aligned together`);
  });

  it('says the tracks file joins the timeline once one is loaded', async () => {
    renderPanel();
    await uploadTracks();
    expect(document.querySelector('[data-exclusion-sources]')).toHaveTextContent('joins this timeline as “Tracks file” (its own clock offset is already applied)');
  });
});

describe('a mistake in a source', () => {
  it('names the field, marks it invalid, moves focus to it, and runs nothing: an offset without its basis', async () => {
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0, { offset: '3', basis: '' });
    run();
    const message = await screen.findByText(/a clock offset needs its basis/, { selector: 'p' });
    expect(message).toHaveAttribute('role', 'alert');
    const basis = source(0).getByLabelText(/How the offset is known/);
    expect(basis).toHaveAttribute('aria-invalid', 'true');
    expect(basis.getAttribute('aria-describedby')).toContain(message.id);
    await waitFor(() => expect(basis).toHaveFocus());
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
    expect(document.querySelector('[data-exclusion-alignment]')).toBeNull();
  });

  it.each([
    ['a source with no name', { name: '' }, /needs a name/, 'Name'],
    ['a source not said to be anything', { type: '' }, /say what this source is/, 'What it is'],
    ['a time with no zone', { times: '2026-11-04 12:00:03' }, /Line 1/, /Times \(UTC, one per line\)/],
    ['a gap with no reason', { gaps: `${at(5)}, ${at(9)}` }, /needs its reason/, /Declared gaps/],
    ['a gap that ends before it starts', { gaps: `${at(9)}, ${at(5)}, paused` }, /must start before it ends/, /Declared gaps/],
  ])('names the field and moves focus to it: %s', async (_name, patch, message, label) => {
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0, patch);
    run();
    await screen.findByText(message, { selector: 'p' });
    const control = source(0).getByLabelText(label);
    expect(control).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(control).toHaveFocus());
    expect(screen.queryByTestId('conclusion-headline')).toBeNull();
  });

  it('refuses two sources with one name, at the second', async () => {
    renderPanel();
    fillObservation();
    addSource();
    addSource();
    fillSource(0, { name: 'Camera' });
    fillSource(1, { name: 'camera' });
    run();
    await screen.findByText(/another source already has this name/, { selector: 'p' });
    await waitFor(() => expect(source(1).getByLabelText('Name')).toHaveFocus());
  });
});

describe('the timeline in the result', () => {
  it('shows each source on one UTC axis with the reported window, in words as well as in the drawing', async () => {
    const { container } = renderPanel();
    fillObservation();
    addSource();
    fillSource(0);
    run();
    await screen.findByTestId('conclusion-headline');
    const section = container.querySelector('[data-exclusion-alignment]');
    expect(section).toHaveTextContent('1 source, 3 reports, 0 declared gaps, all in UTC');
    expect(section).toHaveTextContent('nothing is drawn between them and nothing is estimated in a gap');
    const chart = section.querySelector('svg[data-alignment-timeline]');
    expect(chart).toHaveAttribute('role', 'img');
    expect(chart.getAttribute('aria-label')).toMatch(/Timeline of 1 source on one UTC axis/);
    // the reported time +- 5 s, exactly
    expect(chart.getAttribute('aria-label')).toContain(`reported window, ${at(-5).replace('.000Z', 'Z')} to ${at(5).replace('.000Z', 'Z')}.`);
    // the band is drawn, visible, and where the window is: the frame 20 s before it is left of it, the one at the reported time inside it, the one 40 s after right of it
    const band = chart.querySelector('[data-alignment-window]');
    expect(band).not.toHaveAttribute('hidden');
    expect(Number(band.getAttribute('width'))).toBeGreaterThan(0);
    expect(Number(band.getAttribute('fill-opacity'))).toBeGreaterThan(0);
    const left = Number(band.getAttribute('x'));
    const right = left + Number(band.getAttribute('width'));
    const ticks = [...chart.querySelector('[data-alignment-row="Roof camera"] path').getAttribute('d').matchAll(/M([\d.]+) /g)].map((m) => Number(m[1]));
    expect(ticks).toHaveLength(3);
    expect(ticks[0]).toBeLessThan(left);
    expect(ticks[1]).toBeGreaterThan(left);
    expect(ticks[1]).toBeLessThan(right);
    expect(ticks[2]).toBeGreaterThan(right);
    // the same facts as a table: two of the three times are inside the window (the reported time +- 5 s)
    const row = within(screen.getByTestId('alignment-coverage')).getByRole('row', { name: /Roof camera/ });
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Roof camera');
    expect(row).toHaveTextContent('Has reports in the window');
    expect(screen.getByTestId('alignment-state')).toHaveTextContent('Has reports in the window');
    expect(within(screen.getByTestId('alignment-sources')).getByRole('row', { name: /Roof camera/ })).toHaveTextContent('0 s (not declared: the times are taken as UTC as written)');
  });

  it('says a source with nothing in the window is missing data, not a quiet period', async () => {
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0, { times: `${at(-600)}\n${at(600)}` });
    run();
    await screen.findByTestId('conclusion-headline');
    expect(screen.getByTestId('alignment-state')).toHaveTextContent('No report in the window: missing data, not a quiet period');
    const cells = within(screen.getByTestId('alignment-coverage')).getByRole('row', { name: /Roof camera/ }).querySelectorAll('td');
    expect(cells[0]).toHaveTextContent('0');
    expect(cells[1]).toHaveTextContent(at(-600).replace('.000Z', 'Z'));
    expect(cells[2]).toHaveTextContent(at(600).replace('.000Z', 'Z'));
  });

  it('shows a declared offset with the basis it was declared on, and moves the times by it', async () => {
    renderPanel();
    fillObservation();
    addSource();
    // the camera clock is 100 s behind: a frame it stamped 100 s before the reported time is at the reported time in UTC, so it
    // is inside the +-5 s window only because the declared offset was applied (typed as it is, it would be 100 s outside)
    fillSource(0, { times: at(-100), offset: '100', basis: 'camera showed 11:58:20 when the phone showed 12:00:00' });
    run();
    await screen.findByTestId('conclusion-headline');
    expect(within(screen.getByTestId('alignment-sources')).getByRole('row', { name: /Roof camera/ })).toHaveTextContent('100 s, declared: camera showed 11:58:20 when the phone showed 12:00:00');
    expect(screen.getByTestId('alignment-state')).toHaveTextContent('Has reports in the window');
  });

  it('draws a declared gap with its reason, lists it, and marks a report inside a gap its own source declared, with a warning', async () => {
    const { container } = renderPanel();
    fillObservation();
    addSource();
    fillSource(0, { times: `${at(-20)}\n${at(2)}\n${at(40)}`, gaps: `${at(0)}, ${at(10)}, recording paused` });
    run();
    await screen.findByTestId('conclusion-headline');
    const section = container.querySelector('[data-exclusion-alignment]');
    expect(section.querySelector('[data-alignment-gap] title')).toHaveTextContent('Declared gap: recording paused');
    expect(within(screen.getByTestId('alignment-gaps')).getByRole('row', { name: /Roof camera/ })).toHaveTextContent('recording paused');
    expect(section.querySelector('[data-alignment-contradiction]')).toBeTruthy();
    expect(section.querySelector('[data-alignment-warnings]')).toHaveTextContent('is inside a gap the same source declared (recording paused); one of the two is wrong');
    expect(section.querySelector('[data-alignment-key]')).toHaveTextContent('Circle above a tick: a report inside a gap the same source declared (1)');
    expect(screen.getByTestId('alignment-coverage')).toHaveTextContent('recording paused');
  });

  it('puts the tracks file on the timeline with the others, at the times it was aligned to', async () => {
    const { container } = renderPanel();
    fillObservation();
    await uploadTracks();
    addSource();
    fillSource(0);
    run();
    await screen.findByTestId('conclusion-headline');
    const section = container.querySelector('[data-exclusion-alignment]');
    expect(section.querySelector('[data-alignment-row="Tracks file"]')).toBeTruthy();
    expect(section.querySelector('[data-alignment-row="Roof camera"]')).toBeTruthy();
    const tracksRow = within(screen.getByTestId('alignment-sources')).getByRole('row', { name: /Tracks file/ });
    expect(tracksRow).toHaveTextContent('aircraft_track');
    // its offset was applied when the file was read: it is not shown as an offset declared here, with or without a basis
    expect(tracksRow).toHaveTextContent('Already on UTC when the file was read: its own declared clock offset is applied there, not again here');
    expect(tracksRow).not.toHaveTextContent('no basis');
    expect(within(screen.getByTestId('alignment-sources')).getByRole('row', { name: /Roof camera/ })).toHaveTextContent('0 s (not declared');
    expect(section.querySelector('[data-alignment-notes]')).toHaveTextContent('already applied');
  });

  it('opens the timeline on the reported window when it is wider than the screen, and leaves it alone when it is not', async () => {
    const scrollWidth = vi.spyOn(Element.prototype, 'scrollWidth', 'get');
    const clientWidth = vi.spyOn(Element.prototype, 'clientWidth', 'get');
    scrollWidth.mockReturnValue(1000);
    clientWidth.mockReturnValue(400);
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0);
    run();
    await screen.findByTestId('conclusion-headline');
    const region = screen.getByRole('region', { name: 'Timeline of the sources' });
    const band = region.querySelector('[data-alignment-window]');
    const [x0, width] = [Number(band.getAttribute('x')), Number(band.getAttribute('width'))];
    const viewBoxWidth = Number(region.querySelector('svg').getAttribute('viewBox').split(' ')[2]);
    // the middle of the band is in the middle of what is shown
    expect(region.scrollLeft).toBeCloseTo(((x0 + width / 2) / viewBoxWidth) * 1000 - 200, 5);
    expect(region.scrollLeft).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    // and when everything fits there is nothing to scroll: it is left at the start, even with the window at the right-hand end of the axis
    scrollWidth.mockReturnValue(400);
    fillObservation();
    addSource();
    fillSource(0, { times: `${at(-600)}\n${at(-300)}` });
    run();
    await screen.findByTestId('conclusion-headline');
    expect(screen.getByRole('region', { name: 'Timeline of the sources' }).scrollLeft).toBe(0);
  });

  it('says how many reports it did not draw when a source has more than the chart can show, and still counts them all', async () => {
    const { container } = renderPanel();
    fillObservation();
    addSource();
    const many = Array.from({ length: 2500 }, (_, i) => at(-1000 + i)).join('\n');
    fillSource(0, { times: many });
    run();
    await screen.findByTestId('conclusion-headline');
    const section = container.querySelector('[data-exclusion-alignment]');
    expect(section).toHaveTextContent('1 source, 2500 reports');
    expect(section.querySelector('[data-alignment-key]')).toHaveTextContent('Not every report is drawn: Roof camera shows 2000 of 2500. The tables and the digest cover all of them.');
    expect(within(screen.getByTestId('alignment-sources')).getByRole('row', { name: /Roof camera/ })).toHaveTextContent('2500');
  });

  it('shows no timeline when no other source is added', async () => {
    const { container } = renderPanel();
    fillObservation();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(container.querySelector('[data-exclusion-alignment]')).toBeNull();
  });
});

describe('the receipt and the page\'s memory with other sources', () => {
  it('puts the alignment in the downloaded receipt with its digest, and keeps its own digest separate from the receipt\'s', async () => {
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0, { gaps: `${at(20)}, ${at(30)}, recording paused` });
    run();
    await screen.findByTestId('conclusion-headline');
    let blob;
    Object.defineProperty(URL, 'createObjectURL', { value: vi.fn((b) => { blob = b; return 'blob:test'; }), configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Download the receipt (JSON)' }));
    const receipt = JSON.parse(await new Promise((resolve) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.readAsText(blob); }));
    expect(receipt.alignment).toMatchObject({ contract: 'sky-clock-alignment-v1', counts: { sources: 1, events: 3, gaps: 1 } });
    expect(receipt.alignment.sources[0]).toMatchObject({ sourceId: 'Roof camera', sensorType: 'camera_frame', clockOffsetDeclared: false });
    expect(receipt.alignment.gaps[0]).toMatchObject({ sourceId: 'Roof camera', reason: 'recording paused' });
    expect(receipt.alignment.coverage[0]).toMatchObject({ sourceId: 'Roof camera', state: 'HAS_EVENTS' });
    expect(receipt.alignment.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(receipt.alignment.digest).not.toBe(receipt.contentDigest);
    expect(receipt.contentDigest).toBe(screen.getByTestId('digest').textContent);
    expect(receipt.certification.status).toBe('NOT_CERTIFIED');
  });

  it('stores nothing and sends nothing: no storage write, no request, nothing in the address', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this test'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0);
    run();
    await screen.findByTestId('conclusion-headline');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it('clears the sources with everything else', async () => {
    renderPanel();
    fillObservation();
    addSource();
    fillSource(0);
    run();
    await screen.findByTestId('conclusion-headline');
    fireEvent.click(screen.getByRole('button', { name: 'Clear everything' }));
    expect(document.querySelector('[data-exclusion-source]')).toBeNull();
    expect(document.querySelector('[data-exclusion-alignment]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add a source' })).toBeInTheDocument();
  });
});

describe('accessibility with other sources', () => {
  it('has no detectable violations with a source in the form, an error on it, or a timeline with a gap and a warning in the result', async () => {
    const { container } = renderPanel();
    fillObservation();
    addSource();
    fillSource(0, { offset: '3', basis: '' });
    expect(await axe(container)).toHaveNoViolations();
    run();
    await screen.findByText(/a clock offset needs its basis/, { selector: 'p' });
    expect(await axe(container)).toHaveNoViolations();
    fillSource(0, { gaps: `${at(0)}, ${at(10)}, recording paused` });
    await uploadTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(container.querySelector('[data-alignment-warnings]')).toBeTruthy();
    expect(await axe(container)).toHaveNoViolations();
  });
});
