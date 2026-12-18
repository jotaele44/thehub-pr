import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import nws from '@/environment/fixtures/nwsObservations.json';
import { loadObservation, loadStations, observationUrl } from '@/environment/weather';
import StationRegistry from './StationRegistry';

// P7-C (FDX-042, 044): the station registry, driven with the REAL list of stations and the REAL reports frozen from the National Weather Service, through the real reader.
const NOW = new Date(nws.retrievedAt);
const clock = () => NOW;
const answer = (body) => ({ ok: true, status: 200, json: async () => body });
const NO_REPORT_ID = nws.noObservation.url.match(/stations\/([^/]+)\/observations/)[1];
const latestTable = Object.fromEntries(Object.entries(nws.latest).filter(([, v]) => v.status === 200).map(([id, v]) => [observationUrl(id), v.answer]));
const fetchReports = async (url) => {
  if (url === nws.noObservation.url) return { ok: false, status: 404, statusText: 'Not Found', json: async () => nws.noObservation.answer };
  if (!(url in latestTable)) throw new Error(`unexpected request ${url}`);
  return answer(latestTable[url]);
};
const realLoadReport = () => vi.fn((id, options) => loadObservation(id, { fetchImpl: fetchReports, now: options?.now ?? NOW, signal: options?.signal }));
const realList = () => loadStations({ fetchImpl: async () => answer(nws.stations) });
const toggle = () => document.querySelector('[data-registry-toggle]');
const openRegistry = () => act(async () => { fireEvent.click(toggle()); });
const setup = async (overrides = {}) => {
  const list = overrides.list ?? await realList();
  const loadReport = overrides.loadReport ?? realLoadReport();
  const view = render(<StationRegistry list={list} loadReport={loadReport} clock={clock} />);
  if (!overrides.closed) await openRegistry();
  return { list, loadReport, ...view };
};
const rows = () => [...document.querySelectorAll('[data-registry-row]')];
const row = (id) => document.querySelector(`[data-registry-row="${id}"]`);
const check = (id) => document.querySelector(`[data-registry-check="${id}"]`);
const flag = (id, key) => check(id).querySelector(`[data-registry-flag="${key}"]`);
const press = async (id) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name: `Check ${id}` })); }); };
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const rawStation = (id) => nws.stations.features.find((f) => f.properties.stationIdentifier === id);

