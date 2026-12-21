import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { useCrossover } from '@/hooks/useCrossover';
import { toast } from '@/components/ui/use-toast';
import { messages } from '@/i18n';
import AppCenter, { APP_CENTER_APPS, ManagerUnavailableError } from './AppCenter';
import ProjectSigns from './ProjectSigns';
import ModuleReadiness from './ModuleReadiness';
import FederationCrossoverWorkspace from './FederationCrossoverWorkspace';

// App Center, Project signs, Module readiness and the Crossover workspace in
// both languages. The words the pages own follow the language; an application's
// name, a receipt's blocker text, a sign's project, agency and officials, a
// GitHub issue's title, author and labels, a service's error, and a crossover
// record's labels, rationale and ids are shown as recorded.

vi.mock('@/api/federationClient', () => ({
  federation: {
    projectSigns: { list: vi.fn(), generate: vi.fn(), htmlUrl: (id) => `/api/signs/${id}.html` },
    functions: { invoke: vi.fn() },
  },
}));
vi.mock('@/hooks/useCrossover', () => ({ useCrossover: vi.fn() }));
vi.mock('@/components/ui/use-toast', () => ({ toast: vi.fn() }));

const es = messages['es-PR'];

function show(page, locale = 'es-PR') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter>{page}</MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

const unavailable = () => Promise.reject(new ManagerUnavailableError('no session'));

const SIGNS = {
  count: 1,
  signs: [{
    project_id: 'proj-1', title: 'Puente Río Abajo', location: 'Utuado', synthetic: true,
    total_amount: 1250000.5, currency: 'USD',
    contributions: [{ award_id: 'a-1', agency_name: 'FEMA', amount: 1250000.5, currency: 'USD', officials: [{ name: 'A. Rivera', role: 'Director' }] }],
  }],
};

const CROSSOVER = {
  crossover_id: 'cx-1', source_module: 'MoneySweep-PR', target_module: 'AguaYLuz-PR',
  source_label: 'Contract 2020-000123', target_label: 'Planta de filtración', source_record_id: 'c-1', target_record_id: 'a-1',
  status: 'Candidate', confidence_band: 'High', correlation_type: 'Agency', confidence_score: 72,
  rationale: 'Same awarding agency.', matching_criteria: ['agency'], created_from: 'inferred',
  related_modules: ['MoneySweep-PR', 'AguaYLuz-PR', 'Centinelas-PR'], source_ids: [], resolved_sources: [],
};

function crossoverState(overrides = {}) {
  return {
    isLoading: false, isError: false, filtered: [CROSSOVER], crossovers: [CROSSOVER], ilapNodes: [],
    summary: { verified: 0, pending: 1, contradicted: 0, highConfidence: 1, modulePairs: 1, multiModule: 1, missingSource: 1 },
    matrix: [{ key: 'MoneySweep-PR|AguaYLuz-PR', a: 'MoneySweep-PR', b: 'AguaYLuz-PR', count: 1, verified: 0, pending: 1, contradicted: 0, topScore: 72, dominantTier: '—', commonType: 'Agency', gaps: 1 }],
    municipalities: [], agencies: [], vendorsList: [],
    filters: { search: '', bucket: 'all', band: 'all', tier: 'all', type: 'all', pair: 'all', municipality: 'all', agency: 'all', vendor: 'all', dateFrom: '', dateTo: '' },
    setFilters: vi.fn(), resetFilters: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  federation.projectSigns.list.mockResolvedValue(SIGNS);
  useCrossover.mockReturnValue(crossoverState());
});
afterEach(cleanup);

