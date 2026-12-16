import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { useEntityData } from '@/hooks/useEntityData';
import receipt from '../../public/offline-receipts.json';
import OfflineReceipts from '@/components/offline/OfflineReceipts';
import OperatorSettings from './OperatorSettings';
import SourceMonitor from './SourceMonitor';
import SourceMonitorDetail from './SourceMonitorDetail';

// Operator settings, the offline receipts panel and the two Source Monitor
// pages in both languages. The words the pages own follow the language; a
// service's own message, a producer's error, ids, registry paths and gate
// codes (PASS, OPEN) are shown as recorded.

vi.mock('@/api/federationClient', () => ({
  federation: { entities: { MonitoredSources: { get: vi.fn() } } },
  getWriteToken: vi.fn(() => null),
  setWriteToken: vi.fn(),
}));
vi.mock('@/hooks/useEntityData', () => ({ useEntityData: vi.fn() }));

function makeApi(overrides = {}) {
  return {
    uploadFile: vi.fn().mockResolvedValue({ file_id: 'file-123' }),
    getConnection: vi.fn().mockImplementation(async (name) => (
      { name, status: name === 'GitHub' ? 'connected' : 'not_connected' }
    )),
    getPreferences: vi.fn().mockResolvedValue({
      prefs: { all: { channels: ['push'], timing: 'asap' } },
      targets: {},
      domains: ['water'],
      channels: ['push', 'sms', 'pager'],
      timing: ['asap', 'brief'],
    }),
    setPreferences: vi.fn().mockResolvedValue({}),
    ...overrides,
  };
}

const SUMMARY = {
  id: 'source_monitor_summary', generated_at: '2026-11-08T00:00:00Z', total: 501, error_count: 1,
  producers: {
    'aguayluz-pr': {
      origin: 'stream', count: 1, package_created_at: '2026-11-01T00:00:00Z',
      registries: ['config/hydromet_sources.v1.json'], errors: [],
    },
    'centinelas-pr': {
      origin: 'stream', count: 0, package_created_at: null, registries: [],
      errors: ['reports through the source_monitors stream, but this aggregate has no rows from it'],
    },
    'retired-pr': { count: 0, package_created_at: '2026-09-01T00:00:00Z', registries: [], errors: [] },
  },
};

const ROW = {
  id: 'aguayluz-pr:nwps_gauges', monitor_id: 'aguayluz-pr:nwps_gauges', producer: 'aguayluz-pr',
  source_id: 'nwps_gauges', name: 'NWPS river gauges', producer_family: 'HYDROMETEOROLOGY',
  evidence_tier: null, cadence: 'quarterly', cadence_window_seconds: 7776000, status: 'active', origin: 'stream',
  last_success_basis: 'RUN_RECEIPT', last_success_at: '2026-11-08T15:47:31Z',
  last_attempt_at: '2026-11-09T15:47:31Z', last_attempt_status: 'failure',
  url: 'https://water.noaa.gov', producer_last_package_at: null,
  lineage: { registry_path: 'config/hydromet_sources.v1.json', adapter: 'source_monitors stream (producer export)' },
  observed_at: '2026-11-08T00:00:00Z',
};

function serveMonitor() {
  vi.mocked(useEntityData).mockImplementation((name) => ({
    rows: name === 'SourceMonitorSummary' ? [SUMMARY] : [],
    create: vi.fn(), update: vi.fn(), saving: false, isLoading: false,
  }));
}

function settings(locale, api = makeApi()) {
  return render(<HubLocale locale={locale}><OperatorSettings api={api} /></HubLocale>);
}

function monitor(locale) {
  serveMonitor();
  return render(
    <HubLocale locale={locale}>
      <MemoryRouter initialEntries={['/source-monitor']}><SourceMonitor /></MemoryRouter>
    </HubLocale>,
  );
}