describe('the registry before anything is checked', () => {
  it('is closed, says how many stations it holds, puts none of them on the page, and asks for nothing', async () => {
    const { loadReport } = await setup({ closed: true });
    expect(toggle()).toHaveTextContent('Station registry (157 listed)');
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(document.getElementById(toggle().getAttribute('aria-controls')).hidden).toBe(true);
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-registry-about]')).toBeNull();
    expect(loadReport).not.toHaveBeenCalled();
    await openRegistry();
    expect(document.getElementById(toggle().getAttribute('aria-controls')).hidden).toBe(false);
  });

  it('opens and closes with its button, which says which it is and what it controls, and keeps what was checked when it is closed and opened again', async () => {
    const { loadReport } = await setup({ closed: true });
    await openRegistry();
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(toggle().getAttribute('aria-controls'))).not.toBeNull();
    expect(rows()).toHaveLength(157);
    await press('TJSJ');
    await act(async () => { fireEvent.click(toggle()); });
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(rows()).toHaveLength(0);
    await openRegistry();
    expect(check('TJSJ')).not.toBeNull();
    expect(loadReport).toHaveBeenCalledTimes(1);
  });

  it('says what it is and what it is not, before the table', async () => {
    await setup();
    const about = document.querySelector('[data-registry-about]');
    expect(about).toHaveTextContent('the stations the National Weather Service lists for Puerto Rico');
    expect(about).toHaveTextContent('Instruments are not covered by any source read');
    expect(about).toHaveTextContent('A check reads the latest report of one station');
    expect(about).toHaveTextContent('screening rules of this page, not findings about an instrument');
    expect(about).toHaveTextContent('Nothing is polled and nothing is stored');
  });

  it('lists the 157 real stations, each as the list gives it, with the instrument not covered and the availability not read, never blank', async () => {
    await setup();
    expect(rows()).toHaveLength(157);
    const tjsj = row('TJSJ');
    expect(tjsj).toHaveTextContent('San Juan, Luis Munoz Marin International Airport');
    expect(tjsj).toHaveTextContent('OTHER-MTR');
    const [lon, lat] = rawStation('TJSJ').geometry.coordinates;
    expect(tjsj).toHaveTextContent(`${lat.toFixed(4)}, ${lon.toFixed(4)}`);
    expect(tjsj).toHaveTextContent('3.0 m (as the list gives it)');
    expect(tjsj).toHaveTextContent('America/Puerto_Rico');
    for (const r of rows()) {
      expect(r.querySelector('[data-registry-instrument]')).toHaveTextContent('not covered by any source read');
      expect(r.querySelector('[data-registry-availability]')).toHaveTextContent('not read');
      for (const cell of r.querySelectorAll('td')) expect(cell.textContent.trim().length).toBeGreaterThan(0);
    }
  });

  it('writes a buoy that has no provider as having none, and its elevation of 0 as 0 and not as missing', async () => {
    await setup();
    const buoy = row('41053');
    expect(buoy).toHaveTextContent('no provider given');
    expect(buoy).toHaveTextContent('0.0 m (as the list gives it)');
    expect(buoy).not.toHaveTextContent('elevation not given');
  });

  it('has a table with a caption, headed columns and a row header for each station', async () => {
    await setup();
    const table = document.querySelector('[data-registry-table]');
    expect(table.querySelector('caption')).toHaveTextContent('Stations of Puerto Rico as the Weather Service lists them');
    expect([...table.querySelectorAll('thead th')].map((h) => h.textContent)).toEqual(['Station', 'Provider', 'Position', 'Elevation', 'Time zone', 'Instrument', 'Availability', 'Quality']);
    for (const r of rows()) expect(r.querySelector('th[scope="row"]')).not.toBeNull();
  });
});

describe('the filters', () => {
  const count = () => document.querySelector('[data-registry-count]');

  it('finds a station by text, says how many are shown of how many, and sends nothing', async () => {
    const { loadReport } = await setup();
    expect(count()).toHaveTextContent('Showing 157 of 157 stations.');
    fireEvent.change(screen.getByLabelText('Find a station'), { target: { value: 'tjsj' } });
    expect(count()).toHaveTextContent('Showing 1 of 157 stations.');
    expect(rows().map((r) => r.getAttribute('data-registry-row'))).toEqual(['TJSJ']);
    fireEvent.change(screen.getByLabelText('Find a station'), { target: { value: 'airport' } });
    // by the raw list: three station names contain the word (the name of TJIG, San Juan's Fernando Luis Ribas Dominicci, does not)
    const airports = rows().map((r) => r.getAttribute('data-registry-row')).sort();
    expect(airports).toEqual(['TJBQ', 'TJPS', 'TJSJ']);
    expect(nws.stations.features.filter((f) => /airport/i.test(f.properties.name ?? ''))).toHaveLength(3);
    expect(count()).toHaveTextContent('Showing 3 of 157 stations.');
    fireEvent.change(screen.getByLabelText('Find a station'), { target: { value: '' } });
    expect(count()).toHaveTextContent('Showing 157 of 157 stations.');
    expect(loadReport).not.toHaveBeenCalled();
  });

  it('tells the person, at the field, that the filter is applied in this browser and sends nothing', async () => {
    await setup();
    const input = screen.getByLabelText('Find a station');
    const hint = document.getElementById(input.getAttribute('aria-describedby'));
    expect(hint).toHaveTextContent('By identifier or name. Nothing is sent: the list is filtered in this browser.');
  });

  it('offers each provider with how many stations it holds, and filters by it', async () => {
    await setup();
    const select = screen.getByLabelText('Provider');
    const options = [...select.querySelectorAll('option')].map((o) => o.textContent);
    expect(options[0]).toBe('Every provider (157)');
    expect(options).toContain('APRSWXNET (58)');
    expect(options).toContain('HADS (53)');
    expect(options).toContain('No provider given (21)');
    fireEvent.change(select, { target: { value: 'HADS' } });
    expect(count()).toHaveTextContent('Showing 53 of 157 stations.');
    expect(rows()).toHaveLength(53);
    fireEvent.change(select, { target: { value: '__none__' } });
    expect(rows()).toHaveLength(21);
    expect(row('41053')).not.toBeNull();
  });

  it('asks for the text and the provider together, and says plainly when no station matches', async () => {
    await setup();
    fireEvent.change(screen.getByLabelText('Provider'), { target: { value: 'OTHER-MTR' } });
    fireEvent.change(screen.getByLabelText('Find a station'), { target: { value: 'ponce' } });
    expect(rows().map((r) => r.getAttribute('data-registry-row'))).toEqual(['TJPS']);
    fireEvent.change(screen.getByLabelText('Find a station'), { target: { value: 'zzz' } });
    expect(count()).toHaveTextContent('Showing 0 of 157 stations.');
    expect(rows()).toHaveLength(0);
    expect(document.querySelector('[data-registry-none]')).toHaveTextContent('No station matches.');
  });

  it('says when the list is the first of what the service has, and counts its providers of those', async () => {
    const list = { ...(await realList()), state: 'TRUNCATED' };
    await setup({ list });
    expect(count()).toHaveTextContent('Showing 157 of the first 157 stations the service listed (it has more than this page limit reads).');
    expect(toggle()).toHaveTextContent('Station registry (the first 157 listed)');
    expect([...screen.getByLabelText('Provider').querySelectorAll('option')][0]).toHaveTextContent('Every provider (157 of those retrieved)');
  });
});

