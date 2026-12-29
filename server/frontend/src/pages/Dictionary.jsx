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
import { BookA, Plus, ArrowRight } from "lucide-react";
import { DICTIONARY_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const CATEGORIES = ["Agency", "Vendor", "Person", "Location", "Asset", "Program", "Acronym", "Alias", "Other"];
const MODULES = ["Hub", "Spiderweb-PR", "Ovnis-PR", "AguaYLuz-PR", "MoneySweep-PR", "Skywatcher-PR", "Centinelas-PR"];
const STATUSES = ["Proposed", "Approved", "Deprecated"];

export default function Dictionary() {
  const { rows, create, update, saving } = useEntityData("DictionaryTerms");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const { t } = useT();

  const FIELDS = [
    { key: "term_id", label: t("dictionary.field.term_id"), required: true, placeholder: "term-001" },
    { key: "raw_term", label: t("dictionary.field.raw_term"), required: true },
    { key: "normalized_term", label: t("dictionary.field.normalized_term"), required: true, full: true },
    { key: "category", label: t("field.category"), type: "select", options: CATEGORIES },
    { key: "module", label: t("field.module"), type: "select", options: MODULES },
    { key: "status", label: t("field.status"), type: "select", options: STATUSES },
    { key: "definition", label: t("dictionary.field.definition"), type: "textarea", full: true },
  ];

  const { filtered, filterBarProps } = useTableFilter(rows, ["raw_term", "normalized_term", "term_id", "definition"], [
    { key: "category", label: t("field.category"), options: CATEGORIES },
    { key: "module", label: t("field.module"), options: MODULES },
    { key: "status", label: t("field.status"), options: STATUSES },
  ]);

  const openNew = () => { setEditing(null); setOpen(true); };
  const openEdit = (row) => { setEditing(row); setOpen(true); };
  const handleSave = async (data) => {
    if (editing) await update({ id: editing.id, data });
    else await create({ ...data, source_repo: "thehub-pr" });
    setOpen(false);
  };

  const columns = [
    { key: "term_id", label: t("field.id"), render: (r) => <IdCode>{r.term_id}</IdCode> },
    {
      key: "raw_term", label: t("dictionary.column.normalization"), sortable: false, render: (r) => (
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">{r.raw_term}</span>
          <ArrowRight className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" aria-hidden="true" />
          <span className="sr-only">{t("dictionary.normalizes_to")}</span>
          <span className="font-medium">{r.normalized_term}</span>
        </span>
      )
    },
    { key: "category", label: t("field.category"), render: (r) => <span className="text-muted-foreground">{r.category ? enumLabel(t, r.category) : "—"}</span> },
    { key: "module", label: t("field.module"), render: (r) => <span className="text-muted-foreground">{r.module || "—"}</span> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={DICTIONARY_STATUS} value={r.status} /> },
  ];

  return (
    <div>
      <PageHeader
        icon={BookA}
        title={t("dictionary.title")}
        description={t("dictionary.description")}
        actions={<Button onClick={openNew}><Plus className="h-4 w-4 mr-2" aria-hidden="true" />{t("dictionary.new")}</Button>}
      />
      <FilterBar {...filterBarProps} searchPlaceholder={t("dictionary.search")} />
      <SearchableTable columns={columns} rows={filtered} onRowClick={openEdit} emptyTitle={t("dictionary.empty_title")} emptyDescription={t("dictionary.empty_description")} />
      <RecordSheet open={open} onOpenChange={setOpen} title={editing ? t("dictionary.edit") : t("dictionary.new")} fields={FIELDS} initial={editing} onSave={handleSave} saving={saving} />
    </div>
  );
}