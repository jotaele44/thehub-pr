import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import nws from '@/environment/fixtures/nwsObservations.json';
import { WEATHER_NOTES, loadObservation, loadStations, observationUrl } from '@/environment/weather';
import WeatherPanel from './WeatherPanel';

// P7-B: the weather panel. It is driven with results made from the REAL frozen answers of the National Weather Service, so what it shows is checked against real data.
const NOW = new Date(nws.retrievedAt);
const clock = () => NOW;
const answer = (body) => ({ ok: true, status: 200, json: async () => body });
const fetchFor = (overrides = {}) => async (url) => {
  const table = { 'https://api.weather.gov/stations?state=PR&limit=500': nws.stations, ...Object.fromEntries(Object.entries(nws.latest).filter(([, v]) => v.status === 200).map(([id, v]) => [observationUrl(id), v.answer])), ...overrides };
  if (!(url in table)) throw new Error(`unexpected request ${url}`);
  const a = table[url];
  return typeof a === 'function' ? a() : answer(a);
};
const report = (id, overrides) => loadObservation(id, { fetchImpl: fetchFor(overrides), now: NOW });
const stationsResult = () => loadStations({ fetchImpl: fetchFor() });
const realLoaders = (overrides) => ({
  loadReport: vi.fn((id, options) => loadObservation(id, { fetchImpl: fetchFor(overrides), now: options?.now ?? NOW, signal: options?.signal })),
  loadList: vi.fn((options) => loadStations({ fetchImpl: fetchFor(overrides), signal: options?.signal })),
});
const row = (key) => document.querySelector(`[data-weather-quantity="${key}"]`);
const readButton = () => screen.getByRole('button', { name: /Read the report|Reading… \(read again\)/ });
const renderReal = (overrides) => {
  const loaders = realLoaders(overrides);
  render(<WeatherPanel {...loaders} clock={clock} />);
  return loaders;
};

