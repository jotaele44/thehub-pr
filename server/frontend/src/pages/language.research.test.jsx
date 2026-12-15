import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { OVNIS_YEAR_ONLY_CASE } from '@/test/fixtures/evidenceObject';
import { EDGE_STATES, EVIDENCE_AXES, CONTRADICTION_STATES } from '@/lib/evidenceState';
import { messages } from '@/i18n';
import ResearchHub from './ResearchHub';
import CaseReconstruction from './CaseReconstruction';
import EvidenceInspector from './EvidenceInspector';
import EntityPage from './EntityPage';
import Cases from './Cases';

// The research records, case reconstruction, provenance inspector, entity page
// and case ledger in both languages. Headings, labels, table columns, buttons,
// empty states and the names of the evidence states follow the language. What
// a producer or a curator recorded (titles, narratives, ids, a record's status
// code, a relationship type, a basis sentence) is left as recorded.

vi.mock('@/api/federationClient', () => ({
  federation: {
    research: { overview: vi.fn(), records: vi.fn(), caseRecord: vi.fn() },
    evidence: { get: vi.fn() },
    composition: { get: vi.fn() },
  },
}));
vi.mock('@/pages/ResearchAssistant', () => ({ default: () => <p>assistant</p> }));

const CASE_ROWS = {
  UnifiedCases: [{ id: 1, case_id: 'case-001', case_code: 'UAP-2024-001', title: 'Luces sobre Lajas', case_type: 'UAP',
                   status: 'New', municipality: 'Lajas', confidence: 'Low', sensitivity: 'Public' }],
};
vi.mock('@/hooks/useEntityData', () => ({
  useEntityData: (name) => ({ rows: CASE_ROWS[name] || [], create: vi.fn(), update: vi.fn(), saving: false }),
}));

const KINDS = ['topics', 'findings', 'hypotheses', 'contradictions', 'adjudications', 'queue', 'episodes', 'reports'];

function overview() {
  const kinds = Object.fromEntries(KINDS.map((kind) => [kind, { total: 0, kind_status: 'NONE_RECORDED', status_counts: {} }]));
  kinds.adjudications = { total: 1, kind_status: 'RECORDED', status_counts: { CANDIDATE: 1 }, computed_candidates: 1, curated_decisions: 0 };
  return {
    contract: 'federation-research-v1', producer: 'ovnis-pr', producer_status: 'AVAILABLE', kinds,
    topics: [{ record_id: 'TOP-1', status: 'ACCEPTED', attributes: { title: 'Laguna Cartagena', scope: 'Reports near the lagoon', tags: [] },
               finding_count: 1, source_count: 2, source_count_basis: 'distinct cited sources', finding_ids: [] }],
  };
}

const PAIR = {
  kind: 'adjudications', record_id: 'ADJ-C-1', status: 'CANDIDATE', origin: 'COMPUTED', case_ids: ['PRUAP-0001', 'PRUAP-0002'],
  attributes: { case_a: 'PRUAP-0001', case_b: 'PRUAP-0002',
                signals: { date_relation: 'COMPATIBLE_PRECISION', place_basis: 'MUNICIPALITY', narrative_similarity: 0.42, same_source: true } },
};

const HYPOTHESIS = {
  kind: 'hypotheses', record_id: 'HYP-1', status: 'CANDIDATE', case_ids: [],
  attributes: { statement: 'The lights were aircraft on approach.', falsification: { missing_data: { status: 'OPEN', note: 'no radar record' } } },
};

function page(kind, records) {
  return { contract: 'federation-research-v1', kind, kind_status: records.length ? 'RECORDED' : 'NONE_RECORDED',
           total: records.length, matched: records.length, records, next_cursor: null };
}

const CASE = {
  contract: 'federation-research-v1',
  case: { case_id: 'PRUAP-0159', entity_id: 'ent_c', title: 'Aguadilla coast', category: 'UAP', date: '1979',
          time: null, temporal_precision: 'YEAR_ONLY', place: { municipality: null, location_name: null },
          evidence_tier: 'T3', narrative: 'Lights seen over the water.', entity_href: '/entity/ent_c', evidence_href: '/evidence/Entities/ent_c' },
  source: null,
  report_status: 'NOT_HELD',
  report: null,
  findings: [], hypotheses: [], contradictions: [], queue: [], episodes: [],
  adjudications: [
    { record_id: 'ADJ-C-1', status: 'CANDIDATE', origin: 'COMPUTED', attributes: {},
      other_case: { case_id: 'PRUAP-0164', held: true, date: null, temporal_precision: 'UNKNOWN', place: {}, category: null } },
    { record_id: 'ADJ-C-2', status: 'CANDIDATE', origin: 'COMPUTED', attributes: {}, other_case: { case_id: 'PRUAP-0404', held: false } },
  ],
};

