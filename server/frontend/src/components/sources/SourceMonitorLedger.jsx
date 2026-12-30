import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import SourceListState from "./SourceListState";
import EntityLedger from "@/components/shared/EntityLedger";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { useEntityData } from "@/hooks/useEntityData";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";
import { FRESHNESS, MONITOR_STATUS, TIER } from "@/lib/chips";
import {
  FRESHNESS_STATES, MONITOR_CADENCES, MONITOR_COLLECTION, MONITOR_LIST_LIMIT, MONITOR_PRODUCERS,
  MONITOR_STATUSES, MONITOR_SUMMARY_COLLECTION, MONITOR_SUMMARY_ID, MONITOR_TIERS, SUCCESS_BASES,
  familyOptions, formatLabel, monitorPath, withFreshness,
} from "@/lib/sourceMonitor";

// The list loads at most MONITOR_LIST_LIMIT rows across every producer, so one
// producer's tab can be cut short while the federation total is over the limit.
// Says so when the summary holds more of this producer's sources than loaded.
// `ready` is false until the first rows arrive: before then every producer would
// look cut short. The summary is still requested, alongside the rows.
function ProducerLimitNotice({ producer, loaded, ready }) {
  const { t } = useT();
  const { rows: summaries } = useEntityData(MONITOR_SUMMARY_COLLECTION);
  const summary = summaries.find((s) => s.id === MONITOR_SUMMARY_ID);
  const total = Number(summary?.total ?? 0);
  const held = Number(summary?.producers?.[producer]?.count ?? 0);
  if (!ready || !(total > MONITOR_LIST_LIMIT) || !(held > loaded)) return null;
  return (
    <div role="alert" className="mb-4 rounded-lg border border-status-warning/30 bg-status-warning/15 px-4 py-2.5 text-xs text-status-warning-fg">
      {t("sources.monitor.limit", { held, producer, loaded, limit: MONITOR_LIST_LIMIT, total })}
    </div>
  );
}

// One read-only template for monitored sources (ADR 0013). Without `producer` it is
// the federation-wide operator table; with it, a producer page's Monitor tab.
// Rows come from each producer's source_monitors stream; `hub ingest` replaces them
// on every run, so there is nothing to edit here.
export default function SourceMonitorLedger({ producer, now }) {
  const navigate = useNavigate();
  const { t } = useT();
  // The same call EntityLedger makes for this collection, so both read one
  // react-query entry (["entity", MONITOR_COLLECTION, "-created_date"]) and one request.
  const { rows, isFetching } = useEntityData(MONITOR_COLLECTION);
  const nowMs = useMemo(() => now ?? Date.now(), [now]);
  const rowMap = useMemo(() => withFreshness(nowMs), [nowMs]);
  const rowFilter = useMemo(() => (producer ? (r) => r.producer === producer : undefined), [producer]);
  const scoped = useMemo(() => (rowFilter ? rows.filter(rowFilter) : rows), [rows, rowFilter]);
  const families = useMemo(() => familyOptions(scoped), [scoped]);

  const columns = useMemo(() => [
    ...(producer ? [] : [{
      key: "producer", label: t("sources.monitor.producer"),
      render: (r) => <span className="text-muted-foreground whitespace-nowrap">{r.producer}</span>,
    }]),
    { key: "source_id", label: t("field.id"), render: (r) => <IdCode>{r.source_id}</IdCode> },
    { key: "name", label: t("field.name"), render: (r) => <span className="font-medium">{r.name || r.source_id}</span> },
    {
      key: "producer_family", label: t("sources.monitor.family"),
      render: (r) => <span className="text-muted-foreground">{r.producer_family || "—"}</span>,
    },
    { key: "evidence_tier", label: t("field.tier"), render: (r) => <StatusChip map={TIER} value={r.evidence_tier} /> },
    { key: "cadence", label: t("sources.monitor.cadence"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, formatLabel(r.cadence))}</span> },
    {
      key: "status", label: t("sources.monitor.declared_status"),
      render: (r) => <StatusChip map={MONITOR_STATUS} value={formatLabel(r.status)} />,
    },
    {
      key: "freshness_rank", label: t("sources.monitor.freshness"),
      render: (r) => (
        <span className="inline-flex flex-col gap-0.5 whitespace-nowrap">
          <span className="inline-flex items-center gap-2">
            <StatusChip map={FRESHNESS} value={r.freshness} />
            <span className="text-xs text-muted-foreground">
              {r.age_days === null || r.age_days === undefined ? t("sources.monitor.no_time") : t("sources.monitor.days_ago", { n: r.age_days })}
            </span>
          </span>
          <span className="text-[11px] text-muted-foreground" data-freshness-kind={r.freshness_kind}>
            {r.freshness_kind === "last_success"
              ? t("sources.monitor.last_success", { basis: enumLabel(t, r.success_basis).toLowerCase() })
              : t("sources.monitor.producer_export")}
          </span>
        </span>
      ),
    },
  ], [producer, t]);

  const filterDefs = useMemo(() => [
    ...(producer ? [] : [{ key: "producer", label: t("sources.monitor.producer"), options: MONITOR_PRODUCERS }]),
    // Present from the first render, before any row loads: useTableFilter sets each
    // filter's "all" state once, so a filter added later would start undefined and
    // hide every row. Only its options follow the rows.
    { key: "producer_family", label: t("sources.monitor.family"), options: families },
    { key: "freshness", label: t("sources.monitor.freshness"), options: FRESHNESS_STATES },
    { key: "success_basis", label: t("sources.monitor.basis"), options: SUCCESS_BASES },
    { key: "status", label: t("field.status"), options: MONITOR_STATUSES },
    { key: "evidence_tier", label: t("field.tier"), options: MONITOR_TIERS },
    { key: "cadence", label: t("sources.monitor.cadence"), options: MONITOR_CADENCES },
  ], [producer, families, t]);

  return (
    <div>
      <p className="mb-3 text-xs text-muted-foreground">
        {producer ? t("sources.monitor.intro_producer") : t("sources.monitor.intro_all")}
      </p>
      {producer ? (
        <ProducerLimitNotice producer={producer} loaded={scoped.length} ready={!(isFetching && rows.length === 0)} />
      ) : null}
      <EntityLedger
        entityName={MONITOR_COLLECTION}
        ListState={SourceListState}
        columns={columns}
        readOnly
        rowMap={rowMap}
        rowFilter={rowFilter}
        onRowClick={(r) => navigate(
          monitorPath(r.monitor_id || r.id),
          // The detail page's back link returns to this producer's Monitor tab.
          producer ? { state: { fromProducer: producer } } : undefined,
        )}
        initialSort={{ key: "freshness_rank", dir: "asc" }}
        searchKeys={["name", "source_id", "producer_family", "producer"]}
        filterDefs={filterDefs}
        filterSessionKey={producer ? `thehub:source-monitor:${producer}:filters:v1` : "thehub:source-monitor:filters:v1"}
        emptyTitle={t("sources.monitor.empty")}
        emptyDescription={
          producer
            ? t("sources.monitor.empty_producer", { producer })
            : t("sources.monitor.empty_all")
        }
        searchPlaceholder={t("sources.monitor.search")}
      />
    </div>
  );
}
