import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import Dashboard from './Dashboard';
import RecentActivity from './RecentActivity';

// The landing page and the Command Dashboard in both languages: the page's
// own words follow the language, stored values are translated for display
// only, and what a person or a producer recorded is left alone.

const NOW = Date.now();
const DATA = {
  Programs: [{ id: 1, program_id: 'prog-aguayluz', name: 'AguaYLuz-PR', domain: 'Infrastructure', status: 'Active', github_sync_status: 'Ready' }],
  UnifiedCases: [{ id: 1, case_id: 'case-1', case_code: 'PR-001', title: 'Avería en Carraízo' }],
  UnifiedSources: [{
    id: 1, source_id: 'src-001', linked_case_id: 'case-1', title: 'Informe anual de la AAA', source_type: 'Government',
    evidence_tier: 'T1', verification_status: 'Verified', publication_date: '2026-10-02', url: 'https://example.org/informe',
  }],
  FederationTasks: [{ id: 1, program_id: 'prog-aguayluz', status: 'Done' }],
  ValidationGates: [{ id: 1, gate_name: 'Schema parity', status: 'InProgress', blocking: true }],
  ContinuityRisks: [{
    id: 'r1', risk_id: 'risk-001', program_id: 'prog-aguayluz', status: 'Active', severity: 'Critical',
    summary: 'Bomba fuera de servicio', updated_date: new Date(NOW - 3600e3).toISOString(),
  }],
  AnomalyFlags: [{
    id: 'a1', flag_id: 'flag-001', severity: 'High', confidence: 'Low', review_status: 'Open', flag_type: 'Sobreprecio',
    contract_id: 'c-1', updated_date: new Date(NOW - 7200e3).toISOString(),
  }],
  GovernanceAlerts: [{
    id: 'g1', record_id: 'alert-001', module: 'AguaYLuz-PR', severity: 3, review_status: 'Open',
    summary: 'Turbidez sobre el límite', occurred_at: '2026-11-03T14:00:00Z', _producers: ['aguayluz-pr'],
  }],
  Contracts: [{ contract_id: 'c-1', municipality: 'Ponce' }],
  InfrastructureAssets: [],
};

vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: DATA[name] || [], isLoading: false, dataUpdatedAt: 0 }),
}));
vi.mock('@/hooks/useCrossover', () => ({ useCrossover: () => ({ crossovers: [], isLoading: false }) }));
vi.mock('@/hooks/useTaskControlPlane', () => ({
  useTaskControlPlane: () => ({
    grouped: [],
    rollups: {
      open: 2, overdue: 1, blocked: 0, high: 1, dueThisWeek: 0, unassigned: 1, linkageCounts: { Case: 2 },
      byProgram: [{ key: 'prog-aguayluz', label: 'AguaYLuz-PR', domain: 'Infrastructure', open: 2 }],
      recent: [{ id: 1, title: 'Revisar contratos de la AEE', updated_date: '2026-11-05T12:00:00Z' }],
    },
  }),
}));
vi.mock('@/hooks/useVerificationGate', () => ({
  useVerificationGate: () => ({
    pending: [{ id: 'f1', module: 'MoneySweep-PR', sync_status: 'NeedsReview', title: 'Adjudicación', feed_item_id: 'award-1' }],
    counts: { moneysweep: 1, aguayluz: 0, verifiedReady: 0 }, isLoading: false, saving: false, verify: vi.fn(), reject: vi.fn(),
  }),
}));
vi.mock('@/components/ProgramTimeline', () => ({
  // The real component opens with a level-2 heading; the stand-in keeps it so
  // the page's heading order is the one a reader gets.
  default: ({ items }) => (
    <section>
      <h2>Program activity</h2>
      <ul data-testid="timeline">{items.map((item) => <li key={item.id}>{item.phase} {item.title} — {item.category}</li>)}</ul>
    </section>
  ),
}));

const show = (page, locale) => render(<HubLocale locale={locale}><MemoryRouter>{page}</MemoryRouter></HubLocale>);

const NO_RAW_KEYS = /\b(shared|field|module|dashboard|activity|value)\.[a-z_0-9]+(\.[A-Za-z_0-9]+)*\b/;

