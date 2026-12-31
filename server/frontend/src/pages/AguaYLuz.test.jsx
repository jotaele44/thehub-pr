import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import usgs from '@/environment/fixtures/usgsEarthquakes.json';
import nws from '@/environment/fixtures/nwsObservations.json';
import AguaYLuz from './AguaYLuz';

// Rows as `project_outdoor_conditions` (src/hub/ingest.py) writes them.
const OUTDOOR = [
  {
    id: 'ent_out_sj', municipality: 'San Juan', level: 'ELEVATED', driver_summary: 'High rip current risk today',
    rip_current_state: 'REPORTED', rip_current_risk: 'HIGH', surf_ft: '5–7',
    sea_state_state: 'REPORTED', buoy_station: '41053', buoy_distance_km: 4.2, wave_height_ft: 6.2, water_temp_f: 84.4,
    uv_state: 'REPORTED', uv_index: 11, uv_category: 'EXTREME',
    heat_state: 'REPORTED', heat_band: 'DANGER', heat_index_max_f: 106,
    air_quality_state: 'NOT_CONFIGURED',
    beach_water_quality_state: 'REPORTED', beach_advisories: 2, beach_advisory_names: 'Escambrón; Ocean Park',
    river_flood_state: 'REPORTED', rainfall_24h_state: 'REPORTED', rain_24h_max_in: 1.1, rain_24h_mean_in: 0.4,
    nws_alerts_state: 'REPORTED', nws_alerts: 'Heat Advisory', marine_alerts_state: 'REPORTED', marine_alerts: 'Small Craft Advisory',
    as_of: '2026-10-19T12:00:00Z', _producers: ['aguayluz-pr'],
  },
  {
    id: 'ent_out_ut', municipality: 'Utuado', level: 'CAUTION',
    rip_current_state: 'NOT_COVERED', sea_state_state: 'STALE', buoy_station: '41056', wind_speed_kt: 11.7,
    uv_state: 'SOURCE_FAILED',
    heat_state: 'STALE', heat_band: 'CAUTION', air_quality_state: 'NOT_INGESTED',
    beach_water_quality_state: 'NOT_COVERED', river_flood_state: 'REPORTED', river_flood_category: 'minor',
    rainfall_24h_state: 'NOT_COVERED', nws_alerts_state: 'NONE_ACTIVE', access_closures_state: 'REPORTED', closures: 1, closure_assets: 'El Portal',
    as_of: '2026-10-19T12:00:00Z', _producers: ['aguayluz-pr'],
  },
  // NWS land alerts failed and nothing else has a value: the cell must say SOURCE_FAILED
  { id: 'ent_out_vq', municipality: 'Vieques', level: 'INSUFFICIENT_DATA', nws_alerts_state: 'SOURCE_FAILED',
    marine_alerts_state: 'NONE_ACTIVE', tropical_cyclone_state: 'NONE_ACTIVE', access_closures_state: 'NOT_COVERED',
    as_of: '2026-10-19T12:00:00Z', _producers: ['aguayluz-pr'] },
  // a carried marine alert keeps its own STALE chip while NWS land alerts are fresh
  { id: 'ent_out_cu', municipality: 'Culebra', level: 'NO_DRIVER_REPORTED', nws_alerts_state: 'NONE_ACTIVE',
    marine_alerts_state: 'STALE', marine_alerts: 'Gale Warning', tropical_cyclone_state: 'NONE_ACTIVE',
    access_closures_state: 'NOT_COVERED', as_of: '2026-10-19T12:00:00Z', _producers: ['aguayluz-pr'] },
  // another producer's row in the same collection must not appear in the AguaYLuz tab
  { id: 'ent_out_x', municipality: 'Ponce', level: 'ELEVATED', _producers: ['skywatcher-pr'] },
];

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({
    rows: name === 'OutdoorConditions' ? OUTDOOR : [],
    create: vi.fn(), update: vi.fn(), saving: false,
  }),
}));
vi.mock('@/components/intelligence/IntelligenceWorkspace', () => ({ default: () => <p>workspace</p> }));
vi.mock('@/components/feed/AguaYLuzFeedTab', () => ({ default: () => <p>feed</p> }));

