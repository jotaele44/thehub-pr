import React from "react";
import { cn } from "@/lib/utils";
import { domainAccent } from "@/lib/federation";
import { useT } from "@/i18n/useT";

function Metric({ label, value, alert }) {
  if (!value) return <span className="text-[11px] text-muted-foreground/60">{label} 0</span>;
  return (
    <span className={cn("text-[11px]", alert ? "text-status-danger-fg font-medium" : "text-muted-foreground")}>
      {label} <span className="font-mono-id">{value}</span>
    </span>
  );
}

export default function GroupHeaderMetrics({ label, domain, metrics }) {
  const { t } = useT();
  const accent = domainAccent(domain);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 w-full">
      <span className={cn("h-2.5 w-2.5 rounded-full shrink-0", accent.dot)} />
      <span className="text-sm font-semibold text-foreground">{label}</span>
      <span className="text-[11px] text-muted-foreground">· {t(metrics.total === 1 ? "tasks.count.one" : "tasks.count.other", { count: metrics.total })}</span>
      <span className="hidden sm:inline text-muted-foreground/30">|</span>
      <Metric label={t("tasks.metric.open")} value={metrics.open} />
      <Metric label={t("tasks.metric.overdue")} value={metrics.overdue} alert />
      <Metric label={t("tasks.metric.blocked")} value={metrics.blocked} alert={metrics.blocked > 0} />
      <Metric label={t("tasks.metric.high")} value={metrics.high} />
      <Metric label={t("tasks.metric.due_week")} value={metrics.dueThisWeek} />
      <Metric label={t("tasks.metric.gaps")} value={metrics.gaps} alert={metrics.gaps > 0} />
    </div>
  );
}