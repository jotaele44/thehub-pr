import React, { useMemo } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import { Flame } from "lucide-react";
import EmptyState from "@/components/shared/EmptyState";
import { useT } from "@/i18n/useT";

// Municipality concentration heatmap for open anomaly flags + continuity risks.
// AnomalyFlags carry no municipality directly — resolved via linked Contracts.
// ContinuityRisks resolved via linked InfrastructureAssets.
// Severity-weighted so Critical/High items dominate the ranking.

// Groups items whose record names no municipality; shown through the catalogue.
const UNSPECIFIED = "Unspecified";

const SEV_WEIGHT = { Critical: 4, High: 3, Medium: 2, Low: 1 };

// Items in these states are no longer "currently reporting" and are excluded.
const ANOMALY_CLOSED = ["Rejected", "FalsePositive"];
const RISK_CLOSED = ["Mitigated", "Archived"];

function heatClass(ratio) {
  if (ratio >= 0.8) return "bg-status-danger/80 text-white";
  if (ratio >= 0.55) return "bg-status-elevated/70 text-white";
  if (ratio >= 0.3) return "bg-status-warning/60 text-slate-900";
  if (ratio > 0) return "bg-status-caution/40 text-slate-900";
  return "bg-secondary text-muted-foreground";
}

export default function RiskHeatmap() {
  const { t } = useT();
  const { rows: anomalies, isLoading: la } = useEntityData("AnomalyFlags");
  const { rows: risks, isLoading: lr } = useEntityData("ContinuityRisks");
  const { rows: contracts } = useEntityData("Contracts");
  const { rows: assets } = useEntityData("InfrastructureAssets");

  const ranked = useMemo(() => {
    const contractMuni = new Map(contracts.map((c) => [c.contract_id, c.municipality]));
    const assetMuni = new Map(assets.map((a) => [a.asset_id, a.municipality]));
    const byMuni = new Map();

    const bump = (muni, weight, kind) => {
      const key = muni && muni.trim() ? muni.trim() : UNSPECIFIED;
      const e = byMuni.get(key) || { municipality: key, score: 0, anomalies: 0, risks: 0 };
      e.score += weight;
      if (kind === "anomaly") e.anomalies += 1;
      else e.risks += 1;
      byMuni.set(key, e);
    };

    anomalies
      .filter((a) => !ANOMALY_CLOSED.includes(a.review_status))
      .forEach((a) => bump(contractMuni.get(a.contract_id), SEV_WEIGHT[a.severity] || 1, "anomaly"));

    risks
      .filter((r) => !RISK_CLOSED.includes(r.status))
      .forEach((r) => bump(assetMuni.get(r.asset_id), SEV_WEIGHT[r.severity] || 1, "risk"));

    return Array.from(byMuni.values()).sort((x, y) => y.score - x.score);
  }, [anomalies, risks, contracts, assets]);

  const max = ranked.length ? ranked[0].score : 0;
  const loading = la || lr;

  return (
    <div className="rounded-xl border border-border bg-card shadow-sm p-5">
      <div className="flex items-center gap-2 mb-1">
        <Flame className="h-4 w-4 text-status-elevated-fg" />
        <h3 className="text-sm font-semibold">{t("dashboard.heatmap.title")}</h3>
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        {t("dashboard.heatmap.description")}
      </p>

      {loading ? (
        <p className="text-xs text-muted-foreground">{t("dashboard.heatmap.loading")}</p>
      ) : !ranked.length ? (
        <EmptyState icon={Flame} title={t("dashboard.heatmap.empty_title")} description={t("dashboard.heatmap.empty_description")} />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {ranked.map((m) => {
            const ratio = max ? m.score / max : 0;
            return (
              <div
                key={m.municipality}
                className={`rounded-lg p-3 transition-colors ${heatClass(ratio)}`}
                title={t("dashboard.heatmap.tooltip", { anomalies: m.anomalies, risks: m.risks, score: m.score })}
              >
                <div className="text-sm font-medium truncate">{m.municipality === UNSPECIFIED ? t("dashboard.heatmap.unspecified") : m.municipality}</div>
                <div className="text-lg font-semibold font-mono-id leading-tight">{m.score}</div>
                <div className="text-[11px] opacity-90">
                  {t("dashboard.heatmap.cell", { anomalies: m.anomalies, risks: m.risks })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {ranked.length > 0 && (
        <div className="flex items-center gap-3 mt-4 text-[11px] text-muted-foreground">
          <span>{t("dashboard.heatmap.intensity")}</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-status-caution/40" /> {t("dashboard.heatmap.low")}</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-status-warning/60" /> {t("dashboard.heatmap.moderate")}</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-status-elevated/70" /> {t("dashboard.heatmap.elevated")}</span>
          <span className="inline-flex items-center gap-1"><span className="w-3 h-3 rounded bg-status-danger/80" /> {t("dashboard.heatmap.high")}</span>
        </div>
      )}
    </div>
  );
}