describe('opening the panel', () => {
  it('reads the list of stations and the default station\'s report once each, at once, and says it is reading', async () => {
    let finishReport;
    const loadReport = vi.fn(() => new Promise((resolve) => { finishReport = resolve; }));
    const loadList = vi.fn(() => new Promise(() => {}));
    render(<WeatherPanel loadReport={loadReport} loadList={loadList} clock={clock} />);
    expect(loadReport).toHaveBeenCalledTimes(1);
    expect(loadReport.mock.calls[0][0]).toBe('TJSJ');
    expect(loadReport.mock.calls[0][1].now).toBe(NOW);
    expect(loadList).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Reading the report…')).toBeInTheDocument();
    expect(screen.getByText('Reading the list of stations…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeEnabled();
    await act(async () => { finishReport(await report('TJSJ')); });
    expect(await screen.findByText(/San Juan, Luis Munoz Marin International Airport \(TJSJ\)/)).toBeInTheDocument();
    expect(loadReport).toHaveBeenCalledTimes(1);
  });

  it('says what it asks, of whom, and what it sends, before anything has been read: the state code and the station, and nothing else', () => {
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={() => new Promise(() => {})} clock={clock} />);
    const source = document.querySelector('[data-weather-source]');
    expect(source).toHaveTextContent('api.weather.gov');
    expect(source).toHaveTextContent('the state code and the station\'s identifier');
    expect(source).toHaveTextContent('and nothing else');
    expect(source).toHaveTextContent('Nothing is stored');
    expect(source).toHaveTextContent('public domain');
  });

  it('shows the four notes from the start, so a reading is never read without them', () => {
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={() => new Promise(() => {})} clock={clock} />);
    for (const note of WEATHER_NOTES) expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('offers only the default station until the list has been read, and says so', () => {
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={() => new Promise(() => {})} clock={clock} />);
    const options = [...screen.getByLabelText('Station').querySelectorAll('option')];
    expect(options.map((o) => o.value)).toEqual(['TJSJ']);
    expect(options[0].textContent).toMatch(/the list of stations has not been read/);
  });
});

describe('the station registry, inside the panel', () => {
  const registry = () => document.querySelector('[data-station-registry]');
  const toggle = () => document.querySelector('[data-registry-toggle]');
  const open = () => act(async () => { fireEvent.click(toggle()); });

  it('is there once the list has been read, closed, and shares that one read: the list is asked for once, and the registry asks for nothing', async () => {
    const loaders = renderReal();
    await screen.findByText(/157 stations in Puerto Rico/);
    expect(registry()).not.toBeNull();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(toggle()).toHaveTextContent('Station registry (157 listed)');
    expect(document.querySelectorAll('[data-registry-row]')).toHaveLength(0); // closed: none of the 157 is on the page, so no text is found twice
    await open();
    expect(loaders.loadList).toHaveBeenCalledTimes(1);
    expect(loaders.loadReport).toHaveBeenCalledTimes(1); // the panel's own read of the default station, nothing for the registry
    expect(document.querySelectorAll('[data-registry-row]')).toHaveLength(157);
  });

  it('is not there while the list is being read, and not there when it could not be', async () => {
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={() => new Promise(() => {})} clock={clock} />);
    expect(registry()).toBeNull();
    const { unmount } = render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={() => loadStations({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })} clock={clock} />);
    expect(await screen.findAllByText(/The list of stations could not be read/)).not.toHaveLength(0);
    expect(registry()).toBeNull();
    unmount();
  });

  it('reads one station when its button is pressed, with the panel\'s own reader, and leaves the panel\'s own report alone', async () => {
    const loaders = renderReal();
    await screen.findByText(/Observed 2026-12-15 16:56:00 UTC/);
    const before = document.querySelector('[data-weather-live]').textContent;
    await open();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Check TJPS' })); });
    expect(loaders.loadReport).toHaveBeenCalledTimes(2);
    expect(loaders.loadReport.mock.calls[1][0]).toBe('TJPS');
    expect(document.querySelector('[data-registry-check="TJPS"]')).not.toBeNull();
    expect(document.querySelector('[data-weather-live]').textContent).toBe(before);
    expect(screen.getByLabelText('Station')).toHaveValue('TJSJ');
  });

  it('says in the first of the list that more stations exist when the pages ran out', async () => {
    const stations = await stationsResult();
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={async () => ({ ...stations, state: 'TRUNCATED' })} clock={clock} />);
    expect(await screen.findByText(/The first 157 stations are listed/)).toBeInTheDocument();
    expect(toggle()).toHaveTextContent('Station registry (the first 157 listed)');
  });
});

