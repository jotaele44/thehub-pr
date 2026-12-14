import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { acquireOnlineSource } from '@/gis/acquisitionFacade';
import { NOT_A_FINDING } from '@/gis/aoiComparison';
import { elevationAt } from '@/gis/cudem';
import { downloadText } from '@/lib/download';
import AoiComparison from './AoiComparison';
import InterpretiveLayers from './InterpretiveLayers';

// The AOI comparison and the subsurface and interpretive views in both
// languages. Headings, labels, table columns, buttons, counts and the fixed
// banners follow the language. What a producer or a source recorded (category,
// stream, municipio and layer names, certification codes) is left alone, and so
// is everything written into the downloaded receipt. The sentences built in
// src/gis/ (the store basis, the multiplicity note, refusals) come with a
// catalogue key, so the screen shows them in its language while the receipt
// keeps the English.

vi.mock('@/api/federationClient', () => ({ federation: { spatial: { features: vi.fn() } } }));
vi.mock('@/gis/acquisitionFacade', () => ({ acquireOnlineSource: vi.fn() }));
vi.mock('@/gis/cudem', async (importOriginal) => ({ ...(await importOriginal()), elevationAt: vi.fn() }));
vi.mock('@/lib/download', () => ({ downloadText: vi.fn() }));
const seen = {};
// MapLibre needs WebGL, which jsdom lacks; the stub exposes what the map is asked to draw.
vi.mock('@/components/gis/PropertyMapCanvas', () => ({
  default: (props) => {
    seen.canvas = props;
    return <div data-testid="canvas" role="region" aria-label={props.label} />;
  },
}));

const square = (west, south, east, north) => ({
  type: 'Polygon', coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
});
function feature(id, lon, lat, props = {}) {
  return {
    type: 'Feature', id, geometry: { type: 'Point', coordinates: [lon, lat] },
    properties: {
      evidence_id: id, title: id, category: 'utility_asset', stream: 'entities', producer: 'aguayluz-pr',
      geometry_precision: 'OBSERVED_POINT', declared_epistemic_class: 'CURATED', ...props,
    },
  };
}
const STORE = { kind: 'bounded-sample', cap_per_stream: 400, streams: { entities: { sampled: 10, actual: 48224 } } };
const BASE = {
  contract: 'federation-spatial-features-v1', type: 'FeatureCollection', truncated: false,
  categories: [], not_drawn: [], area_references: [], precision_counts: {}, coordinates_without_point_precision: {}, store: STORE,
};
// 6 records in the study box, 2 in the control box, 1 stand-in in the study box, 1 outside both.
const AOI_FEATURES = {
  ...BASE,
  features: [
    ...Array.from({ length: 6 }, (_, i) => feature(`s${i}`, -0.9 + i * 0.1, 0.5)),
    feature('stand-in', -0.5, 0.6, { geometry_precision: 'REPRESENTATIVE_POINT' }),
    feature('c0', 1.5, 0.5), feature('c1', 2.5, 0.5), feature('far', 9, 9),
  ],
};
const GEOLOGY_FEATURES = {
  ...BASE,
  features: [
    feature('evo:entities:m', -66.59, 18.17, { category: 'mineral_occurrence', producer: 'spiderweb-pr' }),
    feature('evo:entities:s', -66.59, 18.17, { category: 'sensor_site', producer: 'spiderweb-pr' }),
  ],
};
const LAYER = {
  geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { OBJECTID: 1 }, geometry: square(-65.8, 17.9, -65.7, 18.1) }] },
  snapshotSha256: 'a'.repeat(64), queryReceiptSha256: 'b'.repeat(64),
  certification: { status: 'PROVISIONAL_PROVIDER_RUNTIME' }, sourceManifest: { retrievalUtc: '2026-10-07T10:00:00Z' },
  manifest: { featureCount: 1 },
};

function mount(ui, data, locale = 'es-PR') {
  federation.spatial.features.mockResolvedValue(data);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  federation.spatial.features.mockReset();
  acquireOnlineSource.mockReset();
  elevationAt.mockReset();
  downloadText.mockReset();
});

