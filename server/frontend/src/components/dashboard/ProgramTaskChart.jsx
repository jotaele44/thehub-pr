import React, { useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from "recharts";
import { useEntityData } from "@/hooks/useEntityData";
import { TASK_PROGRAM_ORDER, normalizeTaskStatus } from "@/lib/task-utils";
import { BarChart3 } from "lucide-react";
import { useT } from "@/i18n/useT";

// `label` is a message key.
// Per-program task completion breakdown: Active (Backlog/Ready/Blocked), In Progress (InProgress/Review), Done.
const SERIES = [
  { key: "active", label: "dashboard.tasks_chart.active", color: "var(--chart-1)" },
  { key: "inProgress", label: "dashboard.tasks_chart.in_progress", color: "var(--chart-3)" },
  { key: "done", label: "dashboard.tasks_chart.completed", color: "var(--chart-2)" },
];

function bucketOf(status) {
  const s = normalizeTaskStatus(status);
  if (s === "Done") return "done";
  if (s === "InProgress" || s === "Review") return "inProgress";
  if (s === "Deferred") return null; // exclude from completion view
  return "active";
}

export default function ProgramTaskChart() {
  const { t } = useT();
  const { rows: tasks, isLoading } = useEntityData("FederationTasks");

  const data = useMemo(() => {
    return TASK_PROGRAM_ORDER.filter((p) => p.key.startsWith("prog")).map((p) => {
      const scoped = tasks.filter((t) => t.program_id === p.key);
      const row = { name: (p.labelKey ? t(p.labelKey) : p.label).replace("-PR", ""), active: 0, inProgress: 0, done: 0, total: 0 };
      scoped.forEach((t) => {
        const b = bucketOf(t.status);
        if (b) { row[b] += 1; row.total += 1; }
      });
      row.pct = row.total ? Math.round((row.done / row.total) * 100) : 0;
      return row;
    });
  }, [tasks, t]);

  const hasData = data.some((d) => d.total > 0);

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm p-5">
      <div className="flex items-center gap-2 mb-1">
        <BarChart3 className="h-4 w-4 text-status-info-fg" />
        <h3 className="text-sm font-semibold">{t("dashboard.tasks_chart.title")}</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        {t("dashboard.tasks_chart.description")}
      </p>

      {isLoading ? (
        <div className="h-64 flex items-center justify-center text-xs text-muted-foreground">{t("shared.loading")}</div>
      ) : !hasData ? (
        <div className="h-64 flex items-center justify-center text-xs text-muted-foreground">
          {t("dashboard.tasks_chart.empty")}
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="name" tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fill: "var(--muted-foreground)", fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: "var(--accent)", opacity: 0.4 }}
              contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: "var(--foreground)" }}
              formatter={(value, name, item) => {
                if (item.dataKey === "done") return [`${value} (${item.payload.pct}%)`, name];
                return [value, name];
              }}
            />
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={(name) => <span className="text-muted-foreground">{name}</span>} />
            {SERIES.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={t(s.label)} stackId="a" fill={s.color} stroke="var(--card)" strokeWidth={2} maxBarSize={48} radius={s.key === "done" ? [4, 4, 0, 0] : 0} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}