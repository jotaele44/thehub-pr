import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { messages } from '@/i18n';
import AnomalyOverlap from './AnomalyOverlap';
import BuildObservatory from './BuildObservatory';
import ControlLedgers from './ControlLedgers';
import Dictionary from './Dictionary';
import Integrations from './Integrations';
import Manifest from './Manifest';
import TransitionAudit from './TransitionAudit';

// The governance pages in both languages: Dictionary, Integrations, Manifest,
// Control Ledgers, Transition Audit, Anomaly Overlap and the Build Observatory.
// The pages' own words and the stored values they show follow the language; a
// term, a blocking reason, a program id, a case title, a gate's name and
// requirement, a component's name and a state code are shown as recorded.

const DATA = vi.hoisted(() => ({
  DictionaryTerms: [{ id: 1, term_id: 'term-001', raw_term: 'AAA', normalized_term: 'Autoridad de Acueductos y Alcantarillados', category: 'Acronym', module: 'AguaYLuz-PR', status: 'Approved' }],
  IntegrationStatus: [
    { id: 1, integration_id: 'int-001', program_id: 'prog-control', integration_name: 'GitHub', status: 'Blocked', blocking_reason: 'Parity gates are open.', next_action: 'Close gate-002', last_checked: '2026-11-03' },
    { id: 2, integration_id: 'int-002', program_id: 'prog-control', integration_name: 'CSVExport', status: 'Error' },
  ],
  FederationManifest: [{ id: 1, manifest_id: 'mf-001', program_id: 'prog-control', module_role: 'ParentControlPlane', schema_version: '1.0.0', status: 'Deprecated', source_hash: 'abc123' }],
  Programs: [{ id: 1, program_id: 'prog-control', name: 'INTSYS-PR', source_repo: 'thehub-pr', transition_status: 'IN_PROGRESS', description: 'Control plane for the federation.' }],
  ValidationGates: [{ id: 1, gate_id: 'gate-002', program_id: 'prog-control', gate_name: 'schema_parity', status: 'InProgress', requirement: 'Schemas match the legacy repo.' }],
  EvidenceStandards: [{ standard_id: 'es-1', tier: 'T1', label: 'Primary record', weight: 1, definition: 'An official record.' }],
  UnifiedCases: [
    { id: 1, case_code: 'UAP-1', title: 'Luces sobre el embalse', case_type: 'UAP', municipality: 'Utuado', confidence: 'Medium', status: 'Open' },
    { id: 2, case_code: 'INF-1', title: 'Falla en la represa', case_type: 'Infrastructure', municipality: 'Utuado', confidence: 'High', status: 'Open' },
  ],
}));

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: DATA[name] || [], isLoading: false, create: vi.fn(), update: vi.fn(), saving: false }),
}));
vi.mock('@/api/federationClient', () => ({
  federation: { entities: new Proxy({}, { get: (_, name) => ({ list: () => Promise.resolve(DATA[name] || []) }) }) },
}));
vi.mock('@/pages/Programs', () => ({ default: () => <div data-testid="programs-ledger" /> }));
vi.mock('@/pages/Cases', () => ({ default: () => null }));
vi.mock('@/pages/Sources', () => ({ default: () => null }));
vi.mock('@/pages/Tasks', () => ({ default: () => null }));
vi.mock('@/pages/Gates', () => ({ default: () => null }));
vi.mock('@/pages/Exports', () => ({ default: () => null }));
vi.mock('@/pages/ModuleReadiness', () => ({ default: () => null }));

const es = messages['es-PR'];
const SHA = 'a'.repeat(40);
const SNAPSHOT = JSON.stringify({
  sha: SHA,
  components: [
    { id: 'hub', name: 'Hub ingest', source_sha: SHA, requirement_ids: ['r1'], gates: [{ id: 'g1', required: true, state: 'OPEN', evidence_id: 'ev-1', evidence_sha: SHA }] },
    { id: 'ui', name: 'Hub UI', source_sha: 'stale', requirement_ids: ['r2'], gates: [] },
  ],
  edges: [{ id: 'e1', source: 'ui', target: 'hub' }],
});