function detail(locale, { row = ROW, state } = {}) {
  const get = vi.mocked(federation.entities.MonitoredSources.get);
  get.mockClear();
  if (row) get.mockResolvedValue(row); else get.mockResolvedValue(null);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const url = '/source-monitor/aguayluz-pr%3Anwps_gauges';
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[state ? { pathname: url, state } : url]}>
          <Routes><Route path="/source-monitor/:monitorId" element={<SourceMonitorDetail />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => receipt })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('Operator settings in both languages', () => {
  it('reads in Spanish and passes the accessibility check', async () => {
    const { container } = settings('es-PR');
    expect(screen.getByRole('heading', { name: 'Ajustes del operador' })).toBeInTheDocument();
    expect(screen.getByText('Acceso administrativo de escritura')).toBeInTheDocument();
    expect(screen.getByLabelText('Token de escritura')).toHaveAttribute('placeholder', 'Pega PRII_WRITE_TOKEN');
    expect(screen.getByRole('button', { name: 'Guardar el token de escritura' })).toBeDisabled();
    expect(screen.getByLabelText('Archivo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar archivo' })).toBeDisabled();
    expect(screen.getByRole('list', { name: 'Estado de las conexiones' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Guardar preferencias' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entrega predeterminada' })).toBeInTheDocument();
    expect(screen.getByLabelText('Entrega propia para water')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Momento de entrega')[0]).toHaveDisplayValue('Lo antes posible');
    expect(screen.getByLabelText('Número para SMS')).toBeInTheDocument();
    expect(await screen.findByText('Preparación sin conexión de la federación')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names a connector, a known status and a channel in Spanish and leaves the rest as reported', async () => {
    settings('es-PR');
    expect(await screen.findByText('conectado')).toBeInTheDocument();
    expect(screen.getAllByText('sin conexión').length).toBeGreaterThan(0);
    // A service name is not translated; a description of a transfer is.
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('Exportación CSV')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Comprobar la conexión de Exportación CSV' })).toBeInTheDocument();
    await screen.findByRole('button', { name: 'Guardar preferencias' });
    // A channel the catalogue does not know keeps its own name.
    expect(screen.getAllByLabelText('Pager').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('SMS').length).toBeGreaterThan(0);
  });

  it('says in Spanish what the page itself decides', async () => {
    settings('es-PR');
    fireEvent.change(screen.getByLabelText('Token de escritura'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar el token de escritura' }));
    expect(await screen.findByText(/Token de escritura guardado para la sesión de esta pestaña/)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar preferencias' }));
    expect(await screen.findByText('Preferencias de notificación guardadas.')).toBeInTheDocument();
  });

  it('shows a service message as written and falls back to its own sentence', async () => {
    const api = makeApi({
      getPreferences: vi.fn().mockRejectedValue(new Error('Preferences offline')),
      getConnection: vi.fn().mockRejectedValue({}),
    });
    settings('es-PR', api);
    expect(await screen.findByText('Preferences offline')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Intentar de nuevo' })).toBeInTheDocument();
    expect((await screen.findAllByText('Falló la comprobación de la conexión.')).length).toBe(6);
  });

  it('is unchanged in English', async () => {
    settings('en');
    expect(screen.getByRole('heading', { name: 'Operator Settings' })).toBeInTheDocument();
    expect(await screen.findByText('connected')).toBeInTheDocument();
    expect(screen.getByText('CSV export')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Save preferences' })).toBeInTheDocument();
    expect(screen.getAllByLabelText('Delivery timing')[0]).toHaveDisplayValue('As soon as possible');
  });
});

describe('Offline receipts in both languages', () => {
  it('names the columns and the state in Spanish and keeps the gate codes', async () => {
    const { container } = render(<HubLocale locale="es-PR"><OfflineReceipts /></HubLocale>);
    expect(await screen.findByText(/Evidencia candidata registrada/)).toBeInTheDocument();
    for (const name of ['Repositorio', 'Commit base', 'Interfaz', 'Datos del dominio', 'Sincronización']) {
      expect(screen.getByRole('columnheader', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('rowheader', { name: 'jotaele44/thehub-pr' })).toBeInTheDocument();
    const codes = new Set(receipt.rows.flatMap((row) => [row.shell, row.data, row.sync]));
    for (const code of codes) expect(screen.getAllByText(code).length).toBeGreaterThan(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says in Spanish that nothing verified is available', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    render(<HubLocale locale="es-PR"><OfflineReceipts /></HubLocale>);
    expect(await screen.findByText(/No hay una copia verificada del recibo/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('is unchanged in English', async () => {
    render(<HubLocale locale="en"><OfflineReceipts /></HubLocale>);
    expect(await screen.findByText(/do not establish production/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Base head' })).toBeInTheDocument();
  });
});

describe('Source Monitor in both languages', () => {
  it('reads in Spanish and passes the accessibility check', async () => {
    const { container } = monitor('es-PR');
    expect(screen.getByRole('heading', { name: 'Monitor de fuentes' })).toBeInTheDocument();
    expect(screen.getByText('Fuentes monitoreadas')).toBeInTheDocument();
    expect(screen.getByText('productores afectados: 1')).toBeInTheDocument();
    expect(screen.getByText('vigencia desconocida para estos productores')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'El hub tiene 501 fuentes monitoreadas, pero esta tabla carga las primeras 500.',
    );
    const table = screen.getAllByRole('table')[0];
    for (const name of ['Productor', 'Origen', 'Fuentes', 'Último paquete de exportación', 'Registros', 'Notas']) {
      expect(within(table).getByRole('columnheader', { name })).toBeInTheDocument();
    }
    expect(within(table).getAllByText('flujo source_monitors').length).toBe(2);
    expect(within(table).getByText('lector de registros anterior')).toHaveAttribute('data-origin', 'hub_adapter');
    expect(within(table).getByText('no se encontró')).toBeInTheDocument();
    // A producer's error is shown as the hub recorded it.
    expect(within(table).getByText(/this aggregate has no rows from it/)).toBeInTheDocument();
    // Command and stream names keep their code styling inside the sentence.
    const built = screen.getByText((_, el) => el?.tagName === 'P' && /^Generado /.test(el.textContent));
    expect(built).toHaveTextContent(/por hub ingest a partir del flujo source_monitors\.$/);
    expect([...built.querySelectorAll('code')].map((el) => el.textContent)).toEqual(['hub ingest', 'source_monitors']);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('is unchanged in English', () => {
    monitor('en');
    expect(screen.getByRole('heading', { name: 'Source Monitor' })).toBeInTheDocument();
    expect(screen.getByText('1 producer(s) affected')).toBeInTheDocument();
    const built = screen.getByText((_, el) => el?.tagName === 'P' && /^Built /.test(el.textContent));
    expect([...built.querySelectorAll('code')].map((el) => el.textContent)).toEqual(['hub ingest', 'source_monitors']);
  });
});

describe('Source Monitor detail in both languages', () => {
  it('reads in Spanish and passes the accessibility check', async () => {
    const { container } = detail('es-PR');
    expect(await screen.findByRole('heading', { name: 'NWPS river gauges' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a Monitor de fuentes' })).toHaveAttribute('href', '/source-monitor');
    expect(screen.getByText('Solo lectura. Informada por el productor en su flujo source_monitors.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Monitoreo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Linaje' })).toBeInTheDocument();
    for (const label of ['Nivel de evidencia', 'Cadencia', 'Estado declarado', 'Último éxito',
      'Último intento', 'Exportación del productor', 'Origen', 'Enlace', 'Archivo de registro', 'Adaptador', 'Observado']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('trimestral')).toBeInTheDocument();
    expect(screen.getByText('(recibo de ejecución)')).toBeInTheDocument();
    expect(screen.getByText(/desde el último éxito$/)).toBeInTheDocument();
    expect(screen.getByText('no se encontró un paquete de exportación')).toBeInTheDocument();
    // What the producer reported stays as reported.
    expect(screen.getByText('(failure)')).toBeInTheDocument();
    expect(screen.getByText('HYDROMETEOROLOGY')).toBeInTheDocument();
    expect(screen.getByText('source_monitors stream (producer export)')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names the way back to a producer tab and the missing-row state in Spanish', async () => {
    detail('es-PR', { row: null, state: { fromProducer: 'aguayluz-pr' } });
    expect(screen.getByRole('status')).toHaveTextContent('Cargando la fuente…');
    expect(await screen.findByText('No se encontró la fuente monitoreada')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a la pestaña Monitor de AguaYLuz-PR' }))
      .toHaveAttribute('href', '/aguayluz?tab=sources');
    expect(screen.getByText(/No hay una fila de MonitoredSources con el id aguayluz-pr:nwps_gauges\./)).toBeInTheDocument();
  });

  it('is unchanged in English', async () => {
    detail('en');
    expect(await screen.findByRole('heading', { name: 'NWPS river gauges' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Source Monitor' })).toBeInTheDocument();
    expect(screen.getByText('(run receipt)')).toBeInTheDocument();
    expect(screen.getByText(/from the last success$/)).toBeInTheDocument();
    expect(screen.getByText('quarterly')).toBeInTheDocument();
  });
});