describe('the stations', () => {
  it('lists every station of the real answer with its provider, in the order of the reader, and says how many', async () => {
    renderReal();
    await screen.findByText(/157 stations in Puerto Rico/);
    const options = [...screen.getByLabelText('Station').querySelectorAll('option')];
    expect(options).toHaveLength(157);
    const sorted = (await stationsResult()).stations;
    expect(options.map((o) => o.value)).toEqual(sorted.map((s) => s.id));
    expect(options.find((o) => o.value === 'TJSJ').textContent).toBe('San Juan, Luis Munoz Marin International Airport (TJSJ) · OTHER-MTR');
    expect(options.find((o) => o.value === '41053').textContent).toBe('Buoy 41053 (41053) · no provider');
    expect(screen.getByLabelText('Station')).toHaveValue('TJSJ');
  });

  it('says when the list could not be read, keeps the default station, and still shows the report', async () => {
    const { loadList } = realLoaders();
    render(<WeatherPanel loadReport={realLoaders().loadReport} loadList={() => loadStations({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } })} clock={clock} />);
    expect(await screen.findByText(/The list of stations could not be read \(The service could not be reached \(Failed to fetch\)\.\); the default station is offered\./)).toBeInTheDocument();
    expect(await screen.findByText(/Observed 2026-12-15 16:56:00 UTC/)).toBeInTheDocument();
    expect([...screen.getByLabelText('Station').querySelectorAll('option')]).toHaveLength(1);
    expect(loadList).not.toHaveBeenCalled();
  });

  it('SYNTHETIC: says when the service\'s list holds an entry that is not a station, or one it repeats, so the count of stations is never quietly short (through the reader)', async () => {
    const features = [...nws.stations.features, { properties: { name: 'No identifier' } }, nws.stations.features[0]];
    renderReal({ 'https://api.weather.gov/stations?state=PR&limit=500': { ...nws.stations, features } });
    const sentence = await screen.findByText(/157 stations in Puerto Rico/);
    expect(sentence).toHaveTextContent('1 entry of the service\'s list had no usable identifier and is not listed. 1 entry of the service\'s list repeated an identifier and is listed once.');
    expect([...screen.getByLabelText('Station').querySelectorAll('option')]).toHaveLength(157);
  });

  it('SYNTHETIC: says when there are more stations than the pages it reads', async () => {
    const stations = (await stationsResult());
    render(<WeatherPanel loadReport={() => new Promise(() => {})} loadList={async () => ({ ...stations, state: 'TRUNCATED' })} clock={clock} />);
    expect(await screen.findByText(/The first 157 stations are listed; the service has more than this page limit reads\./)).toBeInTheDocument();
  });
});

