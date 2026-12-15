import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import fixture from '@/environment/fixtures/usgsEarthquakes.json';
import { DEFAULT_REQUEST, SEISMIC_NOTES, eventsUrl, loadEarthquakes } from '@/environment/seismic';
import SeismicPanel from './SeismicPanel';

// P7-A: the earthquake panel. It is driven with results made from the REAL frozen answer of the catalogue, so what it shows is checked against real data.
const NOW = new Date(fixture.retrievedAt);
const REQUEST = { latitude: fixture.query.latitude, longitude: fixture.query.longitude, radiusKm: fixture.query.radiusKm, days: 7, minMagnitude: fixture.query.minMagnitude };
const [URL_COUNT_FLOOR, URL_LIST_FLOOR, URL_COUNT_ALL] = fixture.source.urls;
const answerFor = (overrides = {}) => {
  const answers = { [URL_COUNT_FLOOR]: fixture.countWithFloor, [URL_LIST_FLOOR]: fixture.listWithFloor, [URL_COUNT_ALL]: fixture.countAllMagnitudes, ...overrides };
  return async (url) => {
    if (!(url in answers)) throw new Error(`unexpected request ${url}`);
    const answer = answers[url];
    if (typeof answer === 'function') return answer();
    return { ok: true, status: 200, json: async () => answer };
  };
};
const realResult = (overrides, request = REQUEST) => loadEarthquakes(request, { fetchImpl: answerFor(overrides), now: NOW });
const clock = () => NOW;
const fixtureLoad = () => vi.fn(async () => realResult());
const field = (label) => screen.getByLabelText(label);
const readButton = () => screen.getByRole('button', { name: /Read the catalogue|Reading… \(read again\)/ });

