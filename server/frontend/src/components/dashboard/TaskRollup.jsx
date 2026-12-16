import React from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useTaskControlPlane } from "@/hooks/useTaskControlPlane";
import { TASK_LINKAGE_KEY, taskText, taskProgramText } from "@/lib/task-utils";
import { domainAccent } from "@/lib/federation";
import StatCard from "@/components/shared/StatCard";
import { ListChecks, AlertOctagon, Ban, Flame, CalendarDays, MapPinOff, ArrowRight } from "lucide-react";
import { useT } from "@/i18n/useT";
import { formatDate } from "@/lib/format";

const DAY = { month: "short", day: "numeric" };

// scope: undefined => federation-wide; otherwise a program key for module-scoped rollups.
export default function TaskRollup({ scope }) {
  const { t, locale } = useT();
  const { grouped, rollups } = useTaskControlPlane();

  if (scope) {
    const group = grouped.find((g) => g.key === scope);
    if (!group) return null;
    const m = group.metrics;
    return (
      <div className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold flex items-center gap-2"><ListChecks className="h-4 w-4" /> {t("dashboard.rollup.module_tasks")}</h3>
          <Link to={`/tasks?program=${scope}`} className="text-xs text-status-info-fg hover:underline flex items-center gap-1">
            {t("dashboard.rollup.open_link")} <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <MiniStat label={t("dashboard.rollup.open")} value={m.open} />
          <MiniStat label={t("dashboard.rollup.overdue")} value={m.overdue} alert />
          <MiniStat label={t("dashboard.rollup.blocked")} value={m.blocked} alert={m.blocked > 0} />
          <MiniStat label={t("dashboard.rollup.high")} value={m.high} />
          <MiniStat label={t("dashboard.rollup.due_week")} value={m.dueThisWeek} />
          <MiniStat label={t("dashboard.rollup.gaps")} value={m.gaps} alert={m.gaps > 0} />
        </div>
        {group.metrics.total > 0 && (
          <div className="mt-3 pt-3 border-t border-border space-y-1.5">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("dashboard.rollup.recently_updated")}</p>
            {[...group.tasks]
              .sort((a, b) => new Date(b.updated_date || 0) - new Date(a.updated_date || 0))
              .slice(0, 4)
              .map((task) => (
                <div key={task.id} className="flex items-center justify-between text-xs">
                  <span className="truncate text-muted-foreground mr-2">{task.title}</span>
                  <span className="text-[10px] text-muted-foreground/70 shrink-0">{formatDate(task.updated_date, locale, DAY)}</span>
                </div>
              ))}
          </div>
        )}
      </div>
    );
  }

  // Federation-wide rollups
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard label={t("dashboard.stat.open_tasks")} value={rollups.open} icon={ListChecks} />
        <StatCard label={t("dashboard.rollup.overdue")} value={rollups.overdue} icon={AlertOctagon} accent="text-status-danger-fg" alert={rollups.overdue > 0} />
        <StatCard label={t("dashboard.rollup.blocked")} value={rollups.blocked} icon={Ban} accent="text-status-danger-fg" alert={rollups.blocked > 0} />
        <StatCard label={t("dashboard.rollup.high")} value={rollups.high} icon={Flame} accent="text-status-warning-fg" />
        <StatCard label={t("dashboard.rollup.due_week")} value={rollups.dueThisWeek} icon={CalendarDays} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold">{t("dashboard.rollup.by_program")}</h3>
            <Link to="/tasks" className="text-xs text-status-info-fg hover:underline flex items-center gap-1">{t("dashboard.rollup.control_plane")} <ArrowRight className="h-3 w-3" /></Link>
          </div>
          <div className="space-y-2">
            {rollups.byProgram.map((p) => {
              const accent = domainAccent(p.domain);
              return (
                <Link key={p.key} to={`/tasks?program=${p.key}`} className="flex items-center gap-2 group">
                  <span className={cn("h-2 w-2 rounded-full shrink-0", accent.dot)} />
                  <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors">{taskProgramText(t, p.label, p.labelKey)}</span>
                  <div className="flex-1 h-px bg-border" />
                  <span className="text-xs font-mono-id text-foreground">{p.open}</span>
                </Link>
              );
            })}
          </div>
          {rollups.unassigned > 0 && (
            <div className="mt-3 flex items-center gap-2 text-xs text-status-warning-fg">
              <MapPinOff className="h-3.5 w-3.5" />
              {t(rollups.unassigned === 1 ? "dashboard.rollup.unassigned.one" : "dashboard.rollup.unassigned.other", { count: rollups.unassigned })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold mb-3">{t("dashboard.rollup.recent")}</h3>
          <div className="space-y-2">
            {rollups.recent.map((task) => (
              <Link key={task.id} to="/tasks" className="flex items-center justify-between text-xs group">
                <span className="truncate text-muted-foreground group-hover:text-foreground mr-2 transition-colors">{task.title}</span>
                <span className="text-[10px] text-muted-foreground/70 shrink-0">{formatDate(task.updated_date, locale, DAY)}</span>
              </Link>
            ))}
            {!rollups.recent.length && <p className="text-xs text-muted-foreground">{t("dashboard.rollup.none")}</p>}
          </div>
          <div className="mt-3 pt-3 border-t border-border">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground mb-2">{t("dashboard.rollup.by_entity")}</p>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(rollups.linkageCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <span key={k} className="text-[10px] px-1.5 py-0.5 rounded border border-border bg-secondary/40 text-muted-foreground">{taskText(t, TASK_LINKAGE_KEY, k)} <span className="font-mono-id text-foreground">{v}</span></span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, alert }) {
  return (
    <div className="rounded-lg border border-border bg-secondary/30 p-2.5">
      <div className={cn("text-lg font-semibold font-mono-id", alert && value > 0 ? "text-status-danger-fg" : "text-foreground")}>{value}</div>
      <div className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</div>
    </div>
  );
}