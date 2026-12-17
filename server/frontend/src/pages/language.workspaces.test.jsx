import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import MoneySweep from './MoneySweep';
import Centinelas from './Centinelas';
import AguaYLuz from './AguaYLuz';
import Ovnis from './Ovnis';
import Skywatcher from './Skywatcher';
import Spiderweb from './Spiderweb';

// The six producer workspaces in both languages: tab names, ledger columns,
// buttons and stored vocabulary follow the language; what a person or a
// producer recorded (titles, ids, a producer's own codes) is left alone.

const DATA = {
  Contracts: [{
    id: 1, contract_id: 'ctr-001', title: 'Reparación de la represa Carraízo', agency: 'AAA',
    award_amount: 1250000, procurement_type: 'SoleSource', status: 'Flagged',
  }],
  PublicMatters: [{ id: 1, matter_id: 'mat-001', title: 'Vista pública sobre tarifas', municipality: 'Ponce', routed_to: 'MoneySweep-PR', confidence: 'Medium', status: 'Routed' }],
  InfrastructureAssets: [{ id: 1, asset_id: 'ast-001', name: 'Estación La Plata', asset_type: 'PumpStation', municipality: 'Toa Alta', status: 'Active', sensitivity: 'Internal' }],
  OutdoorConditions: [{
    id: 'out-ut', municipality: 'Utuado', level: 'CAUTION', rip_current_state: 'NOT_COVERED',
    sea_state_state: 'STALE', buoy_station: '41056', wind_speed_kt: 11.7,
    beach_water_quality_state: 'REPORTED', beach_advisories: 1,
    river_flood_state: 'REPORTED', river_flood_category: 'minor',
    nws_alerts_state: 'NONE_ACTIVE', access_closures_state: 'REPORTED', closures: 1, closure_assets: 'El Portal',
    as_of: '2026-10-19T12:00:00Z', _producers: ['aguayluz-pr'],
  }],
  PatternObservations: [{ id: 1, pattern_id: 'pat-001', linked_case_id: 'case-001', pattern_type: 'Light', confidence: 'High', status: 'Accepted' }],
  AirspaceEvents: [{ id: 1, event_id: 'evt-001', title: 'Vuelo sin transpondedor', event_type: 'Drone', municipality: 'Ceiba', confidence: 'Low', status: 'Correlated' }],
  GraphEdges: [{ id: 1, edge_id: 'edge-001', source_node_id: 'n-1', target_node_id: 'n-2', relationship_type: 'DependsOn', evidence_tier: 'T2', status: 'Proposed' }],
};

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: DATA[name] || [], create: vi.fn(), update: vi.fn(), saving: false }),
}));
// Each of these is extracted in its own change; here they only need to exist.
vi.mock('@/components/intelligence/IntelligenceWorkspace', () => ({ default: () => <p>workspace</p> }));
vi.mock('@/components/feed/AguaYLuzFeedTab', () => ({ default: () => <p>feed</p> }));
vi.mock('@/components/feed/MoneySweepFeedTab', () => ({ default: () => <p>feed</p> }));
vi.mock('@/components/feed/MoneySweepLeaderboardsTab', () => ({ default: () => <p>leaderboards</p> }));
vi.mock('@/components/sources/SourceMonitorLedger', () => ({ default: () => <p>monitor</p> }));
vi.mock('@/components/shared/ModuleMapTab', () => ({ default: () => <p>map</p> }));
vi.mock('@/components/research/OvnisResearchTabs', () => ({ ReportsWorkspace: () => <p>reports</p>, ShowLog: () => <p>show log</p> }));
vi.mock('@/components/sky/SkyWorkspace', () => ({ default: () => <p>sky</p> }));

function show(page, locale, url) {
  return render(
    <HubLocale locale={locale}>
      <MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>
    </HubLocale>,
  );
}

const NO_RAW_KEYS = /\b(shared|field|workspace|ledger|module|value)\.[a-z_]+(\.[A-Za-z_]+)*\b/;
const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
const columnNames = () => screen.getAllByRole('columnheader').map((cell) => cell.textContent);
const usd = (amount, locale) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(amount);

