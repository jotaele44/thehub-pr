import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { federation } from '@/api/federationClient';
import { HubLocale } from '@/test/HubLocale';
import Hub from './Hub';
import Sources from './Sources';
import Programs from './Programs';
import Gates from './Gates';
import Search from './Search';

// The record pages in both languages: the page's own words follow the
// language, the stored values it shows are translated only for display, and
// what a person recorded (titles, ids, names) is left alone.

const DATA = {
  UnifiedSources: [{
    id: 1, source_id: 'src-001', title: 'Informe anual de la AAA', source_type: 'Government', evidence_tier: 'T1',
    reliability: 'High', verification_status: 'Verified', source_hash: 'abc123', url: 'https://example.org/informe',
  }],
  Programs: [{
    id: 1, program_id: 'prog-001', name: 'MoneySweep-PR', domain: 'Contracts', status: 'Active',
    federation_status: 'NeedsRevision', github_sync_status: 'NotConnected', sensitivity_default: 'Internal',
  }],
  ValidationGates: [
    { id: 1, gate_id: 'gate-001', program_id: 'prog-001', gate_name: 'Schema parity', status: 'InProgress', blocking: true, reviewed_at: '2026-11-01' },
    { id: 2, gate_id: 'gate-002', program_id: 'prog-001', gate_name: 'Docs sync', status: 'Passed', blocking: false },
  ],
};

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: DATA[name] || [], create: vi.fn(), update: vi.fn(), saving: false }),
}));
vi.mock('@/api/federationClient', () => ({ federation: { search: { query: vi.fn() } } }));
vi.mock('@/pages/Dashboard', () => ({ default: () => <div data-testid="dashboard" /> }));