describe('Recent Activity', () => {
  it('is shown in Spanish, with stored values translated and recorded text untouched', () => {
    show(<RecentActivity />, 'es-PR');
    expect(document.documentElement.lang).toBe('es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'Actividad reciente' })).toBeInTheDocument();
    expect(screen.getByText('Señales de riesgo')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Severidad' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Período' })).toBeInTheDocument();
    expect(screen.getByText('actualizado nunca')).toBeInTheDocument();

    const group = screen.getByRole('heading', { level: 3, name: 'AguaYLuz-PR' }).closest('.rounded-xl');
    expect(within(group).getByText('Bomba fuera de servicio')).toBeInTheDocument();
    expect(within(group).getByText('Turbidez sobre el límite')).toBeInTheDocument();
    expect(within(group).getByText('Crítica')).toBeInTheDocument();
    expect(within(group).getByText('Riesgo de continuidad')).toBeInTheDocument();
    expect(within(group).getByText('Alerta de gobernanza')).toBeInTheDocument();
    expect(within(group).getByText('2 señales')).toBeInTheDocument();
    expect(within(group).getByTitle('2 abiertas')).toBeInTheDocument();
    // A record with no summary is named by its kind, in the language on screen.
    expect(screen.getAllByText('Señal de anomalía').length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('keeps its English text', () => {
    show(<RecentActivity />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Recent Activity' })).toBeInTheDocument();
    expect(screen.getByText('Risk Signals')).toBeInTheDocument();
    expect(screen.getByText('updated never')).toBeInTheDocument();
    expect(screen.getByText('· auto every 30s')).toBeInTheDocument();
    expect(screen.getByText('2 signals')).toBeInTheDocument();
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('writes a date the way the language does', () => {
    const { unmount } = show(<RecentActivity />, 'es-PR');
    const spanish = document.body.textContent;
    unmount();
    show(<RecentActivity />, 'en');
    const stamp = new Date(DATA.GovernanceAlerts[0].occurred_at);
    const format = (locale) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(stamp);
    expect(spanish).toContain(format('es-PR'));
    expect(document.body.textContent).toContain(format('en'));
  });
});

describe('Command Dashboard', () => {
  it('is shown in Spanish across its panels', () => {
    show(<Dashboard />, 'es-PR');
    expect(screen.getByRole('heading', { level: 1, name: 'Panel de mando' })).toBeInTheDocument();
    for (const heading of [
      'Preparación para GitHub', 'Compuertas recientes', 'Requiere revisión inmediata', 'Alertas abiertas: módulos productores federados',
      'Mapa de calor de riesgo por municipio', 'Compuerta de verificación', 'Tendencia de confianza de las correlaciones',
      'Tareas completadas por módulo', 'Tareas abiertas por programa', 'Cambios recientes en tareas',
    ]) {
      expect(screen.getByRole('heading', { level: 3, name: heading }), heading).toBeInTheDocument();
    }
    for (const heading of ['Plano de control de tareas', 'Módulos de la federación']) {
      expect(screen.getByRole('heading', { level: 2, name: heading }), heading).toBeInTheDocument();
    }
    // The timeline's items are translated; the phase it sorts by is not.
    expect(within(screen.getByTestId('timeline')).getByText('NOW Recibos de LOCKSTEP — Federación')).toBeInTheDocument();
    // Stored values are shown in Spanish; recorded text and ids are untouched.
    expect(screen.getByText('En curso')).toBeInTheDocument();
    expect(screen.getByText('Gubernamental')).toBeInTheDocument();
    expect(screen.getByText('Informe anual de la AAA')).toBeInTheDocument();
    expect(screen.getByText('Sobreprecio')).toBeInTheDocument();
    expect(screen.getByText('Ponce')).toBeInTheDocument();
    expect(screen.getByText('Anomalías 1 · Riesgos 0')).toBeInTheDocument();
    expect(screen.getByText('1 tarea sin asignar requiere un programa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verificar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Señalar' })).toBeInTheDocument();
    expect(screen.getByText('Monitoreo de agua, aguas usadas, energía y averías')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Revisar compuertas/ })).toHaveAttribute('href', '/gates');
    expect(document.body.textContent).not.toMatch(NO_RAW_KEYS);
  });

  it('keeps its English text', () => {
    show(<Dashboard />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Command Dashboard' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Needs Immediate Review' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Municipality Risk Heatmap' })).toBeInTheDocument();
    expect(screen.getByText('1 unassigned task gap needs program mapping')).toBeInTheDocument();
    expect(screen.getByText('1 MoneySweep · 0 AguaYLuz pending · 0 verified')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Verify' })).toBeInTheDocument();
    expect(within(screen.getByTestId('timeline')).getByText('NOW LOCKSTEP receipts — Federation')).toBeInTheDocument();
  });

  it('has no accessibility violation in Spanish', async () => {
    const { container } = show(<Dashboard />, 'es-PR');
    expect(await axe(container)).toHaveNoViolations();
  });
});
