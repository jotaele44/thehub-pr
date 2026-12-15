import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { acquireOnlineSource } from '@/gis/acquisitionFacade';
import { elevationAt } from '@/gis/cudem';
import { openGeoid } from '@/gis/geoid';
import { downloadText } from '@/lib/download';
import DigitalTwin from './DigitalTwin';
import PropertyMap from './PropertyMap';

// The Property Map and the Digital Twin in both languages. Headings, labels,
// legends, counts, panel names and buttons follow the language. A category, a
// producer, a municipio as recorded, a basemap, a certification and the height
// and area figures formatted in src/gis/ are shown as they are, and an export
// is the same file whatever the language on screen.

vi.mock('@/api/federationClient', () => ({ federation: { spatial: { features: vi.fn(), intel: vi.fn() } } }));
vi.mock('@/gis/acquisitionFacade', () => ({ acquireOnlineSource: vi.fn() }));
vi.mock('@/gis/cudem', async (importOriginal) => ({ ...(await importOriginal()), elevationAt: vi.fn() }));
vi.mock('@/gis/geoid', async (importOriginal) => ({ ...(await importOriginal()), openGeoid: vi.fn() }));
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }));
const GEOID = Object.freeze({
  values: new Float32Array(6 * 7).fill(-40), width: 6, height: 7, originLon: 291, originLat: 21, stepLon: 1, stepLat: -1,
});
const seen = {};
// WebGL is not available in jsdom; the stubs expose what each map is asked to draw.
vi.mock('@/components/gis/DigitalTwinPerspective', () => ({
  default: (props) => <div data-testid="perspective" data-count={props.features.length} />,
}));
vi.mock('@/components/gis/PropertyMapCanvas', () => ({
  default: (props) => {
    seen[props.testId || 'canvas'] = props;
    return (
      <div data-testid={props.testId || 'canvas'}>
        <button type="button" onClick={() => props.onSelectFeature('evo:alerts:a')}>marker</button>
      </div>
    );
  },
}));

function feature(id, category, precision, lon, lat, title, props = {}) {
  return {
    type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: { evidence_id: id, stream: 'entities', title, category, producer: 'aguayluz-pr', producers: ['aguayluz-pr'],
      geometry_precision: precision, geometry_basis: null, municipality: null, object_type: null, synthetic: false,
      evidence_href: `/evidence/Entities/${id}`, entity_href: `/entity/${id}`, time_start: null, time_end: null, temporal_state: 'UNKNOWN', ...props },
  };
}
const FEATURES = {
  contract: 'federation-spatial-features-v1', type: 'FeatureCollection', loaded: 10, matched: 3, truncated: false,
  outside_bbox: 0, excluded_synthetic: 1, undated: 1,
  time_extent: { start: '2001-02-03T00:00:00.000Z', end: '2019-12-31T00:00:00.000Z' },
  features: [
    feature('evo:alerts:a', 'CONTAMINATION', 'REPRESENTATIVE_POINT', -66.1, 18.4, 'Boil water notice',
      { municipality: 'Corozal', time_start: '2019-10-01T00:00:00.000Z', time_end: '2019-12-31T00:00:00.000Z', temporal_state: 'HISTORICAL' }),
    feature('evo:entities:m', 'mineral_occurrence', 'OBSERVED_POINT', -66.59, 18.17, 'Manganese occurrence'),
    feature('evo:entities:s', 'sensor_site', 'INTERPRETED_POINT', -65.4, 18.1, 'Receiver site',
      { time_start: '2001-02-03T00:00:00.000Z', time_end: '2001-02-03T23:59:59.999Z', temporal_state: 'CURRENT' }),
  ],
  categories: [{ producer: 'aguayluz-pr', stream: 'alerts', category: 'CONTAMINATION', count: 1 }],
  precision_counts: { INTERPRETED_POINT: 1, OBSERVED_POINT: 1, REPRESENTATIVE_POINT: 1 },
  coordinates_without_point_precision: { 'ovnis-pr': 5 },
  not_drawn: [{ producer: 'ovnis-pr', stream: 'observations', category: 'uap_case', count: 6,
    coordinates_without_point_precision: 5, municipality_recorded: 4, object_type_counts: { UAP: 6 } }],
  area_references: [
    { producer: 'ovnis-pr', stream: 'observations', category: 'uap_case', municipality_as_recorded: 'vieques', count: 4, object_type_counts: { UAP: 4 } },
  ],
};
const BOUNDARY_LAYER = {
  geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { NAME: 'Vieques Municipio', BASENAME: 'Vieques' },
    geometry: { type: 'Polygon', coordinates: [[[-65.6, 18.05], [-65.2, 18.05], [-65.2, 18.2], [-65.6, 18.2], [-65.6, 18.05]]] } }] },
  snapshotSha256: 'c'.repeat(64), queryReceiptSha256: 'd'.repeat(64), certification: { status: 'PASS' }, manifest: { featureCount: 1 },
  sourceManifest: { retrievalUtc: '2026-10-03T00:00:00Z' },
};