describe('producer workspaces in Spanish', () => {
  it('MoneySweep: header, tabs, ledger and stored values', () => {
    show(<MoneySweep />, 'es-PR', '/moneysweep?tab=contracts');
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'MoneySweep-PR' })).toBeInTheDocument();
    expect(screen.getByText(/Registros de fondos públicos, compras, subvenciones e influencia · antes:/)).toBeInTheDocument();
    expect(tabNames()).toEqual(['Flujo de adquisiciones y fondos', 'Clasificaciones', 'Contratos', 'Suplidores', 'Señales de anomalía', 'Monitor']);
    expect(screen.getByRole('button', { name: 'Nuevo contrato' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar contratos…')).toBeInTheDocument();
    expect(columnNames()).toEqual(['ID', 'Título', 'Agencia', 'Monto', 'Adquisición', 'Estado']);
    const row = screen.getByText('Reparación de la represa Carraízo').closest('tr');
    expect(within(row).getByText('Fuente única')).toBeInTheDocument();
    expect(within(row).getByText('Señalado')).toBeInTheDocument();
    expect(within(row).getByText(usd(1250000, 'es-PR'))).toBeInTheDocument();
    expect(within(row).getByText('ctr-001')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('MoneySweep: the edit sheet is titled in Spanish', () => {
    show(<MoneySweep />, 'es-PR', '/moneysweep?tab=contracts');
    fireEvent.click(screen.getByText('Reparación de la represa Carraízo'));
    expect(screen.getByRole('heading', { name: 'Editar contrato' })).toBeInTheDocument();
  });

  it('Centinelas', () => {
    show(<Centinelas />, 'es-PR', '/centinelas');
    expect(tabNames()).toEqual(['Asuntos públicos', 'Mapa', 'Monitor']);
    expect(screen.getByRole('button', { name: 'Nuevo asunto' })).toBeInTheDocument();
    expect(columnNames()).toEqual(['ID', 'Título', 'Municipio', 'Encaminado a', 'Confianza', 'Estado']);
    const row = screen.getByText('Vista pública sobre tarifas').closest('tr');
    expect(within(row).getByText('Encaminado')).toBeInTheDocument();
    // A repository name is a name.
    expect(within(row).getByText('MoneySweep-PR')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('AguaYLuz: assets', () => {
    show(<AguaYLuz />, 'es-PR', '/aguayluz?tab=assets');
    expect(tabNames()).toEqual(['Área de trabajo', 'Flujo de agua y energía', 'Activos de infraestructura', 'Alertas operacionales', 'Riesgos de continuidad', 'Condiciones al aire libre', 'Entorno', 'Monitor']);
    expect(screen.getByText(/Los resúmenes de infraestructura están depurados/)).toBeInTheDocument();
    const row = screen.getByText('Estación La Plata').closest('tr');
    expect(within(row).getByText('Estación de bombeo')).toBeInTheDocument();
    expect(within(row).getByText('Activo')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('AguaYLuz: outdoor conditions keep the producer codes and translate the sentences', () => {
    show(<AguaYLuz />, 'es-PR', '/aguayluz?tab=outdoor');
    expect(screen.getByText(/Es contexto de condiciones, no un consejo de seguridad/)).toBeInTheDocument();
    const row = within(screen.getByText('Utuado').closest('tr'));
    expect(row.getByText('viento de 11.7 kt, sin oleaje')).toBeInTheDocument();
    expect(row.getByText('1 aviso')).toBeInTheDocument();
    expect(row.getByText('Etapa de inundación: minor')).toBeInTheDocument();
    expect(row.getByText('1 cierre (El Portal)')).toBeInTheDocument();
    // AguaYLuz's own state codes are shown as recorded.
    expect(row.getByText('CAUTION')).toBeInTheDocument();
    expect(row.getAllByText('NOT_COVERED').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('Ovnis', () => {
    show(<Ovnis />, 'es-PR', '/ovnis');
    expect(tabNames()).toEqual(['Observaciones de patrones', 'Informes de testigos', 'Informes', 'Registro de programas', 'Monitor']);
    expect(screen.getByText(/Los datos de testigos se guardan solo como resúmenes depurados/)).toBeInTheDocument();
    const row = screen.getByText('pat-001').closest('tr');
    expect(within(row).getByText('Luz')).toBeInTheDocument();
    expect(within(row).getByText('Aceptada')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('Skywatcher', () => {
    show(<Skywatcher />, 'es-PR', '/skywatcher?view=events');
    expect(tabNames()).toEqual(['Área de trabajo', 'Cielo', 'Eventos del espacio aéreo', 'Mapa', 'Revisiones de correlación', 'Monitor']);
    const row = screen.getByText('Vuelo sin transpondedor').closest('tr');
    expect(within(row).getByText('Dron')).toBeInTheDocument();
    expect(within(row).getByText('Correlacionado')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('Spiderweb', () => {
    show(<Spiderweb />, 'es-PR', '/spiderweb?tab=edges');
    expect(tabNames()).toEqual(['Área de trabajo', 'Nodos del grafo', 'Mapa', 'Aristas del grafo', 'Monitor']);
    expect(columnNames()).toEqual(['ID', 'Origen', 'Destino', 'Relación', 'Nivel', 'Estado']);
    const row = screen.getByText('edge-001').closest('tr');
    expect(within(row).getByText('Depende de')).toBeInTheDocument();
    expect(within(row).getByText('Propuesta')).toBeInTheDocument();
    expect(within(row).getByText('T2')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('MoneySweep in Spanish has no accessibility violations', async () => {
    const { container } = show(<MoneySweep />, 'es-PR', '/moneysweep?tab=contracts');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('producer workspaces in English are word for word what they were', () => {
  it('MoneySweep', () => {
    show(<MoneySweep />, 'en', '/moneysweep?tab=contracts');
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByText(/Public money, procurement, grants & influence records · legacy:/)).toBeInTheDocument();
    expect(tabNames()).toEqual(['Procurement + Funding Feed', 'Leaderboards', 'Contracts', 'Vendors', 'Anomaly Flags', 'Monitor']);
    expect(screen.getByRole('button', { name: 'New Contract' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search contracts…')).toBeInTheDocument();
    expect(columnNames()).toEqual(['ID', 'Title', 'Agency', 'Amount', 'Procurement', 'Status']);
    const row = screen.getByText('Reparación de la represa Carraízo').closest('tr');
    expect(within(row).getByText('SoleSource')).toBeInTheDocument();
    expect(within(row).getByText('Flagged')).toBeInTheDocument();
    expect(within(row).getByText('$1,250,000')).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByRole('heading', { name: 'Edit Contract' })).toBeInTheDocument();
  });

  it('the other five keep their tab names', () => {
    const cases = [
      [<Centinelas key="c" />, '/centinelas', ['Public Matters', 'Map View', 'Monitor']],
      // AguaYLuz gained the Environment tab (Phase 7, P7-A); every name that was there before is unchanged and in the same order
      [<AguaYLuz key="a" />, '/aguayluz', ['Workspace', 'Water + Power Feed', 'Infrastructure Assets', 'Operational Alerts', 'Continuity Risks', 'Outdoor Conditions', 'Environment', 'Monitor']],
      [<Ovnis key="o" />, '/ovnis', ['Pattern Observations', 'Witness Reports', 'Reports', 'Show Log', 'Monitor']],
      [<Skywatcher key="s" />, '/skywatcher', ['Workspace', 'Sky', 'Airspace Events', 'Map View', 'Correlation Reviews', 'Monitor']],
      [<Spiderweb key="w" />, '/spiderweb', ['Workspace', 'Graph Nodes', 'Map View', 'Graph Edges', 'Monitor']],
    ];
    for (const [page, url, names] of cases) {
      const { unmount } = show(page, 'en', url);
      expect(tabNames()).toEqual(names);
      unmount();
    }
  });
});
