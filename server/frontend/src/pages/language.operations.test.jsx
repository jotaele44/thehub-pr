import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { axe } from 'vitest-axe';
import { HubLocale } from '@/test/HubLocale';
import Operations from './Operations';
import GateStatusPanel from '@/components/manager/GateStatusPanel';
import PrerequisitePanel from '@/components/manager/PrerequisitePanel';
import RepositoryDataHealthPanel from '@/components/manager/RepositoryDataHealthPanel';
import RunConsole from '@/components/manager/RunConsole';
import SecretPresencePanel from '@/components/manager/SecretPresencePanel';
import { ManagerUnavailableError } from '@/components/manager/managerClient';

// The operations plane in both languages. The words the page owns follow the
// language; what the manager reports (operation ids, a reason, a requirement,
// log lines, credential names) is shown as recorded.

const OPERATIONS = [
  {
    operationId: 'hub.list', appId: 'thehub', repo: 'thehub-pr', category: 'inspect', enabled: true,
    enablementReason: '', riskClass: 'R0_READ_ONLY', writeScope: 'none',
    parameters: { registry: { type: 'fixed', value: 'registry/producers.yaml' } }, secretRefs: [],
  },
  {
    operationId: 'hub.validate_manifest', appId: 'thehub', repo: 'thehub-pr', category: 'validate', enabled: true,
    enablementReason: '', riskClass: 'R0_READ_ONLY', writeScope: 'none',
    parameters: { path: { type: 'file_token', required: true, extensions: ['.json'] } }, secretRefs: [],
  },
  {
    operationId: 'centinelas.classify', appId: 'centinelas', repo: 'centinelas-pr', category: 'classify', enabled: false,
    enablementReason: 'Producer operation. Declared and classified for accounting, but not enabled.',
    riskClass: 'R2_NETWORK_INGEST', writeScope: '.centinelas classified', parameters: {}, secretRefs: ['ANTHROPIC_API_KEY'],
  },
];

const GATES = {
  profile_id: 'hub_slice',
  profile_scope: "TheHub's 13 declared operations.",
  additional_profiles: { federation_vector: { summary: { passed: 11, blocked_not_certified: 4 } } },
  gates: [
    {
      gate_id: 'G04_OPERATION_ACCOUNTING', requirement: 'All 68 accounted', status: 'passed',
      derived_from: [{ run_id: 'a'.repeat(32), receipt_sha256: 'b'.repeat(64) }],
      attested_by: [
        { attestation_id: 'static.one', result: 'satisfied' },
        { attestation_id: 'static.two', result: 'satisfied' },
      ],
    },
    {
      gate_id: 'G07_NATIVE_SECRETS', requirement: 'macOS Keychain certified', status: 'blocked_not_certified',
      status_reason: 'No macOS host is available in this environment.', derived_from: [],
      annotations: [{ author: 'operator', note: 'I checked this by hand', recorded_at: '2026-07-27T00:00:00Z' }],
    },
  ],
};

const RECEIPT = {
  receipt: {
    run_id: 'c'.repeat(32), status: 'succeeded', exit_code: 0,
    log: { sha256: 'd'.repeat(64) },
    transaction: { phase_reached: 'RECEIPT', rollback_state: 'failed', rollback_detail: 'staging left behind', unexpected_writes: ['tmp/x'] },
    validators: [{ name: 'exit_code', status: 'passed', detail: 'exit 0' }, { name: 'schema', status: 'failed' }],
  },
  signature: { algorithm: 'Ed25519', payload_sha256: 'e'.repeat(64) },
};

const PLAN = {
  argvPreview: ['hub', 'list'], writeScope: 'none', networkPolicy: 'none', rollbackStrategy: 'none',
  expectedOutputs: ['out.jsonl'], missingSecrets: ['ANTHROPIC_API_KEY'], warnings: [],
};

const REPOSITORIES = [
  {
    repo: 'thehub-pr', repositoryFullName: 'example/thehub-pr', state: 'CONNECTED_NO_ACTIVE_ARTIFACT',
    enabledOperations: 2, declaredOperations: 13, lastReceipt: { operationId: 'hub.list', status: 'succeeded' },
    quickActions: { fetch: 'hub.list' },
  },
];

function makeApi(overrides = {}) {
  return {
    listOperations: vi.fn().mockResolvedValue(OPERATIONS),
    repositories: vi.fn().mockResolvedValue(REPOSITORIES),
    accounting: vi.fn().mockResolvedValue({ total: 68, enabled: 12, sequence: 1 }),
    gates: vi.fn().mockResolvedValue(GATES),
    plan: vi.fn().mockResolvedValue(PLAN),
    run: vi.fn().mockResolvedValue(RECEIPT),
    cancel: vi.fn().mockResolvedValue({}),
    logSnapshot: vi.fn().mockResolvedValue({ lines: ['# thehub-pr\n'], done: true }),
    secretPresence: vi.fn().mockResolvedValue([]),
    prerequisites: vi.fn().mockResolvedValue([
      { name: 'Signed operations policy', status: 'met', detail: 'sequence 1' },
      { name: 'Console script: hub', status: 'unmet', detail: 'not found on PATH', remediation: 'Install the environment.' },
    ]),
    ...overrides,
  };
}