function mount(ui, locale = 'es-PR') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/gis']}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  federation.spatial.features.mockReset();
  federation.spatial.features.mockResolvedValue(FEATURES);
  federation.spatial.intel.mockReset();
  federation.spatial.intel.mockImplementation(({ lat, lon, radiusM }) => Promise.resolve({
    point: { lat, lon }, radius_m: radiusM, nearby_total: 1,
    nearby: [{ ...FEATURES.features[0].properties, distance_m: 0, distance_basis: 'distance to a representative point, not to the feature itself' }],
    category_counts: { CONTAMINATION: 1 }, municipality_area_references: [],
  }));
  acquireOnlineSource.mockReset();
  acquireOnlineSource.mockResolvedValue(BOUNDARY_LAYER);
  elevationAt.mockReset();
  elevationAt.mockResolvedValue({ metres: 1322.7, tile: 'ncei19_n18x25_w066x75_2022v2.tif' });
  openGeoid.mockReset();
  openGeoid.mockResolvedValue(GEOID);
  downloadText.mockReset();
});

describe('Property Map in Spanish and English', () => {
  it('draws its panels, legends and counts in Spanish and keeps recorded values', async () => {
    const { container } = mount(<PropertyMap initialView={{ center: [-66.4, 18.2], zoom: 8 }} />);
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'Mapa de propiedades' })).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('[data-property-map-summary]')).toBeTruthy());
    expect(container.querySelector('[data-property-map-summary]')).toHaveTextContent('3 de 10 registros cargados dibujados · 6 sin dibujar · sintéticos excluidos: 1');
    expect(screen.getByLabelText('Mapa base')).toHaveDisplayValue('CARTO Dark');
    expect(screen.getByRole('button', { name: 'Incluir filas sintéticas' })).toBeInTheDocument();
    expect(container.querySelector('[data-map-origin]')).toHaveTextContent(/^Origen del mapa .+ · ajustado a Puerto Rico, Vieques y Culebra$/);

    const legend = container.querySelector('[data-precision-legend="REPRESENTATIVE_POINT"]');
    expect(legend).toHaveTextContent('Punto representativo (1)');
    expect(legend).toHaveTextContent('El registro no está ubicado en este punto.');
    expect(container.querySelector('[data-unplaced-coordinates]')).toHaveTextContent('Sin dibujar: 5 ovnis-pr filas tienen coordenadas');
    expect(screen.getByRole('heading', { level: 3, name: 'Categorías' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /CONTAMINATION/ })).toBeChecked();
    expect(container.querySelector('[data-area-reference-counter]')).toHaveTextContent('2 de 6 no registran un municipio');
    expect(container.querySelector('[data-boundary-provenance]')).toHaveTextContent(/^Límites municipalesSin cargar\. /);

    fireEvent.click(screen.getByRole('button', { name: 'Cargar los límites municipales (TIGERweb 2025)' }));
    await waitFor(() => expect(container.querySelector('[data-outlined-total]')).toHaveTextContent('4 con contorno en 1 municipio.'));
    expect(within(screen.getByRole('list', { name: 'Municipios con contorno' })).getByText('Vieques')).toBeInTheDocument();
    expect(container.querySelector('[data-outlined-municipio="Vieques"]')).toHaveTextContent('Vieques: 4 (registrado como vieques)');
    expect(container.querySelector('[data-boundary-provenance]')).toHaveTextContent('Certificación del registro');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a selected record and Location Intel in Spanish', async () => {
    const { container } = mount(<PropertyMap initialView={{ center: [-66.4, 18.2], zoom: 8 }} />);
    await screen.findByTestId('canvas');
    expect(screen.getByText('Haz clic en el mapa, selecciona un registro o escribe una ubicación.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar inteligencia' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Escribe una latitud y una longitud, por ejemplo 18.2, -66.5.');

    const records = within(container.querySelector('[data-mapped-records]'));
    expect(records.getByRole('heading', { name: 'Registros en el mapa' })).toBeInTheDocument();
    fireEvent.click(await records.findByRole('button', { name: /Boil water notice/ }));
    const record = container.querySelector('[data-selected-record]');
    expect(record).toHaveTextContent('CategoríaCONTAMINATION');
    expect(record.querySelector('[data-selected-precision]')).toHaveTextContent('Punto representativo. Una posición sustituta');
    expect(record).toHaveTextContent('(WGS84, tal como se registró)');
    expect(within(record).getByRole('link', { name: 'Procedencia' })).toHaveAttribute('href', '/evidence/Entities/evo:alerts:a');
    expect(within(record).getByRole('link', { name: 'Entidad' })).toBeInTheDocument();

    const intel = container.querySelector('[data-location-intel]');
    await waitFor(() => expect(intel.querySelector('[data-intel-total]')).toBeTruthy());
    expect(intel.querySelector('[data-intel-total]')).toHaveTextContent('1 registro en el mapa a menos de 1.00 km: CONTAMINATION 1');
    expect(intel.querySelector('[data-intel-municipio]')).toHaveTextContent('Sin determinar: la capa de límites municipales no está cargada.');
    expect(intel.querySelector('[data-intel-row]')).toHaveTextContent('Punto representativo');
    // The distance basis comes from the Hub and reads as sent.
    expect(intel.querySelector('[data-intel-row]')).toHaveTextContent('distance to a representative point');
  });

  it('is unchanged in English', async () => {
    const { container } = mount(<PropertyMap initialView={{ center: [-66.4, 18.2], zoom: 8 }} />, 'en');
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'Property Map' })).toBeInTheDocument();
    await waitFor(() => expect(container.querySelector('[data-precision-legend="OBSERVED_POINT"]')).toHaveTextContent('Observed point (1)'));
    expect(screen.getByRole('button', { name: 'Load municipio boundaries (TIGERweb 2025)' })).toBeInTheDocument();
  });
});

