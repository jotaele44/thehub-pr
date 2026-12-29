import React, { useState } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import { useTableFilter } from "@/hooks/useTableFilter";
import PageHeader from "@/components/shared/PageHeader";
import FilterBar from "@/components/shared/FilterBar";
import SearchableTable from "@/components/shared/SearchableTable";
import StatusChip from "@/components/shared/StatusChip";
import SourceListState from "@/components/sources/SourceListState";
import RecordSheet from "@/components/shared/RecordSheet";
import IdCode from "@/components/shared/IdCode";
import { Button } from "@/components/ui/button";
import { BookOpen, Plus, ExternalLink } from "lucide-react";
import { TIER, VERIFICATION, REVIEW_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const TYPES = ["Government", "Technical", "Operational", "Eyewitness", "News", "Academic", "Secondary", "Other"];
const TIERS = ["T1", "T2", "T3", "T4"];

export default function Sources() {
  const sourceQuery = useEntityData("UnifiedSources");
  const { rows, create, update, saving } = sourceQuery;
  const { rows: programs } = useEntityData("Programs");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const { t } = useT();

  const FIELDS = [
    { key: "source_id", label: t("sources.field.source_id"), required: true, placeholder: "src-001" },
    { key: "program_id", label: t("field.program"), type: "select", options: programs.map((p) => p.program_id), required: true },
    { key: "title", label: t("field.title"), required: true, full: true },
    { key: "source_type", label: t("field.type"), type: "select", options: TYPES, required: true },
    { key: "evidence_tier", label: t("sources.field.evidence_tier"), type: "select", options: TIERS, required: true },
    { key: "publisher", label: t("sources.field.publisher") },
    { key: "publication_date", label: t("sources.field.publication_date"), type: "date" },
    { key: "retrieved_date", label: t("sources.field.retrieved_date"), type: "date" },
    { key: "url", label: t("sources.field.url"), full: true },
    { key: "archive_ref", label: t("sources.field.archive_ref") },
    { key: "source_hash", label: t("sources.field.source_hash") },
    { key: "source_commit", label: t("sources.field.source_commit") },
    { key: "review_status", label: t("sources.field.review_status") },
    { key: "reliability", label: t("field.reliability"), type: "select", options: ["Low", "Medium", "High", "Unknown"], required: true },
    { key: "verification_status", label: t("field.verification"), type: "select", options: ["Unreviewed", "Verified", "Disputed", "Rejected"], required: true },
    { key: "sensitivity", label: t("field.sensitivity"), type: "select", options: ["Public", "Internal", "Restricted"], required: true },
    { key: "summary", label: t("sources.field.summary"), type: "textarea", required: true },
  ];

  const { filtered, filterBarProps } = useTableFilter(rows, ["title", "source_id", "publisher"], [
    { key: "source_type", label: t("field.type"), options: TYPES },
    { key: "evidence_tier", label: t("field.tier"), options: TIERS },
    { key: "verification_status", label: t("field.verification"), options: ["Unreviewed", "Verified", "Disputed", "Rejected"] },
  ], "thehub:source-catalog:filters:v1");

  const openNew = () => { setEditing(null); setOpen(true); };
  const openEdit = (row) => { setEditing(row); setOpen(true); };
  const handleSave = async (data) => {
    if (editing) await update({ id: editing.id, data });
    else await create(data);
    setOpen(false);
  };

  const columns = [
    { key: "source_id", label: t("field.id"), render: (r) => <IdCode>{r.source_id}</IdCode> },
    { key: "title", label: t("field.title"), render: (r) => <span className="font-medium">{r.title}</span> },
    { key: "source_type", label: t("field.type"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, r.source_type)}</span> },
    { key: "evidence_tier", label: t("field.tier"), render: (r) => <StatusChip map={TIER} value={r.evidence_tier} /> },
    { key: "reliability", label: t("field.reliability"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.reliability} /> },
    { key: "verification_status", label: t("field.verification"), render: (r) => <StatusChip map={VERIFICATION} value={r.verification_status} /> },
    { key: "source_hash", label: t("sources.column.hash"), render: (r) => <IdCode>{r.source_hash || "—"}</IdCode> },
    { key: "url", label: t("sources.column.link"), sortable: false, render: (r) => r.url ? <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label={t("sources.open_link")} onClick={(e) => e.stopPropagation()} className="text-status-info-fg inline-flex"><ExternalLink className="h-4 w-4" /></a> : <span className="text-muted-foreground">—</span> },
  ];

  return (
    <div>
      <PageHeader
        icon={BookOpen}
        title={t("sources.title")}
        description={t("sources.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" />{t("sources.new")}</Button>}
      />
      <FilterBar {...filterBarProps} searchPlaceholder={t("sources.search")} />
      <SourceListState {...sourceQuery}>
        <SearchableTable columns={columns} rows={filtered} onRowClick={openEdit} emptyTitle={t("sources.empty_title")} emptyDescription={t("sources.empty_description")} />
      </SourceListState>
      <RecordSheet open={open} onOpenChange={setOpen} title={editing ? t("sources.edit") : t("sources.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}