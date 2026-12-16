import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import aircraftReference from '@/sky/exclusion/fixtures/aircraftReference.json';
import elementsText from '@/sky/fixtures/satellite-elements.json?raw';
import { CUDEM_PR } from '@/gis/cudem';
import { GEOID18_PR } from '@/gis/geoid';
import { loadSatelliteElements } from '@/sky/satelliteElements';
import { gpUrl } from '@/sky/satellites';
import ExclusionPanel from './ExclusionPanel';

// TWIN-120, the 3D view inside the Rule-out result: it is offered, it says what opening it asks and of whom BEFORE anything is requested, it
// loads nothing until it is opened, and once open it follows the scrubber. The drawing itself is replaced by a stub that shows what it was given.
vi.mock('./SkyDome', () => ({
  default: ({ scene }) => (
    <div data-testid="dome-stub" data-time={scene.time} data-aircraft={scene.aircraft.map((a) => `${a.id}${a.candidate ? '*' : ''}`).join(',')} data-trail-pieces={scene.aircraft.map((a) => a.segments.length).join(',')} data-azimuth={scene.sightline.azimuth} />
  ),
}));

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

function fillPass() {
  fill('Reported at (UTC)', PASS.time);
  fill(/Uncertainty in that time/, '10');
  fill(/Observer latitude/, String(OBSERVER.lat));
  fill(/Observer longitude/, String(OBSERVER.lon));
  fill(/Height above the WGS84 ellipsoid/, String(OBSERVER.height));
  fill('Sight line azimuth (°)', String(PASS.azimuth));
  fill('Sight line elevation (°)', String(PASS.elevation));
  fireEvent.change(screen.getByLabelText('Azimuth reference'), { target: { value: 'TRUE' } });
  fill(/Tolerance/, String(PASS.tolerance_deg));
}
async function uploadTracks() {
  fireEvent.change(screen.getByLabelText('Tracks file'), { target: { files: [new File([csvText], 'tracks.csv', { type: 'text/csv' })] } });
  await waitFor(() => expect(document.querySelector('[data-exclusion-file]')).toHaveTextContent('tracks.csv'));
  fill('Where the tracks came from', 'reference tracks');
  fireEvent.change(screen.getByLabelText('Altitude reference'), { target: { value: 'ELLIPSOID' } });
  fireEvent.change(screen.getByLabelText('Altitude unit'), { target: { value: 'm' } });
}
const run = () => fireEvent.click(screen.getByRole('button', { name: 'Check against ordinary explanations' }));
const open = () => fireEvent.click(screen.getByRole('button', { name: 'Open the 3D view' }));

let satelliteData;
beforeEach(async () => { satelliteData = await loaded(); });
afterEach(() => { vi.restoreAllMocks(); });
const renderPanel = () => render(<ExclusionPanel {...workspace} satelliteData={satelliteData} />);
async function resultWithTracks() {
  const view = renderPanel();
  fillPass();
  await uploadTracks();
  run();
  await screen.findByTestId('conclusion-headline');
  return view;
}

describe('the 3D view in a result', () => {
  it('is offered after a result, with what opening it asks and of whom said first, and nothing loaded or requested yet', async () => {
    const fetchSpy = vi.fn(async () => { throw new Error('nothing should be fetched by this page'); });
    vi.stubGlobal('fetch', fetchSpy);
    await resultWithTracks();
    const section = document.querySelector('[data-exclusion-3d]');
    expect(section).toHaveTextContent('3D view (optional)');
    const disclosure = section.querySelector('[data-exclusion-3d-disclosure]');
    // the two hosts it names are the hosts the terrain and the geoid are really read from
    expect(disclosure).toHaveTextContent(new URL(CUDEM_PR.baseUrl).host);
    expect(disclosure).toHaveTextContent(new URL(GEOID18_PR.url).host);
    expect(disclosure).toHaveTextContent('Nothing is requested until you open it.');
    expect(disclosure).toHaveTextContent('no map imagery is requested');
    expect(disclosure).toHaveTextContent('nothing else about the report, the tracks or the notes is sent');
    expect(disclosure).toHaveTextContent('directions only');
    expect(screen.queryByTestId('dome-stub')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('opens on the person\'s word and gives the view the check\'s own sky: the aircraft that are candidates, and the sight line as reported', async () => {
    await resultWithTracks();
    open();
    const stub = await screen.findByTestId('dome-stub');
    expect(stub).toHaveAttribute('data-time', PASS.time);
    // B has no report inside this 20 second window, so it is not in the scene (the page lists it as not drawn); A is the candidate
    expect(stub.getAttribute('data-aircraft')).toBe('A*');
    // and A has its track: the loaded tracks reach the scene, not only the reconstruction
    expect(stub.getAttribute('data-trail-pieces')).toBe('1');
    expect(Number(stub.getAttribute('data-azimuth'))).toBeCloseTo(PASS.azimuth, 6);
    expect(screen.queryByRole('button', { name: 'Open the 3D view' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close the 3D view' })).toBeInTheDocument();
  });

  it('follows the scrubber while it is open: the scene is the one at the instant shown', async () => {
    await resultWithTracks();
    open();
    const first = (await screen.findByTestId('dome-stub')).getAttribute('data-time');
    fireEvent.click(screen.getByRole('button', { name: 'Step later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Step later' }));
    await waitFor(() => expect(screen.getByTestId('dome-stub').getAttribute('data-time')).not.toBe(first));
    expect(Date.parse(screen.getByTestId('dome-stub').getAttribute('data-time'))).toBeGreaterThan(Date.parse(first));
    fireEvent.click(screen.getByRole('button', { name: 'Back to the reported time' }));
    await waitFor(() => expect(screen.getByTestId('dome-stub').getAttribute('data-time')).toBe(first));
  });

  it('closes, and can be opened again, with the disclosure still there', async () => {
    await resultWithTracks();
    open();
    await screen.findByTestId('dome-stub');
    fireEvent.click(screen.getByRole('button', { name: 'Close the 3D view' }));
    expect(screen.queryByTestId('dome-stub')).toBeNull();
    expect(document.querySelector('[data-exclusion-3d-disclosure]')).toBeInTheDocument();
    open();
    expect(await screen.findByTestId('dome-stub')).toBeInTheDocument();
  });

  it('works for a check with no tracks file: the sky of the sight line, with no aircraft', async () => {
    renderPanel();
    fillPass();
    run();
    await screen.findByTestId('conclusion-headline');
    open();
    expect((await screen.findByTestId('dome-stub')).getAttribute('data-aircraft')).toBe('');
  });

  it('adds nothing an assistive technology would flag', async () => {
    const { container } = await resultWithTracks();
    expect(await axe(container)).toHaveNoViolations();
  });
});
