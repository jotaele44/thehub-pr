import React from "react";
import SearchableTable from "@/components/shared/SearchableTable";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import LinkageBadge from "../LinkageBadge";
import GapChips from "../GapChips";
import { TASK_LIFECYCLE, PRIORITY, SENSITIVITY } from "@/lib/chips";
import { cn } from "@/lib/utils";
import { taskProgramText } from "@/lib/task-utils";
import { formatDate } from "@/lib/format";
import { useT } from "@/i18n/useT";

const DAY = { month: "short", day: "numeric" };

export default function FlatTableView({ tasks, onEdit }) {
  const { t, locale } = useT();
  const columns = [
    { key: "title", label: t("tasks.col.task"), render: (r) => <span className={cn("font-medium", r._warning && "text-status-danger-fg")}>{r.title}</span> },
    { key: "_programLabel", label: t("field.program"), render: (r) => <span className="text-muted-foreground text-xs">{taskProgramText(t, r._programLabel, r._programLabelKey)}</span> },
    { key: "_status", label: t("field.status"), render: (r) => <StatusChip map={TASK_LIFECYCLE} value={r._status} /> },
    { key: "_priority", label: t("tasks.field.priority"), render: (r) => <StatusChip map={PRIORITY} value={r._priority} /> },
    { key: "due_date", label: t("tasks.col.due"), render: (r) => r.due_date ? <span className={cn(r._overdue && "text-status-danger-fg")}>{formatDate(r.due_date, locale)}</span> : <span className="text-muted-foreground">—</span> },
    { key: "assigned_to", label: t("tasks.col.assignee") },
    { key: "_sensitivity", label: t("field.sensitivity"), render: (r) => r._sensitivity ? <StatusChip map={SENSITIVITY} value={r._sensitivity} /> : <span className="text-muted-foreground">—</span> },
    { key: "_linkage", label: t("tasks.col.linkage"), render: (r) => <LinkageBadge label={r._linkage} /> },
    { key: "task_id", label: t("tasks.col.ref"), render: (r) => <IdCode>{r.task_id}</IdCode> },
    { key: "_gaps", label: t("tasks.metric.gaps"), sortable: false, render: (r) => r._gaps.length ? <GapChips gaps={r._gaps} /> : <span className="text-muted-foreground">—</span> },
    { key: "updated_date", label: t("tasks.col.updated"), render: (r) => formatDate(r.updated_date, locale, DAY) || "—" },
  ];

  return (
    <SearchableTable
      columns={columns}
      rows={tasks}
      onRowClick={onEdit}
      emptyTitle={t("tasks.none")}
      emptyDescription={t("tasks.none_match")}
      initialSort={{ key: "due_date", dir: "asc" }}
    />
  );
}