const noSubscribe = () => () => {};
const page = (locale, api = makeApi()) =>
  render(<HubLocale locale={locale}><Operations api={api} subscribe={noSubscribe} /></HubLocale>);

describe('Operations in Spanish', () => {
  it('translates the page and leaves what the manager reports as recorded', async () => {
    const { container } = page('es-PR');
    expect(await screen.findByRole('heading', { name: 'Operaciones' })).toBeInTheDocument();
    expect(screen.getByText('12 de 68 operaciones declaradas están habilitadas. Secuencia de política 1.')).toBeInTheDocument();
    expect(screen.getByText('Estado de los datos por repositorio')).toBeInTheDocument();
    expect(screen.getByText('Operaciones declaradas')).toBeInTheDocument();
    expect(screen.getByText('Selecciona una operación')).toBeInTheDocument();
    expect(screen.getByText('Compuertas de preparación')).toBeInTheDocument();
    // Recorded values stay as they are.
    expect(screen.getAllByText('hub.list').length).toBeGreaterThan(0);
    expect(screen.getByText(/Declared and classified for accounting/)).toBeInTheDocument();
    expect(screen.getByText(/inspect · escribe en none/)).toBeInTheDocument();
    expect(screen.getAllByText('R0_READ_ONLY').length).toBeGreaterThan(0);
    // Repository card.
    expect(screen.getByText('CONECTADO · SIN ARTEFACTO ACTIVO')).toBeInTheDocument();
    expect(screen.getByText('Operaciones: 2/13 habilitadas')).toBeInTheDocument();
    expect(screen.getByText('Última ejecución: hub.list · completada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Exportar' })).toHaveAttribute(
      'title', 'Este repositorio no declara una operación para exportar.',
    );
    // Gates.
    const gates = screen.getByTestId('gate-panel');
    expect(within(gates).getByText(/Alcance:/)).toBeInTheDocument();
    expect(within(gates).getByText(/También evaluado:/)).toHaveTextContent('11 aprobada, 4 bloqueada, sin certificar');
    expect(within(gates).getByText('aprobada')).toBeInTheDocument();
    expect(within(gates).getByText(/1 recibo verificado:/)).toBeInTheDocument();
    expect(within(gates).getByText(/2 atestaciones verificadas:/)).toBeInTheDocument();
    expect(within(gates).getByText(/\(nota, no evidencia\):/)).toBeInTheDocument();
    expect(within(gates).getByText('No macOS host is available in this environment.')).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);
  });

  it('walks a dry run and a run in Spanish', async () => {
    const { container } = page('es-PR');
    fireEvent.click((await screen.findAllByText('hub.list'))[0].closest('button'));
    expect(await screen.findByText('Requisitos previos')).toBeInTheDocument();
    expect(screen.getByText('1 sin cumplir')).toBeInTheDocument();
    expect(screen.getByText(/^1 requisito previo sin cumplir\./)).toBeInTheDocument();
    expect(screen.getByText('Esta operación no recibe parámetros del operador.')).toBeInTheDocument();
    expect(screen.getByText(/Revisa primero la simulación/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ejecutar' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Simulación' }));
    expect(await screen.findByText('Simulación: no se ha ejecutado nada')).toBeInTheDocument();
    expect(screen.getByText('Alcance de escritura')).toBeInTheDocument();
    expect(screen.getByText('Salidas esperadas')).toBeInTheDocument();
    expect(screen.getByText('Argumentos, en orden:')).toBeInTheDocument();
    expect(screen.getByText('Faltan credenciales: ANTHROPIC_API_KEY')).toBeInTheDocument();
    expect((await axe(container)).violations).toEqual([]);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Ejecutar' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Ejecutar' }));
    expect(await screen.findByText('Recibo firmado')).toBeInTheDocument();
    expect(screen.getByRole('log', { name: 'Salida de la operación' })).toHaveTextContent('# thehub-pr');
    expect(screen.getByText('Código de salida')).toBeInTheDocument();
    expect(screen.getByText(/RECEIPT · reversión failed/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'aprobó' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'falló' })).toBeInTheDocument();
    expect(screen.getByText('En cuarentena: escribió fuera de su alcance declarado: tmp/x')).toBeInTheDocument();
    expect(screen.getByText(/La reversión falló: staging left behind\./)).toBeInTheDocument();
    expect(screen.getAllByText('completada').length).toBeGreaterThan(0);
  });

  it('explains the native file picker in Spanish', async () => {
    page('es-PR');
    fireEvent.click((await screen.findByText('hub.validate_manifest')).closest('button'));
    expect(screen.getByText('Ningún archivo seleccionado')).toBeInTheDocument();
    expect(screen.getByText(/La página nunca recibe la ruta del archivo\. Acepta \.json\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Elegir archivo…/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Para seleccionar un archivo para «path» hace falta el selector nativo');
  });

  it('says in Spanish that the native session is required, and falls back when no reason is given', async () => {
    const unavailable = page('es-PR', makeApi({ listOperations: vi.fn().mockRejectedValue(new ManagerUnavailableError('x')) }));
    expect(await screen.findByText('El plano de operaciones no está disponible')).toBeInTheDocument();
    expect(screen.getByText(/Abre TheHub desde la aplicación de escritorio/)).toBeInTheDocument();
    unavailable.unmount();
    page('es-PR', makeApi({ listOperations: vi.fn().mockRejectedValue({}) }));
    expect(await screen.findByText('No se pudo conectar con el plano de operaciones.')).toBeInTheDocument();
  });
});

