import React from "react";
import { cn } from "@/lib/utils";
import StatusChip from "@/components/shared/StatusChip";
import { TASK_LIFECYCLE, PRIORITY } from "@/lib/chips";
import LinkageBadge from "../LinkageBadge";
import GapChips from "../GapChips";
import { getTaskLifecycleOptions, taskProgramText } from "@/lib/task-utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlarmClock } from "lucide-react";
import { formatDate } from "@/lib/format";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const DAY = { month: "short", day: "numeric" };

export default function LifecycleBoardView({ board, role, onEdit, onStatusChange }) {
  const { t, locale } = useT();
  return (
    <div className="overflow-x-auto pb-2">
      <div className="flex gap-3 min-w-max">
        {board.map((col) => (
          <div key={col.status} className="w-72 shrink-0">
            <div className="flex items-center justify-between px-2 py-2 mb-2 rounded-lg border border-border bg-card">
              <StatusChip map={TASK_LIFECYCLE} value={col.status} />
              <span className="text-xs text-muted-foreground font-mono-id">{col.tasks.length}</span>
            </div>
            <div className="space-y-2">
              {col.tasks.map((task) => {
                const opts = getTaskLifecycleOptions(task._status, role);
                return (
                  <div
                    key={task.id}
                    onClick={() => onEdit?.(task)}
                    className={cn(
                      "rounded-lg border bg-card p-2.5 cursor-pointer hover:bg-secondary/40 transition-colors",
                      task._warning ? "border-status-danger/50" : "border-border"
                    )}
                  >
                    {task._warning && <div className="flex items-center gap-1 mb-1 text-[10px] text-status-danger-fg"><AlarmClock className="h-3 w-3" aria-hidden="true" />{t("tasks.card.due_soon_high")}</div>}
                    <p className="text-xs font-medium leading-snug mb-1.5">{task.title}</p>
                    <div className="flex flex-wrap items-center gap-1 mb-1">
                      <StatusChip map={PRIORITY} value={task._priority} />
                      <LinkageBadge label={task._linkage} />
                    </div>
                    <div className="text-[10px] text-muted-foreground">{taskProgramText(t, task._programLabel, task._programLabelKey)}{task.due_date ? ` · ${formatDate(task.due_date, locale, DAY)}` : ""}</div>
                    <GapChips gaps={task._gaps} className="mt-1" />
                    {opts.length > 0 && (
                      <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                        <Select onValueChange={(v) => onStatusChange?.(task, v)}>
                          <SelectTrigger aria-label={t("tasks.move.label")} className="h-6 text-[11px] bg-secondary/50 border-border"><SelectValue placeholder={t("tasks.move.short")} /></SelectTrigger>
                          <SelectContent>
                            {opts.map((o) => <SelectItem key={o} value={o} className="text-xs">{enumLabel(t, o)}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                );
              })}
              {!col.tasks.length && <p className="text-[11px] text-muted-foreground/60 px-2 py-3">{t("tasks.board.empty")}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}