function openOutdoor() {
  render(<MemoryRouter><AguaYLuz /></MemoryRouter>);
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Outdoor Conditions' }), { button: 0 });
  return screen.getByRole('tabpanel');
}

const rowOf = (panel, municipio) => within(panel).getByText(municipio).closest('tr');

describe('AguaYLuz Outdoor Conditions tab', () => {
  // The page keeps its tab in ?tab= and only honours values in its allowed list, so a
  // tab missing from that list would fall back to Workspace when clicked or deep-linked.
  it('opens from a ?tab=outdoor deep link', () => {
    render(<MemoryRouter initialEntries={['/aguayluz?tab=outdoor']}><AguaYLuz /></MemoryRouter>);
    expect(screen.getByRole('tab', { name: 'Outdoor Conditions' })).toHaveAttribute('aria-selected', 'true');
    expect(within(screen.getByRole('tabpanel')).getByText('San Juan')).toBeInTheDocument();
  });

  it('lists only aguayluz-pr rows with their headline values', () => {
    const panel = openOutdoor();
    expect(within(panel).getByText(/Conditions context, not safety advice/)).toBeInTheDocument();
    expect(within(panel).queryByText('Ponce')).not.toBeInTheDocument();
    const sj = within(rowOf(panel, 'San Juan'));
    expect(sj.getByText('ELEVATED')).toBeInTheDocument();
    expect(sj.getByText('HIGH')).toBeInTheDocument();
    expect(sj.getByText('5–7 ft')).toBeInTheDocument();
    expect(sj.getByText('6.2 ft · 84.4 °F')).toBeInTheDocument();
    expect(sj.getByText('DANGER')).toBeInTheDocument();
    expect(sj.getByText('2 advisories')).toBeInTheDocument();
    expect(sj.getByText('No gauge in flood')).toBeInTheDocument();
    expect(sj.getByText('Heat Advisory')).toBeInTheDocument();
    expect(sj.getByText('Small Craft Advisory')).toBeInTheDocument();
  });

  it('shows why a cell has no value instead of leaving it blank', () => {
    const panel = openOutdoor();
    const sj = within(rowOf(panel, 'San Juan'));
    expect(sj.getByText('NOT_CONFIGURED')).toBeInTheDocument(); // AirNow without its key
    const ut = within(rowOf(panel, 'Utuado'));
    expect(ut.getAllByText('NOT_COVERED').length).toBeGreaterThan(0);
    expect(ut.getByText('SOURCE_FAILED')).toBeInTheDocument();
    expect(ut.getByText('wind 11.7 kt, no waves')).toBeInTheDocument(); // a wind-only buoy
    expect(ut.getByText('NOT_INGESTED')).toBeInTheDocument();
    // a carried-forward value keeps a STALE chip beside it
    expect(ut.getAllByText('CAUTION')).toHaveLength(2); // the row's level and its heat band
    expect(ut.getAllByText('STALE')).toHaveLength(2); // the heat band and the buoy
    expect(ut.getByText('minor flood stage')).toBeInTheDocument();
    expect(ut.getByText('1 closure (El Portal)')).toBeInTheDocument();
  });

  it('keeps each alert component\'s own state in the alerts column', () => {
    const panel = openOutdoor();
    const vq = within(rowOf(panel, 'Vieques'));
    expect(vq.getByText('SOURCE_FAILED')).toBeInTheDocument();
    const cu = within(rowOf(panel, 'Culebra'));
    expect(cu.getByText('Gale Warning')).toBeInTheDocument();
    expect(cu.getByText('STALE')).toBeInTheDocument();
  });
});

