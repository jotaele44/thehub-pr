import React from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search } from "lucide-react";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

// filters: [{ key, label, options: [string], value }]
// An option is a stored value; it is shown in the language on screen and
// compared as stored.
export default function FilterBar({ search, onSearch, searchPlaceholder, filters = [], onFilterChange }) {
  const { t } = useT();
  return (
    <div className="flex flex-col md:flex-row md:items-center gap-3 mb-4">
      <div className="relative flex-1 min-w-[200px]">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          placeholder={searchPlaceholder ?? t("shared.search")}
          className="pl-9 bg-card border-border"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <Select key={f.key} value={f.value} onValueChange={(v) => onFilterChange(f.key, v)}>
            <SelectTrigger aria-label={f.label} className="w-auto min-w-[130px] bg-card border-border h-9 text-sm">
              <SelectValue placeholder={f.label} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("shared.filter_all", { label: f.label })}</SelectItem>
              {f.options.map((o) => (
                <SelectItem key={o} value={o}>{enumLabel(t, o)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        ))}
      </div>
    </div>
  );
}