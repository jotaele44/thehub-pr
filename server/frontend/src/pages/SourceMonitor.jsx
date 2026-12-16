import React from "react";
import { Link } from "react-router-dom";
import { Gauge, AlertTriangle, Clock, Layers } from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import StatCard from "@/components/shared/StatCard";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useEntityData } from "@/hooks/useEntityData";
import { useT } from "@/i18n/useT";
import { formatDateTime } from "@/lib/format";
import {
  MONITOR_LIST_LIMIT, MONITOR_SUMMARY_COLLECTION, MONITOR_SUMMARY_ID, producerMonitorPath,
} from "@/lib/sourceMonitor";

// Command and stream names inside a translated sentence keep their code styling.
const CODE_NAMES = /(hub ingest|source_monitors)/;
const withCode = (text) => text.split(CODE_NAMES).map((part, index) => (
  // eslint-disable-next-line react/no-array-index-key -- a fixed sentence, split in place
  index % 2 ? <code key={index}>{part}</code> : part
));

// Federation-wide, read-only Source Monitor (ADR 0013): the operator view. Each
// producer page carries the same table scoped to that producer as a Monitor tab.
export default function SourceMonitor() {
  const { t, locale } = useT();
  const { rows: summaries } = useEntityData(MONITOR_SUMMARY_COLLECTION);
  const summary = summaries.find((s) => s.id === MONITOR_SUMMARY_ID) || summaries[0] || null;
  const producers = Object.entries(summary?.producers || {}).sort(([a], [b]) => a.localeCompare(b));
  const withErrors = producers.filter(([, p]) => (p.errors || []).length).length;
  const withoutExport = producers.filter(([, p]) => !p.package_created_at).length;

  return (
    <div>
      <PageHeader
        icon={Gauge}
        title={t('sources.monitor.title')}
        description={t('sources.monitor.description')}
      />

      {summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <StatCard label={t('sources.monitor.stat.sources')} value={summary.total ?? 0} icon={Layers} />
            <StatCard label={t('sources.monitor.stat.producers')} value={producers.length} icon={Gauge} />
            <StatCard label={t('sources.monitor.stat.errors')} value={summary.error_count ?? 0} icon={AlertTriangle}
              alert={(summary.error_count ?? 0) > 0} sub={t('sources.monitor.stat.errors_sub', { n: withErrors })} />
            <StatCard label={t('sources.monitor.stat.no_export')} value={withoutExport} icon={Clock}
              sub={t('sources.monitor.stat.no_export_sub')} />
          </div>

          {(summary.total ?? 0) > MONITOR_LIST_LIMIT && (
            <div role="alert" className="mb-4 rounded-lg border border-status-warning/30 bg-status-warning/15 px-4 py-2.5 text-xs text-status-warning-fg">
              {t('sources.monitor.limit_all', { total: summary.total, limit: MONITOR_LIST_LIMIT })}
            </div>
          )}

          <div className="mb-6 rounded-xl border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-border hover:bg-transparent">
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.producer')}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.col.origin')}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.col.sources')}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.col.last_package')}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.col.registries')}</TableHead>
                    <TableHead className="text-xs uppercase tracking-wide text-muted-foreground">{t('sources.monitor.col.notes')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {producers.map(([pid, p]) => {
                    const monitorTab = producerMonitorPath(pid);
                    return (
                      <TableRow key={pid} className="border-border">
                        <TableCell className="text-sm font-medium">
                          {monitorTab ? <Link to={monitorTab} className="hover:underline">{pid}</Link> : pid}
                        </TableCell>
                        {/* A summary from before ADR 0013 completed may carry hub_adapter (or no origin). */}
                        <TableCell className="text-xs text-muted-foreground" data-origin={p.origin || "hub_adapter"}>
                          {p.origin === "stream" ? t('sources.monitor.origin.stream') : t('sources.monitor.origin.legacy')}
                        </TableCell>
                        <TableCell className="text-sm font-mono-id">{p.count ?? 0}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDateTime(p.package_created_at, locale) || t('sources.monitor.none_found')}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {(p.registries || []).map((r) => <div key={r}><code>{r}</code></div>)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {(p.errors || []).map((e) => <div key={e} className="text-status-danger-fg">{e}</div>)}
                          {!(p.errors || []).length && <span className="text-muted-foreground">—</span>}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
              {withCode(t('sources.monitor.built', { when: formatDateTime(summary.generated_at, locale) || "—" }))}
            </p>
          </div>
        </>
      )}

      <SourceMonitorLedger />
    </div>
  );
}