describe('Digital Twin in Spanish and English', () => {
  it('names its panels, controls and details in Spanish', async () => {
    const { container } = mount(<DigitalTwin />);
    await screen.findByRole('button', { name: 'Exportar GeoJSON' });
    await screen.findByTestId('perspective');
    expect(screen.getByRole('heading', { level: 2, name: 'Gemelo digital' })).toBeInTheDocument();
    const controls = within(screen.getByRole('region', { name: 'Controles del gemelo digital' }));
    expect(controls.getByRole('checkbox', { name: /^Hallazgos/ })).toBeChecked();
    expect(container.querySelector('[data-dt-findings-status]')).toHaveTextContent('Ningún hallazgo tiene geometría');
    expect(container.querySelector('[data-dt-live-status]')).toHaveTextContent('Sin fuente en vivo; vigentes: 1 (dentro de una ventana de vigencia declarada)');
    expect(controls.getByRole('button', { name: 'Reproducir' })).toBeInTheDocument();
    expect(within(controls.getByLabelText('Ventana')).getByRole('option', { name: 'Un año antes del cursor' })).toBeInTheDocument();
    expect(controls.getByRole('checkbox', { name: 'Mostrar sin fecha (1)' })).toBeChecked();

    for (const name of ['Perspectiva', 'Orto / cenital', 'Imágenes aéreas', 'Detalles']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Maximizar Detalles' })).toBeInTheDocument();
    expect(seen['digital-twin-ortho'].label).toMatch(/^Mapa cenital\./);
    expect(seen['digital-twin-overhead'].label).toMatch(/^Ortoimágenes aéreas\./);

    expect(screen.getByText('Ningún registro seleccionado.')).toBeInTheDocument();
    expect(container.querySelector('[data-dt-elevation]')).toHaveTextContent('Selecciona un registro para leer su elevación de CUDEM.');
    expect(container.querySelector('[data-dt-counts]')).toHaveTextContent('3 mostrados · 0 fuera de la ventana de tiempo · 1 sin fecha');
    expect(container.querySelector('[data-dt-window]')).toHaveTextContent('2001-02-03 a 2019-12-31');
    expect(container.querySelector('[data-dt-terrain-status]')).toHaveTextContent(/^Enlace 3D: /);
    expect(container.querySelector('[data-dt-terrain-tiles]')).toHaveTextContent('Aún no se ha leído ninguna tesela de CUDEM en esta vista.');
    expect(screen.getByRole('heading', { name: 'Procedencia del terreno (DEM)' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('reads a stand-in record in Spanish and keeps the height as formatted', async () => {
    const { container } = mount(<DigitalTwin />);
    await screen.findByRole('button', { name: 'Exportar GeoJSON' });
    fireEvent.click(within(container.querySelector('[data-dt-records]')).getByRole('button', { name: /Boil water notice/ }));
    expect(container.querySelector('[data-dt-point]')).toHaveTextContent('(WGS84) · una posición sustituta: no se sabe que el registro esté aquí');
    await waitFor(() => expect(container.querySelector('[data-dt-elevation]')).toHaveTextContent('1322.7 m PRVD02'));
    expect(container.querySelector('[data-dt-elevation]')).toHaveTextContent('(terreno en la posición sustituta, no en el registro)');
  });

  it('exports the same file whatever the language on screen', async () => {
    mount(<DigitalTwin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar GeoJSON' }));
    const [name, body, type] = downloadText.mock.calls[0];
    expect([name, type]).toEqual(['digital-twin.geojson', 'application/geo+json']);
    expect(body).toContain('Hub store (federation-spatial-features-v1)');
    expect(body).not.toMatch(/Gemelo|Hallazgos|mostrados/);
  });

  it('is unchanged in English', async () => {
    const { container } = mount(<DigitalTwin />, 'en');
    await screen.findByRole('button', { name: 'Export GeoJSON' });
    expect(screen.getByRole('region', { name: 'Ortho / top-down' })).toBeInTheDocument();
    expect(container.querySelector('[data-dt-live-status]')).toHaveTextContent('No live feed; 1 current (inside a declared validity window)');
    expect(container.querySelector('[data-dt-counts]')).toHaveTextContent('3 shown · 0 outside the time window · 1 undated');
  });
});