describe('AOI comparison in Spanish and English', () => {
  async function compareInSpanish() {
    const view = mount(<AoiComparison />, AOI_FEATURES);
    await screen.findByTestId('canvas');
    fireEvent.change(screen.getByLabelText('Recuadro de Área de estudio'), { target: { value: '-1,0,0,1' } });
    fireEvent.change(screen.getByLabelText('Recuadro de Control 1'), { target: { value: '1,0,3,1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));
    await screen.findByText('COMPARACIÓN DE FONDO — no es un hallazgo');
    return view;
  }

  it('draws its headings, form and map label in Spanish', async () => {
    mount(<AoiComparison />, AOI_FEATURES);
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'Comparación de áreas de interés' })).toBeInTheDocument();
    expect(screen.getByText(/no dice nada sobre la causa/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Áreas' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tipo de Área de estudio')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Tipo de Control 1')).getByRole('option', { name: 'Recuadro' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Añadir área de control' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cargar los límites municipales (TIGERweb 2025)' })).toBeInTheDocument();
    expect(seen.canvas.label).toMatch(/^Mapa de las áreas de estudio y de control/);
    expect(screen.queryByText('AOI comparison')).toBeNull();
  });

  it('shows the results in Spanish and leaves recorded values and library sentences as they are', async () => {
    const { container } = await compareInSpanish();
    expect(screen.getByRole('heading', { level: 3, name: 'Resultados' })).toBeInTheDocument();
    expect(screen.queryByText(NOT_A_FINDING)).toBeNull();
    const areas = within(container.querySelector('[data-aoi-summary]'));
    expect(areas.getByRole('columnheader', { name: 'Rol' })).toBeInTheDocument();
    expect(areas.getByRole('rowheader', { name: 'Estudio (recuadro)' })).toBeInTheDocument();
    expect(areas.getByRole('rowheader', { name: 'Control 1 (recuadro)' })).toBeInTheDocument();
    expect(areas.getByText('estudio')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Razón de tasas' })).toBeInTheDocument();
    const row = container.querySelector('[data-comparison-row]');
    expect(within(row).getByRole('rowheader')).toHaveTextContent('aguayluz-pr · entities · utility_asset');
    expect(row.querySelector('[data-study-stand-ins]')).toHaveTextContent('1 punto representativo, pertenencia no determinada');
    expect(row.querySelector('[data-ratio]')).toHaveTextContent(/^\d+\.\d+ \(IC 95% \d+\.\d+–\d+\.\d+\)$/);
    expect(container.querySelector('[data-outside]')).toHaveTextContent('1 registro está fuera de todas las áreas y no se cuenta.');
    // Built in src/gis/ and written into the receipt in English; on screen they follow the language.
    expect(container.querySelector('[data-multiplicity]')).toHaveTextContent('Se probó 1 comparación; los valores p no se ajustan por comparaciones múltiples.');
    expect(container.querySelector('[data-results-store]')).toHaveTextContent('El almacén del Hub es una muestra acotada');
    expect(container.querySelector('[data-store-basis]')).toHaveTextContent('El almacén del Hub es una muestra acotada');
  });

  it('refuses an overlapping control and an unreadable box in Spanish, naming the areas as the table does', async () => {
    mount(<AoiComparison />, AOI_FEATURES);
    await screen.findByTestId('canvas');
    fireEvent.change(screen.getByLabelText('Recuadro de Área de estudio'), { target: { value: '-1,0,0,1' } });
    fireEvent.change(screen.getByLabelText('Recuadro de Control 1'), { target: { value: '-0.5,0,0.5,1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'El control «Control 1 (recuadro)» se solapa con el área de estudio «Estudio (recuadro)»; los controles deben estar separados de ella.');
    fireEvent.change(screen.getByLabelText('Recuadro de Control 1'), { target: { value: 'a la vuelta' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(
      'Control 1: El área debe ser minLon,minLat,maxLon,maxLat dentro de los límites de WGS84.'));
  });

  it('writes the same receipt whatever the language on screen', async () => {
    await compareInSpanish();
    fireEvent.click(screen.getByRole('button', { name: 'Descargar el recibo (JSON)' }));
    const receipt = JSON.parse(downloadText.mock.calls[0][1]);
    expect(JSON.stringify(receipt)).toContain(NOT_A_FINDING);
    expect(JSON.stringify(receipt)).toContain('Study (bbox)');
    expect(JSON.stringify(receipt)).not.toContain('recuadro');
  });

  it('names the area in Spanish in front of a validation error', async () => {
    mount(<AoiComparison />, AOI_FEATURES);
    await screen.findByTestId('canvas');
    fireEvent.change(screen.getByLabelText('Recuadro de Área de estudio'), { target: { value: '-1,0,0,1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comparar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/^Control 1: /);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir área de control' }));
    expect(screen.getByRole('button', { name: 'Quitar Control 2' })).toHaveTextContent('Quitar');
  });

  it('is unchanged in English and has no accessibility violation in Spanish', async () => {
    const english = mount(<AoiComparison />, AOI_FEATURES, 'en');
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'AOI comparison' })).toBeInTheDocument();
    expect(screen.getByLabelText('Study AOI bounding box')).toBeInTheDocument();
    english.unmount();
    const { container } = await compareInSpanish();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('reports a failed read in Spanish', async () => {
    federation.spatial.features.mockRejectedValue(new Error('HTTP 500'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<HubLocale locale="es-PR"><QueryClientProvider client={client}><AoiComparison /></QueryClientProvider></HubLocale>);
    expect(await screen.findByRole('alert')).toHaveTextContent('El Hub no pudo devolver los elementos espaciales: HTTP 500');
  });
});

describe('Subsurface and interpretive layers in Spanish and English', () => {
  it('draws both groups in Spanish and keeps source names and codes as recorded', async () => {
    acquireOnlineSource.mockResolvedValue(LAYER);
    const { container } = mount(<InterpretiveLayers />, GEOLOGY_FEATURES);
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'Capas del subsuelo e interpretativas' })).toBeInTheDocument();
    expect(screen.getByText(/Las alturas del terreno son de CUDEM, PRVD02\./)).toBeInTheDocument();
    const documented = container.querySelector('[data-group="documented"]');
    expect(within(documented).getByRole('heading', { level: 3 })).toHaveTextContent('Documentado');
    expect(documented).toHaveTextContent('Sumideros kársticos según los delinea SIGE');
    expect(documented.querySelector('[data-hub-documented]')).toHaveTextContent('1 registro documentado en el Hub');
    const modelled = container.querySelector('[data-group="modelled"]');
    expect(modelled).toHaveTextContent('MODELADO — no es geometría observada');
    expect(modelled).toHaveTextContent('0 registros modelados. Ningún productor exporta una capa modelada o interpretativa');
    expect(modelled).toHaveTextContent('INTERPRETIVE');
    expect(screen.getByText(/^1 otro registro del Hub no es una capa de geología/)).toBeInTheDocument();
    expect(seen.canvas.label).toMatch(/^Mapa de las capas documentadas/);

    const row = container.querySelector('[data-layer="pr-sige-sumideros"]');
    fireEvent.click(within(row).getByRole('button', { name: /^Cargar / }));
    await waitFor(() => expect(row.querySelector('[data-layer-provenance]')).toBeTruthy());
    expect(row.querySelector('[data-layer-provenance]')).toHaveTextContent(/^1 elemento · .+ · certificación del registro PROVISIONAL_PROVIDER_RUNTIME · adquisición /);
    expect(within(row).getByRole('checkbox', { name: 'Mostrar en el mapa' })).toBeChecked();
  });

  it('draws the terrain profile panel in Spanish', async () => {
    elevationAt.mockImplementation(async (lon) => (lon < -65.5 ? { metres: 100 + lon, tile: 'ncei19_n18x25_w066x00' } : null));
    const { container } = mount(<InterpretiveLayers />, GEOLOGY_FEATURES);
    await screen.findByTestId('canvas');
    expect(screen.getByText('Aún no hay perfil. Indica un inicio y un fin, o haz clic en dos puntos del mapa.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Inicio (lat, lon)'), { target: { value: 'norte' } });
    fireEvent.change(screen.getByLabelText('Fin (lat, lon)'), { target: { value: '18.0, -65.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trazar perfil' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('El inicio no es un par «lat, lon».');
    fireEvent.change(screen.getByLabelText('Inicio (lat, lon)'), { target: { value: '18.0, -66.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trazar perfil' }));
    await waitFor(() => expect(container.querySelector('[data-profile-stats]')).toBeTruthy());
    expect(container.querySelector('[data-profile-stats]')).toHaveTextContent(/^100 muestras · \d+ con altura de CUDEM · \d+ sin altura \(vacíos, no ceros\) · /);
    expect(container.querySelector('[data-profile-datum]')).toHaveTextContent('Alturas: PRVD02 (EPSG:6641)');
    expect(container.querySelector('[data-profile-subsurface]')).toHaveTextContent('no se dibuja nada bajo la superficie');
    expect(screen.getByRole('img', { name: /^Perfil del terreno, alturas PRVD02 de CUDEM/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Capas documentadas que cruza' })).toHaveTextContent('Esta línea no cruza ninguna de las capas cargadas y visibles.');
    expect(screen.getByRole('button', { name: 'Descargar CSV' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is unchanged in English', async () => {
    const { container } = mount(<InterpretiveLayers />, GEOLOGY_FEATURES, 'en');
    await screen.findByTestId('canvas');
    expect(screen.getByRole('heading', { level: 2, name: 'Subsurface and interpretive layers' })).toBeInTheDocument();
    expect(container.querySelector('[data-group="modelled"]')).toHaveTextContent('MODELLED — not observed geometry');
    expect(screen.getByLabelText('Start (lat, lon)')).toBeInTheDocument();
  });
});
