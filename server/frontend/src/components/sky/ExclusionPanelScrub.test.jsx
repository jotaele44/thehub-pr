import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import aircraftReference from '@/sky/exclusion/fixtures/aircraftReference.json';
import elementsText from '@/sky/fixtures/satellite-elements.json?raw';
import { aircraftLookAt } from '@/sky/exclusion/aircraftExclusion';
import { parseTrackCsv } from '@/sky/exclusion/aircraftTracks';
import { loadSatelliteElements } from '@/sky/satelliteElements';
import { gpUrl } from '@/sky/satellites';
import ExclusionPanel from './ExclusionPanel';
import { ANNOUNCE_EVERY_MS, PLAY_TICKS, PLAY_TICK_MS } from './ScrubPanel';

// P6-D, FDX-040: the time scrubber in the Rule-out panel's result. It moves the chart through the observation window and nothing
// else: the receipt, the candidates and the conclusion are those of the whole window wherever it is.
const frozen = JSON.parse(elementsText).items;
const respond = (payload) => ({ ok: true, status: 200, json: async () => payload });
const answers = { [gpUrl(25544)]: frozen.ISS.payload, [gpUrl(20580)]: frozen.HST.payload, [gpUrl(48274)]: frozen.CSS.payload };
const loaded = () => loadSatelliteElements({ fetchImpl: async (url) => respond(answers[url]), now: new Date('2026-11-04T08:00:00Z') });
const OBSERVER = aircraftReference.observer;
const EPOCH = Date.parse(aircraftReference.generated_by.epoch);
const PASS = aircraftReference.scenarios.find((s) => s.name === 'A pass through the sight line');
const csvText = ['time,lat,lon,altitude,id', ...Object.values(aircraftReference.tracks).flatMap((t) => t.rows.map((r) => `${r.time},${r.lat},${r.lon},${r.altitude_m},${t.id}`))].join('\n');
const workspace = { observer: { lat: OBSERVER.lat, lon: OBSERVER.lon, elevation: 30, tzHours: -4 }, instant: new Date(EPOCH + 300000) };

const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
// Where aircraft A is, in the observer's sky, this many seconds after the reported time: a sight line aimed there has A's closest approach then.
const aimedAt = (secondsAfter) => {
  const trackA = parseTrackCsv(csvText, { source: 'x', altitudeReference: 'ELLIPSOID', altitudeUnits: 'm' }).tracks.find((t) => t.id === 'A');
  return aircraftLookAt(OBSERVER, trackA, Date.parse(PASS.time) + secondsAfter * 1000);
};
function fillPass({
  uncertainty = '10', tolerance = String(PASS.tolerance_deg), azimuth = PASS.azimuth, elevation = PASS.elevation, time = PASS.time,
} = {}) {
  fill('Reported at (UTC)', time);
  fill(/Uncertainty in that time/, uncertainty);
  fill(/Observer latitude/, String(OBSERVER.lat));
  fill(/Observer longitude/, String(OBSERVER.lon));
  fill(/Height above the WGS84 ellipsoid/, String(OBSERVER.height));
  fill('Sight line azimuth (°)', String(azimuth));
  fill('Sight line elevation (°)', String(elevation));
  fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: 'TRUE' } });
  fill(/Tolerance/, tolerance);
}
async function uploadTracks() {
  fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files: [new File([csvText], 'tracks.csv', { type: 'text/csv' })] } });
  await waitFor(() => expect(document.querySelector('[data-exclusion-file]')).toHaveTextContent('tracks.csv'));
  fill('Where the tracks came from', 'reference tracks');
  fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: 'ELLIPSOID' } });
  fireEvent.change(screen.getByLabelText('Altitude unit'), { target: { value: 'm' } });
}
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Check against ordinary explanations' }));
const slider = () => screen.getByTestId('scrub-slider');
const shown = () => document.querySelector('[data-exclusion-chart]').getAttribute('data-exclusion-shown');
const chartLabel = () => document.querySelector('[data-exclusion-chart] svg').getAttribute('aria-label');
const live = () => document.querySelector('[data-scrub-live]').textContent;
const later = () => fireEvent.click(screen.getByRole('button', { name: 'Step later' }));
const earlier = () => fireEvent.click(screen.getByRole('button', { name: 'Step earlier' }));
const objectA = () => document.querySelector('[data-exclusion-object="A"]');

