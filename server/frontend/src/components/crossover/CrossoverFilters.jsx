import React from "react";
import { useT } from "@/i18n/useT";
import { enumLabel } from "@/i18n";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MODULE_PAIRS, MODULE_SHORT, pairKey } from "@/lib/crossover-config";
import { X } from "lucide-react";

const TYPES = ["Geography", "Agency", "Vendor", "InfrastructureAdjacency", "LandDevelopment", "SourceEvidence", "Anomaly", "Temporal", "Contradiction", "Entity", "Graph", "Other"];

function FSelect({ value, onChange, placeholder, options }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={placeholder} className="h-8 w-auto min-w-[130px] text-xs"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export default function CrossoverFilters({ filters, setFilters, resetFilters, municipalities, agencies = [], vendorsList = [] }) {
  const { t } = useT();
  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        value={filters.search}
        onChange={(e) => set("search")(e.target.value)}
        placeholder={t("crossover.filter.search")}
        aria-label={t("crossover.filter.search")}
        className="h-8 w-56 text-xs"
      />
      <FSelect value={filters.bucket} onChange={set("bucket")} placeholder={t("field.status")} options={[
        { value: "all", label: t("crossover.filter.all_statuses") },
        { value: "verified", label: t("crossover.filter.verified") },
        { value: "pending", label: t("crossover.filter.pending") },
        { value: "contradicted", label: t("crossover.filter.contradicted") },
      ]} />
      <FSelect value={filters.band} onChange={set("band")} placeholder={t("crossover.filter.confidence")} options={[
        { value: "all", label: t("crossover.filter.any_confidence") }, ...["High", "Medium", "Low"].map((band) => ({ value: band, label: enumLabel(t, band) })),
      ]} />
      <FSelect value={filters.tier} onChange={set("tier")} placeholder={t("crossover.filter.tier")} options={[
        { value: "all", label: t("crossover.filter.any_tier") }, { value: "T1", label: t("crossover.filter.t1") }, { value: "T2", label: t("crossover.filter.t2") }, { value: "T3", label: t("crossover.filter.t3") }, { value: "T4", label: t("crossover.filter.t4") },
      ]} />
      <FSelect value={filters.type} onChange={set("type")} placeholder={t("crossover.filter.type")} options={[
        { value: "all", label: t("crossover.filter.any_type") }, ...TYPES.map((type) => ({ value: type, label: enumLabel(t, type) })),
      ]} />
      <FSelect value={filters.pair} onChange={set("pair")} placeholder={t("crossover.filter.pair")} options={[
        { value: "all", label: t("crossover.filter.any_pair") },
        ...MODULE_PAIRS.map(([a, b]) => ({ value: pairKey(a, b), label: `${MODULE_SHORT[a]} ↔ ${MODULE_SHORT[b]}` })),
      ]} />
      {municipalities.length > 0 && (
        <FSelect value={filters.municipality} onChange={set("municipality")} placeholder={t("field.municipality")} options={[
          { value: "all", label: t("crossover.filter.any_municipality") }, ...municipalities.map((m) => ({ value: m, label: m })),
        ]} />
      )}
      {agencies.length > 0 && (
        <FSelect value={filters.agency} onChange={set("agency")} placeholder={t("crossover.filter.agency")} options={[
          { value: "all", label: t("crossover.filter.any_agency") }, ...agencies.map((m) => ({ value: m, label: m })),
        ]} />
      )}
      {vendorsList.length > 0 && (
        <FSelect value={filters.vendor} onChange={set("vendor")} placeholder={t("crossover.filter.vendor")} options={[
          { value: "all", label: t("crossover.filter.any_vendor") }, ...vendorsList.map((m) => ({ value: m, label: m })),
        ]} />
      )}
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-[11px] text-muted-foreground" aria-hidden="true">{t("crossover.filter.date")}</span>
        <Input type="date" aria-label={t("crossover.filter.from")} value={filters.dateFrom} onChange={(e) => set("dateFrom")(e.target.value)} className="h-8 w-[130px] text-xs" />
        <span className="text-[11px] text-muted-foreground" aria-hidden="true">–</span>
        <Input type="date" aria-label={t("crossover.filter.to")} value={filters.dateTo} onChange={(e) => set("dateTo")(e.target.value)} className="h-8 w-[130px] text-xs" />
      </div>
      <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={resetFilters}>
        <X className="h-3 w-3 mr-1" aria-hidden="true" /> {t("crossover.filter.reset")}
      </Button>
    </div>
  );
}