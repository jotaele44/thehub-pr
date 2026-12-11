import React from "react";
import { cn } from "@/lib/utils";
import { chipClass } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

// The colour comes from the stored value; the text is that value in the
// language on screen.

export default function StatusChip({ map, value, className }) {
  const { t } = useT();
  if (value === undefined || value === null || value === "") return <span className="text-muted-foreground text-xs">—</span>;
  return (
    <span className={cn(
      "inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border whitespace-nowrap",
      chipClass(map, value),
      className
    )}>
      {enumLabel(t, value)}
    </span>
  );
}