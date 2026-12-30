import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import usg from '@/environment/fixtures/usgsGauges.json';
import { GAUGE_NOTES, OGC_BASE, loadGauges } from '@/environment/gauges';
import GaugePanel from './GaugePanel';

// P7-F: the gauge panel. It is driven with results made from the REAL frozen answers of the U.S. Geological Survey, through the real reader, so what it shows is checked
// against real data; the states the real answers do not reach are driven with answers built here and named SYNTHETIC.
const NOW = new Date(usg.retrievedAt);
const clock = () => NOW;
const answerOf = (body) => ({ ok: true, status: 200, statusText: 'OK', headers: { get: () => null }, json: async () => body });
const fetchFor = (overrides = {}) => async (url) => {
  const key = url.includes('/latest-continuous/') ? 'latest' : url.includes('/daily/') ? 'daily' : 'names';
  const a = key in overrides ? overrides[key] : usg[key];
  if (typeof a === 'function') return a(url);
  // a prepared response (a failure, say) is answered as it is; anything else is a JSON body
  if (a && typeof a.ok === 'boolean' && typeof a.json === 'function') return a;
  return answerOf(a);
};
const real = (overrides) => vi.fn((options) => loadGauges({ fetchImpl: fetchFor(overrides), now: options?.now ?? NOW, signal: options?.signal }));
const readButton = () => screen.getByRole('button', { name: /Read the gauges|Reading… \(read again\)/ });
const press = async () => { await act(async () => { fireEvent.click(readButton()); }); };
const renderRead = async (overrides) => {
  const load = real(overrides);
  const view = render(<GaugePanel load={load} clock={clock} />);
  await press();
  return { load, ...view };
};
const rows = () => [...document.querySelectorAll('[data-gauge-row]')];
const row = (id, code) => document.querySelector(`[data-gauge-row="${id}-${code}"]`);
const cell = (r, name) => r.querySelector(`[data-gauge-cell="${name}"]`);
const FLOW = '00060';
const STAGE = '00065';
const failWith = (status, statusText, headers = {}) => ({ ok: false, status, statusText, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, json: async () => ({}) });
const empty = { type: 'FeatureCollection', features: [], numberReturned: 0, links: [] };

describe('before anything is asked', () => {
  it('asks for nothing when it opens, and offers one button that says what it will do', () => {
    const load = vi.fn();
    render(<GaugePanel load={load} clock={clock} />);
    expect(load).not.toHaveBeenCalled();
    expect(readButton()).toHaveTextContent('Read the gauges');
    expect(readButton()).toBeEnabled();
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-gauges-result]')).toBeNull();
    expect(document.querySelector('[data-gauges-unavailable]')).toBeNull();
  });

  it('says what it asks, of whom, how many times, and what it sends, before anything has been read', () => {
    render(<GaugePanel load={vi.fn()} clock={clock} />);
    const source = document.querySelector('[data-gauges-source]');
    expect(source).toHaveTextContent('api.waterdata.usgs.gov');
    expect(source).toHaveTextContent('three requests');
    expect(source).toHaveTextContent('a fixed box around Puerto Rico');
    expect(source).toHaveTextContent('the identifiers of the gauges the first answer listed');
    expect(source).toHaveTextContent('the two parameter codes (00060, streamflow, and 00065, gage height)');
    expect(source).toHaveTextContent('the last 3 days');
    expect(source).toHaveTextContent('and nothing else');
    expect(source).toHaveTextContent('No key, account or cookie is used');
    expect(source).toHaveTextContent('Nothing is stored');
    expect(source).toHaveTextContent('public domain');
    expect(new URL(OGC_BASE).host).toBe('api.waterdata.usgs.gov');
  });

  it('shows the notes from the start, so a value is never read without them', () => {
    render(<GaugePanel load={vi.fn()} clock={clock} />);
    const notes = [...document.querySelectorAll('[data-gauges-notes] li')].map((li) => li.textContent);
    expect(notes).toEqual([...GAUGE_NOTES]);
    expect(notes.join(' ')).toMatch(/datum/);
    expect(notes.join(' ')).toMatch(/Provisional/);
  });
});

