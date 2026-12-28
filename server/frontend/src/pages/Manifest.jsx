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
import { Boxes, Plus } from "lucide-react";
import { GENERIC_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const ROLES = ["ParentControlPlane", "ChildModule", "SharedService"];
const STATUSES = ["Draft", "Reviewing", "Stable", "Deprecated"];

export default function Manifest() {
  const { rows, create, update, saving } = useEntityData("FederationManifest");
  const { rows: programs } = useEntityData("Programs");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const { t } = useT();

  const FIELDS = [
    { key: "manifest_id", label: t("manifest.field.manifest_id"), required: true, placeholder: "mf-001" },
    { key: "program_id", label: t("field.program"), type: "select", options: programs.map((p) => p.program_id), required: true },
    { key: "module_role", label: t("manifest.field.module_role"), type: "select", options: ROLES, required: true },
    { key: "schema_version", label: t("manifest.field.schema_version"), required: true, placeholder: "1.0.0" },
    { key: "status", label: t("field.status"), type: "select", options: STATUSES, required: true },
    { key: "source_hash", label: t("manifest.field.source_hash") },
    { key: "source_commit", label: t("manifest.field.source_commit") },
    { key: "review_status", label: t("manifest.field.review_status") },
    { key: "notes", label: t("field.notes"), type: "textarea" },
  ];

  const { filtered, filterBarProps } = useTableFilter(rows, ["manifest_id", "schema_version"], [
    { key: "module_role", label: t("manifest.column.role"), options: ROLES },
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
    { key: "manifest_id", label: t("field.id"), render: (r) => <IdCode>{r.manifest_id}</IdCode> },
    { key: "program_id", label: t("field.program"), render: (r) => <span className="text-muted-foreground font-mono-id text-xs">{r.program_id}</span> },
    { key: "module_role", label: t("manifest.column.role"), render: (r) => <span className="font-medium">{enumLabel(t, r.module_role)}</span> },
    { key: "schema_version", label: t("manifest.column.schema"), render: (r) => <IdCode>{r.schema_version}</IdCode> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
    { key: "source_hash", label: t("manifest.column.hash"), render: (r) => <IdCode>{r.source_hash || "—"}</IdCode> },
  ];

  return (
    <div>
      <PageHeader
        icon={Boxes}
        title={t("manifest.title")}
        description={t("manifest.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" aria-hidden="true" />{t("manifest.new")}</Button>}
      />
      <FilterBar {...filterBarProps} searchPlaceholder={t("manifest.search")} />
      <SearchableTable columns={columns} rows={filtered} onRowClick={openEdit} emptyTitle={t("manifest.empty_title")} emptyDescription={t("manifest.empty_description")} />
      <RecordSheet open={open} onOpenChange={setOpen} title={editing ? t("manifest.edit") : t("manifest.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}