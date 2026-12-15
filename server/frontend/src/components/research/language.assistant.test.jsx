import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import ResearchAssistant from '@/pages/ResearchAssistant';
import ModuleChat from './ModuleChat';
import OperatorChat from './OperatorChat';
import MessageBubble from './MessageBubble';
import MemoryPanel from './MemoryPanel';
import { ReportsWorkspace, ShowLog } from './OvnisResearchTabs';

// The research assistant, its chats, the memory panel and the OVNIS reports and
// show-log tabs in both languages. The words around a conversation follow the
// language; what a model, an operator or a producer wrote does not.

const mocks = vi.hoisted(() => ({
  authMe: vi.fn(),
  chatFilter: vi.fn(),
  memoryFilter: vi.fn(),
  invokeLlm: vi.fn(),
  createConversation: vi.fn(),
  subscribeToConversation: vi.fn(),
  records: vi.fn(),
}));

vi.mock('@/api/federationClient', () => ({
  federation: {
    auth: { me: mocks.authMe },
    entities: {
      ResearchChat: { filter: mocks.chatFilter, create: vi.fn(), delete: vi.fn() },
      ResearchMemory: { filter: mocks.memoryFilter },
    },
    integrations: { Core: { InvokeLLM: mocks.invokeLlm } },
    agents: { createConversation: mocks.createConversation, subscribeToConversation: mocks.subscribeToConversation },
    research: { records: mocks.records },
  },
  requireImplementedResponse: (result, feature) => {
    if (result?.status === 'not_implemented' || result?.implemented === false) {
      throw new Error(result.reason || `${feature} is unavailable.`);
    }
    return result;
  },
}));

const REPORT = {
  kind: 'reports', record_id: 'RPT-PRUAP-0159', status: 'RECORDED', case_ids: ['PRUAP-0159'],
  attributes: { report: {
    case_id: 'PRUAP-0159',
    case: { object_type: 'UAP', date_local: '1979', temporal_precision: 'YEAR_ONLY', municipality: null, location_name: null },
    unresolved: [{ kind: 'UNADJUDICATED_DUPLICATE_CANDIDATE', detail: 'may record the same event' }],
    linked: { manifestation_candidates: ['ADJ-C-1', 'ADJ-C-2'] },
    receipt: { report_sha256: 'abcdef0123456789' },
  } },
};
const EPISODE = {
  kind: 'episodes', record_id: 'EP-1', status: 'RECORDED', case_ids: [],
  attributes: { series: 'Archivo Abierto', season: 2, episode: 4, air_date: '2019-05-01', title: 'Las luces de Lajas',
                primary_source_url: 'https://example.org/episode' },
};

function page(kind, records) {
  return { contract: 'federation-research-v1', kind, kind_status: records.length ? 'RECORDED' : 'NONE_RECORDED',
           total: records.length, matched: records.length, records, next_cursor: null };
}

function mount(ui, locale = 'es-PR') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  HTMLElement.prototype.scrollTo = vi.fn();
  mocks.authMe.mockReset().mockResolvedValue(null);
  mocks.chatFilter.mockReset().mockResolvedValue([]);
  mocks.memoryFilter.mockReset().mockResolvedValue([]);
  mocks.invokeLlm.mockReset();
  mocks.createConversation.mockReset().mockResolvedValue({ id: 'conv-1', messages: [] });
  mocks.subscribeToConversation.mockReset().mockReturnValue(vi.fn());
  mocks.records.mockReset().mockImplementation((kind) => Promise.resolve(page(kind, kind === 'reports' ? [REPORT] : kind === 'episodes' ? [EPISODE] : [])));
});

