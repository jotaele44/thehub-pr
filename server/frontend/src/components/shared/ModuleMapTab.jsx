import React, { useMemo } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import MultiMarkerMap from "@/components/shared/MultiMarkerMap";
import { MapPin } from "lucide-react";
import { useT } from "@/i18n/useT";

// Map tab for a module entity that has latitude/longitude fields.
// buildPoint(row) -> { id, lat, lon, title, subtitle }
export default function ModuleMapTab({ entityName, buildPoint }) {
  const { t } = useT();
  const { rows, isLoading } = useEntityData(entityName);

  const points = useMemo(() => rows.map(buildPoint), [rows, buildPoint]);
  const mapped = points.filter((p) => typeof p.lat === "number" && typeof p.lon === "number");

  if (isLoading) {
    return <div className="h-[480px] rounded-lg border border-border bg-card animate-pulse" />;
  }

  return (
    <div>
      <div className="flex items-center gap-2 mb-3 text-[11px] text-muted-foreground">
        <MapPin className="h-3.5 w-3.5" />
        {t("map.tab.count", { mapped: mapped.length, total: rows.length })}
      </div>
      {mapped.length === 0 ? (
        <div className="rounded-xl border border-border bg-card shadow-sm p-8 text-center">
          <p className="text-sm text-muted-foreground">
            {t("map.tab.empty")}
          </p>
        </div>
      ) : (
        <MultiMarkerMap points={mapped} />
      )}
    </div>
  );
}