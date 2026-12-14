import React, { useState } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import { useTableFilter } from "@/hooks/useTableFilter";
import PageHeader from "@/components/shared/PageHeader";
import FilterBar from "@/components/shared/FilterBar";
import SearchableTable from "@/components/shared/SearchableTable";
import StatusChip from "@/components/shared/StatusChip";
import RecordSheet from "@/components/shared/RecordSheet";
import IdCode from "@/components/shared/IdCode";
import { Button } from "@/components/ui/button";
import { FolderKanban, Plus } from "lucide-react";
import { PROGRAM_STATUS, GITHUB_STATUS, FEDERATION_STATUS, SENSITIVITY } from "@/lib/chips";
import { useT } from "@/i18n/useT";

const DOMAINS = ["ControlPlane", "NetworkGraph", "UAP", "Infrastructure", "Contracts", "Airspace"];
const STATUSES = ["Planned", "Active", "Paused", "Archived"];

export default function Programs() {
  const { rows, create, update, saving } = useEntityData("Programs", "program_id");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const { t } = useT();

  const FIELDS = [
    { key: "program_id", label: t("programs.field.program_id"), required: true, placeholder: "prog-001" },
    { key: "name", label: t("field.name"), required: true },
    { key: "old_name", label: t("programs.field.old_name") },
    { key: "repo_name", label: t("programs.field.repo_name") },
    { key: "domain", label: t("field.domain"), type: "select", options: DOMAINS, required: true },
    { key: "status", label: t("field.status"), type: "select", options: STATUSES, required: true },
    { key: "owner", label: t("field.owner") },
    { key: "lead_vector", label: t("programs.field.lead_vector") },
    { key: "github_sync_status", label: t("programs.field.github_sync"), type: "select", options: ["NotConnected", "Blocked", "Ready", "Connected"], required: true },
    { key: "federation_status", label: t("programs.field.federation_status"), type: "select", options: ["Draft", "Reviewing", "Stable", "NeedsRevision"], required: true },
    { key: "sensitivity_default", label: t("programs.field.sensitivity_default"), type: "select", options: ["Public", "Internal", "Restricted"], required: true },
    { key: "description", label: t("field.description"), type: "textarea" },
  ];

  const { filtered, filterBarProps } = useTableFilter(rows, ["name", "program_id", "owner", "old_name"], [
    { key: "domain", label: t("field.domain"), options: DOMAINS },
    { key: "status", label: t("field.status"), options: STATUSES },
  ]);

  const openNew = () => { setEditing(null); setOpen(true); };
  const openEdit = (row) => { setEditing(row); setOpen(true); };
  const handleSave = async (data) => {
    if (editing) await update({ id: editing.id, data });
    else await create(data);
    setOpen(false);
  };

  const columns = [
    { key: "program_id", label: t("field.id"), render: (r) => <IdCode>{r.program_id}</IdCode> },
    { key: "name", label: t("field.name"), render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "domain", label: t("field.domain"), render: (r) => <span className="text-muted-foreground">{r.domain}</span> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={PROGRAM_STATUS} value={r.status} /> },
    { key: "federation_status", label: t("programs.column.federation"), render: (r) => <StatusChip map={FEDERATION_STATUS} value={r.federation_status} /> },
    { key: "github_sync_status", label: t("programs.column.github"), render: (r) => <StatusChip map={GITHUB_STATUS} value={r.github_sync_status} /> },
    { key: "sensitivity_default", label: t("field.sensitivity"), render: (r) => <StatusChip map={SENSITIVITY} value={r.sensitivity_default} /> },
  ];

  return (
    <div>
      <PageHeader
        icon={FolderKanban}
        title={t("programs.title")}
        description={t("programs.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" />{t("programs.new")}</Button>}
      />
      <FilterBar {...filterBarProps} searchPlaceholder={t("programs.search")} />
      <SearchableTable columns={columns} rows={filtered} onRowClick={openEdit} emptyTitle={t("programs.empty_title")} emptyDescription={t("programs.empty_description")} initialSort={{ key: "program_id", dir: "asc" }} />
      <RecordSheet open={open} onOpenChange={setOpen} title={editing ? t("programs.edit") : t("programs.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}