describe('asking', () => {
  it('reads once when the button is pressed, with the clock and a signal, and says it is reading', async () => {
    let finish;
    const load = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    render(<GaugePanel load={load} clock={clock} />);
    await press();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0].now).toBe(NOW);
    expect(load.mock.calls[0][0].signal).toBeInstanceOf(AbortSignal);
    expect(screen.getByText('Reading the gauges…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeEnabled();
    await act(async () => { finish(await real()({ now: NOW })); });
    expect(await screen.findByText('7 of 12 gauges have a value from the last 48 h.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read the gauges' })).toBeEnabled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('makes the three requests of the real reader, all to the Survey, all GET, and none of them to anywhere else', async () => {
    const seen = [];
    const fetchImpl = vi.fn(async (url, init) => { seen.push({ url, init }); return fetchFor()(url); });
    render(<GaugePanel load={(options) => loadGauges({ fetchImpl, now: options.now, signal: options.signal })} clock={clock} />);
    await press();
    await screen.findByText(/gauges have a value/);
    expect(seen).toHaveLength(3);
    for (const { url, init } of seen) {
      expect(new URL(url).host).toBe('api.waterdata.usgs.gov');
      expect(init.credentials).toBe('omit');
      expect(init.method).toBeUndefined();
      expect(init.headers).toBeUndefined();
    }
  });
});

describe('the answer, from the real readings', () => {
  it('carries the count of gauges with a value from the last 48 hours beside how the rows divide, and when it was read', async () => {
    await renderRead();
    expect(document.querySelector('[data-gauges-count]')).toHaveTextContent('7 of 12 gauges have a value from the last 48 h.');
    expect(document.querySelector('[data-gauges-detail]')).toHaveTextContent('21 gauge-and-parameter rows: 11 reporting, 7 with a last reading older than 48 h, 3 readings with no value, 0 with a daily mean only.');
    expect(document.querySelector('[data-gauges-read]')).toHaveTextContent('Read from the U.S. Geological Survey at 2026-12-30 15:01:00 UTC');
    expect(document.querySelector('[data-gauges-result]')).toHaveAttribute('data-gauges-state', 'OK');
    expect(rows()).toHaveLength(21);
  });

  it('shows a live gauge with its name, identifier, type and position, its provisional reading and time, and its daily mean beside it under its own date', async () => {
    await renderRead();
    const r = row('USGS-50010500', FLOW);
    expect(cell(r, 'gauge')).toHaveTextContent('Rio Guajataca at Lares, PR');
    expect(cell(r, 'gauge')).toHaveTextContent('USGS-50010500');
    expect(cell(r, 'gauge')).toHaveTextContent('Stream');
    expect(cell(r, 'gauge')).toHaveTextContent('18.2976, -66.8734');
    expect(cell(r, 'parameter')).toHaveTextContent('Streamflow');
    expect(cell(r, 'latest')).toHaveTextContent('0.92 ft³/s');
    expect(cell(r, 'latest')).toHaveTextContent('2026-12-30 14:15:00 UTC (46 min before it was read)');
    expect(cell(r, 'latest').querySelector('[data-gauge-approval]')).toHaveTextContent('Provisional');
    expect(cell(r, 'daily')).toHaveTextContent('1.01 ft³/s');
    expect(cell(r, 'daily')).toHaveTextContent('mean for 2026-12-29');
    expect(cell(r, 'daily').querySelector('[data-gauge-approval]')).toHaveTextContent('Provisional');
    expect(cell(r, 'state')).toHaveTextContent('a value in the last 48 h');
    expect(r).toHaveAttribute('data-gauge-state', 'REPORTING');
    // the latest reading and the daily mean are different statistics: two cells, never one number
    expect(cell(r, 'latest')).not.toHaveTextContent('1.01');
    expect(cell(r, 'daily')).not.toHaveTextContent('0.92');
  });

  it('labels the two columns as different statistics', async () => {
    await renderRead();
    const heads = [...document.querySelectorAll('[data-gauges-table] thead th')].map((th) => th.textContent);
    expect(heads).toEqual(['Gauge', 'Parameter', 'Latest reading', 'Daily mean (a different statistic)', 'State']);
  });

  it('shows a gage height in feet, and a lake\'s as the hundreds of feet it is', async () => {
    await renderRead();
    expect(cell(row('USGS-50010500', STAGE), 'latest')).toHaveTextContent('7.86 ft');
    expect(cell(row('USGS-182827067040500', STAGE), 'latest')).toHaveTextContent('404.88 ft');
    expect(cell(row('USGS-182827067040500', STAGE), 'gauge')).toHaveTextContent('Lake, Reservoir, Impoundment');
  });

  it('shows a gauge that stopped reporting as silent with its last value and time, and says nothing of why', async () => {
    await renderRead();
    const r = row('USGS-50075000', FLOW);
    expect(r).toHaveAttribute('data-gauge-state', 'SILENT');
    expect(cell(r, 'latest')).toHaveTextContent('6.44 ft³/s');
    expect(cell(r, 'latest')).toHaveTextContent('2025-07-16 14:30:00 UTC (532 days before it was read)');
    expect(cell(r, 'daily')).toHaveTextContent('no daily mean in the last 3 days');
    expect(cell(r, 'state')).toHaveTextContent('last reading older than 48 h');
    expect(r.textContent).not.toMatch(/fail|broken|fault|out of service|offline|dead/i);
  });

  it('shows a reading with no value as no value, with the service\'s qualifier, and never as 0', async () => {
    await renderRead();
    const r = row('USGS-50106100', FLOW);
    expect(r).toHaveAttribute('data-gauge-state', 'NO_VALUE');
    expect(cell(r, 'latest')).toHaveTextContent('no value');
    expect(cell(r, 'latest')).toHaveTextContent('qualifier: EQUIP');
    expect(cell(r, 'daily')).toHaveTextContent('no value');
    expect(cell(r, 'daily')).toHaveTextContent('mean for 2026-12-29');
    expect(cell(r, 'daily')).toHaveTextContent('qualifier: EQUIP');
    expect(cell(r, 'latest').textContent).not.toMatch(/(^|[^\d.])0(\.0+)?\s*ft/);
    expect(cell(r, 'state')).toHaveTextContent('reading with no value');
  });

  it('shows the live series of a parameter that has two, and lists the other one beside it as the old series it is', async () => {
    await renderRead();
    const r = row('USGS-50011000', FLOW);
    expect(cell(r, 'latest')).toHaveTextContent('47.4 ft³/s');
    const other = r.querySelector('[data-gauge-other-series]');
    expect(other).toHaveTextContent('Another series of this gauge and parameter');
    expect(other).toHaveTextContent('69.0 ft³/s, 2010-10-01 03:45:00 UTC (5934 days 11 h before it was read), Approved');
    expect(row('USGS-50011000', STAGE).querySelector('[data-gauge-other-series]')).toBeNull();
  });

  it('shows an approved value as approved with its qualifier, and does not call it current', async () => {
    await renderRead();
    const r = row('USGS-50031200', FLOW);
    expect(cell(r, 'latest').querySelector('[data-gauge-approval]')).toHaveTextContent('Approved');
    expect(cell(r, 'latest')).toHaveTextContent('134 ft³/s');
    expect(cell(r, 'latest')).toHaveTextContent('qualifier: ESTIMATED');
    expect(cell(r, 'state')).toHaveTextContent('last reading older than 48 h');
  });

  it('gives the table a caption and column headers, and each row a row header', async () => {
    await renderRead();
    const table = document.querySelector('[data-gauges-table]');
    expect(screen.getByRole('table')).toBe(table);
    expect(table.querySelector('caption')).toHaveTextContent('Gauges of Puerto Rico');
    expect([...table.querySelectorAll('thead th')].every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    expect(rows().every((r) => r.querySelector('th[scope="row"]'))).toBe(true);
  });

  it('shows an approval it does not know as not recognised, with why it is not treated as approved, and shows no such note on a label it knows', async () => {
    const latest = JSON.parse(JSON.stringify(usg.latest));
    latest.features.find((f) => f.properties.monitoring_location_id === 'USGS-50010500' && f.properties.parameter_code === FLOW).properties.approval_status = 'Estimated';
    await renderRead({ latest });
    const odd = cell(row('USGS-50010500', FLOW), 'latest');
    expect(odd.querySelector('[data-gauge-approval]')).toHaveTextContent('Approval “Estimated” not recognised');
    expect(odd.querySelector('[data-gauge-approval]')).toHaveAttribute('data-approval', 'UNKNOWN');
    expect(odd).toHaveTextContent('not treated as approved');
    const known = cell(row('USGS-50010500', STAGE), 'latest');
    expect(known.querySelector('[data-gauge-approval]')).toHaveAttribute('data-approval', 'PROVISIONAL');
    expect(known).not.toHaveTextContent('not treated as approved');
    expect(cell(row('USGS-50031200', FLOW), 'latest')).not.toHaveTextContent('not treated as approved');
  });

  it('has no note when every read was whole', async () => {
    await renderRead();
    expect(document.querySelectorAll('[data-gauges-read-note]')).toHaveLength(0);
  });
});

describe('finding rows', () => {
  const field = (label) => screen.getByLabelText(label);
  const shownCount = () => document.querySelector('[data-gauges-shown]').textContent;

  it('filters by text, parameter and state in this browser, asks for nothing, and says how many rows are shown', async () => {
    const { load } = await renderRead();
    expect(shownCount()).toBe('Showing all 21 rows.');
    fireEvent.change(field('Find a gauge'), { target: { value: 'guajataca' } });
    expect(rows()).toHaveLength(4);
    expect(shownCount()).toBe('Showing 4 of 21 rows.');
    fireEvent.change(field('Parameter'), { target: { value: STAGE } });
    expect(rows().map((r) => r.getAttribute('data-gauge-row')).sort()).toEqual(['USGS-50010500-00065', 'USGS-50011000-00065']);
    fireEvent.change(field('Find a gauge'), { target: { value: '' } });
    fireEvent.change(field('Parameter'), { target: { value: '' } });
    fireEvent.change(field('State'), { target: { value: 'SILENT' } });
    expect(rows()).toHaveLength(7);
    expect(rows().every((r) => r.getAttribute('data-gauge-state') === 'SILENT')).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('says no row matches, rather than showing an empty table', async () => {
    await renderRead();
    fireEvent.change(field('Find a gauge'), { target: { value: 'no such gauge' } });
    expect(rows()).toHaveLength(0);
    expect(shownCount()).toBe('No row matches.');
    expect(document.querySelector('[data-gauges-table]')).toBeNull();
  });

  it('puts the newest reading first when asked', async () => {
    await renderRead();
    fireEvent.change(field('Order'), { target: { value: 'newest' } });
    const times = rows().map((r) => Date.parse(r.getAttribute('data-gauge-time')));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(rows()[0].getAttribute('data-gauge-time')).toBe('2026-12-30T14:45:00.000Z');
    expect(rows()).toHaveLength(21);
  });

  it('keeps what was typed when the readings are read again, and applies it to the new answer', async () => {
    await renderRead();
    fireEvent.change(field('Find a gauge'), { target: { value: 'guajataca' } });
    await press();
    expect(await screen.findByText('Showing 4 of 21 rows.')).toBeInTheDocument();
    expect(field('Find a gauge')).toHaveValue('guajataca');
  });
});

describe('when a read fails or falls short', () => {
  it('shows no row and no count when the latest read fails, says a failed read is not "0 gauges reporting", and offers to read again', async () => {
    const { load } = await renderRead({ latest: failWith(503, 'Service Unavailable') });
    const box = document.querySelector('[data-gauges-unavailable]');
    expect(box).toHaveAttribute('role', 'alert');
    expect(box).toHaveTextContent('The gauge readings could not be read.');
    expect(box).toHaveTextContent('The service answered HTTP 503 Service Unavailable.');
    expect(box).toHaveTextContent('a read that failed is not “0 gauges reporting”');
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-gauges-count]')).toBeNull();
    expect(document.querySelector('[data-gauges-table]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Read the gauges' })).toBeEnabled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('SYNTHETIC: says what a 429 asks for, and does not retry', async () => {
    const { load } = await renderRead({ latest: failWith(429, 'Too Many Requests', { 'retry-after': '30' }) });
    const box = document.querySelector('[data-gauges-unavailable]');
    expect(box).toHaveTextContent('The service says there have been too many requests.');
    expect(box).toHaveTextContent('It asked for 30 seconds before another request');
    expect(box).toHaveTextContent('Nothing was retried');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('SYNTHETIC: says an answer of another shape is not "0 gauges reporting" either', async () => {
    await renderRead({ latest: { type: 'FeatureCollection' } });
    expect(document.querySelector('[data-gauges-unavailable]')).toHaveTextContent('a shape this page does not read');
    expect(rows()).toHaveLength(0);
  });

  it('shows a read that was rejected with nothing at all as unavailable too, and does not fail itself on it', async () => {
    for (const nothing of [null, undefined, 'a string', new Error('')]) {
      const view = render(<GaugePanel load={() => Promise.reject(nothing)} clock={clock} />);
      await press();
      expect(document.querySelector('[data-gauges-unavailable]')).toHaveTextContent('The gauge readings could not be read.');
      expect(document.querySelector('[data-gauges-unavailable]')).toHaveTextContent('The gauges could not be read.');
      view.unmount();
    }
  });

  it('shows a read that threw as unavailable too, with what it said, and not as a blank or a zero', async () => {
    render(<GaugePanel load={async () => { throw new Error('down'); }} clock={clock} />);
    await press();
    const box = document.querySelector('[data-gauges-unavailable]');
    expect(box).toHaveTextContent('The gauge readings could not be read.');
    expect(box).toHaveTextContent('down');
    expect(document.querySelector('[data-gauges-count]')).toBeNull();
  });

  it('still shows the latest readings when only the daily read fails, and says the daily means were not read', async () => {
    await renderRead({ daily: failWith(500, 'Internal Server Error') });
    expect(rows()).toHaveLength(21);
    expect(cell(row('USGS-50010500', FLOW), 'latest')).toHaveTextContent('0.92 ft³/s');
    expect(cell(row('USGS-50010500', FLOW), 'daily')).toHaveTextContent('daily means not read: The service answered HTTP 500 Internal Server Error.');
    expect(document.querySelector('[data-gauges-read-note="daily-failed"]')).toHaveTextContent('The daily means were not read');
  });

  it('still shows the rows by identifier when the names read fails, and says the names were not read', async () => {
    await renderRead({ names: failWith(500, 'Internal Server Error') });
    expect(rows()).toHaveLength(21);
    expect(cell(row('USGS-50010500', FLOW), 'gauge')).toHaveTextContent('name not read (USGS-50010500)');
    expect(cell(row('USGS-50010500', FLOW), 'gauge')).toHaveTextContent('type not given');
    expect(document.querySelector('[data-gauges-read-note="names-failed"]')).toHaveTextContent('every gauge is shown by its identifier');
  });

  it('says when the service gave no name for some gauges, and shows them by identifier', async () => {
    const names = JSON.parse(JSON.stringify(usg.names));
    names.features = names.features.filter((f) => f.properties.id !== 'USGS-50075000');
    await renderRead({ names });
    expect(cell(row('USGS-50075000', FLOW), 'gauge')).toHaveTextContent('name not read (USGS-50075000)');
    expect(document.querySelector('[data-gauges-read-note="names-missing"]')).toHaveTextContent('The service gave no name for 1 gauge');
  });

  it('says a list that is as long as its limit may be cut short', async () => {
    const latest = JSON.parse(JSON.stringify(usg.latest));
    const base = latest.features[0];
    latest.features = Array.from({ length: 1000 }, (_, i) => ({ ...base, properties: { ...base.properties, monitoring_location_id: `USGS-${String(50000000 + i)}`, time_series_id: `s${i}` } }));
    await renderRead({ latest, daily: empty, names: empty });
    const note = document.querySelector('[data-gauges-read-note="latest-truncated"]');
    expect(note).toHaveTextContent('exactly as long as the limit asked for (1000)');
    expect(document.querySelector('[data-gauges-count]')).toBeInTheDocument();
  });

  it('says that zero gauges is an answer when the service gave one, and shows no table', async () => {
    await renderRead({ latest: empty, daily: empty });
    expect(document.querySelector('[data-gauges-count]')).toHaveTextContent('The service listed no gauge for this question. That is an answer it gave, not a missing one.');
    expect(document.querySelector('[data-gauges-table]')).toBeNull();
    expect(document.querySelector('[data-gauges-unavailable]')).toBeNull();
  });
});

describe('reading again', () => {
  const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };

  it('lets a stalled read be asked again: the new read cancels the old one, and the old one\'s late answer is dropped', async () => {
    const pending = [];
    const load = vi.fn((options) => new Promise((resolve) => { pending.push({ options, resolve }); }));
    render(<GaugePanel load={load} clock={clock} />);
    await press();
    await press();
    expect(pending).toHaveLength(2);
    expect(pending[0].options.signal.aborted).toBe(true);
    expect(pending[1].options.signal.aborted).toBe(false);
    const newer = await real()({ now: NOW });
    const older = await real({ latest: empty, daily: empty })({ now: NOW });
    await act(async () => { pending[1].resolve(newer); });
    await act(async () => { pending[0].resolve(older); });
    expect(await screen.findByText('7 of 12 gauges have a value from the last 48 h.')).toBeInTheDocument();
    expect(screen.queryByText(/The service listed no gauge/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Read the gauges' })).toBeEnabled();
  });

  it('keeps saying a read is out while a newer one is, when the older one ends first', async () => {
    const pending = [];
    const load = vi.fn((options) => new Promise((resolve) => { pending.push({ options, resolve }); }));
    render(<GaugePanel load={load} clock={clock} />);
    await press();
    await press();
    await act(async () => { pending[0].resolve(await real()({ now: NOW })); });
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeInTheDocument();
    expect(document.querySelector('[data-gauges-result]')).toBeNull();
    await act(async () => { pending[1].resolve(await real()({ now: NOW })); });
    expect(await screen.findByRole('button', { name: 'Read the gauges' })).toBeInTheDocument();
    expect(document.querySelector('[data-gauges-result]')).not.toBeNull();
  });

  it('does not blank the answer on the page while the next read is out', async () => {
    const second = deferred();
    const first = await real()({ now: NOW });
    const load = vi.fn().mockResolvedValueOnce(first).mockReturnValueOnce(second.promise);
    render(<GaugePanel load={load} clock={clock} />);
    await press();
    expect(rows()).toHaveLength(21);
    await press();
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeInTheDocument();
    expect(rows()).toHaveLength(21);
    expect(screen.queryByText('Reading the gauges…')).toBeNull();
    await act(async () => { second.resolve(first); });
  });

  it('replaces the answer with the new one, which can be a failure', async () => {
    const load = vi.fn().mockResolvedValueOnce(await real()({ now: NOW })).mockResolvedValueOnce(await real({ latest: failWith(503, 'Service Unavailable') })({ now: NOW }));
    render(<GaugePanel load={load} clock={clock} />);
    await press();
    expect(rows()).toHaveLength(21);
    await press();
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-gauges-unavailable]')).not.toBeNull();
  });

  it('cancels the read in flight, and sets nothing when its answer arrives after the panel is gone', async () => {
    let finish;
    let signal;
    const load = vi.fn((options) => { signal = options.signal; return new Promise((resolve) => { finish = resolve; }); });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<GaugePanel load={load} clock={clock} />);
    await press();
    unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { finish(await real()({ now: NOW })); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('does not show a failure for a read it cancelled itself', async () => {
    const load = vi.fn(({ signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); }));
    const { unmount } = render(<GaugePanel load={load} clock={clock} />);
    await press();
    unmount();
    expect(document.querySelector('[data-gauges-unavailable]')).toBeNull();
  });

  it('under StrictMode asks nothing at all until the button is pressed, and then once', async () => {
    const load = vi.fn(async () => real()({ now: NOW }));
    render(<React.StrictMode><GaugePanel load={load} clock={clock} /></React.StrictMode>);
    expect(load).not.toHaveBeenCalled();
    await press();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('accessibility', () => {
  it('has no detectable violations before a read, with an answer, with a failed read, and with no gauge', async () => {
    const before = render(<GaugePanel load={vi.fn()} clock={clock} />);
    expect(await axe(before.container)).toHaveNoViolations();
    before.unmount();
    const { container, unmount } = await renderRead();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.change(screen.getByLabelText('Find a gauge'), { target: { value: 'no such gauge' } });
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const failed = await renderRead({ latest: failWith(503, 'Service Unavailable') });
    expect(await axe(failed.container)).toHaveNoViolations();
    failed.unmount();
    const none = await renderRead({ latest: empty, daily: empty });
    expect(await axe(none.container)).toHaveNoViolations();
  });

  it('has an aria-live region for the answer, and a labelled section', () => {
    render(<GaugePanel load={vi.fn()} clock={clock} />);
    expect(document.querySelector('[data-gauges-live]')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('region', { name: 'Stream and lake gauges' })).toBeInTheDocument();
  });
});