describe('research assistant page', () => {
  it('names its tabs, controls and empty state in Spanish and has no accessibility violations', async () => {
    const { container } = mount(<ResearchAssistant />);
    expect(screen.getByRole('heading', { name: 'Asistente de investigación' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Sesiones de chat por módulo' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Operador de investigación' })).toBeInTheDocument();
    expect(screen.getByText('Búsqueda web')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Idioma de la respuesta' })).toBeInTheDocument();
    // The Hub chat is the open session; its prompt names the module as recorded.
    expect(await screen.findByPlaceholderText('Escríbele al asistente de Hub…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar mensaje' })).toBeDisabled();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Investigación estructurada' }));
    expect(await screen.findByText('Haz una consulta de investigación')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Alcance por módulo' })).toHaveTextContent('Cualquier módulo / general');
    expect(screen.getByRole('button', { name: 'Investigar' })).toBeDisabled();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('reads the same page in English', async () => {
    mount(<ResearchAssistant />, 'en');
    expect(screen.getByRole('heading', { name: 'Research Assistant' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Structured Research' })).toBeInTheDocument();
    expect(await screen.findByPlaceholderText('Message the Hub assistant…')).toBeInTheDocument();
  });

  it('keeps the provider\'s own reason and translates only the fallback', async () => {
    mocks.invokeLlm.mockRejectedValue(new Error(''));
    mount(<ResearchAssistant />);
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Investigación estructurada' }));
    fireEvent.change(await screen.findByPlaceholderText(/Describe qué investigar/), { target: { value: 'embalses' } });
    fireEvent.click(screen.getByRole('button', { name: 'Investigar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La consulta de investigación falló.');
  });
});

describe('module chat', () => {
  it('leaves what was said as written and names the controls in Spanish', async () => {
    mocks.chatFilter.mockResolvedValue([
      { id: 'm1', role: 'user', content: 'Which dams were repaired?' },
      { id: 'm2', role: 'assistant', content: 'Lead: the Guajataca spillway.' },
    ]);
    mocks.memoryFilter.mockResolvedValue([{ id: 'mem1', content: 'Key lead: Guajataca', message_count: 1, distilled_at: '2026-03-04T15:30:00Z' }]);
    mount(<ModuleChat module="AguaYLuz-PR" scopeLine="x" webGrounded />);
    expect(await screen.findByText('Which dams were repaired?')).toBeInTheDocument();
    expect(screen.getByText('Lead: the Guajataca spillway.')).toBeInTheDocument();
    expect(screen.getByText('Sesión con fuentes web · AguaYLuz-PR')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Borrar' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Memoria' }));
    expect(screen.getByText('Información importante (memoria)')).toBeInTheDocument();
    expect(screen.getByText(/· 1 mensaje$/)).toBeInTheDocument();
    expect(screen.getByText('Key lead: Guajataca')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar el panel de memoria' })).toBeInTheDocument();
  });

  it('says how to start an empty session', async () => {
    mount(<ModuleChat module="Hub" scopeLine="x" webGrounded={false} />);
    expect(await screen.findByText('Inicia la sesión de investigación de Hub.')).toBeInTheDocument();
    expect(screen.getByText('Sesión · Hub')).toBeInTheDocument();
  });
});

describe('memory panel', () => {
  it('counts messages in the plural and offers to distill when there is none', () => {
    const { unmount } = mount(<MemoryPanel memory={null} distilling={false} onRegenerate={() => {}} />);
    expect(screen.getByText(/Aún no hay memoria/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resumir' })).toBeInTheDocument();
    unmount();
    mount(<MemoryPanel memory={{ content: 'x', message_count: 3, distilled_at: '2026-03-04T15:30:00Z' }} distilling={false} onRegenerate={() => {}} />, 'en');
    expect(screen.getByText(/· 3 messages$/)).toBeInTheDocument();
  });
});

describe('research operator chat', () => {
  it('names its state and controls in Spanish', async () => {
    const { container } = mount(<OperatorChat />);
    expect(await screen.findByText(/Operador de investigación · acciones gobernadas/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sesión nueva' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Adjuntar archivos para que el operador los lea' })).toBeEnabled();
    expect(screen.getByPlaceholderText('Escríbele al operador de investigación…')).toBeEnabled();
    expect(screen.getByText(/Pídele al operador que investigue una pista/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('translates the fallback when the agent gives no reason', async () => {
    mocks.createConversation.mockRejectedValue(new Error(''));
    mount(<OperatorChat />);
    expect(await screen.findByRole('alert')).toHaveTextContent('El operador de investigación no está disponible.');
    expect(screen.getByText('Operador de investigación · requiere un servicio de agente')).toBeInTheDocument();
  });

  it('labels a tool call\'s details and leaves the tool name and payload as sent', () => {
    mount(<MessageBubble message={{ role: 'assistant', content: 'Done.', tool_calls: [
      { name: 'entities.create', status: 'completed', arguments_string: '{"title":"Caso"}', results: '{"id":7}' },
    ] }} />);
    const toggle = screen.getByRole('button', { name: /create entities/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Parámetros')).toBeInTheDocument();
    expect(screen.getByText('Resultado')).toBeInTheDocument();
    expect(screen.getByText(/"title": "Caso"/)).toBeInTheDocument();
  });
});

describe('OVNIS reports and show log', () => {
  it('describes a report in Spanish with counts in the right number', async () => {
    mount(<ReportsWorkspace />);
    expect(screen.getByText(/Un informe por caso, generado por OVNIS/)).toBeInTheDocument();
    expect(await screen.findByText('RPT-PRUAP-0159')).toBeInTheDocument();
    expect(screen.getByText('(solo año)')).toBeInTheDocument();
    expect(screen.getByText(/Lugar no registrado/)).toBeInTheDocument();
    expect(screen.getByText(/1 asunto sin resolver ·\s+2 candidatos a duplicado ·\s+recibo/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir informe' })).toHaveAttribute('href', '/research/case/PRUAP-0159');
  });

  it('keeps the English wording of a report row', async () => {
    mount(<ReportsWorkspace />, 'en');
    expect(await screen.findByText(/1 unresolved item ·\s+2 duplicate candidates ·\s+receipt/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open report' })).toBeInTheDocument();
  });

  it('lists an episode with its recorded title and a translated air date', async () => {
    mount(<ShowLog />);
    expect(await screen.findByText('Las luces de Lajas')).toBeInTheDocument();
    expect(screen.getByText('Archivo Abierto · S2 E4 · emitido el 2019-05-01')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fuente primaria' })).toHaveAttribute('href', 'https://example.org/episode');
  });

  it('says in Spanish when no episode is recorded', async () => {
    mocks.records.mockImplementation((kind) => Promise.resolve(page(kind, [])));
    mount(<ShowLog />);
    await waitFor(() => expect(screen.getByText(/Aún no hay episodios en medios/)).toBeInTheDocument());
  });
});