// Phase 7 (P7-A): the Environment tab. Its panels read public sources from the browser, so the page must read nothing until the person opens it.
describe('AguaYLuz Environment tab', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  // the real frozen answers of the earthquake catalogue and of the station observations, by what is asked (the earthquake address differs from the frozen one only in its
  // window); a request to any other address is an error, so the tab cannot ask a third host without this noticing
  const stubCatalogue = () => {
    const fetchSpy = vi.fn(async (url) => {
      const text = String(url);
      let body;
      if (text.startsWith('https://earthquake.usgs.gov/fdsnws/event/1/')) {
        body = text.includes('/count?') ? (text.includes('minmagnitude') ? usgs.countWithFloor : usgs.countAllMagnitudes) : (text.includes('minmagnitude') ? usgs.listWithFloor : usgs.listAllMagnitudes);
      } else if (text === 'https://api.weather.gov/stations?state=PR&limit=500') body = nws.stations;
      else if (text === 'https://api.weather.gov/stations/TJSJ/observations/latest') body = nws.latest.TJSJ.answer;
      else throw new Error(`unexpected request ${text}`);
      return { ok: true, status: 200, json: async () => body };
    });
    vi.stubGlobal('fetch', fetchSpy);
    return fetchSpy;
  };

  it('opens from a ?tab=environment deep link and reads the earthquake catalogue then', async () => {
    const fetchSpy = stubCatalogue();
    render(<MemoryRouter initialEntries={['/aguayluz?tab=environment']}><AguaYLuz /></MemoryRouter>);
    expect(screen.getByRole('tab', { name: 'Environment' })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText(/23 earthquakes of magnitude 2.5 or more within 300 km of 18.2, -66.5 in the last 7 days/)).toBeInTheDocument();
    const asked = fetchSpy.mock.calls.map(([url]) => String(url));
    expect(asked.length).toBeGreaterThanOrEqual(3);
    for (const url of asked) expect(url).toMatch(/^https:\/\/(earthquake\.usgs\.gov\/fdsnws\/event\/1\/(count|query)\?|api\.weather\.gov\/stations(\?state=PR&limit=500|\/TJSJ\/observations\/latest)$)/);
    expect(asked.filter((url) => url.startsWith('https://api.weather.gov/'))).toHaveLength(2);
  });

  it('asks the Water Data API nothing when the tab opens: the gauges are read only when their button is pressed', async () => {
    const fetchSpy = stubCatalogue();
    render(<MemoryRouter initialEntries={['/aguayluz?tab=environment']}><AguaYLuz /></MemoryRouter>);
    expect(await screen.findByText(/23 earthquakes of magnitude 2.5 or more/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read the gauges' })).toBeInTheDocument();
    // the host is compared whole, on the parsed address: a substring test would also match "https://other.example/?q=api.waterdata.usgs.gov"
    expect(fetchSpy.mock.calls.map(([url]) => new URL(String(url)).hostname).filter((host) => host === 'api.waterdata.usgs.gov')).toEqual([]);
    expect(document.querySelectorAll('[data-gauge-row]')).toHaveLength(0);
    expect(document.querySelector('[data-gauges-unavailable]')).toBeNull();
  });

  it('reads nothing while another tab is showing, and reads when the Environment tab is opened', async () => {
    const fetchSpy = stubCatalogue();
    render(<MemoryRouter><AguaYLuz /></MemoryRouter>);
    expect(screen.getByRole('tab', { name: 'Environment' })).toHaveAttribute('aria-selected', 'false');
    expect(fetchSpy).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Environment' }), { button: 0 });
    expect(await screen.findByText(/23 earthquakes of magnitude 2.5 or more/)).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('shows no number when the catalogue cannot be read, on the page as in the panel', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    render(<MemoryRouter initialEntries={['/aguayluz?tab=environment']}><AguaYLuz /></MemoryRouter>);
    expect(await screen.findByText('The earthquake catalogue could not be read.')).toBeInTheDocument();
    expect(screen.queryByText(/earthquakes of magnitude/)).toBeNull();
  });
});