function show(page, locale, url = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

const NO_RAW_KEYS = /\b(shared|field|hub|sources|programs|gates|search|value)\.[a-z_]+(\.[A-Za-z_]+)*\b/;

describe('record pages in Spanish', () => {
  it('Sources: headings, columns and stored values are shown in Spanish; recorded text is untouched', () => {
    show(<Sources />, 'es-PR');
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'Fuentes unificadas' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva fuente' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar fuentes…')).toBeInTheDocument();
    for (const column of ['ID', 'Título', 'Tipo', 'Nivel', 'Fiabilidad', 'Verificación', 'Hash']) {
      expect(screen.getByRole('button', { name: column })).toBeInTheDocument();
    }
    const row = screen.getByText('Informe anual de la AAA').closest('tr');
    expect(within(row).getByText('Gubernamental')).toBeInTheDocument();
    expect(within(row).getByText('Alta')).toBeInTheDocument();
    expect(within(row).getByText('Verificada')).toBeInTheDocument();
    // A tier, an id and a hash are identifiers, not words.
    expect(within(row).getByText('T1')).toBeInTheDocument();
    expect(within(row).getByText('src-001')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: 'Abrir la fuente en una pestaña nueva' })).toHaveAttribute('href', 'https://example.org/informe');
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('Sources in English is word for word what it was', () => {
    show(<Sources />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Unified Sources' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New Source' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Search sources…')).toBeInTheDocument();
    const row = screen.getByText('Informe anual de la AAA').closest('tr');
    for (const value of ['Government', 'High', 'Verified', 'T1']) expect(within(row).getByText(value)).toBeInTheDocument();
  });

  it('Programs: a stored status keeps its colour and shows Spanish text', () => {
    show(<Programs />, 'es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'Programas' })).toBeInTheDocument();
    const row = screen.getByText('MoneySweep-PR').closest('tr');
    expect(within(row).getByText('Activo')).toBeInTheDocument();
    expect(within(row).getByText('Requiere revisión')).toBeInTheDocument();
    expect(within(row).getByText('Sin conectar')).toBeInTheDocument();
    expect(within(row).getByText('Interna')).toBeInTheDocument();
    // A domain is an identifier and stays as stored.
    expect(within(row).getByText('Contracts')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('Programs: the chip class is chosen from the stored value in both languages', () => {
    const first = show(<Programs />, 'en');
    const english = screen.getByText('Active').className;
    first.unmount();
    show(<Programs />, 'es-PR');
    expect(screen.getByText('Activo').className).toBe(english);
  });

  it('Gates: counts one and many blocking gates in Spanish', () => {
    show(<Gates />, 'es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'Compuertas de validación' })).toBeInTheDocument();
    expect(screen.getByText('1 compuerta bloqueante sin aprobar: la sincronización del repositorio sigue bloqueada.')).toBeInTheDocument();
    expect(within(screen.getByText('Schema parity').closest('tr')).getByText('Sí')).toBeInTheDocument();
    expect(within(screen.getByText('Schema parity').closest('tr')).getByText('En curso')).toBeInTheDocument();
    expect(within(screen.getByText('Docs sync').closest('tr')).getByText('Aprobada')).toBeInTheDocument();
    // A recorded date is shown as recorded.
    expect(screen.getByText('2026-11-01')).toBeInTheDocument();
  });

  it('Gates: the English sentence is unchanged, singular and plural', () => {
    const one = show(<Gates />, 'en');
    expect(screen.getByText('1 blocking gate not yet passed — repository sync remains blocked.')).toBeInTheDocument();
    one.unmount();
    DATA.ValidationGates.push({ id: 3, gate_id: 'gate-003', program_id: 'prog-001', gate_name: 'Third', status: 'Failed', blocking: true });
    show(<Gates />, 'en');
    expect(screen.getByText('2 blocking gates not yet passed — repository sync remains blocked.')).toBeInTheDocument();
    DATA.ValidationGates.pop();
  });

  it('Gates: no banner when nothing blocking is open', () => {
    const open = DATA.ValidationGates[0];
    DATA.ValidationGates[0] = { ...open, status: 'Passed' };
    show(<Gates />, 'es-PR');
    expect(screen.queryByText(/compuertas? bloqueantes? sin aprobar/)).toBeNull();
    DATA.ValidationGates[0] = open;
  });

  it('Hub: the workspace launchers are in Spanish and keep their destinations', () => {
    show(<Hub />, 'es-PR');
    expect(screen.getByText('Espacios de trabajo de la federación')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Espacio de cruces/ })).toHaveAttribute('href', '/crossover');
    expect(screen.getByRole('link', { name: /Asistente de investigación/ })).toHaveAttribute('href', '/research');
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('an empty list says so in Spanish', () => {
    const saved = DATA.UnifiedSources;
    DATA.UnifiedSources = [];
    show(<Sources />, 'es-PR');
    expect(screen.getByText('Sin fuentes')).toBeInTheDocument();
    expect(screen.getByText('Añade una referencia de fuente para comenzar.')).toBeInTheDocument();
    DATA.UnifiedSources = saved;
  });
});

describe('search in Spanish', () => {
  beforeEach(() => { federation.search.query.mockReset(); });

  const response = (overrides = {}) => ({
    query: 'laguna', type: 'ALL', type_status: 'OK', query_status: 'OK', indexed_records: 42, excluded_synthetic: 1,
    total: 1, next_cursor: 25,
    producers: [{ producer: 'ovnis-pr', status: 'AVAILABLE', indexed_records: 12 }, { producer: 'moneysweep-pr', status: 'NO_DATA', indexed_records: 0 }],
    results: [{
      evidence_id: 'evo:entities:e2', record_id: 'e2', kind: 'ENTITY', title: 'Laguna Cartagena', type: 'wetland',
      producers: [], synthetic: true, finding_status: 'CANDIDATE', declared_epistemic_class: null,
      evidence_href: '/evidence/Entities/e2', entity_href: '/entity/e2',
    }],
    ...overrides,
  });

  it('writes the summary, the result and the coverage in Spanish', async () => {
    federation.search.query.mockResolvedValue(response());
    const { container } = show(<Search />, 'es-PR', '/search?q=laguna');
    expect(await screen.findByText('42 registros indexados · 1 resultado · sintéticos excluidos: 1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Buscar en la Federación' })).toBeInTheDocument();
    expect(screen.getByLabelText('Consulta de búsqueda')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Tipo de resultado' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hallazgos' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Fila sintética o de prueba')).toBeInTheDocument();
    // A producer's own status word is data and is shown as sent.
    expect(screen.getByText('Estado del hallazgo: CANDIDATE')).toBeInTheDocument();
    expect(screen.getByText(/sin atribuir/)).toBeInTheDocument();
    expect(screen.getByText(/clase no declarada por el productor/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Procedencia' })).toHaveAttribute('href', '/evidence/Entities/e2');
    expect(screen.getByRole('button', { name: 'Más resultados' })).toBeInTheDocument();
    expect(screen.getByText('12 registros')).toBeInTheDocument();
    expect(screen.getByText('Sin datos en el Hub')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('counts zero and many results, and says when nothing matches', async () => {
    federation.search.query.mockResolvedValue(response({ total: 0, results: [], excluded_synthetic: 0, next_cursor: null }));
    show(<Search />, 'es-PR', '/search?q=laguna');
    expect(await screen.findByText('42 registros indexados · 0 resultados')).toBeInTheDocument();
    expect(screen.getByText('Nada en la Federación coincide con todas las palabras de “laguna”.')).toBeInTheDocument();
  });

  it('reports a failed search in Spanish and shows no results in its place', async () => {
    federation.search.query.mockImplementation(() => Promise.reject(new Error('HTTP 503')));
    show(<Search />, 'es-PR', '/search?q=laguna');
    expect(await screen.findByRole('alert')).toHaveTextContent('La búsqueda no está disponible: HTTP 503. No se muestran resultados en su lugar.');
    expect(screen.queryByRole('link', { name: 'Procedencia' })).toBeNull();
  });

  it('asks for a query in Spanish when there is none', async () => {
    federation.search.query.mockResolvedValue(response({ query_status: 'EMPTY_QUERY', total: 0, results: [], excluded_synthetic: 0 }));
    show(<Search />, 'es-PR', '/search');
    expect(await screen.findByText('42 registros indexados · escribe una consulta para buscar')).toBeInTheDocument();
  });
});