let satelliteData;
beforeEach(async () => { satelliteData = await loaded(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const renderPanel = () => render(<ExclusionPanel {...workspace} satelliteData={satelliteData} />);

async function resultWithTracks(options) {
  const view = renderPanel();
  fillPass(options);
  await uploadTracks();
  run();
  await screen.findByTestId('conclusion-headline');
  return view;
}

describe('the scrubber in a result', () => {
  it('says it is a view and not a result, and starts at the reported time with the chart as it always was', async () => {
    const { container } = await resultWithTracks();
    expect(container.querySelector('[data-scrub-banner]')).toHaveTextContent('A view, not a result.');
    expect(container.querySelector('[data-scrub-banner]')).toHaveTextContent('cover the whole window and do not change as you move this');
    // a native range input: a slider to every assistive technology, with the arrow, Home, End and Page keys built in
    expect(screen.getByRole('slider', { name: 'Time within the window' })).toBe(slider());
    expect(slider().tagName).toBe('INPUT');
    expect(slider()).toHaveAttribute('type', 'range');
    expect(slider()).toHaveAttribute('aria-valuetext', '12:02:04 UTC, the reported time');
    expect(Number(slider().min)).toBe(0);
    expect(Number(slider().max)).toBeGreaterThanOrEqual(20);
    expect(shown()).toBe(PASS.time);
    expect(chartLabel()).toMatch(/^Sky at the reported instant, 2026-11-04T12:02:04Z UTC: /);
    expect(screen.getByRole('button', { name: 'Back to the reported time' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play' })).toBeEnabled();
    expect(container.querySelector('[data-exclusion-chart-key]')).toHaveTextContent('Positions are at the reported instant.');
  });

  it('is labelled, so a screen reader announces what it is', async () => {
    await resultWithTracks();
    expect(screen.getByLabelText('Time within the window')).toBe(slider());
  });

  it('moves the chart to another instant and says so in the chart, the key and the slider, and the aircraft is somewhere else', async () => {
    const { container } = await resultWithTracks();
    const before = objectA().getAttribute('transform');
    later();
    later();
    later();
    expect(shown()).not.toBe(PASS.time);
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^12:02:\d\d(\.\d{3})? UTC, \+[\d.]+ s from the reported time$/);
    expect(chartLabel()).toMatch(/^Sky at the instant shown, 2026-11-04T12:02:\d\d(\.\d{3})?Z UTC, \+[\d.]+ s from the reported time: /);
    expect(container.querySelector('[data-exclusion-chart-key]')).toHaveTextContent(/Positions are at the instant shown \(\+[\d.]+ s from the reported time\); the outline is where the sight line points at that instant\./);
    expect(objectA().getAttribute('transform')).not.toBe(before);
    expect(screen.getByRole('button', { name: 'Back to the reported time' })).toBeEnabled();
    // and earlier than the reported time, the other way
    fireEvent.click(screen.getByRole('button', { name: 'Back to the reported time' }));
    earlier();
    earlier();
    expect(slider().getAttribute('aria-valuetext')).toMatch(/UTC, -[\d.]+ s from the reported time$/);
  });

  it('keeps the sentences of the chart key apart: the legend does not run into the sentence before it', async () => {
    await resultWithTracks();
    const key = () => document.querySelector('[data-exclusion-chart-key]').textContent;
    expect(key()).toMatch(/are named\. Dot: Sun, Moon, planet or star\./);
    later();
    expect(key()).toMatch(/are named\. Dot: Sun, Moon, planet or star\./);
    expect(key()).not.toMatch(/\.Dot:/);
  });

  it('puts exactly the reported picture back at the reported time', async () => {
    const { container } = await resultWithTracks();
    const first = container.querySelector('[data-exclusion-chart]').innerHTML;
    later();
    later();
    expect(container.querySelector('[data-exclusion-chart]').innerHTML).not.toBe(first);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the reported time' }));
    expect(container.querySelector('[data-exclusion-chart]').innerHTML).toBe(first);
    expect(slider()).toHaveAttribute('aria-valuetext', '12:02:04 UTC, the reported time');
  });

  it('follows the slider, to its ends: the first and last instants of the window', async () => {
    await resultWithTracks();
    fireEvent.change(slider(), { target: { value: '0' } });
    expect(slider().getAttribute('aria-valuetext')).toBe('12:01:54 UTC, -10 s from the reported time');
    expect(screen.getByRole('button', { name: 'Step earlier' })).toBeDisabled();
    fireEvent.change(slider(), { target: { value: slider().max } });
    expect(slider().getAttribute('aria-valuetext')).toBe('12:02:14 UTC, +10 s from the reported time');
    expect(screen.getByRole('button', { name: 'Step later' })).toBeDisabled();
  });

  it('leaves the receipt, the candidates and the conclusion exactly as they were, wherever it is', async () => {
    await resultWithTracks();
    const read = () => ({
      digest: screen.getByTestId('digest').textContent,
      headline: screen.getByTestId('conclusion-headline').textContent,
      conclusion: screen.getByTestId('conclusion-text').textContent,
      candidates: screen.getByTestId('candidates').textContent,
      quality: screen.getByTestId('track-quality').textContent,
      notChecked: document.querySelector('[data-exclusion-not-checked]').textContent,
    });
    const before = read();
    expect(before.candidates).toContain('Show at closest approach');
    fireEvent.change(slider(), { target: { value: '0' } });
    expect(read()).toEqual(before);
    fireEvent.change(slider(), { target: { value: slider().max } });
    expect(read()).toEqual(before);
    expect(before.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it('knows when a candidate\'s closest approach is the reported time itself', async () => {
    const { container } = await resultWithTracks();
    // the reference scenario aims at aircraft A at the reported time, so that is when A is closest
    expect(container.querySelector('[data-candidate="A"] button')).toHaveAttribute('aria-pressed', 'true');
    later();
    expect(container.querySelector('[data-candidate="A"] button')).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows a candidate at its closest approach on request, marks which is shown, and lists what is inside the sight line then', async () => {
    // 6.4 s on: not a whole second, so its closest approach is between two positions of the one-second grid and has one of its own
    const aim = aimedAt(6.4);
    const { container } = await resultWithTracks({ azimuth: aim.azimuth, elevation: aim.elevation, tolerance: '0.5' });
    const row = container.querySelector('[data-candidate="A"]');
    const showA = row.querySelector('button');
    expect(showA).toHaveAccessibleName('Show at closest approach: A');
    expect(showA).toHaveAttribute('aria-pressed', 'false');
    expect(shown()).toBe(PASS.time);
    fireEvent.click(showA);
    expect(showA).toHaveAttribute('aria-pressed', 'true');
    const closest = row.textContent.match(/at (\d\d:\d\d:\d\d) UTC/)[1];
    expect(closest).toBe('12:02:10');
    expect(shown().slice(11, 19)).toBe(closest);
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^12:02:10\.[34]\d\d UTC, \+6\.[34]\d* s from the reported time$/);
    // the position is the closest approach itself, not the nearest second to it
    expect(Date.parse(shown()) % 1000).not.toBe(0);
    expect(container.querySelector('[data-scrub-readout]')).toHaveTextContent(/Inside the sight line now: .*A \((OBSERVED|INTERPOLATED)\)/);
    // moving away from it is no longer showing it
    later();
    expect(showA).toHaveAttribute('aria-pressed', 'false');
  });

  it('says what is inside the sight line at the reported time, and that nothing checked is when nothing is', async () => {
    const { container } = await resultWithTracks();
    const readout = () => container.querySelector('[data-scrub-readout]').textContent;
    expect(readout()).toMatch(/^12:02:04 UTC, the reported time\. /);
    fireEvent.change(slider(), { target: { value: '0' } });
    expect(readout()).toMatch(/^12:01:54 UTC, -10 s from the reported time\. /);
    expect(readout()).toMatch(/Nothing that was checked is inside the sight line at this instant\./);
  });

  it('says which track has no place at an instant and why, rather than drawing it anywhere', async () => {
    // the reference scenario in which track B is inside a gap it was reported to have
    const gap = aircraftReference.scenarios.find((x) => x.name === 'B window inside a gap');
    const { container } = renderPanel();
    fillPass({ time: gap.time, uncertainty: String(gap.uncertainty_s), tolerance: String(gap.tolerance_deg), azimuth: gap.azimuth ?? 0, elevation: gap.elevation ?? 10 });
    await uploadTracks();
    run();
    await screen.findByTestId('conclusion-headline');
    expect(container.querySelector('[data-scrub-readout]')).toHaveTextContent('No place at this instant, so not drawn: B (GAP).');
    expect(document.querySelector('[data-exclusion-object="B"]')).toBeNull();
    // and the same is said of it at another instant of the window
    later();
    expect(container.querySelector('[data-scrub-readout]')).toHaveTextContent(/No place at this instant, so not drawn: .*B \(GAP\)/);
  });

  it('puts the instant shown into a moving sight line: the outline is the start at the reported time and the sight line now elsewhere', async () => {
    const view = renderPanel();
    fillPass({ uncertainty: '2' });
    fireEvent.click(screen.getByLabelText('The sight line moved during the observation'));
    fill('End azimuth (°)', '20');
    fill('End elevation (°)', '30');
    fill('Ended at (UTC)', new Date(Date.parse(PASS.time) + 20000).toISOString());
    run();
    await screen.findByTestId('conclusion-headline');
    const sightline = () => view.container.querySelector('[data-exclusion-sightline] [data-exclusion-centre]').getAttribute('d');
    expect(view.container.querySelector('[data-exclusion-outline="start"]')).toBeTruthy();
    const atReported = sightline();
    fireEvent.change(slider(), { target: { value: slider().max } });
    expect(view.container.querySelector('[data-exclusion-outline="start"]')).toBeNull();
    expect(view.container.querySelector('[data-exclusion-outline="now"]')).toBeTruthy();
    expect(view.container.querySelector('[data-exclusion-outline="end"]')).toBeTruthy();
    expect(sightline()).not.toBe(atReported);
    expect(chartLabel()).toMatch(/The sight line points at azimuth/);
  });

  it('starts again at the reported time when a new check is run', async () => {
    await resultWithTracks();
    later();
    later();
    expect(shown()).not.toBe(PASS.time);
    run();
    await waitFor(() => expect(shown()).toBe(PASS.time));
    expect(slider().getAttribute('aria-valuetext')).toBe('12:02:04 UTC, the reported time');
  });

  it('has nothing to move through for a report of one instant, and says so', async () => {
    const { container } = renderPanel();
    fillPass({ uncertainty: '' });
    run();
    await screen.findByTestId('conclusion-headline');
    expect(container.querySelector('[data-scrub-single]')).toHaveTextContent('nothing to move through');
    expect(container.querySelector('[data-scrub-banner]')).toBeTruthy();
    expect(screen.queryByTestId('scrub-slider')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(container.querySelector('[data-exclusion-chart]')).toBeTruthy();
  });

  it('stores nothing, sends nothing and puts nothing in the address while it moves', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in this test'));
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    await resultWithTracks();
    later();
    fireEvent.change(slider(), { target: { value: '3' } });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });
});

describe('Play', () => {
  it('never starts by itself', async () => {
    await resultWithTracks();
    vi.useFakeTimers();
    act(() => { vi.advanceTimersByTime(60000); });
    expect(shown()).toBe(PASS.time);
  });

  it('plays through the window from where it is, in about twenty seconds at most, and stops at the end', async () => {
    expect(PLAY_TICKS * PLAY_TICK_MS).toBeLessThanOrEqual(20000);
    expect(PLAY_TICK_MS).toBeGreaterThanOrEqual(200);
    await resultWithTracks();
    fireEvent.change(slider(), { target: { value: '0' } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS); });
    expect(Number(slider().value)).toBe(Math.min(Number(slider().max), Math.max(1, Math.ceil(Number(slider().max) / PLAY_TICKS))));
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS * PLAY_TICKS); });
    expect(Number(slider().value)).toBe(Number(slider().max));
    expect(slider().getAttribute('aria-valuetext')).toBe('12:02:14 UTC, +10 s from the reported time');
    // it has stopped: Play is back, and time passing moves nothing
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(10000); });
    expect(Number(slider().value)).toBe(Number(slider().max));
  });

  it('stops when a candidate is shown at its closest approach, and stays on that instant', async () => {
    const aim = aimedAt(6.4);
    const { container } = await resultWithTracks({ azimuth: aim.azimuth, elevation: aim.elevation, tolerance: '0.5' });
    const showA = container.querySelector('[data-candidate="A"] button');
    fireEvent.change(slider(), { target: { value: '0' } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS * 3); });
    fireEvent.click(showA);
    // like the slider and the step buttons, asking for an instant stops Play, so the instant asked for is the one that stays
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    const at = slider().value;
    expect(showA).toHaveAttribute('aria-pressed', 'true');
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS * 10); });
    expect(slider().value).toBe(at);
    expect(showA).toHaveAttribute('aria-pressed', 'true');
  });

  it('plays a long window in the same twenty seconds by taking larger steps, and still reaches its end', async () => {
    // an uncertainty of 5 minutes gives a window of 10 minutes: about 600 positions, far more than the 80 ticks Play is allowed
    await resultWithTracks({ uncertainty: '300' });
    const last = Number(slider().max);
    expect(last).toBeGreaterThanOrEqual(561);
    expect(last).toBeLessThanOrEqual(640); // so a tick must take 8 positions: 561 / 80 and 640 / 80 both round up to 8
    fireEvent.change(slider(), { target: { value: '0' } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS); });
    expect(Number(slider().value)).toBe(8);
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS); });
    expect(Number(slider().value)).toBe(16);
    // the whole window is covered within the allowed number of ticks, and it stops at the end
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS * (PLAY_TICKS - 2)); });
    expect(Number(slider().value)).toBe(last);
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('starts again from the beginning when played from the end', async () => {
    await resultWithTracks();
    fireEvent.change(slider(), { target: { value: slider().max } });
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(Number(slider().value)).toBe(0);
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS); });
    expect(Number(slider().value)).toBeGreaterThan(0);
  });

  it('pauses on request, and when the slider or a step button is used', async () => {
    await resultWithTracks();
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    act(() => { vi.advanceTimersByTime(PLAY_TICK_MS); });
    const at = Number(slider().value);
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(Number(slider().value)).toBe(at);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.change(slider(), { target: { value: '2' } });
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(Number(slider().value)).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    later();
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('is off, with the reason, for someone whose device asks for less motion, and the slider still works', async () => {
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query === '(prefers-reduced-motion: reduce)', media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
    }));
    const { container } = await resultWithTracks();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    expect(container.querySelector('[data-scrub-reduced]')).toHaveTextContent('Play is off because your device asks for less motion');
    later();
    expect(slider().getAttribute('aria-valuetext')).toMatch(/^12:02:\d\d(\.\d{3})? UTC, \+/);
  });

  it('stops when the result goes away', async () => {
    const { unmount } = await resultWithTracks();
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('what a screen reader is told', () => {
  it('is told the instant and what is inside the sight line, not more than once in half a second, and always the last one', async () => {
    const { container } = await resultWithTracks();
    // The first announcement happens in an effect after the first render. Let every pending effect run on the real clock before the clock
    // is faked: one that ran later would stamp the throttle window with the faked time and hold back the first step (seen once in some 14 full runs).
    await act(async () => {});
    vi.useFakeTimers();
    act(() => { vi.advanceTimersByTime(ANNOUNCE_EVERY_MS * 2); });
    const start = live();
    expect(start).toMatch(/^12:02:04 UTC, the reported time\. /);
    expect(container.querySelector('[data-scrub-live]')).toHaveAttribute('aria-live', 'polite');
    expect(container.querySelector('[data-scrub-live]')).toHaveAttribute('role', 'status');
    later();
    const first = live();
    expect(first).not.toBe(start);
    later();
    later();
    // two more steps inside the half second: not announced yet
    expect(live()).toBe(first);
    expect(slider().getAttribute('aria-valuetext')).not.toBe(first.split('. ')[0]);
    act(() => { vi.advanceTimersByTime(ANNOUNCE_EVERY_MS); });
    // the last position is announced: what the slider says it is at, then the sentence (compared as text, not built into a pattern)
    const spoken = `${slider().getAttribute('aria-valuetext')}. `;
    expect(live().slice(0, spoken.length)).toBe(spoken);
    expect(live()).not.toBe(first);
  });
});

describe('accessibility of the scrubber', () => {
  it('has no detectable violations at the reported time, moved, or with a candidate shown', async () => {
    const { container } = await resultWithTracks();
    expect(await axe(container)).toHaveNoViolations();
    later();
    later();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(container.querySelector('[data-candidate="A"] button'));
    expect(await axe(container)).toHaveNoViolations();
  });
});
