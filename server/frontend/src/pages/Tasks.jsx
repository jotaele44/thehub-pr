import React, { useState, useMemo, useEffect } from "react";
import { federation } from "@/api/federationClient";
import { useSearchParams } from "react-router-dom";
import { useTaskControlPlane } from "@/hooks/useTaskControlPlane";
import PageHeader from "@/components/shared/PageHeader";
import RecordSheet from "@/components/shared/RecordSheet";
import { Button } from "@/components/ui/button";
import { ListChecks, Plus, Info } from "lucide-react";
import {
  TASK_PROGRAM_ORDER, TASK_STATUS_ORDER, TASK_PRIORITY_ORDER,
  TASK_URGENCY_KEY, TASK_GAP_KEY, taskText, taskProgramText,
} from "@/lib/task-utils";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";
import ViewToggle from "@/components/tasks/ViewToggle";
import TaskFilterBar from "@/components/tasks/TaskFilterBar";
import DeadlineWarningBanner from "@/components/tasks/DeadlineWarningBanner";
import GroupedView from "@/components/tasks/views/GroupedView";
import UrgencyView from "@/components/tasks/views/UrgencyView";
import FlatTableView from "@/components/tasks/views/FlatTableView";
import LifecycleBoardView from "@/components/tasks/views/LifecycleBoardView";

const TYPES = ["Review", "SourceCheck", "DataEntry", "FOIA", "GIS", "Export", "Validation", "GitHub", "Other"];
const SENSITIVITIES = ["Public", "Internal", "Restricted"];
const GAP_TYPES = ["Program Gap", "Linkage Gap", "Due Date Gap", "Assignee Gap", "Sensitivity Gap"];

