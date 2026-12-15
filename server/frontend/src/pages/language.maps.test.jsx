import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import ProgramTimeline from '@/components/ProgramTimeline';
import GisViewSwitch from '@/components/gis/GisViewSwitch';
import ModuleMapTab from '@/components/shared/ModuleMapTab';
import GISWorkspace from './GISWorkspace';
import Timeline from './Timeline';

// The event timeline, the program timeline, the map tab and the GIS workspace
// page in both languages. Headings, buttons, counts and the phase names follow
// the language; what a producer recorded (titles, categories, ids, renderer
// and gate codes) is left alone.

vi.mock('@/api/federationClient', () => ({ federation: { timeline: { query: vi.fn() } } }));
vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: () => ({ rows: [{ id: 1, lat: 18.2, lon: -66.4 }, { id: 2 }], isLoading: false }),
}));
vi.mock('@/components/shared/MultiMarkerMap', () => ({ default: () => <div data-testid="map" /> }));
vi.mock('@/gis/renderers/RendererSurface', () => ({ default: () => <div data-testid="renderer" /> }));
vi.mock('@/components/gis/DigitalTwin', () => ({ default: () => null }));
vi.mock('@/components/gis/AoiComparison', () => ({ default: () => null }));
vi.mock('@/components/gis/InterpretiveLayers', () => ({ default: () => null }));
vi.mock('@/components/gis/PropertyMap', () => ({ default: () => null }));

const EVENT = {
  evidence_id: 'evo:observations:obs_1', observation_id: 'obs_1', entity_id: 'ent_1', case_id: 'PRUAP-0001',
  title: 'Offshore', category: 'USO', environment: 'underwater', date: '1927-10-06', time: null,
  temporal_precision: 'DATE_ONLY', era: '1920s', narrative: null,
  place: { municipality: null, location_name: null }, evidence_tier: 'T3', source_id: null, source: null,
  producers: ['ovnis-pr'], synthetic: true, findings: [{ id: 'f1' }],
  evidence_href: '/evidence/Observations/obs_1', entity_href: '/entity/ent_1',
};
const RESPONSE = {
  contract: 'federation-event-timeline-v1', producer: 'ovnis-pr', producer_status: 'AVAILABLE', sort: 'oldest',
  loaded_events: 3, matched: 1, undated: 1, excluded_synthetic: 2, findings_total: 4, findings_status: 'AVAILABLE',
  categories: [{ category: 'USO', count: 1 }], events: [EVENT], next_cursor: 'c2',
};

const ITEMS = [
  { id: 'a', title: 'Producer freshness', detail: 'Verify heads.', category: 'Federation', phase: 'NOW' },
  { id: 'b', title: 'Final freeze', detail: 'Waits on gates.', category: 'Release', phase: 'BLOCKED' },
  { id: 'c', title: 'Old step', detail: 'Closed.', category: 'Release', phase: 'COMPLETED' },
];

function mount(ui, { locale = 'es-PR', route = '/' } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  federation.timeline.query.mockReset();
  federation.timeline.query.mockResolvedValue(RESPONSE);
});

