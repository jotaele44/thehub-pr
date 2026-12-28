import React, { forwardRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { HubLocale } from '@/test/HubLocale';
import { federation } from '@/api/federationClient';
import { constellationPayload } from '@/test/constellationPayload';
import { messages } from '@/i18n';
import { formatCount, KIND_KEY, kindText, legendLabel } from '@/lib/constellation/model';
import FederationConstellation from './FederationConstellation';

// The Federation Constellation in both languages. The page's own words follow
// the language, and so do a legend entry's name (the registry writes it twice)
// and the kind of a node. A stage's title, subtitle and summary, a node's name,
// path and summary, a seam's note, an app's name and status code, a script, a
// phase and a sample record are shown as the registry and the store wrote them.

vi.mock('@/api/federationClient', () => ({ federation: { constellation: { get: vi.fn() } } }));
vi.mock('@/components/constellation/ConstellationCanvas', () => ({
  default: forwardRef(function CanvasStandIn(props) {
    return <div role="img" aria-label={props.label} data-lens={props.lens} />;
  }),
}));

const es = messages['es-PR'];

function show(url = '/constellation', locale = 'es-PR') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HubLocale locale={locale}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[url]}><FederationConstellation /></MemoryRouter>
      </QueryClientProvider>
    </HubLocale>,
  );
}

describe('Federation Constellation language', () => {
  beforeEach(() => { federation.constellation.get.mockResolvedValue(constellationPayload); });

  it('shows the page, the controls and the stage card in Spanish', async () => {
    const { container } = show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Constelación de la Federación' })).toBeInTheDocument();
    expect(await screen.findByRole('group', { name: 'Recorrido' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pausar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Etapa siguiente' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Etapa 3 de 3: THE FEDERATION' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Código' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Acercar' })).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAccessibleName(/lente de código\. Etapa 1 de 3: SIGNAL INTAKE, nodos a la vista: 3/);
    expect(screen.getByRole('list', { name: 'Leyenda de conexiones, lente de código' })).toHaveTextContent(/LLAMADA.*ENTREGA.*RESULTADO/);
    expect(screen.getByText('punto de integración inactivo o manual')).toBeInTheDocument();
    expect(screen.getByText('Etapa 1 de 3')).toBeInTheDocument();
    expect(screen.getByText('Filas exportadas')).toBeInTheDocument();
    expect(screen.getByText(/^Recorrido: etapa 1 de 3\./)).toBeInTheDocument();
    const outline = screen.getByRole('region', { name: 'Nodos de esta etapa' });
    expect(within(outline).getByText('En esta etapa · 3 nodos de código')).toBeInTheDocument();
    expect(within(outline).getByText(/^Aplicación · centinelas-pr/)).toBeInTheDocument();
    // As recorded: the stage title, its Spanish subtitle and its summary.
    expect(document.querySelector('[data-stage-title]')).toHaveTextContent('SIGNAL INTAKE');
    expect(screen.getAllByText('Captura de señales · Centinelas').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Centinelas polls news feeds and drops finance items as files.').length).toBeGreaterThan(0);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('shows a content node, its lineage and its samples in Spanish', async () => {
    const { container } = show('/constellation?lens=content&stage=signal-intake&node=content:centinelas:observations');
    const details = await screen.findByText('Flujo del productor', { selector: 'p' });
    const panel = details.closest('[data-constellation-details]');
    expect(within(panel).getByText('Exportadas')).toBeInTheDocument();
    expect(within(panel).getByText('En este almacén')).toBeInTheDocument();
    expect(within(panel).getByRole('region', { name: 'Linaje' })).toHaveTextContent('scripts/federation_export.py · OBSERVATION · filas: 100');
    expect(within(panel).getByText('a partir de data/signals/example_signals.jsonl')).toBeInTheDocument();
    const samples = within(panel).getByRole('region', { name: 'Registros de muestra' });
    expect(within(samples).getByText('Municipio adjudica contrato del acueducto')).toBeInTheDocument();
    expect(within(samples).getAllByRole('link', { name: 'Procedencia' })[0]).toHaveAttribute('href', '/evidence/Observations/obs_004a');
    expect(within(panel).getByRole('region', { name: 'Conexiones' })).toHaveTextContent('REGISTROS');
    expect(within(panel).getByRole('region', { name: 'En el lente de código' })).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Cerrar los detalles' })).toBeInTheDocument();
    expect(screen.getByText(/^Exploración: arrastra/)).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names a seam, a synthetic strategy and the other lens in Spanish', async () => {
    show('/constellation?lens=content&stage=signal-intake&node=content:seam:intake-drops');
    expect(await screen.findByText('Punto de integración declarado', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByText('punto de integración: dormant')).toBeInTheDocument();
    // The seam's note is the registry's own sentence.
    expect(screen.getAllByText('Dormant: no intake directories are materialized.').length).toBeGreaterThan(0);
    expect(screen.getByText('Ningún linaje enlaza este nodo con el lente de código.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Etapa 2 de 3: HUB AGGREGATE' }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Nodos de esta etapa' })).getByRole('button', { name: /^alert footprint/ }));
    expect(screen.getByText(es['constellation.synthetic_note'])).toBeInTheDocument();
    expect(screen.getByText('Fila sintética / de prueba')).toBeInTheDocument();
  });

  it('says the store is empty, and reports a failure with the service message as written', async () => {
    federation.constellation.get.mockResolvedValue({ ...constellationPayload, store_status: 'EMPTY' });
    const first = show();
    expect(await screen.findByText(/El almacén del Hub aún no tiene registros/)).toHaveTextContent('make ingest para cargar la muestra');
    first.unmount();
    federation.constellation.get.mockRejectedValue(new Error('store is locked'));
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent('La constelación no está disponible: store is locked');
  });

  it('stays in English without a Spanish choice', async () => {
    show('/constellation', 'en');
    expect(await screen.findByRole('heading', { level: 1, name: 'Federation Constellation' })).toBeInTheDocument();
    expect(await screen.findByRole('list', { name: 'Edge legend, code lens' })).toHaveTextContent(/CALL.*HANDOFF.*RESULT/);
    expect(screen.getByText('In this stage · 3 code nodes')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });

  it('names every kind in both languages, formats counts by language and keeps an unknown kind as written', () => {
    const t = (locale) => (key) => messages[locale][key];
    for (const kind of Object.keys(KIND_KEY)) {
      expect(kindText(t('en'), kind)).toBeTruthy();
      expect(kindText(t('es-PR'), kind)).toBeTruthy();
    }
    expect(kindText(t('es-PR'), 'hub_stream')).toBe('Flujo del Hub');
    expect(kindText(t('es-PR'), 'sensor')).toBe('sensor');
    expect(formatCount(48224, 'es-PR')).toBe('48,224');
    expect(formatCount(null, 'es-PR')).toBe('—');
    expect(legendLabel({ label: 'CALL', label_es: 'LLAMADA' }, 'es-PR')).toBe('LLAMADA');
    expect(legendLabel({ label: 'CALL', label_es: 'LLAMADA' }, 'en')).toBe('CALL');
    expect(legendLabel({ label: 'CALL' }, 'es-PR')).toBe('CALL');
  });
});
