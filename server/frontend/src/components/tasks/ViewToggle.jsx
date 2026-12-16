import React from "react";
import { cn } from "@/lib/utils";
import { LayoutGrid, AlarmClock, Table2, Columns3 } from "lucide-react";
import { useT } from "@/i18n/useT";

const VIEWS = [
  { key: "grouped", labelKey: "tasks.view.grouped", icon: LayoutGrid },
  { key: "urgency", labelKey: "tasks.view.urgency", icon: AlarmClock },
  { key: "flat", labelKey: "tasks.view.flat", icon: Table2 },
  { key: "board", labelKey: "tasks.view.board", icon: Columns3 },
];

export default function ViewToggle({ value, onChange }) {
  const { t } = useT();
  return (
    <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1">
      {VIEWS.map((v) => {
        const Icon = v.icon;
        const active = value === v.key;
        return (
          <button
            key={v.key}
            type="button"
            // The label is hidden below 640px; without this the button would
            // be an unnamed icon there.
            aria-label={t(v.labelKey)}
            aria-pressed={active}
            onClick={() => onChange(v.key)}
            className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors",
              active ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t(v.labelKey)}</span>
          </button>
        );
      })}
    </div>
  );
}