describe('the event timeline', () => {
  it('reads in Spanish and leaves recorded text alone', async () => {
    const { container } = mount(<Timeline />);
    expect(await screen.findByRole('heading', { name: 'Offshore' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cronología de eventos' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Orden' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Más antiguos primero' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Solo hallazgos' })).toBeInTheDocument();
    expect(screen.getByLabelText('Incluir filas sintéticas / de prueba')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /USO/ })).toBeInTheDocument();
    expect(screen.getByText('fecha')).toBeInTheDocument();
    expect(screen.getByText('Nivel T3')).toBeInTheDocument();
    expect(screen.getByText('Fila sintética / de prueba')).toBeInTheDocument();
    expect(screen.getByText(/Lugar no registrado/)).toBeInTheDocument();
    expect(screen.getByText('No se exportó narrativa para este caso.')).toBeInTheDocument();
    expect(screen.getByText('1 hallazgo(s) de OVNIS nombran este caso.')).toBeInTheDocument();
    expect(screen.getByText('El Hub no tiene la fuente')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Procedencia' })).toHaveAttribute('href', '/evidence/Observations/obs_1');
    expect(screen.getByRole('link', { name: 'Reconstrucción del caso' })).toBeInTheDocument();
    expect(container.querySelector('[data-timeline-summary]')).toHaveTextContent(
      '3 eventos en el almacén de este Hub · 1 coinciden · 1 sin fecha, al final · sintéticos excluidos: 2 · 4 hallazgos de OVNIS registrados',
    );
    expect(screen.getByRole('button', { name: 'Eventos siguientes' })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('keeps its English wording', async () => {
    const { container } = mount(<Timeline />, { locale: 'en' });
    expect(await screen.findByRole('heading', { name: 'Offshore' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Event Timeline' })).toBeInTheDocument();
    expect(screen.getByText('Tier T3')).toBeInTheDocument();
    expect(screen.getByText('1 OVNIS finding(s) name this case.')).toBeInTheDocument();
    expect(container.querySelector('[data-timeline-summary]')).toHaveTextContent(
      "3 events in this Hub's store · 1 match · 1 undated, listed last · 2 synthetic excluded · 4 OVNIS findings recorded",
    );
  });

  it('says in Spanish that the timeline failed', async () => {
    federation.timeline.query.mockRejectedValue(new Error('503'));
    mount(<Timeline />);
    expect(await screen.findByRole('alert')).toHaveTextContent('La cronología no está disponible: 503');
  });
});

describe('the program timeline', () => {
  it('reads in Spanish, with phase names translated and unknown phases as recorded', () => {
    mount(<ProgramTimeline producerId="language-test" items={ITEMS} />);
    expect(screen.getByRole('region', { name: 'Cronología del programa y trabajo próximo' })).toBeInTheDocument();
    expect(screen.getByText('ACTIVIDAD DEL PROGRAMA')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cronología' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Trabajo próximo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'TODAS' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'EN COLA' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prioridad' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar actividad, función o estado')).toBeInTheDocument();
    expect(screen.getAllByText('BLOQUEADO').length).toBeGreaterThan(1);
    expect(screen.getByText('COMPLETED')).toBeInTheDocument();
    expect(screen.getAllByText('Producer freshness').length).toBeGreaterThan(0);
  });

  it('keeps its English wording and a title the page passes', () => {
    mount(<ProgramTimeline producerId="language-test" items={ITEMS} title="Hub work" />, { locale: 'en' });
    expect(screen.getByText('PROGRAM ACTIVITY')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hub work' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Upcoming work' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ALL' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search activity, function, or state')).toBeInTheDocument();
  });
});

describe('the map pieces', () => {
  it('names the GIS views in Spanish', () => {
    mount(<GisViewSwitch view="workbench" setSearchParams={() => {}} />);
    expect(screen.getByRole('group', { name: 'Vista GIS' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mesa de trabajo' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Mapa de propiedades' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gemelo digital' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Subsuelo e interpretativas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comparación de áreas' })).toBeInTheDocument();
  });

  it('counts mapped records in Spanish and in English', () => {
    const point = (row) => ({ id: row.id, lat: row.lat, lon: row.lon, title: 'x' });
    const { unmount } = mount(<ModuleMapTab entityName="Any" buildPoint={point} />);
    expect(screen.getByText('1 de 2 registros tienen coordenadas y aparecen en el mapa.')).toBeInTheDocument();
    unmount();
    mount(<ModuleMapTab entityName="Any" buildPoint={point} />, { locale: 'en' });
    expect(screen.getByText('1 of 2 records have coordinates and are shown on the map.')).toBeInTheDocument();
  });

  it('shows the GIS workspace in Spanish and leaves renderer codes alone', () => {
    mount(<GISWorkspace />, { route: '/gis' });
    expect(screen.getByRole('heading', { name: 'Espacio GIS de la federación' })).toBeInTheDocument();
    expect(screen.getByText(/estado canónico independiente del renderizador/)).toBeInTheDocument();
    expect(screen.getByText('Estado del renderizador')).toBeInTheDocument();
    expect(screen.getByLabelText('Mapa base')).toBeInTheDocument();
    expect(screen.getByText('Añadir datos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dispositivo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'En línea' })).toBeInTheDocument();
    expect(screen.getByText('Elegir GeoJSON del dispositivo')).toBeInTheDocument();
    expect(screen.getByText('Estado canónico')).toBeInTheDocument();
    expect(screen.getByText('Modo: 2d')).toBeInTheDocument();
    expect(screen.getByText('Capas activas representadas: 0')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2D MapLibre' })).toBeInTheDocument();
  });

  it('keeps the GIS workspace wording in English', () => {
    mount(<GISWorkspace />, { locale: 'en', route: '/gis' });
    expect(screen.getByRole('heading', { name: 'Federation GIS Workspace' })).toBeInTheDocument();
    expect(screen.getByText(/renderer-independent canonical state\./)).toBeInTheDocument();
    expect(screen.getByLabelText('Basemap')).toBeInTheDocument();
    expect(screen.getByText('Ground resolution: 1000.00 m/px')).toBeInTheDocument();
    expect(screen.getByText('Provenance refs: 0')).toBeInTheDocument();
  });
});