const COMPOSITION = {
  anchor: { ...OVNIS_YEAR_ONLY_CASE, id: 'evo:entities:ent_a', stream: 'entities', producer_record_id: 'ent_a',
            canonical_type: 'entity:wetland', title: 'Laguna Cartagena' },
  identity: { identity_state: 'UNRESOLVED', identity_scope: 'PRODUCER_LOCAL', identity_basis: 'no identity adjudication',
              registry_status: 'NOT_CONFIGURED', members: [{ producer: 'spiderweb-pr', collection: 'Entities', record_id: 'ent_a' }] },
  sections: [
    { producer: 'spiderweb-pr', status: 'AVAILABLE', relationship_count: 1, linked_record_count: 0 },
    { producer: 'moneysweep-pr', status: 'NO_DATA', relationship_count: 0, linked_record_count: 0 },
  ],
  relationships: [
    { evidence_id: 'evo:correlations:rel_2', collection: 'Correlations', record_id: 'rel_2', relationship_type: 'spatial_proximity',
      direction: 'INBOUND', counterpart: { record_id: 'ent_c', title: null, resolved: false, entity_href: null },
      edge_state: 'CANDIDATE', edge_basis: "hub correlation on weak basis 'location'", producers: ['thehub-pr'],
      synthetic: true, evidence_href: '/evidence/Correlations/rel_2' },
  ],
  linked_records: [],
  truncated: { relationships: true, linked_records: false },
  limits: { relationships: 200, linked_records: 200 },
};

function mount(url, locale = 'es-PR') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/research" element={<ResearchHub />} />
            <Route path="/research/case/:caseId" element={<CaseReconstruction />} />
            <Route path="/evidence/:collection/:id" element={<EvidenceInspector />} />
            <Route path="/entity/:id" element={<EntityPage />} />
            <Route path="/cases" element={<Cases />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  federation.research.overview.mockReset().mockResolvedValue(overview());
  federation.research.records.mockReset().mockImplementation((kind) => Promise.resolve(
    page(kind, { adjudications: [PAIR], hypotheses: [HYPOTHESIS] }[kind] || [])));
  federation.research.caseRecord.mockReset().mockResolvedValue(CASE);
  federation.evidence.get.mockReset().mockResolvedValue(OVNIS_YEAR_ONLY_CASE);
  federation.composition.get.mockReset().mockResolvedValue(COMPOSITION);
});