describe('App Center', () => {
  it('reads in Spanish, keeps application names, and passes the accessibility check', async () => {
    const { container } = show(<AppCenter inventoryLoader={unavailable} />);
    expect(screen.getByRole('heading', { level: 1, name: es['appcenter.title'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: es['appcenter.install_all'] }).disabled).toBe(true);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(es['appcenter.manager.unavailable']));

    for (const app of APP_CENTER_APPS) expect(screen.getByText(app.name)).toBeTruthy();
    const hub = screen.getByRole('article', { name: es['appcenter.app_label'].replace('{name}', 'TheHub') });
    expect(within(hub).getByText(es['appcenter.profile'].replace('{profile}', es['appcenter.state.core']))).toBeTruthy();
    expect(within(hub).getByText(es['appcenter.dim.production'])).toBeTruthy();
    expect(within(hub).getByText(es['appcenter.state.not_assessed'])).toBeTruthy();
    expect(within(hub).getByRole('button', { name: es['appcenter.action.open'] })).toBeTruthy();

    fireEvent.click(within(hub).getByRole('button', { name: es['appcenter.details'] }));
    const details = within(hub).getByRole('region', { name: es['appcenter.details_label'].replace('{name}', 'TheHub') });
    expect(within(details).getByText(es['appcenter.details.read_only'])).toBeTruthy();
    expect(within(details).getByText('thehub')).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('shows a word the manager reports as reported when the catalogue does not know it', async () => {
    const inventory = () => Promise.resolve(APP_CENTER_APPS.map((app) => ({ ...app, profile: 'Custom Lane', iosReadiness: undefined })));
    show(<AppCenter inventoryLoader={inventory} />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(es['appcenter.manager.connected']));
    expect(screen.getAllByText(es['appcenter.profile'].replace('{profile}', 'Custom Lane')).length).toBe(APP_CENTER_APPS.length);
  });

  it('reads in English', async () => {
    show(<AppCenter inventoryLoader={unavailable} />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'App Center' })).toBeTruthy();
    expect(screen.getAllByText('Guided profile').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not assessed').length).toBeGreaterThan(0);
  });
});

describe('Project signs', () => {
  it('reads in Spanish, keeps the record text, and passes the accessibility check', async () => {
    const { container } = show(<ProjectSigns />);
    expect(screen.getByRole('heading', { level: 1, name: es['signs.title'] })).toBeTruthy();
    expect(await screen.findByRole('heading', { level: 2, name: 'Puente Río Abajo' })).toBeTruthy();
    expect(screen.getByText('FEMA')).toBeTruthy();
    expect(screen.getByText('A. Rivera (Director)')).toBeTruthy();
    expect(screen.getByText(es['signs.stat.total'])).toBeTruthy();
    expect(screen.getAllByText(es['signs.synthetic']).length).toBe(2);
    expect(screen.getByRole('button', { name: es['signs.preview'] })).toBeTruthy();
    expect(screen.getByRole('link', { name: es['signs.download'] })).toBeTruthy();
    // The amount is written for the language: a currency figure, not a raw number.
    expect(container.textContent).toMatch(/1,250,000\.50/);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('reports a generation in Spanish, and a failure with the service message as written', async () => {
    federation.projectSigns.generate.mockResolvedValueOnce({ count: 1 });
    show(<ProjectSigns />);
    await screen.findByText('Puente Río Abajo');
    fireEvent.click(screen.getByRole('button', { name: es['signs.generate'] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({
      title: es['signs.generated_title'],
      description: es['signs.generated_body.one'].replace('{count}', '1'),
    }));

    federation.projectSigns.generate.mockRejectedValueOnce(new Error('aggregate missing'));
    fireEvent.click(screen.getByRole('button', { name: es['signs.generate'] }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith({
      title: es['signs.generate_failed'], description: 'aggregate missing', variant: 'destructive',
    }));
  });

  it('reads in English', async () => {
    federation.projectSigns.list.mockResolvedValueOnce({ count: 0, signs: [] });
    show(<ProjectSigns />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Project Signs' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generate signs' })).toBeTruthy();
    expect(await screen.findByText('No project signs yet')).toBeTruthy();
  });
});

describe('Module readiness', () => {
  const LISTING = {
    data: {
      issues: [{ number: 7, title: 'Verify schema gate', state: 'open', user: 'octo', labels: ['readiness'], html_url: 'https://github.com/x/y/issues/7' }],
      pulls: [{ number: 9, title: 'Add export', state: 'closed', user: 'octo', draft: true, labels: [], html_url: 'https://github.com/x/y/pull/9' }],
    },
  };

  it('reads in Spanish, keeps issue text, and passes the accessibility check', async () => {
    federation.functions.invoke.mockResolvedValue(LISTING);
    const { container } = show(<ModuleReadiness />);
    expect(screen.getByRole('heading', { level: 1, name: es['readiness.title'] })).toBeTruthy();
    expect(screen.getByText(es['readiness.empty'])).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: es['readiness.load'] }));
    expect(toast).toHaveBeenCalledWith({ title: es['readiness.owner_required'], variant: 'destructive' });

    fireEvent.change(screen.getByLabelText(es['readiness.owner']), { target: { value: 'my-org' } });
    fireEvent.click(screen.getByRole('button', { name: es['readiness.load'] }));
    expect(await screen.findByRole('tab', { name: es['readiness.tab.issues'].replace('{count}', '1') })).toBeTruthy();
    expect(screen.getByRole('tab', { name: es['readiness.tab.pulls'].replace('{count}', '1') })).toBeTruthy();
    expect(screen.getByText('Verify schema gate')).toBeTruthy();
    expect(screen.getByText(`${es['readiness.issue.open']} · octo`)).toBeTruthy();
    expect(screen.getByRole('button', { name: es['readiness.issue.close'] })).toBeTruthy();
    expect(screen.getByRole('link', { name: es['readiness.issue.open_github'] })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: es['readiness.new_issue'] }));
    const dialog = await screen.findByRole('dialog', { name: es['readiness.dialog.title'] });
    expect(within(dialog).getByLabelText(es['field.title'])).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: es['readiness.dialog.create'] }).disabled).toBe(true);
  });

  it("shows the service's error as written", async () => {
    federation.functions.invoke.mockRejectedValueOnce({ response: { data: { error: 'Bad credentials' } } });
    show(<ModuleReadiness />);
    fireEvent.change(screen.getByLabelText(es['readiness.owner']), { target: { value: 'my-org' } });
    fireEvent.click(screen.getByRole('button', { name: es['readiness.load'] }));
    expect((await screen.findByRole('alert')).textContent).toContain('Bad credentials');
  });

  it('reads in English', () => {
    show(<ModuleReadiness />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Module Readiness' })).toBeTruthy();
    expect(screen.getByLabelText('GitHub Owner / Org')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load' })).toBeTruthy();
  });
});