function show(page, locale = 'es-PR', url = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>{page}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

describe('governance pages in Spanish', () => {
  it('Dictionary: columns, stored values and the new-term form', async () => {
    const { container } = show(<Dictionary />);
    expect(screen.getByRole('heading', { level: 1, name: 'Diccionario de normalización' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar términos…')).toBeInTheDocument();
    for (const column of ['ID', 'Normalización', 'Categoría', 'Módulo', 'Estado']) {
      expect(screen.getByRole('columnheader', { name: new RegExp(`^${column}`) })).toBeInTheDocument();
    }
    const row = screen.getByText('term-001').closest('tr');
    expect(within(row).getByText('Sigla')).toBeInTheDocument();
    expect(within(row).getByText('Aprobado')).toBeInTheDocument();
    expect(within(row).getByText('se normaliza como')).toBeInTheDocument();
    // As recorded: the term, its canonical form and the module name.
    expect(within(row).getByText('Autoridad de Acueductos y Alcantarillados')).toBeInTheDocument();
    expect(within(row).getByText('AguaYLuz-PR')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo término' }));
    expect(await screen.findByRole('heading', { name: 'Nuevo término' })).toBeInTheDocument();
    expect(screen.getByText(/^Término normalizado \(canónico\)/)).toBeInTheDocument();
  });

  it('Integrations: stored names and statuses in Spanish, reasons and the checked date as recorded', async () => {
    const { container } = show(<Integrations />);
    expect(screen.getByRole('heading', { level: 1, name: 'Integraciones' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva integración' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /^Motivo del bloqueo/ })).toBeInTheDocument();
    expect(screen.getByText('Exportación CSV')).toBeInTheDocument();
    expect(screen.getByText('Bloqueado')).toBeInTheDocument();
    expect(screen.getByText('Error')).toBeInTheDocument();
    expect(screen.getByText('Parity gates are open.')).toBeInTheDocument();
    expect(screen.getByText('2026-11-03')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Manifest: roles and statuses in Spanish, ids and hashes as recorded', () => {
    show(<Manifest />);
    expect(screen.getByRole('heading', { level: 1, name: 'Manifiesto de la federación' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /^Rol/ })).toBeInTheDocument();
    expect(screen.getByText('Plano de control principal')).toBeInTheDocument();
    expect(screen.getByText('Obsoleto')).toBeInTheDocument();
    expect(screen.getByText('mf-001')).toBeInTheDocument();
    expect(screen.getByText('abc123')).toBeInTheDocument();
  });

  it('Control Ledgers: the tabs carry each ledger\'s own Spanish name', () => {
    show(<ControlLedgers />, 'es-PR', '/control');
    expect(screen.getByRole('heading', { level: 1, name: 'Libros de control' })).toBeInTheDocument();
    for (const tab of ['Programas', 'Casos unificados', 'Fuentes unificadas', 'Diccionario', 'Tareas de la federación', 'Compuertas de validación', 'Integraciones', 'Exportaciones', 'Preparación de módulos', 'Manifiesto']) {
      expect(screen.getByRole('tab', { name: tab })).toBeInTheDocument();
    }
    expect(screen.getByTestId('programs-ledger')).toBeInTheDocument();
  });

  it('Transition Audit: cards, counts and defaults in Spanish; gate and program text as recorded', async () => {
    const { container } = show(<TransitionAudit />);
    expect(screen.getByRole('heading', { level: 1, name: 'Auditoría de transición' })).toBeInTheDocument();
    expect(await screen.findByText('schema_parity')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Linaje del repositorio de origen' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: /^Paridad de módulos · \d+ módulos conectados$/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Estándares de evidencia' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Preparación para sincronizar con GitHub' })).toBeInTheDocument();
    expect(screen.getByText('Nodos del grafo')).toBeInTheDocument();
    expect(screen.getByText('Plano de control principal · desde thehub-pr')).toBeInTheDocument();
    expect(screen.getAllByText('Conectado').length).toBeGreaterThan(1);
    expect(screen.getByText('Parcial')).toBeInTheDocument();
    expect(screen.getByText('Próxima acción: Close gate-002')).toBeInTheDocument();
    expect(screen.getByText('Estado de la transición:')).toBeInTheDocument();
    // As recorded.
    expect(screen.getByText('Schemas match the legacy repo.')).toBeInTheDocument();
    expect(screen.getByText('Control plane for the federation.')).toBeInTheDocument();
    expect(screen.getByText('Parity gates are open.')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Anomaly Overlap: the comparison in Spanish, case text as recorded', async () => {
    const { container } = show(<AnomalyOverlap />);
    expect(screen.getByRole('heading', { level: 1, name: 'Solapamiento de anomalías' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Módulo A' })).toBeInTheDocument();
    expect(screen.getByText('1 ubicación compartida')).toBeInTheDocument();
    expect(screen.getByText('Solapamiento por municipio')).toBeInTheDocument();
    expect(screen.getByText('1 casos en Ovnis-PR, 1 en AguaYLuz-PR')).toBeInTheDocument();
    expect(screen.getByText('Luces sobre el embalse')).toBeInTheDocument();
    expect(screen.getByText('Falla en la represa')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('Build Observatory: the page and the reasons in Spanish, names and state codes as recorded', async () => {
    const { container } = show(<BuildObservatory />);
    expect(screen.getByRole('heading', { level: 1, name: 'Observatorio de compilación de la Federación' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('UNKNOWN — Instantánea ausente o no válida');
    const input = screen.getByLabelText('Carga una instantánea local y revisada del grafo en JSON');
    fireEvent.change(input, { target: { files: [{ size: 3_000_000, text: () => Promise.resolve('') }] } });
    expect(screen.getByRole('alert')).toHaveTextContent('La instantánea supera el límite de 2 MB');
    fireEvent.change(input, { target: { files: [{ size: SNAPSHOT.length, text: () => Promise.resolve(SNAPSHOT) }] } });
    expect(await screen.findByText(`SHA de la instantánea: ${SHA} — 2 nodos, 1 enlaces`)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hub UI: UNKNOWN' }));
    const inspector = screen.getByRole('complementary', { name: 'Inspector de evidencia del nodo' });
    expect(within(inspector).getByText(`UNKNOWN: ${es['observatory.reason.stale_commit']}`)).toBeInTheDocument();
    expect(within(inspector).getByText('ID del componente: ui')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hub ingest: OPEN' }));
    expect(within(inspector).getByText(`OPEN: ${es['observatory.reason.not_passed']}`)).toBeInTheDocument();
    expect(within(inspector).getByText('g1: OPEN — ev-1')).toBeInTheDocument();
    expect(screen.getByText('depende de')).toBeInTheDocument();
    expect(screen.getByText('UNVERIFIED_RELATIONSHIP · NO CERTIFICADO')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Solo verificados' }));
    expect(screen.getByText(es['observatory.none_in_filter'])).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('governance pages in English', () => {
  it('keep their English text', async () => {
    const first = show(<Dictionary />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Normalization Dictionary' })).toBeInTheDocument();
    expect(screen.getByText('Acronym')).toBeInTheDocument();
    first.unmount();
    const second = show(<BuildObservatory />, 'en');
    expect(screen.getByRole('status')).toHaveTextContent('UNKNOWN — Snapshot absent or invalid');
    expect(screen.getByRole('button', { name: 'Remaining dark' })).toBeInTheDocument();
    second.unmount();
    show(<AnomalyOverlap />, 'en');
    expect(screen.getByText('1 shared location')).toBeInTheDocument();
    expect(screen.getByText('Municipality overlap')).toBeInTheDocument();
  });
});