describe('the report', () => {
  it('names the station with its provider and elevation, says when it was observed and how long before the read, and shows the raw report as it came', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    await screen.findByText(/157 stations/);
    expect(document.querySelector('[data-weather-station]')).toHaveTextContent('San Juan, Luis Munoz Marin International Airport (TJSJ)');
    expect(document.querySelector('[data-weather-station]').parentElement).toHaveTextContent('OTHER-MTR');
    expect(document.querySelector('[data-weather-result]').textContent).not.toMatch(/elevation/);
    expect(document.querySelector('[data-weather-observed]')).toHaveTextContent('Observed 2026-12-15 16:56:00 UTC (1 h 11 min before it was read).');
    expect(document.querySelector('[data-weather-raw]').textContent).toBe(nws.latest.TJSJ.answer.properties.rawMessage.trim());
    expect(document.querySelector('[data-weather-rawstate]')).toHaveTextContent('the service\'s raw message holds the report 2 times; the first is read; not read: 10SM.');
  });

  it('shows each quantity with its source: decoded from the raw report where the service\'s field is empty, the field where it agrees, and the quality flag of the field', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    expect(row('temperature')).toHaveAttribute('data-weather-status', 'RAW_ONLY');
    expect(row('temperature')).toHaveTextContent('30.6 °C (87.1 °F)');
    expect(row('temperature')).toHaveTextContent('decoded from the raw report; the service\'s field is empty');
    expect(row('temperature')).toHaveTextContent('the remarks\' T group (tenths of a degree)');
    expect(row('temperature')).toHaveTextContent('—');
    expect(row('dewpoint')).toHaveTextContent('21.7 °C (71.1 °F)');
    expect(row('windDirection')).toHaveTextContent('100° (from the E)');
    expect(row('windSpeed')).toHaveTextContent('25.9 km/h (14.0 kt)');
    expect(row('windGust')).toHaveAttribute('data-weather-status', 'AGREE');
    expect(row('windGust')).toHaveTextContent('44.6 km/h (24.1 kt)');
    expect(row('windGust')).toHaveTextContent('S: screened, passed levels 1 and 2');
    expect(row('seaLevelPressure')).toHaveTextContent('1016.9 hPa (30.03 inHg)');
    expect(row('barometricPressure')).toHaveTextContent('1016.9 hPa (30.03 inHg)');
    expect(row('barometricPressure')).toHaveTextContent('the altimeter setting (30.03 inHg)');
    expect(row('barometricPressure')).toHaveTextContent('not the pressure at the station');
  });

  it('shows the clouds as layers with their bases, never as a percentage', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    expect(row('clouds')).toHaveAttribute('data-weather-status', 'AGREE');
    expect(row('clouds')).toHaveTextContent('scattered (3 to 4 oktas) at 1070 m (3,510 ft)');
    expect(row('clouds')).toHaveTextContent('Layers, not a percentage of the sky.');
    expect(document.querySelector('[data-weather-table]').textContent).not.toMatch(/\d\s?%/);
  });

  it('reads another station when asked, with that station\'s identifier: every field empty and the report complete (TJBQ), a gust the report does not state is not reported, not 0', async () => {
    const { loadReport } = renderReal();
    await screen.findByText(/Observed/);
    fireEvent.change(screen.getByLabelText('Station'), { target: { value: 'TJBQ' } });
    fireEvent.click(readButton());
    await screen.findByText(/Aquadilla, Rafael Hernandez Airport \(TJBQ\)/);
    expect(loadReport.mock.calls.at(-1)[0]).toBe('TJBQ');
    expect(row('temperature')).toHaveTextContent('29.0 °C (84.2 °F)');
    expect(row('temperature')).toHaveTextContent('the report body (whole degrees)');
    expect(row('windGust')).toHaveAttribute('data-weather-status', 'NOT_REPORTED');
    expect(row('windGust')).toHaveTextContent('not reported');
    expect(row('windGust').textContent).not.toMatch(/\b0\.0 km\/h/);
    expect(row('seaLevelPressure')).toHaveAttribute('data-weather-status', 'NOT_REPORTED');
    expect(row('clouds')).toHaveTextContent('few (1 to 2 oktas) at 1524 m (5,000 ft)');
    expect(row('clouds')).toHaveTextContent('scattered (3 to 4 oktas) at 1829 m (6,000 ft)');
    expect(row('clouds')).toHaveTextContent('(the cloud groups)');
  });

  it('shows a buoy\'s fields as the service gave them, says there is no raw report to check them against, and shows no raw report', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    fireEvent.change(screen.getByLabelText('Station'), { target: { value: '41053' } });
    fireEvent.click(readButton());
    await screen.findByText(/Buoy 41053 \(41053\)/);
    expect(document.querySelector('[data-weather-rawstate]')).toHaveTextContent('The service gave no raw report for this station, so its fields cannot be checked against one.');
    expect(document.querySelector('[data-weather-raw]')).toBeNull();
    expect(row('temperature')).toHaveAttribute('data-weather-status', 'FIELD_ONLY');
    expect(row('temperature')).toHaveTextContent('28.8 °C (83.8 °F)');
    expect(row('temperature')).toHaveTextContent('V: verified, passed levels 1, 2 and 3');
    expect(row('windSpeed')).toHaveTextContent('36.0 km/h (19.4 kt)');
    expect(row('seaLevelPressure')).toHaveTextContent('1015.7 hPa');
    expect(row('barometricPressure')).toHaveTextContent('not reported');
    expect(row('clouds')).toHaveTextContent('not reported');
  });

  it('shows a station that reported nothing as nothing: every quantity "not reported", none as zero', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    fireEvent.change(screen.getByLabelText('Station'), { target: { value: 'TOXP4' } });
    fireEvent.click(readButton());
    await screen.findByText(/LAGO TOA VACA AT DAMSITE NEAR VILLALBA \(TOXP4\)/);
    for (const r of document.querySelectorAll('[data-weather-quantity]')) {
      expect(r).toHaveAttribute('data-weather-status', 'NOT_REPORTED');
      expect(r).toHaveTextContent('not reported');
    }
  });

  it('keeps the station of the report on the page until another is read: choosing a station in the list does not change what is shown', async () => {
    renderReal();
    await screen.findByText(/157 stations/);
    await screen.findByText(/Observed/);
    fireEvent.change(screen.getByLabelText('Station', { exact: true }), { target: { value: '41053' } });
    expect(document.querySelector('[data-weather-station]')).toHaveTextContent('San Juan, Luis Munoz Marin International Airport (TJSJ)');
    expect(document.querySelector('[data-weather-station]').parentElement).toHaveTextContent('OTHER-MTR');
    expect(document.querySelector('[data-weather-station]').parentElement).not.toHaveTextContent('no provider given');
  });

  it('says what the barometric pressure field is only where it shows a value', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    expect(row('barometricPressure')).toHaveTextContent('not the pressure at the station');
    fireEvent.change(screen.getByLabelText('Station', { exact: true }), { target: { value: '41053' } });
    fireEvent.click(readButton());
    await screen.findByText(/Buoy 41053 \(41053\)/);
    expect(row('barometricPressure')).not.toHaveTextContent('altimeter');
    expect(row('seaLevelPressure')).not.toHaveTextContent('altimeter');
  });

  it('does not say "Reading the report…" over a report already on the page: the button says a read is out', async () => {
    let held = false;
    const loaders = realLoaders();
    const loadReport = vi.fn((id, options) => (held ? new Promise(() => {}) : loaders.loadReport(id, options)));
    render(<WeatherPanel loadReport={loadReport} loadList={loaders.loadList} clock={clock} />);
    await screen.findByText(/Observed/);
    held = true;
    fireEvent.click(readButton());
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeInTheDocument();
    expect(screen.queryByText('Reading the report…')).toBeNull();
    expect(screen.getByText(/Observed 2026-12-15 16:56:00 UTC/)).toBeInTheDocument();
  });

  it('SYNTHETIC: shows both values when the service and the raw report disagree, and chooses neither', async () => {
    const real = await report('TJSJ');
    const quantities = real.assessment.quantities.map((q) => (q.key === 'windSpeed' ? { ...q, status: 'DISAGREE', field: { value: 60, qc: 'S' }, shown: null } : q));
    const clouds = { ...real.assessment.clouds, status: 'DISAGREE', field: [{ amount: 'BKN', baseM: 900 }], shown: null };
    render(<WeatherPanel loadReport={async () => ({ ...real, assessment: { ...real.assessment, quantities, clouds } })} loadList={async () => stationsResult()} clock={clock} />);
    await screen.findByText(/Observed/);
    expect(row('windSpeed')).toHaveAttribute('data-weather-status', 'DISAGREE');
    expect(row('windSpeed')).toHaveTextContent('Service: 60.0 km/h (32.4 kt). Raw report: 25.9 km/h (14.0 kt).');
    expect(row('windSpeed')).toHaveTextContent('DISAGREE');
    expect(row('windSpeed')).toHaveTextContent('(the wind group (14 kt))');
    expect(row('clouds')).toHaveTextContent('Service:broken (5 to 7 oktas) at 900 m');
    expect(row('clouds')).toHaveTextContent('Raw report:scattered (3 to 4 oktas) at 1067 m');
  });

  it('SYNTHETIC: says which values were withheld because the service gave them in a unit this page does not read', async () => {
    const real = await report('TJSJ');
    render(<WeatherPanel loadReport={async () => ({ ...real, observation: { ...real.observation, unexpectedUnits: ['temperature (wmoUnit:degF)'] } })} loadList={async () => stationsResult()} clock={clock} />);
    expect(await screen.findByText(/Withheld, because the service gave them in a unit this page does not read: temperature \(wmoUnit:degF\)\./)).toBeInTheDocument();
  });
});

