import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HubLocale } from '@/test/HubLocale';
import AguaYLuzFeedTab from './AguaYLuzFeedTab';
import MoneySweepFeedTab from './MoneySweepFeedTab';
import MoneySweepLeaderboardsTab from './MoneySweepLeaderboardsTab';
import StagingQueue from './StagingQueue';
import SourceHealthPanel from './SourceHealthPanel';
import SourceMonitorLedger from '@/components/sources/SourceMonitorLedger';

// The feed and leaderboard tabs and the monitored-sources table in both
// languages. Headings, buttons, counts and stored vocabulary follow the
// language; what a producer recorded (names, ids, its own codes) is left alone.

const NOW = Date.parse('2026-11-08T00:00:00Z');

const FEEDS = {
  'AguaYLuz-PR': {
    items: [{
      id: 1, feed_item_id: 'ayl-001', title: 'Avería en Caguas', event_type: 'Outage', utility_domain: 'Power',
      facility_name: 'Subestación Caguas', municipality: 'Caguas', customers_affected: 12500, sync_status: 'NeedsReview',
    }],
  },
  'MoneySweep-PR': {
    items: [{
      id: 1, award_id: 'AWD-1', vendor_name: 'Constructora del Este', agency_name: 'FEMA', amount: 1250000.5,
      funding_stream: 'CDBG-DR', sync_status: 'Promoted',
    }],
    lastRefresh: '2026-11-07T15:30:00Z',
  },
};

vi.mock('@/hooks/useLiveFeed', () => ({
  useLiveFeed: (module) => ({
    isLoading: false, isFetching: false, isError: false, dataUpdatedAt: Date.now(), intervalMs: 30000,
    staleAfterMs: 90000, sourceFreshness: [], sources: [], staging: [], lastRefresh: null,
    createItem: vi.fn(), updateItem: vi.fn(), saving: false, ...FEEDS[module],
  }),
}));

const MONITORS = [{
  id: 'aguayluz-pr:nwps_gauges', monitor_id: 'aguayluz-pr:nwps_gauges', producer: 'aguayluz-pr',
  source_id: 'nwps_gauges', name: 'NWPS river gauges', producer_family: 'HYDROMETEOROLOGY', evidence_tier: null,
  cadence: 'realtime', cadence_window_seconds: 7200, status: 'not_active',
  producer_last_package_at: new Date(NOW - 30 * 86400000).toISOString(),
  last_success_basis: 'OUTPUT_DERIVED', last_success_at: new Date(NOW - 3600 * 1000).toISOString(), origin: 'stream',
}];

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: () => ({
    rows: MONITORS,
    isFetching: false, create: vi.fn(), update: vi.fn(), saving: false,
  }),
}));

const STAGED = [{ id: 1, feed_item_id: 'ayl-002', title: 'Aviso de hervir agua', sync_status: 'New', source_system: 'PRASA', summary: 'Sector Las Piedras' }];
const SOURCES = [{ id: 1, source_id: 'luma-outages', label: 'LUMA outages', source_system: 'LUMA', fetch_kind: 'manual', health_status: 'Degraded', last_run_status: 'ok', last_item_count: 4, source_url: 'https://example.org/luma' }];

function show(node, locale) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{node}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

const names = (role) => screen.getAllByRole(role).map((el) => el.textContent.trim());

function leaderboardFetch() {
  const pass = { state: 'PASS', scopeId: 'pr-2026', consumerPackageSha256: 'abc123', inputRecords: 10, outOfScopeRecords: 4, retainedRecords: 6 };
  const top = { rows: [{ entityId: 'ASG-77', entityDisplayName: 'Suplidor Uno', currency: 'USD', metricValue: 1234.5, rank: 1, recordCount: 1, entityResolutionState: 'SOURCE_NATIVE' }] };
  return vi.fn((url) => Promise.resolve({
    ok: true,
    json: () => Promise.resolve(String(url).includes('/status') ? pass : top),
  }));
}

