import React from "react";
import { AlarmClock, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { taskProgramText } from "@/lib/task-utils";
import { formatDate } from "@/lib/format";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const DAY = { month: "short", day: "numeric" };

// Highlights high/critical priority tasks due within 48h (or overdue) up top.
export default function DeadlineWarningBanner({ tasks = [], onSelect }) {
  const { t, locale } = useT();
  if (!tasks.length) return null;
  return (
    <div className="rounded-xl border border-status-danger/40 bg-status-danger/[0.06] p-4 mb-4">
      <div className="flex items-center gap-2 mb-2">
        <AlarmClock className="h-4 w-4 text-status-danger-fg" aria-hidden="true" />
        <h2 className="text-sm font-semibold text-status-danger-fg">{t("tasks.warnings.title")}</h2>
        <span className="text-xs text-status-danger-fg/80">
          {t(tasks.length === 1 ? "tasks.warnings.count.one" : "tasks.warnings.count.other", { count: tasks.length })}
        </span>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
        {tasks.slice(0, 6).map((task) => (
          <button
            key={task.id}
            onClick={() => onSelect?.(task)}
            className="flex items-center justify-between gap-2 text-left rounded-lg border border-status-danger/25 bg-card/60 px-3 py-2 hover:bg-card transition-colors"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground truncate">{task.title}</p>
              <p className="text-[11px] text-muted-foreground">
                {taskProgramText(t, task._programLabel, task._programLabelKey)} · {enumLabel(t, task._priority)}
                {task.due_date && (
                  <span className={cn(task._overdue && "text-status-danger-fg")}> · {formatDate(task.due_date, locale, DAY)}</span>
                )}
              </p>
            </div>
            <ChevronRight className="h-4 w-4 text-status-danger-fg/70 shrink-0" aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}