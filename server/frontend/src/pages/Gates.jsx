import React, { useState } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import { useTableFilter } from "@/hooks/useTableFilter";
import PageHeader from "@/components/shared/PageHeader";
import FilterBar from "@/components/shared/FilterBar";
import SearchableTable from "@/components/shared/SearchableTable";
import StatusChip from "@/components/shared/StatusChip";
import RecordSheet from "@/components/shared/RecordSheet";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Plus, Lock } from "lucide-react";
import { GATE_STATUS } from "@/lib/chips";
import { GATE_NAMES } from "@/lib/federation";
import { useT } from "@/i18n/useT";

const STATUSES = ["NotStarted", "InProgress", "Passed", "Failed", "Blocked"];

export default function Gates() {
  const { rows, create, update, saving } = useEntityData("ValidationGates");
  const { rows: programs } = useEntityData("Programs");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const { t } = useT();

  const FIELDS = [
    { key: "gate_id", label: t("gates.field.gate_id"), required: true, placeholder: "gate-001" },
    { key: "program_id", label: t("field.program"), type: "select", options: programs.map((p) => p.program_id), required: true },
    { key: "gate_name", label: t("gates.field.gate_name"), type: "select", options: GATE_NAMES, required: true },
    { key: "status", label: t("field.status"), type: "select", options: STATUSES, required: true },
    { key: "blocking", label: t("gates.field.blocking"), type: "select", options: ["true", "false"], required: true },
    { key: "requirement", label: t("gates.field.requirement"), type: "textarea", required: true },
    { key: "review_notes", label: t("gates.field.review_notes"), type: "textarea" },
    { key: "reviewed_at", label: t("gates.field.reviewed_at"), type: "date" },
  ];

  const { filtered, filterBarProps } = useTableFilter(rows, ["gate_name", "gate_id", "requirement"], [
    { key: "status", label: t("field.status"), options: STATUSES },
  ]);

  const openNew = () => { setEditing(null); setOpen(true); };
  const openEdit = (row) => { setEditing({ ...row, blocking: String(row.blocking) }); setOpen(true); };
  const handleSave = async (data) => {
    const payload = { ...data, blocking: data.blocking === "true" || data.blocking === true };
    if (editing) await update({ id: editing.id, data: payload });
    else await create(payload);
    setOpen(false);
  };

  const blockingOpen = rows.filter((g) => g.blocking && g.status !== "Passed").length;

  const columns = [
    { key: "gate_name", label: t("gates.column.gate"), render: (r) => <span className="font-medium">{r.gate_name}</span> },
    { key: "program_id", label: t("field.program"), render: (r) => <span className="text-muted-foreground font-mono-id text-xs">{r.program_id}</span> },
    { key: "blocking", label: t("gates.column.blocking"), render: (r) => r.blocking ? <span className="inline-flex items-center gap-1 text-xs text-status-warning-fg"><Lock className="h-3 w-3" />{t("shared.yes")}</span> : <span className="text-xs text-muted-foreground">{t("shared.no")}</span> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GATE_STATUS} value={r.status} /> },
    { key: "reviewed_at", label: t("gates.column.reviewed") },
  ];

  return (
    <div>
      <PageHeader
        icon={ShieldCheck}
        title={t("gates.title")}
        description={t("gates.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" />{t("gates.new")}</Button>}
      />
      {blockingOpen > 0 && (
        <div className="mb-4 rounded-lg border border-status-warning/30 bg-status-warning/10 px-4 py-3 text-sm text-status-warning-fg flex items-center gap-2">
          <Lock className="h-4 w-4" />
          {t(blockingOpen === 1 ? "gates.blocking_open.one" : "gates.blocking_open.other", { count: blockingOpen })}
        </div>
      )}
      <FilterBar {...filterBarProps} searchPlaceholder={t("gates.search")} />
      <SearchableTable columns={columns} rows={filtered} onRowClick={openEdit} emptyTitle={t("gates.empty_title")} emptyDescription={t("gates.empty_description")} />
      <RecordSheet open={open} onOpenChange={setOpen} title={editing ? t("gates.edit") : t("gates.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}