describe('Research Hub in Spanish and English', () => {
  it('draws the header, tabs, overview and a topic in Spanish and leaves what was recorded', async () => {
    const { container } = mount('/research');
    expect(await screen.findByRole('heading', { level: 2, name: 'Laguna Cartagena' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Centro de investigación' })).toBeInTheDocument();
    for (const name of ['Temas', 'Hipótesis', 'Contradicciones', 'Candidatos a duplicado', 'Cola', 'Asistente']) {
      expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    }
    expect(within(container.querySelector('[data-research-overview]')).getByText('Adjudicaciones revisadas')).toBeInTheDocument();
    expect(container.querySelector('[data-topic-counts]')).toHaveTextContent('1 hallazgo · 2 fuentes distintas');
    expect(screen.getByRole('button', { name: 'Ver los hallazgos' })).toHaveAttribute('aria-expanded', 'false');
    // The recorded status code stays; what it means is in Spanish.
    expect(container.querySelector('[data-record-status="ACCEPTED"]')).toHaveTextContent(/^ACCEPTED· aceptado por un revisor/);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a candidate pair and its signals in Spanish', async () => {
    const { container } = mount('/research?tab=candidates');
    expect(await screen.findByText(/calculado, sin revisar/)).toBeInTheDocument();
    expect(screen.getByText(/nunca deciden que dos casos son un solo evento/)).toBeInTheDocument();
    const signals = within(container.querySelector('[data-candidate-signals]'));
    expect(signals.getByText('Fechas').nextSibling).toHaveTextContent('coinciden en la precisión más gruesa');
    expect(signals.getByText('Lugar').nextSibling).toHaveTextContent('mismo municipio');
    expect(signals.getByText('Misma fuente').nextSibling).toHaveTextContent('sí');
    expect(container.querySelector('[data-research-summary]')).toHaveTextContent('1 de 1 registrados');
    expect(screen.getAllByRole('link', { name: 'PRUAP-0001' })[0]).toHaveAttribute('href', '/research/case/PRUAP-0001');
  });

  it('names the falsification checks in Spanish and keeps a check status and a curator note as written', async () => {
    const { container } = mount('/research?tab=hypotheses');
    expect(await screen.findByText('The lights were aircraft on approach.')).toBeInTheDocument();
    const table = within(screen.getByRole('table', { name: 'Comprobaciones de falsación' }));
    expect(table.getByRole('columnheader', { name: 'Comprobación' })).toBeInTheDocument();
    const row = container.querySelector('[data-falsification-check="missing_data"]');
    expect(row).toHaveTextContent('Datos faltantes');
    expect(row).toHaveTextContent('OPEN');
    expect(row).toHaveTextContent('no radar record');
    expect(container.querySelector('[data-falsification-check="identity_errors"]')).toHaveTextContent('NOT_RUN');
    expect(screen.getByText('no se nombra ningún caso')).toBeInTheDocument();
  });

  it('says an empty ledger is empty, in Spanish and in English', async () => {
    federation.research.overview.mockResolvedValue({ ...overview(), topics: [] });
    const spanish = mount('/research');
    expect(await screen.findByText(/^Todavía no hay temas registrados en el libro de investigación de OVNIS; nada se genera en él/)).toBeInTheDocument();
    spanish.unmount();
    mount('/research', 'en');
    expect(await screen.findByText(/^No topics are recorded in the OVNIS research ledger yet; nothing is generated into it/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Duplicate candidates' })).toBeInTheDocument();
  });
});

describe('Case reconstruction in Spanish', () => {
  it('draws the case, its sections and its empty states in Spanish', async () => {
    const { container } = mount('/research/case/PRUAP-0159');
    expect(await screen.findByText('Lights seen over the water.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Caso PRUAP-0159' })).toBeInTheDocument();
    const record = container.querySelector('[data-case-record]');
    expect(record).toHaveAttribute('aria-label', 'El caso tal como está registrado');
    expect(record.querySelector('[data-temporal-precision="YEAR_ONLY"]')).toHaveTextContent('(solo año)');
    expect(record).toHaveTextContent('Lugar no registrado · UAP · Nivel T3');
    expect(within(record).getByText('El Hub no tiene la fuente')).toBeInTheDocument();
    expect(within(record).getByRole('link', { name: 'Composición del caso' })).toHaveAttribute('href', '/entity/ent_c');
    expect(screen.getByRole('region', { name: 'Informe del caso' })).toHaveTextContent('El almacén de este Hub no tiene el informe de este caso.');
    expect(screen.getByRole('heading', { name: 'Candidatos a duplicado y adjudicaciones (2)' })).toBeInTheDocument();
    expect(container.querySelector('[data-adjudication="ADJ-C-1"]')).toHaveTextContent('Emparejado con PRUAP-0164 — sin fecha (sin fecha), lugar no registrado');
    expect(container.querySelector('[data-adjudication="ADJ-C-2"]')).toHaveTextContent('Emparejado con PRUAP-0404 — no está en este Hub');
    expect(screen.getByText('Ningún hallazgo nombra este caso.')).toBeInTheDocument();
    expect(screen.getByText('Ningún episodio registrado trata este caso.')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says why a case cannot be shown', async () => {
    federation.research.caseRecord.mockRejectedValue(new Error('404'));
    mount('/research/case/NOPE');
    expect(await screen.findByRole('alert')).toHaveTextContent('Este caso no se puede mostrar: 404');
    expect(screen.getByText('Reconstrucción de un caso de OVNIS')).toBeInTheDocument();
  });
});

describe('Provenance inspector in Spanish', () => {
  it('names each axis and its value in Spanish and leaves the basis, ids and codes as recorded', async () => {
    const { container } = mount('/evidence/Observations/obs_1');
    expect(await screen.findByRole('heading', { name: 'Western Puerto Rico' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Inspector de procedencia' })).toBeInTheDocument();
    const strip = screen.getByRole('list', { name: 'Estado de la evidencia' });
    const chip = (axis) => strip.querySelector(`[data-evidence-axis="${axis}"]`);
    expect(chip('epistemic_class')).toHaveTextContent(/^Clase:Curado/);
    expect(chip('epistemic_class')).toHaveAttribute('data-evidence-value', 'CURATED');
    expect(chip('source_state')).toHaveTextContent(/^Fuente:Vinculada/);
    expect(chip('temporal_precision')).toHaveTextContent(/^Precisión temporal:Solo año/);
    expect(chip('geometry_precision')).toHaveTextContent(/^Geometría:Referencia de área/);
    // A basis the producer or the Hub wrote is data.
    expect(chip('identity_state')).toHaveAttribute('title', 'no identity adjudication');
    // With no basis, the value's own note is shown, in Spanish.
    expect(chip('data_stage')).not.toHaveAttribute('title');
    for (const name of ['Por qué se sostiene cada estado', 'Tiempo y lugar', 'Linaje', 'Citas', 'Contradicciones', 'Cálculos e interpretaciones', 'Auditoría']) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(screen.getByText('Observado en (con la precisión declarada)').nextSibling).toHaveTextContent('1929');
    expect(screen.getByRole('region', { name: 'Contradicciones' })).toHaveTextContent('AbiertaAfirmación A (src_1)1929Afirmación B (src_2)1931');
    const lineage = within(screen.getByRole('table', { name: 'Enlaces del linaje' }));
    expect(lineage.getByRole('columnheader', { name: 'Estado del enlace' })).toBeInTheDocument();
    expect(container.querySelector('[data-lineage-edge]')).toHaveAttribute('data-lineage-edge', 'DOCUMENTS');
    expect(screen.queryByText('Evidence state')).toBeNull();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('says a record is not held, with the collection and id as asked for', async () => {
    federation.evidence.get.mockRejectedValue(Object.assign(new Error('nope'), { status: 404 }));
    mount('/evidence/Observations/obs_9');
    expect(await screen.findByRole('alert')).toHaveTextContent('El Hub no tiene ningún registro obs_9 en Observations. No se muestra nada en su lugar.');
  });

  it('has a Spanish name for every axis, value, edge state and contradiction state, and a note wherever English has one', () => {
    const states = [...EVIDENCE_AXES.flatMap((axis) => [{ labelKey: axis.labelKey }, ...Object.values(axis.values)]),
      ...Object.values(EDGE_STATES), ...Object.values(CONTRADICTION_STATES)];
    expect(states.length).toBeGreaterThan(60);
    for (const state of states) {
      expect(messages['es-PR'][state.labelKey], state.labelKey).toBeTruthy();
      if (state.label) expect(messages.en[state.labelKey], state.labelKey).toBe(state.label);
      expect(Boolean(state.noteKey), state.labelKey).toBe(Boolean(state.description));
      if (state.noteKey) expect(messages.en[state.noteKey], state.noteKey).toBe(state.description);
    }
  });
});

describe('Entity page in Spanish', () => {
  it('draws identity, relationships and producers in Spanish and keeps recorded codes', async () => {
    const { container } = mount('/entity/ent_a');
    expect(await screen.findByRole('heading', { name: 'Laguna Cartagena' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Entidad' })).toBeInTheDocument();
    const identity = within(screen.getByRole('region', { name: 'Identidad' }));
    expect(identity.getByText('Estado de identidad').nextSibling).toHaveTextContent('UNRESOLVED');
    expect(identity.getByText(/^No consultado: no hay ningún registro conectado/)).toBeInTheDocument();
    const relationships = within(screen.getByRole('table', { name: 'Relaciones que nombran a esta entidad' }));
    expect(relationships.getByRole('columnheader', { name: 'Otra entidad' })).toBeInTheDocument();
    const edge = container.querySelector('[data-relationship="rel_2"]');
    expect(edge).toHaveTextContent('spatial_proximity (desde)');
    expect(edge).toHaveTextContent('No está en el Hub · ent_c');
    expect(edge.querySelector('[data-edge-state="CANDIDATE"]')).toHaveTextContent('Candidato');
    expect(edge).toHaveTextContent('Sintético');
    expect(within(edge).getByRole('link', { name: 'Inspeccionar' })).toHaveAttribute('href', '/evidence/Correlations/rel_2');
    expect(screen.getByText('Se muestran las primeras 200; existen más relaciones.')).toBeInTheDocument();
    expect(container.querySelector('[data-producer-section="AVAILABLE"]')).toHaveTextContent('1 relaciones · 0 registros');
    expect(container.querySelector('[data-producer-section="NO_DATA"]')).toHaveTextContent('Sin datos para esta entidad');
    expect(screen.getByRole('link', { name: 'Procedencia completa' })).toHaveAttribute('href', '/evidence/Entities/ent_a');
    expect(await axe(container)).toHaveNoViolations();
  });
});

describe('Unified cases in Spanish', () => {
  it('draws the ledger, the validation stage and the brief dialog in Spanish', async () => {
    mount('/cases');
    expect(screen.getByRole('heading', { name: 'Casos unificados' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Caso nuevo' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar casos…')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: /Progreso de validación/ })).toBeInTheDocument();
    const row = screen.getByText('Luces sobre Lajas').closest('tr');
    expect(row).toHaveTextContent('UAP-2024-001');
    expect(row).toHaveTextContent('Nuevo');
    expect(row).toHaveTextContent('0/0 verificadas');
    fireEvent.click(within(row).getByRole('button', { name: 'PDF' }));
    const dialog = await screen.findByRole('dialog', { name: 'Elija una plantilla de resumen' });
    expect(dialog).toHaveTextContent('Seleccione un estilo de salida para UAP-2024-001.');
    expect(within(dialog).getByText('Resumen ejecutivo')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Generar PDF' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
  });
});