export default function Tasks() {
  const { t } = useT();
  const [searchParams] = useSearchParams();
  const [view, setView] = useState("grouped");
  const [filters, setFilters] = useState({});
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [role, setRole] = useState("user");

  useEffect(() => {
    federation.auth.me().then((u) => setRole(u?.role || "user")).catch(() => setRole("user"));
  }, []);

  // Honor ?program= deep links from dashboards.
  useEffect(() => {
    const p = searchParams.get("program");
    if (p) setFilters((f) => ({ ...f, program: p }));
  }, [searchParams]);

  const { grouped, urgency, board, tasks, rollups, programIndex, create, update, saving } = useTaskControlPlane(filters);

  const assignees = useMemo(() => {
    const set = new Set();
    rollups && tasks.forEach((task) => task.assigned_to && set.add(task.assigned_to));
    return Array.from(set).sort();
  }, [tasks, rollups]);

  const allTasks = useMemo(() => grouped.flatMap((g) => g.tasks), [grouped]);

  // An option keeps the value the filter compares; only its name follows the
  // language on screen.
  const stored = (s) => ({ value: s, label: enumLabel(t, s) });
  const named = (keys) => (s) => ({ value: s, label: taskText(t, keys, s) });
  const filterDefs = [
    { key: "program", label: t("field.program"), options: TASK_PROGRAM_ORDER.map((p) => ({ value: p.key, label: taskProgramText(t, p.label, p.labelKey) })) },
    { key: "status", label: t("field.status"), options: TASK_STATUS_ORDER.map(stored) },
    { key: "priority", label: t("tasks.field.priority"), options: TASK_PRIORITY_ORDER.map(stored) },
    { key: "sensitivity", label: t("field.sensitivity"), options: SENSITIVITIES.map(stored) },
    { key: "assignee", label: t("tasks.col.assignee"), options: assignees.map((a) => ({ value: a, label: a })) },
    { key: "due", label: t("tasks.col.due"), options: ["Overdue", "Due Today", "Due This Week", "No Due Date"].map(named(TASK_URGENCY_KEY)) },
    { key: "gap", label: t("tasks.filter.gap"), options: GAP_TYPES.map(named(TASK_GAP_KEY)) },
  ];

  const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
  const clearFilters = () => setFilters({});
  const hasActive = Object.values(filters).some((v) => v && v !== "all" && v !== "");

  const FIELDS = [
    { key: "task_id", label: t("tasks.field.task_id"), required: true, placeholder: "task-001" },
    { key: "program_id", label: t("field.program"), type: "select", options: TASK_PROGRAM_ORDER.filter((p) => p.key.startsWith("prog")).map((p) => p.key), required: true },
    { key: "title", label: t("field.title"), required: true, full: true },
    { key: "task_type", label: t("field.type"), type: "select", options: TYPES },
    { key: "priority", label: t("tasks.field.priority"), type: "select", options: ["Low", "Medium", "High", "Critical"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: TASK_STATUS_ORDER, required: true },
    { key: "sensitivity", label: t("field.sensitivity"), type: "select", options: SENSITIVITIES },
    { key: "assigned_to", label: t("tasks.field.assigned_to") },
    { key: "due_date", label: t("tasks.field.due_date"), type: "date" },
    { key: "summary", label: t("field.summary"), type: "textarea" },
    // Cross-module linkage — optional record references stored for control-plane intelligence.
    { key: "linked_vector", label: t("tasks.link.vector") },
    { key: "linked_case_id", label: t("tasks.link.case") },
    { key: "linked_source_id", label: t("tasks.link.source") },
    { key: "linked_gate_id", label: t("tasks.link.gate") },
    { key: "linked_export_id", label: t("tasks.link.export") },
    { key: "linked_foia_id", label: t("tasks.link.foia") },
    { key: "linked_integration_id", label: t("tasks.link.integration") },
    { key: "linked_contract_id", label: t("tasks.link.contract") },
    { key: "linked_vendor_id", label: t("tasks.link.vendor") },
    { key: "linked_anomaly_id", label: t("tasks.link.anomaly") },
    { key: "linked_asset_id", label: t("tasks.link.asset") },
    { key: "linked_risk_id", label: t("tasks.link.risk") },
    { key: "linked_airspace_event_id", label: t("tasks.link.airspace") },
    { key: "linked_correlation_id", label: t("tasks.link.correlation") },
    { key: "linked_node_id", label: t("tasks.link.node") },
    { key: "linked_edge_id", label: t("tasks.link.edge") },
    { key: "linked_pattern_id", label: t("tasks.link.pattern") },
    { key: "linked_witness_id", label: t("tasks.link.witness") },
  ];

  const openNew = () => { setEditing(null); setOpen(true); };
  const openEdit = (row) => { setEditing(stripDecorations(row)); setOpen(true); };
  const handleSave = async (data) => {
    if (editing?.id) await update({ id: editing.id, data });
    else await create(data);
    setOpen(false);
  };
  const handleStatusChange = async (task, status) => {
    await update({ id: task.id, data: { status } });
  };

  return (
    <div>
      <PageHeader
        icon={ListChecks}
        title={t("tasks.title")}
        description={t("tasks.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" aria-hidden="true" />{t("tasks.new")}</Button>}
      />

      <div className="flex items-center gap-2 mb-3 text-[11px] text-muted-foreground">
        <Info className="h-3.5 w-3.5" aria-hidden="true" />
        {t("tasks.mvp_note")}
      </div>

      <DeadlineWarningBanner tasks={rollups.warnings} onSelect={openEdit} />

      <TaskFilterBar filters={filters} setFilter={setFilter} defs={filterDefs} onClear={clearFilters} hasActive={hasActive} />

      <div className="mb-4">
        <ViewToggle value={view} onChange={setView} />
      </div>

      {allTasks.length === 0 && !hasActive ? (
        <div className="rounded-xl border border-border bg-card shadow-sm p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {t("tasks.none_created")}
          </p>
        </div>
      ) : (
        <>
          {view === "grouped" && <GroupedView grouped={grouped} role={role} onEdit={openEdit} onStatusChange={handleStatusChange} />}
          {view === "urgency" && <UrgencyView urgency={urgency} role={role} onEdit={openEdit} onStatusChange={handleStatusChange} />}
          {view === "flat" && <FlatTableView tasks={tasks} onEdit={openEdit} />}
          {view === "board" && <LifecycleBoardView board={board} role={role} onEdit={openEdit} onStatusChange={handleStatusChange} />}
        </>
      )}

      <RecordSheet open={open} onOpenChange={setOpen} title={editing?.id ? t("tasks.edit") : t("tasks.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}

// Remove derived (_) fields before editing so they aren't written back.
function stripDecorations(row) {
  const clean = {};
  Object.keys(row).forEach((k) => { if (!k.startsWith("_")) clean[k] = row[k]; });
  return clean;
}