describe('Operations in English', () => {
  it('keeps the English page', async () => {
    page('en');
    expect(await screen.findByRole('heading', { name: 'Operations' })).toBeInTheDocument();
    expect(screen.getByText('12 of 68 declared operations are enabled. Policy sequence 1.')).toBeInTheDocument();
    expect(screen.getByText('CONNECTED · NO ACTIVE ARTIFACT')).toBeInTheDocument();
    expect(screen.getByText('Last run: hub.list · succeeded')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export' })).toHaveAttribute(
      'title', 'No export operation is declared for this repository.',
    );
    expect(screen.getByText(/Also evaluated —/)).toHaveTextContent('11 passed, 4 blocked not certified');
  });
});

describe('manager panels', () => {
  it('shows their empty states in Spanish', () => {
    render(
      <HubLocale locale="es-PR">
        <GateStatusPanel evidence={null} />
        <PrerequisitePanel prerequisites={[]} />
        <RepositoryDataHealthPanel repositories={[]} />
        <SecretPresencePanel presence={[]} />
      </HubLocale>,
    );
    expect(screen.getByText(/Todavía no hay evidencia de compuertas/)).toBeInTheDocument();
    expect(screen.getByText('Todavía no se han evaluado requisitos previos para esta aplicación.')).toBeInTheDocument();
    expect(screen.getByText(/no tiene registros verificados/)).toBeInTheDocument();
    expect(screen.getByText('Esta aplicación no declara credenciales para las operaciones en alcance.')).toBeInTheDocument();
  });

  it('counts several unmet prerequisites in Spanish', () => {
    render(
      <HubLocale locale="es-PR">
        <PrerequisitePanel prerequisites={[{ name: 'a', status: 'unmet' }, { name: 'b', status: 'unmet' }]} />
      </HubLocale>,
    );
    expect(screen.getByText(/^2 requisitos previos sin cumplir\./)).toBeInTheDocument();
  });

  it('names the credential controls in Spanish without showing a value', async () => {
    const onSet = vi.fn();
    const { container } = render(
      <HubLocale locale="es-PR">
        <SecretPresencePanel
          presence={[
            { secret_id: 'ANTHROPIC_API_KEY', status: 'present', detail: 'set' },
            { secret_id: 'OTHER_KEY', status: 'absent' },
          ]}
          onSet={onSet}
        />
      </HubLocale>,
    );
    expect(screen.getByLabelText('Valor nuevo para ANTHROPIC_API_KEY')).toHaveAttribute('placeholder', 'Reemplazar el valor guardado…');
    expect(screen.getByLabelText('Valor nuevo para OTHER_KEY')).toHaveAttribute('placeholder', 'Escribe el valor…');
    expect(screen.getByRole('button', { name: 'Eliminar ANTHROPIC_API_KEY' })).toBeInTheDocument();
    expect(screen.getByText('guardada')).toBeInTheDocument();
    expect(screen.getByText('ausente')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Guardar' })).toHaveLength(2);
    expect(screen.getAllByText(/almacén de credenciales del sistema operativo/)).toHaveLength(2);
    expect((await axe(container)).violations).toEqual([]);
  });

  it('labels a running console in Spanish', () => {
    render(
      <HubLocale locale="es-PR">
        <RunConsole run={{ status: 'running' }} lines={[]} onCancel={() => {}} receipt={RECEIPT} onClose={() => {}} />
      </HubLocale>,
    );
    expect(screen.getByText('Salida')).toBeInTheDocument();
    expect(screen.getByText('en curso')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(screen.getByText('Esperando la salida…')).toBeInTheDocument();
    expect(screen.getByText(/Los valores de las credenciales se eliminan/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
  });
});
