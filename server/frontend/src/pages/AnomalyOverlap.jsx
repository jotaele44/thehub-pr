import React, { useMemo, useState } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import PageHeader from "@/components/shared/PageHeader";
import EmptyState from "@/components/shared/EmptyState";
import OverlapGroup from "@/components/overlap/OverlapGroup";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GitCompareArrows, Layers } from "lucide-react";
import { MODULE_OPTIONS, buildOverlaps } from "@/lib/anomaly-overlap";
import { useT } from "@/i18n/useT";

export default function AnomalyOverlap() {
  const { rows: cases, isLoading } = useEntityData("UnifiedCases");
  const [moduleA, setModuleA] = useState("Ovnis-PR");
  const [moduleB, setModuleB] = useState("AguaYLuz-PR");
  const { t } = useT();

  const overlaps = useMemo(() => buildOverlaps(cases, moduleA, moduleB), [cases, moduleA, moduleB]);

  const ModuleSelect = ({ value, onChange, label }) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="w-48"><SelectValue /></SelectTrigger>
        <SelectContent>
          {MODULE_OPTIONS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <div>
      <PageHeader
        icon={GitCompareArrows}
        title={t("overlap.title")}
        description={t("overlap.description")}
      />

      <div className="flex flex-wrap items-end gap-4 mb-6">
        <ModuleSelect value={moduleA} onChange={setModuleA} label={t("overlap.module_a")} />
        <GitCompareArrows className="h-5 w-5 text-muted-foreground mb-2.5" aria-hidden="true" />
        <ModuleSelect value={moduleB} onChange={setModuleB} label={t("overlap.module_b")} />
        <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground mb-1">
          <Layers className="h-4 w-4" aria-hidden="true" />
          {t(overlaps.length === 1 ? "overlap.shared.one" : "overlap.shared.other", { count: overlaps.length })}
        </div>
      </div>

      {moduleA === moduleB ? (
        <EmptyState icon={GitCompareArrows} title={t("overlap.pick_two.title")} description={t("overlap.pick_two.description")} />
      ) : isLoading ? (
        <EmptyState icon={Layers} title={t("shared.loading")} />
      ) : overlaps.length === 0 ? (
        <EmptyState icon={Layers} title={t("overlap.none.title")} description={t("overlap.none.description", { a: moduleA, b: moduleB })} />
      ) : (
        <div className="space-y-4">
          {overlaps.map((g) => (
            <OverlapGroup key={`${g.kind}:${g.label}`} group={g} moduleA={moduleA} moduleB={moduleB} />
          ))}
        </div>
      )}
    </div>
  );
}