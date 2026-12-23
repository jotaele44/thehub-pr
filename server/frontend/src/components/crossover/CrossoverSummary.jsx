import React from "react";
import { useT } from "@/i18n/useT";
import StatCard from "@/components/shared/StatCard";
import { CheckCircle2, Clock, AlertTriangle, Gauge, Network, Layers, FileWarning } from "lucide-react";

export default function CrossoverSummary({ summary }) {
  const { t } = useT();
  const cards = [
    { label: t("crossover.summary.verified"), value: summary.verified, icon: CheckCircle2, accent: "text-status-success-fg" },
    { label: t("crossover.summary.pending"), value: summary.pending, icon: Clock, accent: "text-status-info-fg" },
    { label: t("crossover.summary.contradicted"), value: summary.contradicted, icon: AlertTriangle, accent: "text-status-warning-fg", alert: summary.contradicted > 0 },
    { label: t("crossover.summary.high"), value: summary.highConfidence, icon: Gauge, accent: "text-status-success-fg" },
    { label: t("crossover.summary.pairs"), value: summary.modulePairs, icon: Network },
    { label: t("crossover.summary.multi"), value: summary.multiModule, icon: Layers, accent: "text-status-process-fg" },
    { label: t("crossover.summary.missing"), value: summary.missingSource, icon: FileWarning, accent: "text-status-caution-fg", alert: summary.missingSource > 0 },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
      {cards.map((c) => <StatCard key={c.label} {...c} />)}
    </div>
  );
}