beforeEach(() => { vi.stubGlobal('fetch', leaderboardFetch()); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('feed tabs in Spanish', () => {
  it('AguaYLuz service feed', () => {
    show(<AguaYLuzFeedTab />, 'es-PR');
    expect(document.documentElement.lang).toBe('es-PR');
    expect(names('tab')).toEqual(['Flujo de servicio', 'Cola de preparación (0)', 'Fuentes']);
    expect(names('columnheader')).toEqual(['Dominio', 'Evento', 'Instalación', 'Municipio', 'Afectados', 'Estado']);
    expect(screen.getByRole('button', { name: 'Añadir evento de servicio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar ahora' })).toBeInTheDocument();
    expect(screen.getByText('En vivo')).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    // Stored vocabulary is translated; the record's own words are not.
    expect(within(row).getByText('Energía')).toBeInTheDocument();
    expect(within(row).getByText('Requiere revisión')).toBeInTheDocument();
    expect(within(row).getByText('Avería en Caguas')).toBeInTheDocument();
    expect(within(row).getByText('Outage')).toBeInTheDocument();
    expect(within(row).getByText('12,500')).toBeInTheDocument();
  });

  it('MoneySweep live feed', () => {
    show(<MoneySweepFeedTab />, 'es-PR');
    expect(names('tab')).toEqual(['Flujo en vivo', 'Cola de preparación (0)', 'Fuentes']);
    expect(names('columnheader')).toEqual(['Suplidor', 'Agencia', 'Monto', 'Fuente de fondos', 'Estado', 'Adjudicación']);
    expect(screen.getByRole('button', { name: 'Volver a consultar USAspending' })).toBeInTheDocument();
    expect(screen.getByText(/^Última obtención: /)).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByText('Promovido')).toBeInTheDocument();
    expect(within(row).getByText('$1,250,000.5')).toBeInTheDocument();
    expect(within(row).getByText('CDBG-DR')).toBeInTheDocument();
  });

  it('MoneySweep leaderboards', async () => {
    show(<MoneySweepLeaderboardsTab />, 'es-PR');
    expect(names('tab')).toEqual(['Emisión de deuda', 'Compras de emergencia de ASG']);
    expect(await screen.findByRole('heading', { name: 'Emisión de deuda pública certificada' })).toBeInTheDocument();
    expect(await screen.findByText('Suplidor Uno')).toBeInTheDocument();
    expect(names('columnheader')).toEqual(['Posición', 'Emisor', 'Monto a la par', 'Identidad']);
    expect(screen.getByText('Alcance: pr-2026')).toBeInTheDocument();
    expect(screen.getByText('$1,234.50')).toBeInTheDocument();
    // A producer's own codes read the same in both languages.
    expect(screen.getByText('PASS')).toBeInTheDocument();
    expect(screen.getByText('SOURCE_NATIVE')).toBeInTheDocument();
  });

  it('staging queue and source health', () => {
    show(<><StagingQueue items={STAGED} onSetStatus={vi.fn()} saving={false} /><SourceHealthPanel sources={SOURCES} /></>, 'es-PR');
    expect(names('button')).toEqual(['Verificar', 'Promover', 'Revisión', 'Aplazar']);
    expect(screen.getByRole('button', { name: 'Promover' })).toHaveAttribute('title', 'Verifique antes de promover al registro');
    expect(screen.getByText('Nuevo')).toBeInTheDocument();
    expect(names('columnheader')).toEqual(['Fuente', 'Sistema', 'Obtención', 'Salud', 'Vigencia', 'Última ejecución', 'Elementos', 'Enlace']);
    expect(screen.getByText('Degradado')).toBeInTheDocument();
    expect(screen.getByText('Vigente')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir la fuente LUMA outages' })).toBeInTheDocument();
  });

  it('monitored sources', () => {
    show(<SourceMonitorLedger now={NOW} />, 'es-PR');
    expect(names('columnheader')).toEqual(['Productor', 'ID', 'Nombre', 'Familia', 'Nivel', 'Cadencia', 'Estado declarado', 'Vigencia']);
    expect(screen.getByPlaceholderText('Buscar fuentes…')).toBeInTheDocument();
    expect(screen.getByText(/^Solo lectura\. Fuentes que monitorea cada productor/)).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByText('tiempo real')).toBeInTheDocument();
    expect(within(row).getByText('no activo')).toBeInTheDocument();
    expect(within(row).getByText('último éxito · de las salidas')).toBeInTheDocument();
    expect(within(row).getByText('NWPS river gauges')).toBeInTheDocument();
    expect(within(row).getByText('HYDROMETEOROLOGY')).toBeInTheDocument();
  });

  it('the AguaYLuz feed in Spanish has no accessibility violations', async () => {
    const { container } = show(<AguaYLuzFeedTab />, 'es-PR');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('feed tabs in English are word for word what they were', () => {
  it('AguaYLuz service feed', () => {
    show(<AguaYLuzFeedTab />, 'en');
    expect(document.documentElement.lang).toBe('en');
    expect(names('tab')).toEqual(['Service Feed', 'Staging Queue (0)', 'Sources']);
    expect(names('columnheader')).toEqual(['Domain', 'Event', 'Facility', 'Municipality', 'Affected', 'Status']);
    expect(screen.getByRole('button', { name: 'Add Service Event' })).toBeInTheDocument();
    expect(screen.getByText('Live')).toBeInTheDocument();
    expect(screen.getByText(/auto every 30s/)).toBeInTheDocument();
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByText('Power')).toBeInTheDocument();
    expect(within(row).getByText('NeedsReview')).toBeInTheDocument();
  });

  it('MoneySweep live feed and leaderboards', async () => {
    const { unmount } = show(<MoneySweepFeedTab />, 'en');
    expect(names('tab')).toEqual(['Live Feed', 'Staging Queue (0)', 'Sources']);
    expect(names('columnheader')).toEqual(['Vendor', 'Agency', 'Amount', 'Stream', 'Status', 'Award']);
    expect(screen.getByRole('button', { name: 'Refetch USAspending' })).toBeInTheDocument();
    unmount();
    show(<MoneySweepLeaderboardsTab />, 'en');
    expect(names('tab')).toEqual(['Debt issuance', 'ASG emergency purchases']);
    expect(await screen.findByRole('heading', { name: 'Certified Public Debt Issuance' })).toBeInTheDocument();
    expect(await screen.findByText('Suplidor Uno')).toBeInTheDocument();
    expect(names('columnheader')).toEqual(['Rank', 'Issuer', 'Par amount', 'Identity']);
    expect(screen.getByText('Scope: pr-2026')).toBeInTheDocument();
    expect(screen.getByText('Package SHA-256: abc123')).toBeInTheDocument();
  });

  it('staging queue, source health and monitored sources', () => {
    const { unmount } = show(<><StagingQueue items={STAGED} onSetStatus={vi.fn()} saving={false} /><SourceHealthPanel sources={SOURCES} /></>, 'en');
    expect(names('button')).toEqual(['Verify', 'Promote', 'Review', 'Defer']);
    expect(names('columnheader')).toEqual(['Source', 'System', 'Fetch', 'Health', 'Freshness', 'Last Run', 'Items', 'Link']);
    unmount();
    show(<SourceMonitorLedger now={NOW} />, 'en');
    expect(names('columnheader')).toEqual(['Producer', 'ID', 'Name', 'Family', 'Tier', 'Cadence', 'Declared status', 'Freshness']);
    const row = screen.getAllByRole('row')[1];
    expect(within(row).getByText('realtime')).toBeInTheDocument();
    expect(within(row).getByText('not active')).toBeInTheDocument();
    expect(within(row).getByText('last success · from outputs')).toBeInTheDocument();
  });
});