describe('Crossover workspace', () => {
  it('reads in Spanish, names stored values, and passes the accessibility check', async () => {
    const { container } = show(<FederationCrossoverWorkspace />);
    expect(screen.getByRole('heading', { level: 1, name: es['crossover.title'] })).toBeTruthy();
    expect(screen.getByRole('button', { name: new RegExp(es['crossover.export_csv']) })).toBeTruthy();
    expect(screen.getByText(es['crossover.summary.pending'])).toBeTruthy();
    expect(screen.getByRole('tab', { name: es['crossover.tab.convergence'].replace('{count}', '1') })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: es['crossover.matrix.top_score'] })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: es['crossover.filter.tier'] })).toBeTruthy();
    expect(screen.getByLabelText(es['crossover.filter.from'])).toBeTruthy();
    // A stored correlation type is named in Spanish in the matrix.
    expect(screen.getByText(es['value.Agency'])).toBeTruthy();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('shows a crossover card in Spanish with the record text as recorded', async () => {
    show(<FederationCrossoverWorkspace />);
    const tab = screen.getByRole('tab', { name: es['crossover.tab.all'].replace('{count}', '1') });
    fireEvent.mouseDown(tab); fireEvent.click(tab);
    expect(await screen.findByText('Contract 2020-000123')).toBeTruthy();
    expect(screen.getByText('Same awarding agency.')).toBeTruthy();
    expect(screen.getByText(es['value.Candidate'])).toBeTruthy();
    expect(screen.getByText(es['crossover.card.candidate'])).toBeTruthy();
    expect(screen.getByText(es['crossover.card.score'].replace('{score}', '72'))).toBeTruthy();
    expect(screen.getByText(es['crossover.card.no_source'])).toBeTruthy();
    expect(screen.getByText(es['crossover.card.basis'].replace('{criteria}', 'agency').replace('{origin}', 'inferred'))).toBeTruthy();
  });

  it('names a convergence group by its stored type', async () => {
    show(<FederationCrossoverWorkspace />);
    const tab = screen.getByRole('tab', { name: es['crossover.tab.convergence'].replace('{count}', '1') });
    fireEvent.mouseDown(tab); fireEvent.click(tab);
    expect(await screen.findByRole('heading', { level: 2, name: new RegExp(es['crossover.convergence.heading'].replace('{type}', es['value.Agency'])) })).toBeTruthy();
  });

  it('explains a failed load and a pending one in Spanish', () => {
    useCrossover.mockReturnValue(crossoverState({ isError: true }));
    const first = show(<FederationCrossoverWorkspace />);
    expect(screen.getByRole('alert').textContent).toContain(es['crossover.load_failed']);
    first.unmount();
    useCrossover.mockReturnValue(crossoverState({ isLoading: true }));
    show(<FederationCrossoverWorkspace />);
    expect(screen.getByRole('status').textContent).toBe(es['crossover.computing']);
  });

  it('reads in English', () => {
    show(<FederationCrossoverWorkspace />, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Federation Crossover Workspace' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Matrix' })).toBeTruthy();
    expect(screen.getByText('Pending Candidates')).toBeTruthy();
    expect(screen.getByText('Agency')).toBeTruthy();
  });
});
