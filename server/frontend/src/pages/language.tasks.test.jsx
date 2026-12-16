import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { useEntityData } from '@/hooks/useEntityData';
import { toast } from '@/components/ui/use-toast';
import { exportLedgerCsv } from '@/lib/export';
import {
  TASK_GAP_KEY, TASK_LINKAGE_KEY, TASK_URGENCY_KEY, TASK_URGENCY_ORDER,
  getTaskGapBadges, getTaskLinkageBadge, taskProgramText, taskText,
} from '@/lib/task-utils';
import { EXPORT_LEDGERS } from '@/lib/export-config';
import { messages } from '@/i18n';
import Tasks from './Tasks';
import ExportsPage from './Exports';

// The Federation Tasks page with its four views, and the Exports page, in both
// languages. The words the pages own follow the language; a producer's name, a
// task's title and assignee, ids, an export's ledger and format, and what an
// export writes to the audit log are shown or stored as before.

vi.mock('@/api/federationClient', () => ({
  federation: {
    auth: { me: vi.fn() },
    // Any ledger the Exports page asks for exists, empty until a test fills it.
    entities: new Proxy({}, {
      get: (target, name) => {
        if (!target[name]) target[name] = { list: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({}) };
        return target[name];
      },
    }),
  },
}));
vi.mock('@/hooks/useEntityData', () => ({ useEntityData: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));
vi.mock('@/lib/export', () => ({
  exportLedgerCsv: vi.fn(),
  exportLedgerGeoJson: vi.fn(),
  geoCount: vi.fn(() => 1),
}));

const TASKS = [
  {
    id: 1, task_id: 'task-001', program_id: 'prog-hub', title: 'Verify the dam inspection record',
    priority: 'High', status: 'InProgress', sensitivity: 'Internal', assigned_to: 'analyst@example.org',
    due_date: '2020-01-15T12:00:00Z', updated_date: '2020-01-10T12:00:00Z', linked_case_id: 'case-9',
  },
  {
    id: 2, task_id: 'task-002', title: 'Map the orphan record', priority: 'Low', status: 'Backlog',
  },
  {
    id: 3, task_id: 'task-003', program_id: 'prog-ovnis', title: 'Close the review', priority: 'Medium',
    status: 'Done', sensitivity: 'Public', assigned_to: 'analyst@example.org', linked_foia_id: 'foia-1',
  },
];

function renderPage(page, locale) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{page}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

beforeEach(() => {
  federation.auth.me.mockResolvedValue({ email: 'analyst@example.org', role: 'admin' });
  useEntityData.mockImplementation((entity) => ({
    rows: entity === 'FederationTasks' ? TASKS : [],
    isLoading: false,
    create: vi.fn(),
    update: vi.fn(),
    saving: false,
  }));
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Federation Tasks in Spanish', () => {
  it('names the page, the warning banner, the groups and a task card in Spanish', async () => {
    const { container } = renderPage(<Tasks />, 'es-PR');

    expect(screen.getByRole('heading', { level: 1, name: 'Tareas de la federación' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nueva tarea' })).toBeInTheDocument();
    expect(screen.getByText(/solo existen en la interfaz en este MVP/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Buscar tareas, ID, responsables…')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Avisos de vencimiento' })).toBeInTheDocument();
    expect(screen.getByText('1 tarea de prioridad alta vence en 48 horas o está vencida')).toBeInTheDocument();

    // A group the Hub names itself is translated; a producer's name is not.
    expect(screen.getAllByText('Hub / Plano de control').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin asignar / falta el programa').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Ovnis-PR').length).toBeGreaterThan(0);
    expect(screen.getAllByText('· 1 tarea').length).toBeGreaterThan(0);
    expect(screen.getAllByText('· 0 tareas').length).toBeGreaterThan(0);

    // The card: stored status and priority, the linked record, the gaps.
    expect(screen.getByText('Vencida · prioridad alta')).toBeInTheDocument();
    expect(screen.getByText('En curso')).toBeInTheDocument();
    expect(screen.getByText('Caso')).toBeInTheDocument();
    expect(screen.getAllByText('Falta el programa').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin vínculo').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sin fecha de vencimiento').length).toBeGreaterThan(0);
    // FOIA reads the same in both languages; a title is the task's own.
    expect(screen.getByText('FOIA')).toBeInTheDocument();
    expect(screen.getByText('Close the review')).toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: 'Mover la tarea a otro estado' }).length).toBe(3);

    // No English left from the page's own words.
    for (const english of ['Federation Tasks', 'New Task', 'Deadline Warnings', 'Unlinked', 'Program Gap', 'No due date']) {
      expect(screen.queryByText(english)).not.toBeInTheDocument();
    }
    await waitFor(() => expect(federation.auth.me).toHaveBeenCalled());
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names the filters and each view in Spanish', async () => {
    const { container } = renderPage(<Tasks />, 'es-PR');

    for (const name of ['Programa', 'Estado', 'Prioridad', 'Sensibilidad', 'Responsable', 'Vence', 'Brecha']) {
      expect(screen.getByRole('combobox', { name })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Cola de urgencia' }));
    expect(screen.getByRole('heading', { name: 'Vencidas' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Sin asignar / falta el programa' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Tabla plana' }));
    const table = screen.getByRole('table');
    for (const column of ['Tarea', 'Programa', 'Estado', 'Prioridad', 'Vence', 'Responsable', 'Sensibilidad', 'Vínculo', 'Ref.', 'Brechas', 'Actualizada']) {
      expect(within(table).getByRole('columnheader', { name: new RegExp(`^${column}`) })).toBeInTheDocument();
    }
    expect(within(table).getByText('Terminado')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();

    fireEvent.click(screen.getByRole('button', { name: 'Tablero de ciclo de vida' }));
    expect(screen.getByText('Por hacer')).toBeInTheDocument();
    expect(screen.getByText('Vence pronto · prioridad alta')).toBeInTheDocument();
    expect(screen.getAllByText('Vacía').length).toBe(4);
    expect(screen.getByRole('button', { name: 'Tablero de ciclo de vida' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens the new-task sheet with Spanish field names', () => {
    renderPage(<Tasks />, 'es-PR');
    fireEvent.click(screen.getByRole('button', { name: 'Nueva tarea' }));
    const sheet = screen.getByRole('dialog');
    expect(within(sheet).getByRole('heading', { name: 'Nueva tarea' })).toBeInTheDocument();
    for (const label of ['ID de la tarea', 'Asignada a', 'Fecha de vencimiento', 'Compuerta de validación', 'Solicitud FOIA', 'Informe de testigo']) {
      expect(within(sheet).getByText(new RegExp(`^${label}`))).toBeInTheDocument();
    }
  });

  it('says so in Spanish when no task exists', () => {
    useEntityData.mockImplementation(() => ({ rows: [], isLoading: false, create: vi.fn(), update: vi.fn(), saving: false }));
    renderPage(<Tasks />, 'es-PR');
    expect(screen.getByText(/Aún no se ha creado ninguna tarea de la federación/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Avisos de vencimiento' })).not.toBeInTheDocument();
  });
});

describe('Federation Tasks in English', () => {
  it('reads as it did before', () => {
    renderPage(<Tasks />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Federation Tasks' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New Task' })).toBeInTheDocument();
    expect(screen.getByText('1 high-priority task due within 48 hours or overdue')).toBeInTheDocument();
    expect(screen.getAllByText('Hub / Control Plane').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Unassigned / Needs Mapping').length).toBeGreaterThan(0);
    expect(screen.getByText('Overdue · high priority')).toBeInTheDocument();
    expect(screen.getByText('InProgress')).toBeInTheDocument();
    expect(screen.getByText('Case')).toBeInTheDocument();
    expect(screen.getAllByText('Program Gap').length).toBeGreaterThan(0);
    expect(screen.getByText('Jan 15, 2020')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Gap' })).toBeInTheDocument();
  });
});

describe('task names', () => {
  it('has a Spanish name for every urgency bucket and every gap the module derives', () => {
    const spanish = (key) => messages['es-PR'][key];
    for (const bucket of TASK_URGENCY_ORDER) {
      expect(Object.hasOwn(TASK_URGENCY_KEY, bucket), bucket).toBe(true);
      expect(taskText(spanish, TASK_URGENCY_KEY, bucket)).not.toBe(bucket);
    }
    for (const gap of getTaskGapBadges({ status: 'Backlog' })) {
      expect(Object.hasOwn(TASK_GAP_KEY, gap), gap).toBe(true);
    }
    expect(taskText(spanish, TASK_LINKAGE_KEY, getTaskLinkageBadge({}))).toBe('Sin vínculo');
    expect(taskText(spanish, TASK_LINKAGE_KEY, getTaskLinkageBadge({ linked_vendor_id: 'v-1' }))).toBe('Suplidor');
  });

  it('shows a name it has no key for as it is', () => {
    const spanish = (key) => messages['es-PR'][key];
    expect(taskText(spanish, TASK_LINKAGE_KEY, 'Vector')).toBe('Vector');
    expect(taskText(spanish, TASK_GAP_KEY, 'toString')).toBe('toString');
    expect(taskProgramText(spanish, 'Spiderweb-PR', undefined)).toBe('Spiderweb-PR');
    expect(taskProgramText(spanish, 'Hub / Control Plane', 'tasks.program.hub')).toBe('Hub / Plano de control');
  });
});

describe('Exports', () => {
  const HISTORY = [{
    id: 7, export_id: 'exp-unifiedcases-1', ledger: 'UnifiedCases', module: 'Hub', export_format: 'CSV',
    record_count: 2, sensitivity_max: 'Internal', status: 'Downloaded',
    generated_at: '2026-11-08T15:00:00Z', generated_by: 'analyst@example.org',
  }];

  beforeEach(() => {
    federation.entities.UnifiedCases.list.mockResolvedValue([{ case_id: 'c-1' }, { case_id: 'c-2' }]);
    federation.entities.Exports.list.mockResolvedValue(HISTORY);
    exportLedgerCsv.mockReturnValue({ fileName: 'hub-unifiedcases.csv', count: 2 });
  });

  it('names the page, the ledgers and the history in Spanish', async () => {
    const { container } = renderPage(<ExportsPage />, 'es-PR');

    expect(screen.getByRole('heading', { level: 1, name: 'Exportaciones' })).toBeInTheDocument();
    for (const text of ['Libros exportables', 'Geoespaciales (GeoJSON)', 'Exportaciones registradas', 'Repositorio de origen']) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { name: 'Exportaciones por libro' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Historial de exportaciones' })).toBeInTheDocument();

    // Every ledger has a Spanish name; its entity id is unchanged.
    for (const ledger of EXPORT_LEDGERS) {
      expect(screen.getByText(messages['es-PR'][ledger.labelKey])).toBeInTheDocument();
    }
    expect(screen.getByText('GraphNodes')).toBeInTheDocument();
    expect(await screen.findByText(/Hub · 2 registros/)).toBeInTheDocument();
    expect(screen.getAllByText('1 cartografiable').length).toBeGreaterThan(0);

    const table = await screen.findByRole('table');
    for (const column of ['ID de exportación', 'Libro', 'Formato', 'Registros', 'Sensibilidad', 'Estado', 'Generada', 'Por']) {
      expect(within(table).getByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    expect(within(table).getByText('Descargada')).toBeInTheDocument();
    expect(within(table).getByText('Interna')).toBeInTheDocument();
    expect(within(table).getByText('exp-unifiedcases-1')).toBeInTheDocument();
    expect(within(table).getByText('CSV')).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('announces an export in Spanish and writes the audit record as before', async () => {
    renderPage(<ExportsPage />, 'es-PR');
    await screen.findByText(/Hub · 2 registros/);
    const row = screen.getByText('Casos unificados').closest('div.flex-col');
    fireEvent.click(within(row).getByRole('button', { name: 'CSV' }));

    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Se exportó Casos unificados (2 registros)' }));
    expect(federation.entities.Exports.create).toHaveBeenCalledWith(expect.objectContaining({
      ledger: 'UnifiedCases', export_format: 'CSV', record_count: 2, status: 'Downloaded',
      filters_applied: 'Full ledger (no filters)',
    }));
    expect(federation.entities.AuditLog.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'Export', summary: 'Exported 2 Unified Cases record(s) as CSV.',
    }));
  });

  it('says in Spanish that nothing was exported yet', async () => {
    federation.entities.Exports.list.mockResolvedValue([]);
    renderPage(<ExportsPage />, 'es-PR');
    expect(await screen.findByText('Aún no hay exportaciones registradas')).toBeInTheDocument();
  });

  it('reads as it did before in English', async () => {
    renderPage(<ExportsPage />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Exports' })).toBeInTheDocument();
    expect(screen.getByText('Exportable Ledgers')).toBeInTheDocument();
    expect(screen.getByText('Unified Cases')).toBeInTheDocument();
    expect(await screen.findByText(/Hub · 2 records/)).toBeInTheDocument();
    expect(screen.getAllByText('1 mappable').length).toBeGreaterThan(0);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Export ID' })).toBeInTheDocument();
    expect(within(table).getByText('Downloaded')).toBeInTheDocument();
  });
});
