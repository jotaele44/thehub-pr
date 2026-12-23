import React from "react";
import { useT } from "@/i18n/useT";
import { enumLabel } from "@/i18n";
import CrossoverCard from "@/components/crossover/CrossoverCard";
import EmptyState from "@/components/shared/EmptyState";
import { Layers } from "lucide-react";

const CONVERGENCE_TYPES = [
  "Geography", "Agency", "Vendor", "InfrastructureAdjacency", "LandDevelopment",
  "SourceEvidence", "Anomaly", "Temporal", "Contradiction",
];

// Crossovers touching 3+ modules. Grouped by convergence type.
export default function ConvergenceView({ crossovers }) {
  const { t } = useT();
  const multi = crossovers.filter((c) => (c.related_modules?.length || 2) >= 3);

  if (multi.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title={t("crossover.convergence.empty")}
        description={t("crossover.convergence.empty_body")}
      />
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-muted-foreground">
        {t("crossover.convergence.note")}
      </p>
      {CONVERGENCE_TYPES.map((type) => {
        const rows = multi.filter((c) => c.correlation_type === type);
        if (!rows.length) return null;
        return (
          <div key={type}>
            <h2 className="text-sm font-medium mb-2">{t("crossover.convergence.heading", { type: enumLabel(t, type) })} <span className="text-muted-foreground">({rows.length})</span></h2>
            <div className="grid md:grid-cols-2 gap-3">
              {rows.map((c) => <CrossoverCard key={c.crossover_id} c={c} />)}
            </div>
          </div>
        );
      })}
    </div>
  );
}