describe('a check of one station', () => {
  it('reads that station once, with the moment of the read and a way to cancel it, and shows what was found and the six flags', async () => {
    const { loadReport } = await setup();
    await press('TJPS');
    expect(loadReport).toHaveBeenCalledTimes(1);
    expect(loadReport.mock.calls[0][0]).toBe('TJPS');
    expect(loadReport.mock.calls[0][1].now).toBe(NOW);
    expect(loadReport.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(row('TJPS').querySelector('[data-registry-availability]')).toHaveTextContent('report found');
    const section = check('TJPS');
    expect(section).toHaveTextContent('Observed 2026-12-15');
    expect([...section.querySelectorAll('[data-registry-flag]')].map((f) => f.getAttribute('data-registry-flag'))).toEqual(
      ['SOURCE_QC', 'NOT_REPORTED', 'STALE', 'DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION', 'CALIBRATION'],
    );
  });

  it('flags the dew point of Ponce with the values as the report gave them and the limit, and does not correct them', async () => {
    await setup();
    await press('TJPS');
    const f = flag('TJPS', 'DEW_POINT_DEPRESSION');
    expect(f).toHaveAttribute('data-flag-status', 'FLAGGED');
    expect(f).toHaveTextContent('Dew point far below the temperature');
    expect(f).toHaveTextContent('flagged by this page\'s rule');
    expect(f.textContent).toMatch(/The dew point \(-3\d\.0 °C \(-2\d\.\d °F\)\) is \d\d\.\d °C below the temperature \(\d\d\.\d °C \(\d\d\.\d °F\)\), more than 25 °C\./);
    expect(flag('TJPS', 'DEW_POINT_ABOVE_TEMPERATURE')).toHaveAttribute('data-flag-status', 'CLEAR');
  });

  it('does not flag a station whose report is in order, and does not call it verified', async () => {
    await setup();
    await press('TJSJ');
    expect(flag('TJSJ', 'DEW_POINT_DEPRESSION')).toHaveAttribute('data-flag-status', 'CLEAR');
    expect(flag('TJSJ', 'DEW_POINT_DEPRESSION')).toHaveTextContent('not flagged by this rule');
    expect(check('TJSJ').textContent).not.toMatch(/verified by this page|is good|is correct|is reliable/i);
    expect(check('TJSJ')).toHaveTextContent('Flags are screening rules of this page, not findings about an instrument, and a flag that is not raised is not a verification.');
  });

  it('always says that calibration is not covered by any source read, and shows how each flag was decided on request', async () => {
    await setup();
    await press('TJSJ');
    const calibration = flag('TJSJ', 'CALIBRATION');
    expect(calibration).toHaveAttribute('data-flag-status', 'NOT_COVERED');
    expect(calibration).toHaveTextContent('not covered by any source read');
    for (const f of check('TJSJ').querySelectorAll('[data-registry-flag]')) {
      const how = f.querySelector('details');
      expect(how, f.getAttribute('data-registry-flag')).not.toBeNull();
      expect(how.querySelector('summary')).toHaveTextContent('How this is decided');
      expect(how.textContent.length).toBeGreaterThan(40);
    }
    expect(flag('TJSJ', 'DEW_POINT_DEPRESSION').querySelector('details')).toHaveTextContent('not a finding about the instrument');
  });

  it('says in the service\'s terms that a station has no report, and checks nothing', async () => {
    await setup();
    await press(NO_REPORT_ID);
    expect(row(NO_REPORT_ID).querySelector('[data-registry-availability]')).toHaveTextContent('no report');
    const section = check(NO_REPORT_ID);
    expect(section).toHaveTextContent('The service returned Not Found for this station’s latest report: there is no report to check.');
    for (const key of ['SOURCE_QC', 'NOT_REPORTED', 'STALE', 'DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION']) {
      expect(flag(NO_REPORT_ID, key)).toHaveAttribute('data-flag-status', 'NOT_CHECKED');
      expect(flag(NO_REPORT_ID, key)).toHaveTextContent('Not checked: no report was read.');
    }
    expect(flag(NO_REPORT_ID, 'CALIBRATION')).toHaveAttribute('data-flag-status', 'NOT_COVERED');
  });

  it('shows no value when the read fails, and says why', async () => {
    const loadReport = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await setup({ loadReport });
    await press('TJSJ');
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('read failed');
    expect(check('TJSJ')).toHaveTextContent('The read failed (Failed to fetch): nothing is shown as a value.');
    expect(flag('TJSJ', 'STALE')).toHaveAttribute('data-flag-status', 'NOT_CHECKED');
  });

  it('shows the station checked in the table while it is being read, and keeps the button usable', async () => {
    const d = deferred();
    const loadReport = vi.fn(() => d.promise);
    await setup({ loadReport });
    await press('TJSJ');
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('reading…');
    expect(check('TJSJ')).toHaveTextContent('Reading the latest report…');
    expect(check('TJSJ').querySelector('[data-registry-flag]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Check TJSJ' })).toBeEnabled();
    await act(async () => { d.resolve(await realLoadReport()('TJSJ')); });
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('report found');
  });

  it('checks two stations with one read each and shows both', async () => {
    const { loadReport } = await setup();
    await press('TJSJ');
    await press('TJPS');
    expect(loadReport).toHaveBeenCalledTimes(2);
    expect(loadReport.mock.calls.map((c) => c[0])).toEqual(['TJSJ', 'TJPS']);
    expect(check('TJSJ')).not.toBeNull();
    expect(check('TJPS')).not.toBeNull();
    // the checks stand in the order they were pressed, whatever the order of the list; a second check of one of them moves nothing
    const order = () => [...document.querySelectorAll('[data-registry-check]')].map((el) => el.getAttribute('data-registry-check'));
    expect(order()).toEqual(['TJSJ', 'TJPS']);
    await press('TJSJ');
    expect(order()).toEqual(['TJSJ', 'TJPS']);
    await press('TJBQ');
    expect(order()).toEqual(['TJSJ', 'TJPS', 'TJBQ']);
  });

  it('shows no check of a station that the list no longer holds, and does not fail', async () => {
    const list = await realList();
    const loadReport = realLoadReport();
    const view = render(<StationRegistry list={list} loadReport={loadReport} clock={clock} />);
    await openRegistry();
    await press('TJSJ');
    await press('TJPS');
    expect(check('TJSJ')).not.toBeNull();
    const fewer = { ...list, stations: list.stations.filter((s) => s.id !== 'TJSJ') };
    view.rerender(<StationRegistry list={fewer} loadReport={loadReport} clock={clock} />);
    expect(check('TJSJ')).toBeNull();
    expect(check('TJPS')).not.toBeNull();
    expect(rows()).toHaveLength(156);
  });

  it('answers a second check of the same station with the second read only: the first is cancelled and its late answer is dropped', async () => {
    const first = deferred();
    const second = deferred();
    const answers = [first, second];
    const signals = [];
    const loadReport = vi.fn((id, options) => { signals.push(options.signal); return answers[loadReport.mock.calls.length - 1].promise; });
    await setup({ loadReport });
    await press('TJSJ');
    await press('TJSJ');
    expect(loadReport).toHaveBeenCalledTimes(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    const real = await realLoadReport()('TJSJ');
    const older = { state: 'NO_REPORT', observation: null, assessment: null }; // looks different on the page if it is ever shown
    await act(async () => { second.resolve(real); });
    await act(async () => { first.resolve(older); });
    expect(check('TJSJ')).toHaveTextContent('Observed');
    expect(check('TJSJ').textContent).not.toContain('there is no report to check');
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('report found');
    expect(document.querySelectorAll('[data-registry-check="TJSJ"]')).toHaveLength(1);
  });

  it('clears the checks, cancels the reads still out, and drops an answer that arrives afterwards', async () => {
    const d = deferred();
    const signals = [];
    const loadReport = vi.fn((id, options) => { signals.push(options.signal); return d.promise; });
    await setup({ loadReport });
    await press('TJSJ');
    fireEvent.click(screen.getByRole('button', { name: 'Clear the checks' }));
    expect(signals[0].aborted).toBe(true);
    expect(check('TJSJ')).toBeNull();
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('not read');
    await act(async () => { d.resolve(await realLoadReport()('TJSJ')); });
    expect(check('TJSJ')).toBeNull();
    expect(row('TJSJ').querySelector('[data-registry-availability]')).toHaveTextContent('not read');
  });

  it('cancels a read that is still out when the registry goes away, and does not write to a page that is gone', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const d = deferred();
    const signals = [];
    const loadReport = vi.fn((id, options) => { signals.push(options.signal); return d.promise; });
    const { unmount } = await setup({ loadReport });
    await press('TJSJ');
    unmount();
    expect(signals[0].aborted).toBe(true);
    await act(async () => { d.resolve(await realLoadReport()('TJSJ')); });
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('offers no clear button until there is something to clear', async () => {
    await setup();
    expect(screen.queryByRole('button', { name: 'Clear the checks' })).toBeNull();
    await press('TJSJ');
    expect(screen.getByRole('button', { name: 'Clear the checks' })).toBeInTheDocument();
  });
});

describe('a registry that cannot be shown', () => {
  it('shows nothing when there is no list of stations', async () => {
    const { container } = render(<StationRegistry list={null} loadReport={vi.fn()} clock={clock} />);
    expect(container).toBeEmptyDOMElement();
    const { container: c2 } = render(<StationRegistry list={{ state: 'UNAVAILABLE', reason: 'x', stations: null }} loadReport={vi.fn()} clock={clock} />);
    expect(c2).toBeEmptyDOMElement();
  });
});

describe('the registry as a page', () => {
  it('has no accessibility violations, closed or open, with a check on show', async () => {
    const { container } = await setup({ closed: true });
    expect(await axe(container)).toHaveNoViolations();
    await openRegistry();
    expect(await axe(container)).toHaveNoViolations();
    await press('TJPS');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names each button for the station it checks, so a list of 157 buttons is not 157 buttons called Check', async () => {
    await setup();
    for (const r of rows().slice(0, 20)) {
      const id = r.getAttribute('data-registry-row');
      expect(within(r).getByRole('button', { name: `Check ${id}` })).toBeInTheDocument();
    }
  });
});
