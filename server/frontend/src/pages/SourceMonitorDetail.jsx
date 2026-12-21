import React from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Gauge, ExternalLink } from "lucide-react";
import { federation } from "@/api/federationClient";
import PageHeader from "@/components/shared/PageHeader";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import EmptyState from "@/components/shared/EmptyState";
import { FRESHNESS, MONITOR_STATUS, TIER } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";
import { formatDateTime } from "@/lib/format";
import {
  MONITOR_COLLECTION, PRODUCER_NAMES, ageDays, formatLabel, freshnessReference, freshnessState, producerMonitorPath,
  successBasisLabel,
} from "@/lib/sourceMonitor";

function Field({ label, children }) {
  return (
    <div className="py-2 sm:grid sm:grid-cols-3 sm:gap-4">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm sm:col-span-2 sm:mt-0 break-words">{children ?? <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

// One monitored source, read-only (ADR 0013). Shows the fields the producer reports
// in its source_monitors stream and where the row came from.
const isStream = (row) => row.origin === "stream";
export default function SourceMonitorDetail() {
  const { t, locale } = useT();
  const { monitorId } = useParams();
  // A producer Monitor tab passes itself in the navigation state, so the way back
  // leads there; any other arrival (a link, a reload) leads to the federation view.
  const fromProducer = useLocation().state?.fromProducer;
  const producerTab = producerMonitorPath(fromProducer);
  const backName = producerTab
    ? t('sources.monitor.detail.producer_monitor', { producer: PRODUCER_NAMES[fromProducer] })
    : t('sources.monitor.title');
  const { data: row, isLoading, error } = useQuery({
    queryKey: ["entity", MONITOR_COLLECTION, "get", monitorId],
    queryFn: () => federation.entities[MONITOR_COLLECTION].get(monitorId),
    retry: false,
  });

  const back = (
    <Link to={producerTab || "/source-monitor"}
      aria-label={producerTab
        ? t('sources.monitor.detail.back_tab', { name: backName })
        : t('sources.monitor.detail.back', { name: backName })}
      className="mb-4 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> {backName}
    </Link>
  );

  if (isLoading) {
    return <div>{back}<p role="status" className="text-sm text-muted-foreground">{t('sources.monitor.detail.loading')}</p></div>;
  }
  if (error || !row) {
    return (
      <div>
        {back}
        <div className="rounded-xl border border-border bg-card">
          <EmptyState title={t('sources.monitor.detail.not_found')}
            description={t('sources.monitor.detail.not_found_note', { collection: MONITOR_COLLECTION, id: monitorId })} />
        </div>
      </div>
    );
  }

  const freshness = freshnessState(row);
  const age = ageDays(row);
  const reference = freshnessReference(row);
  const when = (value) => formatDateTime(value, locale) || null;
  const producerMonitor = producerMonitorPath(row.producer);

  return (
    <div>
      {back}
      <PageHeader icon={Gauge} title={row.name || row.source_id} badge={row.producer}
        description={isStream(row)
          ? t('sources.monitor.detail.intro_stream')
          : t('sources.monitor.detail.intro_legacy')} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section aria-labelledby="monitor-normalized" className="min-w-0 rounded-xl border border-border bg-card p-4">
          <h2 id="monitor-normalized" className="mb-2 text-sm font-semibold">{t('sources.monitor.detail.monitoring')}</h2>
          <dl className="divide-y divide-border">
            <Field label={t('field.source_id')}><IdCode>{row.source_id}</IdCode></Field>
            <Field label={t('sources.monitor.producer')}>
              {producerMonitor ? <Link to={producerMonitor} className="hover:underline">{row.producer}</Link> : row.producer}
            </Field>
            <Field label={t('sources.monitor.family')}>{row.producer_family}</Field>
            <Field label={t('sources.monitor.detail.evidence_tier')}>{row.evidence_tier ? <StatusChip map={TIER} value={row.evidence_tier} /> : null}</Field>
            <Field label={t('sources.monitor.cadence')}>
              {enumLabel(t, formatLabel(row.cadence))}
            </Field>
            <Field label={t('sources.monitor.declared_status')}>
              <StatusChip map={MONITOR_STATUS} value={formatLabel(row.status)} />
            </Field>
            <Field label={t('sources.monitor.freshness')}>
              <StatusChip map={FRESHNESS} value={freshness} />
              <span className="ml-2 text-muted-foreground">
                {age === null
                  ? t('sources.monitor.detail.no_time')
                  : reference.kind === "last_success"
                    ? t('sources.monitor.detail.age_success', { n: age })
                    : t('sources.monitor.detail.age_export', { n: age })}
              </span>
            </Field>
            <Field label={t('sources.monitor.detail.last_success')}>
              {when(row.last_success_at)}
              <span className={row.last_success_at ? "ml-2 text-muted-foreground" : "text-muted-foreground"}>
                {row.last_success_at ? `(${enumLabel(t, successBasisLabel(row)).toLowerCase()})` : enumLabel(t, successBasisLabel(row))}
              </span>
            </Field>
            {row.last_attempt_at ? (
              <Field label={t('sources.monitor.detail.last_attempt')}>
                {when(row.last_attempt_at)}
                {row.last_attempt_status ? <span className="ml-2 text-muted-foreground">({row.last_attempt_status})</span> : null}
              </Field>
            ) : null}
            <Field label={t('sources.monitor.detail.producer_export')}>{when(row.producer_last_package_at) || <span className="text-muted-foreground">{t('sources.monitor.detail.no_export')}</span>}</Field>
            <Field label={t('sources.monitor.col.origin')}>{isStream(row) ? t('sources.monitor.origin.stream') : t('sources.monitor.origin.legacy_retired')}</Field>
            <Field label={t('sources.monitor.detail.link')}>
              {row.url ? (
                <a href={row.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-status-info-fg break-all">
                  {row.url} <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              ) : null}
            </Field>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            {t('sources.monitor.detail.freshness_note')}
          </p>
        </section>

        <section aria-labelledby="monitor-lineage" className="min-w-0 rounded-xl border border-border bg-card p-4">
          <h2 id="monitor-lineage" className="mb-2 text-sm font-semibold">{t('sources.monitor.detail.lineage')}</h2>
          <dl className="divide-y divide-border">
            <Field label={t('sources.monitor.detail.registry_file')}><code>{row.lineage?.registry_path}</code></Field>
            <Field label={t('sources.monitor.detail.adapter')}>{row.lineage?.adapter}</Field>
            <Field label={t('sources.monitor.detail.observed')}>{when(row.observed_at)}</Field>
          </dl>
        </section>
      </div>
    </div>
  );
}