describe('opening the panel', () => {
  it('reads once, at once, for Puerto Rico and the nearby seas, and says it is reading', async () => {
    let finish;
    const load = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    render(<SeismicPanel load={load} clock={clock} />);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toEqual({ latitude: '18.2', longitude: '-66.5', radiusKm: '300', days: '7', minMagnitude: '2.5' });
    expect(load.mock.calls[0][1].now).toBe(NOW);
    expect(screen.getByText('Reading the catalogue…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeEnabled();
    expect(document.querySelector('[data-seismic-count]')).toBeNull();
    await act(async () => { finish(await realResult()); });
    expect(await screen.findByText(/23 earthquakes of magnitude 2.5 or more/)).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says what it asks, of whom, and what it sends, before anything has been read: the centre, radius, window and floor, and nothing else', async () => {
    render(<SeismicPanel load={() => new Promise(() => {})} clock={clock} />);
    const source = document.querySelector('[data-seismic-source]');
    expect(source).toHaveTextContent('earthquake.usgs.gov');
    expect(source).toHaveTextContent('the centre, radius, window and magnitude floor');
    expect(source).toHaveTextContent('and nothing else');
    expect(source).toHaveTextContent('Nothing is stored');
    expect(source).toHaveTextContent('public domain');
  });

  it('shows the four notes from the start, so a count is never read without them', async () => {
    render(<SeismicPanel load={() => new Promise(() => {})} clock={clock} />);
    for (const note of SEISMIC_NOTES) expect(screen.getByText(note)).toBeInTheDocument();
  });
});

describe('the answer', () => {
  it('carries the count with its floor, radius, centre and window, and the count at every magnitude beside it', async () => {
    render(<SeismicPanel load={fixtureLoad()} clock={clock} />);
    expect(await screen.findByText('23 earthquakes of magnitude 2.5 or more within 300 km of 18.2, -66.5 in the last 7 days')).toBeInTheDocument();
    expect(document.querySelector('[data-seismic-all]')).toHaveTextContent(`At every magnitude the catalogue holds ${fixture.countAllMagnitudes.count} for the same place and time.`);
    expect(document.querySelector('[data-seismic-read]')).toHaveTextContent('Read from the U.S. Geological Survey at 2026-12-15 17:30:33 UTC; the window is 2026-12-08 17:30:33 UTC to 2026-12-15 17:30:33 UTC.');
    expect(document.querySelector('[data-seismic-result]')).toHaveAttribute('data-seismic-state', 'OK');
    expect(document.querySelector('[data-seismic-note]')).toBeNull();
  });

  it('says so when the floor is every magnitude, rather than repeating a count', async () => {
    const request = { ...REQUEST, minMagnitude: null };
    const load = vi.fn(async () => realResult({ [eventsUrl('count', request, NOW)]: fixture.countAllMagnitudes, [eventsUrl('query', request, NOW)]: fixture.listAllMagnitudes }, request));
    render(<SeismicPanel load={load} clock={clock} />);
    expect(await screen.findByText(/40 earthquakes of every magnitude within 300 km/)).toBeInTheDocument();
    expect(document.querySelector('[data-seismic-all]')).toHaveTextContent('That is every magnitude the catalogue holds.');
  });

  it('gives the latest and the strongest of the real list, with their time, place and review status', async () => {
    render(<SeismicPanel load={fixtureLoad()} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    const features = fixture.listWithFloor.features;
    const newest = features.reduce((a, b) => (b.properties.time > a.properties.time ? b : a));
    const strongest = features.reduce((a, b) => (b.properties.mag > a.properties.mag ? b : a));
    expect(document.querySelector('[data-seismic-latest]')).toHaveTextContent(newest.properties.place);
    expect(document.querySelector('[data-seismic-latest]')).toHaveTextContent(`M ${newest.properties.mag.toFixed(1)} ${newest.properties.magType}`);
    expect(document.querySelector('[data-seismic-latest]')).toHaveTextContent('before it was read');
    expect(document.querySelector('[data-seismic-strongest]')).toHaveTextContent(strongest.properties.place);
    expect(document.querySelector('[data-seismic-strongest]')).toHaveTextContent(`M ${strongest.properties.mag.toFixed(1)}`);
  });

  it('draws a bar for each 24 hours, says the same in a table whose rows add up to the count, and describes the chart in words', async () => {
    render(<SeismicPanel load={fixtureLoad()} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    const rows = [...document.querySelectorAll('[data-seismic-trend-table] tbody tr')];
    expect(rows).toHaveLength(7);
    const counts = rows.map((r) => Number(r.querySelectorAll('td')[1].textContent));
    expect(counts.reduce((a, b) => a + b, 0)).toBe(23);
    const chart = document.querySelector('[data-seismic-trend] svg');
    expect(chart).toHaveAttribute('role', 'img');
    expect(chart.getAttribute('aria-label')).toBe(`Earthquakes in each 24 hours of the last 7 days, oldest first: ${counts.join(', ')}.`);
    expect(chart.querySelectorAll('rect')).toHaveLength(7);
    expect(rows[6].querySelector('td').textContent).toBe('2026-12-15 17:30:33 UTC');
  });

  it('lists the earthquakes newest first with their link to the Survey\'s own page, and only a Survey page is linked', async () => {
    const real = await realResult();
    const events = real.events.map((e, i) => (i === 1 ? { ...e, url: 'https://example.invalid/phish' } : i === 2 ? { ...e, url: null } : e));
    render(<SeismicPanel load={async () => ({ ...real, events })} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    const rows = [...document.querySelectorAll('[data-seismic-events] tbody tr')];
    expect(rows).toHaveLength(23);
    const times = rows.map((r) => r.querySelector('td').textContent);
    expect([...times].sort().reverse()).toEqual(times);
    const link = rows[0].querySelector('a');
    expect(link).toHaveAttribute('href', real.events[0].url);
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(link).toHaveAttribute('target', '_blank');
    expect(rows[1].querySelector('a')).toBeNull();
    expect(rows[2].querySelector('a')).toBeNull();
    expect(rows[1].lastElementChild.textContent).toBe('—');
    for (const a of document.querySelectorAll('[data-seismic-events] a')) expect(a.getAttribute('href')).toMatch(/^https:\/\/earthquake\.usgs\.gov\//);
  });

  it('lists the newest 25 and says how many there are when there are more', async () => {
    const real = await realResult();
    const many = Array.from({ length: 30 }, (_, i) => ({ ...real.events[i % real.events.length], id: `x${i}` }));
    render(<SeismicPanel load={async () => ({ ...real, events: many, counts: { ...real.counts, withFloor: 30, listed: 30 } })} clock={clock} />);
    await screen.findByText(/earthquakes of magnitude/);
    expect(document.querySelectorAll('[data-seismic-events] tbody tr')).toHaveLength(25);
    expect(screen.getByText(/The newest 25 of 30 are listed; the count and the chart cover all 30\./)).toBeInTheDocument();
  });

  it('says that zero is an answer when the service gave one, with nothing latest and nothing strongest', async () => {
    const load = async () => realResult({ [URL_COUNT_FLOOR]: { count: 0 }, [URL_LIST_FLOOR]: { features: [] } });
    render(<SeismicPanel load={load} clock={clock} />);
    expect(await screen.findByText(/^0 earthquakes of magnitude 2.5 or more/)).toBeInTheDocument();
    expect(document.querySelector('[data-seismic-no-events]')).toHaveTextContent('That is an answer it gave, not a missing one.');
    expect(document.querySelector('[data-seismic-latest]')).toHaveTextContent('None in this window.');
    expect(document.querySelector('[data-seismic-strongest]')).toHaveTextContent('None in this window.');
  });

  it('explains an INCONSISTENT and a TRUNCATED read beside the number', async () => {
    const { unmount } = render(<SeismicPanel load={async () => realResult({ [URL_COUNT_FLOOR]: { count: 25 } })} clock={clock} />);
    expect(await screen.findByText(/The service's list holds 23 events but its own count is 25/)).toBeInTheDocument();
    expect(screen.getByText(/^25 earthquakes of/)).toBeInTheDocument();
    expect(document.querySelector('[data-seismic-result]')).toHaveAttribute('data-seismic-state', 'INCONSISTENT');
    unmount();
    render(<SeismicPanel load={async () => realResult({ [URL_COUNT_FLOOR]: { count: 3000 } })} clock={clock} />);
    expect(await screen.findByText(/The catalogue holds 3000 events for this question; the list and the chart cover only the newest 23/)).toBeInTheDocument();
  });

  it('mentions an event it could not read, and says it is in the service\'s number', async () => {
    const real = await realResult();
    render(<SeismicPanel load={async () => ({ ...real, rejectedEvents: 2 })} clock={clock} />);
    expect(await screen.findByText(/2 events in the answer had no time or no position and were not read; they are counted in the service's own number\./)).toBeInTheDocument();
  });
});

describe('when the catalogue cannot be read', () => {
  it('shows no number at all, says a failed read is not zero, and offers to read again', async () => {
    const load = async () => realResult({ [URL_COUNT_FLOOR]: () => ({ ok: false, status: 503, statusText: 'Service Unavailable', json: async () => ({}) }) });
    render(<SeismicPanel load={load} clock={clock} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The earthquake catalogue could not be read.');
    expect(alert).toHaveTextContent('HTTP 503 Service Unavailable');
    expect(alert).toHaveTextContent('a read that failed is not "0 earthquakes"');
    expect(document.querySelector('[data-seismic-count]')).toBeNull();
    expect(document.querySelector('[data-seismic-events]')).toBeNull();
    expect(document.querySelector('[data-seismic-trend]')).toBeNull();
    expect(readButton()).toBeEnabled();
  });

  it('shows a read that threw as unavailable too, with what it said, and not as a blank or a zero', async () => {
    render(<SeismicPanel load={async () => { throw new Error('boom'); }} clock={clock} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(document.querySelector('[data-seismic-count]')).toBeNull();
  });
});

describe('the form', () => {
  it('refuses a radius of 0 in words at its field, moves focus there, asks nothing, and leaves the last answer where it is', async () => {
    const load = fixtureLoad();
    render(<SeismicPanel load={load} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    load.mockImplementation(async (values) => loadEarthquakes(values, { fetchImpl: answerFor(), now: NOW }));
    fireEvent.change(field('Radius (km)'), { target: { value: '0' } });
    fireEvent.click(readButton());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/false all-clear/));
    expect(field('Radius (km)')).toHaveAttribute('aria-invalid', 'true');
    expect(field('Radius (km)')).toHaveFocus();
    expect(screen.getByText(/23 earthquakes of magnitude 2.5 or more within 300 km/)).toBeInTheDocument();
  });

  it('reads again with what the form holds, and replaces the answer', async () => {
    const calls = [];
    const load = async (values) => { calls.push(values); return loadEarthquakes(values, { fetchImpl: answerFor({ [eventsUrl('count', { latitude: 18.2, longitude: -66.5, radiusKm: 150, days: 7, minMagnitude: null }, NOW)]: { count: 7 }, [eventsUrl('query', { latitude: 18.2, longitude: -66.5, radiusKm: 150, days: 7, minMagnitude: null }, NOW)]: { features: [] } }), now: NOW }); };
    render(<SeismicPanel load={load} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    fireEvent.change(field('Radius (km)'), { target: { value: '150' } });
    fireEvent.change(field('Magnitude floor'), { target: { value: '' } });
    fireEvent.click(readButton());
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual({ latitude: '18.2', longitude: '-66.5', radiusKm: '150', days: '7', minMagnitude: '' });
    // the service's count is 7 but the list is empty: the page says so rather than choosing one
    expect(await screen.findByText(/^7 earthquakes of every magnitude within 150 km/)).toBeInTheDocument();
    expect(document.querySelector('[data-seismic-result]')).toHaveAttribute('data-seismic-state', 'INCONSISTENT');
  });

  it('has a way back to the default question that reads it', async () => {
    const load = fixtureLoad();
    render(<SeismicPanel load={load} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    fireEvent.change(field('Radius (km)'), { target: { value: '50' } });
    fireEvent.change(field('Window (days)'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Puerto Rico and the nearby seas/ }));
    expect(field('Radius (km)')).toHaveValue('300');
    expect(field('Window (days)')).toHaveValue('7');
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    expect(load.mock.calls[1][0]).toEqual({ latitude: '18.2', longitude: '-66.5', radiusKm: '300', days: '7', minMagnitude: '2.5' });
  });

  it('offers the floors the producer\'s own alerts use and every magnitude', () => {
    render(<SeismicPanel load={() => new Promise(() => {})} clock={clock} />);
    const options = [...field('Magnitude floor').querySelectorAll('option')].map((o) => [o.value, o.textContent]);
    expect(options[0]).toEqual(['', 'Every magnitude']);
    expect(options.map(([v]) => v)).toContain(String(DEFAULT_REQUEST.minMagnitude));
    expect(field('Magnitude floor')).toHaveValue('2.5');
  });
});

describe('reads that overlap, and a panel that goes away', () => {
  it('lets a stalled read be asked again: the new read cancels the old one, and the old one\'s late answer is dropped', async () => {
    const pending = [];
    const load = vi.fn((values, options) => new Promise((resolve) => { pending.push({ values, options, resolve }); }));
    render(<SeismicPanel load={load} clock={clock} />);
    expect(pending).toHaveLength(1);
    // the first read never answers; the person asks again, with another radius
    fireEvent.change(field('Radius (km)'), { target: { value: '100' } });
    fireEvent.click(readButton());
    expect(pending).toHaveLength(2);
    expect(pending[0].options.signal.aborted).toBe(true);
    expect(pending[1].options.signal.aborted).toBe(false);
    const newer = await realResult({ [URL_COUNT_FLOOR]: { count: 24 }, [URL_LIST_FLOOR]: { features: fixture.listWithFloor.features.concat(fixture.listAllMagnitudes.features.filter((f) => f.properties.mag < 2.5).slice(0, 1)) } });
    const older = await realResult();
    await act(async () => { pending[1].resolve(newer); });
    await act(async () => { pending[0].resolve(older); });
    expect(await screen.findByText(/^24 earthquakes/)).toBeInTheDocument();
    expect(screen.queryByText(/^23 earthquakes/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Read the catalogue' })).toBeEnabled();
  });

  it('under StrictMode, where the opening read is made twice, keeps the second and cancels the first', async () => {
    const pending = [];
    const load = vi.fn((values, options) => new Promise((resolve) => { pending.push({ options, resolve }); }));
    render(<React.StrictMode><SeismicPanel load={load} clock={clock} /></React.StrictMode>);
    expect(load).toHaveBeenCalledTimes(2);
    expect(pending[0].options.signal.aborted).toBe(true);
    expect(pending[1].options.signal.aborted).toBe(false);
    await act(async () => { pending[1].resolve(await realResult()); });
    await act(async () => { pending[0].resolve(await realResult({ [URL_COUNT_FLOOR]: { count: 99 } })); });
    expect(await screen.findByText(/^23 earthquakes/)).toBeInTheDocument();
    expect(screen.queryByText(/^99 earthquakes/)).toBeNull();
  });

  it('cancels the read in flight, and sets nothing when its answer arrives after the panel is gone', async () => {
    let finish;
    let signal;
    const load = vi.fn((values, options) => { signal = options.signal; return new Promise((resolve) => { finish = resolve; }); });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<SeismicPanel load={load} clock={clock} />);
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(await realResult()); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('does not show a failure for a read it cancelled itself', async () => {
    const load = vi.fn((values, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); }));
    const { unmount } = render(<SeismicPanel load={load} clock={clock} />);
    unmount();
    expect(document.querySelector('[data-seismic-unavailable]')).toBeNull();
  });
});

describe('accessibility', () => {
  it('has no detectable violations with an answer, with a refusal, or with a failed read', async () => {
    // the real reader, so a radius of 0 is really refused
    const load = async (values) => loadEarthquakes(values, { fetchImpl: answerFor(), now: NOW });
    const { container, unmount } = render(<SeismicPanel load={load} clock={clock} />);
    await screen.findByText(/23 earthquakes/);
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(field('Radius (km)'), { target: { value: '0' } });
    fireEvent.click(readButton());
    await screen.findByText(/false all-clear/);
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const failed = render(<SeismicPanel load={async () => { throw new Error('down'); }} clock={clock} />);
    await screen.findByRole('alert');
    expect(await axe(failed.container)).toHaveNoViolations();
  });
});
