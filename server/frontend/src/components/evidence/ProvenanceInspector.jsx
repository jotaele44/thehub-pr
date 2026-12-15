import React from 'react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n/useT';
import IdCode from '@/components/shared/IdCode';
import EvidenceStateStrip from './EvidenceStateStrip';
import { EVIDENCE_AXES, axisValue, contradictionState, edgeState } from '@/lib/evidenceState';

const chip = 'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold';

function Section({ title, children, empty }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4" aria-label={title}>
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="mt-3">{children || <p className="text-sm text-muted-foreground">{empty}</p>}</div>
    </section>
  );
}

function StateBases({ evidence }) {
  const { t } = useT();
  return (
    <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2" data-evidence-bases>
      {EVIDENCE_AXES.filter((axis) => axis.basisKey).map((axis) => (
        <div key={axis.key}>
          <dt className="text-muted-foreground">{t(axis.labelKey)}: {t(axisValue(axis, evidence[axis.key]).labelKey)}</dt>
          <dd className="mt-0.5 break-words text-foreground">{evidence[axis.basisKey] || '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function TimeAndPlace({ evidence }) {
  const { t } = useT();
  const coords = evidence.geometry?.coordinates;
  const rows = [
    [t('evidence.time.observed_at'), evidence.observed_at],
    [t('evidence.time.valid_from'), evidence.valid_from],
    [t('evidence.time.valid_to'), evidence.valid_to],
    [t('evidence.time.retrieved_at'), evidence.retrieved_at],
    [t('evidence.time.area_reference'), evidence.area_reference],
    [t('evidence.time.point'), Array.isArray(coords) ? coords.join(', ') : null],
    [t('evidence.time.confidence'), evidence.confidence],
  ];
  return (
    <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 break-words font-mono-id text-foreground">{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

function Lineage({ lineage }) {
  const { t } = useT();
  const edges = lineage?.edges || [];
  const nodes = new Map((lineage?.nodes || []).map((node) => [node.node_id, node]));
  const missing = (lineage?.nodes || []).filter((node) => node.kind === 'SOURCE_MISSING');
  return (
    <div className="space-y-3">
      {missing.length ? (
        <p className="text-sm text-status-danger-fg" data-lineage-source-missing>
          {t('evidence.lineage.missing')}
        </p>
      ) : null}
      {edges.length ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{t('evidence.lineage.caption')}</caption>
            <thead className="text-muted-foreground">
              <tr>
                <th scope="col" className="py-1 pr-3 font-medium">{t('evidence.lineage.from')}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t('evidence.lineage.relationship')}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t('evidence.lineage.to')}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t('evidence.lineage.edge_state')}</th>
                <th scope="col" className="py-1 pr-3 font-medium">{t('evidence.lineage.method')}</th>
              </tr>
            </thead>
            <tbody>
              {edges.map((edge) => {
                const state = edgeState(edge.edge_state);
                return (
                  <tr key={edge.edge_id} className="border-t border-border align-top" data-lineage-edge={edge.relationship_type}>
                    <td className="py-1.5 pr-3"><span className="text-muted-foreground">{nodes.get(edge.from)?.kind}</span><br /><IdCode>{nodes.get(edge.from)?.label || edge.from}</IdCode></td>
                    <td className="py-1.5 pr-3 font-medium">{edge.relationship_type}</td>
                    <td className="py-1.5 pr-3"><span className="text-muted-foreground">{nodes.get(edge.to)?.kind}</span><br /><IdCode>{nodes.get(edge.to)?.label || edge.to}</IdCode></td>
                    <td className="py-1.5 pr-3"><span className={cn(chip, state.tone)} data-edge-state={state.value} title={state.noteKey ? t(state.noteKey) : undefined}>{t(state.labelKey)}</span></td>
                    <td className="py-1.5 pr-3 break-words">{edge.derivation_method}<br /><span className="text-muted-foreground">{edge.basis}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('evidence.lineage.none')}</p>
      )}
    </div>
  );
}

function Contradictions({ items }) {
  const { t } = useT();
  return (
    <ul className="space-y-3">
      {items.map((item) => {
        const state = contradictionState(item.status);
        return (
          <li key={item.contradiction_id} className="rounded-lg border border-border p-3 text-sm" data-contradiction={item.contradiction_id}>
            <span className={cn(chip, state.tone)}>{t(state.labelKey)}</span>
            <dl className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">{t('evidence.claim_a', { source: item.source_a || t('evidence.no_source') })}</dt><dd>{item.claim_a}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t('evidence.claim_b', { source: item.source_b || t('evidence.no_source') })}</dt><dd>{item.claim_b}</dd></div>
            </dl>
            {item.rationale ? <p className="mt-2 text-xs text-muted-foreground">{item.rationale}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

export default function ProvenanceInspector({ evidence }) {
  const { t } = useT();
  return (
    <div className="space-y-4" data-evidence-id={evidence.id}>
      <Section title={t('evidence.state')}>
        <EvidenceStateStrip evidence={evidence} />
        <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
          {t('evidence.state.note')}
        </p>
      </Section>

      <Section title={t('evidence.section.why')}><StateBases evidence={evidence} /></Section>
      <Section title={t('evidence.section.time_place')}><TimeAndPlace evidence={evidence} /></Section>
      <Section title={t('evidence.section.lineage')}><Lineage lineage={evidence.lineage} /></Section>

      <Section title={t('evidence.section.citations')} empty={t('evidence.citations.none')}>
        {evidence.citations?.length ? (
          <ul className="space-y-2 text-sm">
            {evidence.citations.map((citation) => (
              <li key={citation.source_id}>
                <IdCode>{citation.source_id}</IdCode> — {citation.title || t('evidence.untitled_source')}{' '}
                <span className="text-xs text-muted-foreground">({citation.source_state})</span>
                {/^https?:\/\//i.test(citation.url || '') ? (
                  <div><a className="break-all text-xs text-primary underline" href={citation.url} target="_blank" rel="noopener noreferrer">{citation.url}</a></div>
                ) : citation.url ? (
                  <div className="break-all text-xs text-muted-foreground">{t('evidence.locator', { url: citation.url })}</div>
                ) : null}
                {citation.citation_text ? (
                  <div className="text-xs text-muted-foreground">{t('evidence.citation_text', { text: citation.citation_text })}</div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section title={t('evidence.section.contradictions')} empty={t('evidence.contradictions.none')}>
        {evidence.contradictions?.length ? <Contradictions items={evidence.contradictions} /> : null}
      </Section>

      <Section title={t('evidence.section.computations')} empty={t('evidence.computations.none')}>
        {evidence.computations?.length || evidence.interpretations?.length ? (
          <ul className="space-y-1 text-sm">
            {(evidence.computations || []).map((c, i) => (
              <li key={`c${i}`}>{c.algorithm ? t('evidence.computation_algorithm', { method: c.method, producer: c.producer, algorithm: c.algorithm }) : t('evidence.computation', { method: c.method, producer: c.producer })}</li>
            ))}
            {(evidence.interpretations || []).map((item, i) => (
              <li key={`i${i}`}>{t('evidence.interpretation', { basis: item.basis })}</li>
            ))}
          </ul>
        ) : null}
      </Section>

      {evidence.declaration_errors?.length ? (
        <Section title={t('evidence.section.rejected')}>
          <ul className="list-disc space-y-1 pl-5 text-sm text-status-danger-fg">
            {evidence.declaration_errors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        </Section>
      ) : null}

      <Section title={t('evidence.section.audit')}>
        <dl className="grid grid-cols-1 gap-3 text-xs md:grid-cols-2">
          <div><dt className="text-muted-foreground">{t('evidence.audit.producer_record')}</dt><dd><IdCode>{evidence.producer_record_id}</IdCode> ({evidence.producer_repo})</dd></div>
          <div><dt className="text-muted-foreground">{t('evidence.audit.row_sha')}</dt><dd><IdCode className="break-all">{evidence.audit_metadata?.row_sha256}</IdCode></dd></div>
          <div><dt className="text-muted-foreground">{t('evidence.audit.contract_status')}</dt><dd>{evidence.audit_metadata?.contract_status}</dd></div>
          <div><dt className="text-muted-foreground">{t('evidence.audit.projected_at')}</dt><dd><IdCode>{evidence.audit_metadata?.projected_at}</IdCode></dd></div>
        </dl>
      </Section>
    </div>
  );
}