describe('when there is no report, and when the read fails', () => {
  it('says that the service holds no report for a station, in its own words, and that this is not a failure and not zero', async () => {
    renderReal({ [observationUrl('TJSJ')]: () => ({ ok: false, status: 404, json: async () => nws.noObservation.answer }) });
    const box = await screen.findByText('The service returned Not Found for this station’s latest report.');
    expect(box.closest('[data-weather-no-report]')).toHaveTextContent('It answered "Not Found". That is its answer, not a failure of the read and not a reading of zero.');
    expect(document.querySelector('[data-weather-table]')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows no value at all when the read fails, says a failed read is not zero, and offers to read again', async () => {
    renderReal({ [observationUrl('TJSJ')]: () => ({ ok: false, status: 503, statusText: 'Service Unavailable', json: async () => ({}) }) });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The report could not be read.');
    expect(alert).toHaveTextContent('HTTP 503 Service Unavailable');
    expect(alert).toHaveTextContent('a read that failed is not a reading of zero');
    expect(document.querySelector('[data-weather-table]')).toBeNull();
    expect(document.querySelector('[data-weather-raw]')).toBeNull();
    expect(readButton()).toBeEnabled();
  });

  it('shows a read that threw as unavailable too, with what it said', async () => {
    render(<WeatherPanel loadReport={async () => { throw new Error('boom'); }} loadList={async () => stationsResult()} clock={clock} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('boom');
    expect(document.querySelector('[data-weather-table]')).toBeNull();
  });
});

describe('reads that overlap, and a panel that goes away', () => {
  it('lets a stalled read be asked again: the new read cancels the old one, and the old one\'s late answer is dropped', async () => {
    const pending = [];
    const loadReport = vi.fn((id, options) => new Promise((resolve) => { pending.push({ id, options, resolve }); }));
    render(<WeatherPanel loadReport={loadReport} loadList={async () => stationsResult()} clock={clock} />);
    await screen.findByText(/157 stations/);
    fireEvent.change(screen.getByLabelText('Station'), { target: { value: 'TJBQ' } });
    fireEvent.click(readButton());
    expect(pending).toHaveLength(2);
    expect(pending[0].options.signal.aborted).toBe(true);
    expect(pending[1].options.signal.aborted).toBe(false);
    await act(async () => { pending[1].resolve(await report('TJBQ')); });
    await act(async () => { pending[0].resolve(await report('TJSJ')); });
    expect(await screen.findByText(/Aquadilla, Rafael Hernandez Airport \(TJBQ\)/, { selector: '[data-weather-station]' })).toBeInTheDocument();
    expect(screen.queryByText(/Luis Munoz Marin International Airport \(TJSJ\)/, { selector: '[data-weather-station]' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Read the report' })).toBeEnabled();
  });

  it('keeps saying a read is out while a newer one is, when the older one ends first', async () => {
    const pending = [];
    const loadReport = vi.fn((id, options) => new Promise((resolve) => { pending.push({ options, resolve }); }));
    render(<WeatherPanel loadReport={loadReport} loadList={async () => stationsResult()} clock={clock} />);
    fireEvent.click(readButton());
    expect(pending).toHaveLength(2);
    await act(async () => { pending[0].resolve(await report('TJSJ')); });
    expect(screen.getByRole('button', { name: 'Reading… (read again)' })).toBeInTheDocument();
    expect(document.querySelector('[data-weather-result]')).toBeNull();
    await act(async () => { pending[1].resolve(await report('TJSJ')); });
    expect(await screen.findByRole('button', { name: 'Read the report' })).toBeInTheDocument();
    expect(await screen.findByText(/Observed/)).toBeInTheDocument();
  });

  it('under StrictMode, where the opening reads are made twice, keeps the second and cancels the first, for the list and the report', async () => {
    const reports = [];
    const lists = [];
    const loadReport = vi.fn((id, options) => new Promise((resolve) => { reports.push({ options, resolve }); }));
    const loadList = vi.fn((options) => new Promise((resolve) => { lists.push({ options, resolve }); }));
    render(<React.StrictMode><WeatherPanel loadReport={loadReport} loadList={loadList} clock={clock} /></React.StrictMode>);
    expect([loadReport.mock.calls.length, loadList.mock.calls.length]).toEqual([2, 2]);
    expect([reports[0].options.signal.aborted, reports[1].options.signal.aborted, lists[0].options.signal.aborted, lists[1].options.signal.aborted]).toEqual([true, false, true, false]);
    await act(async () => { reports[1].resolve(await report('TJSJ')); lists[1].resolve(await stationsResult()); });
    await act(async () => { reports[0].resolve(await report('TJBQ')); lists[0].resolve({ state: 'UNAVAILABLE', reason: 'late and cancelled', stations: null }); });
    expect(await screen.findByText(/\(TJSJ\)/, { selector: '[data-weather-station]' })).toBeInTheDocument();
    expect(screen.getByText(/157 stations in Puerto Rico/)).toBeInTheDocument();
    expect(screen.queryByText(/late and cancelled/)).toBeNull();
    expect(screen.queryByText(/\(TJBQ\)/, { selector: '[data-weather-station]' })).toBeNull();
  });

  it('cancels both reads in flight, and sets nothing when their answers arrive after the panel is gone', async () => {
    let finishReport;
    let finishList;
    const signals = [];
    const loadReport = vi.fn((id, options) => { signals.push(options.signal); return new Promise((resolve) => { finishReport = resolve; }); });
    const loadList = vi.fn((options) => { signals.push(options.signal); return new Promise((resolve) => { finishList = resolve; }); });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { unmount } = render(<WeatherPanel loadReport={loadReport} loadList={loadList} clock={clock} />);
    unmount();
    expect(signals.map((s) => s.aborted)).toEqual([true, true]);
    await act(async () => { finishReport(await report('TJSJ')); finishList(await stationsResult()); });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('does not show a failure for a read it cancelled itself', () => {
    const loadReport = vi.fn((id, { signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))); }));
    const { unmount } = render(<WeatherPanel loadReport={loadReport} loadList={() => new Promise(() => {})} clock={clock} />);
    unmount();
    expect(document.querySelector('[data-weather-unavailable]')).toBeNull();
  });

  it('does not let the browser submit the form (which would reload the page)', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    expect(fireEvent.submit(document.querySelector('form'))).toBe(false);
  });
});

describe('accessibility', () => {
  it('has no detectable violations with a report, with no report, or with a failed read', async () => {
    const { container, unmount } = render(<WeatherPanel {...realLoaders()} clock={clock} />);
    await screen.findByText(/Observed/);
    await screen.findByText(/157 stations/);
    expect(await axe(container)).toHaveNoViolations();
    unmount();
    const none = render(<WeatherPanel {...realLoaders({ [observationUrl('TJSJ')]: () => ({ ok: false, status: 404, json: async () => nws.noObservation.answer }) })} clock={clock} />);
    await screen.findByText('The service returned Not Found for this station’s latest report.');
    expect(await axe(none.container)).toHaveNoViolations();
    none.unmount();
    const failed = render(<WeatherPanel loadReport={async () => { throw new Error('down'); }} loadList={async () => stationsResult()} clock={clock} />);
    await screen.findByRole('alert');
    expect(await axe(failed.container)).toHaveNoViolations();
  });

  it('gives the table a caption and row headers, and the raw report a heading', async () => {
    renderReal();
    await screen.findByText(/Observed/);
    const table = document.querySelector('[data-weather-table]');
    expect(table.querySelector('caption')).toHaveTextContent('each quantity, where it comes from, and its quality flag');
    expect(within(table).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['Temperature', 'Dew point', 'Wind direction', 'Wind speed', 'Wind gust', 'Barometric pressure (the service\'s field)', 'Sea-level pressure', 'Cloud layers']);
    expect(screen.getByRole('heading', { name: 'The station\'s raw report' })).toBeInTheDocument();
  });
});
