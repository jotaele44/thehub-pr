import React, { useEffect, useState } from "react";
import { FederationScrollRegion } from "@pr-federation/react";
import { useT } from "@/i18n/useT";
import { formatCurrency } from "@/lib/format";
import { appParams } from "@/lib/app-params";

function State({ value }) {
  return <span className="rounded border px-2 py-0.5 text-xs font-medium">{value || "UNKNOWN"}</span>;
}

const PLANES = {
  debt: {
    labelKey: "feed.lb.debt.label",
    statusPath: "/moneysweep/leaderboards/status",
    topPath: "/moneysweep/leaderboards/top?category=debt_issuance&limit=25",
    titleKey: "feed.lb.debt.title",
    measure: "DEBT_ISSUED_PAR",
    amountKey: "feed.lb.debt.amount",
    boundaryKey: "feed.lb.debt.boundary",
  },
  asg: {
    labelKey: "feed.lb.asg.label",
    statusPath: "/moneysweep/asg-leaderboards/status",
    topPath: "/moneysweep/asg-leaderboards/top?limit=25",
    titleKey: "feed.lb.asg.title",
    measure: "ASG_EMERGENCY_PURCHASE_COST",
    amountKey: "feed.lb.asg.amount",
    boundaryKey: "feed.lb.asg.boundary",
  },
};

// The same API base every other request uses (VITE_HUB_API_BASE_URL or
// VITE_FEDERATION_API_BASE_URL, else /api), so the leaderboards reach the
// backend when it is served from a different origin than the app.
const apiUrl = (path) => `${(appParams.apiBaseUrl || "/api").replace(/\/+$/, "")}${path}`;

export default function MoneySweepLeaderboardsTab() {
  const { t, locale } = useT();
  const [plane, setPlane] = useState("debt");
  const [states, setStates] = useState({});
  const [rankings, setRankings] = useState({});
  const [errors, setErrors] = useState({});

  useEffect(() => {
    let alive = true;
    for (const [key, spec] of Object.entries(PLANES)) {
      fetch(apiUrl(spec.statusPath))
        .then((response) => response.json())
        .then((body) => {
          if (!alive) return;
          setStates((prev) => ({ ...prev, [key]: body }));
          if (body.state !== "PASS") return null;
          return fetch(apiUrl(spec.topPath))
            .then(async (response) => {
              const payload = await response.json();
              if (!response.ok) throw new Error(payload?.detail?.reason || `HTTP ${response.status}`);
              return payload;
            })
            .then((payload) => alive && setRankings((prev) => ({ ...prev, [key]: payload })));
        })
        .catch((err) => alive && setErrors((prev) => ({ ...prev, [key]: err.message })));
    }
    return () => { alive = false; };
  }, []);

  const spec = PLANES[plane];
  const status = states[plane];
  const ranking = rankings[plane];
  const error = errors[plane];

  return (
    <div className="space-y-4" data-moneysweep-leaderboards>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("feed.lb.planes")}>
        {Object.entries(PLANES).map(([key, value]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={plane === key}
            onClick={() => setPlane(key)}
            className={`min-h-11 rounded border px-3 py-1.5 text-sm ${plane === key ? "bg-primary text-primary-foreground" : "bg-card"}`}
          >
            {t(value.labelKey)}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded border border-destructive p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {!error && !status && (
        <div className="p-4 text-sm text-muted-foreground">{t("feed.lb.checking")}</div>
      )}

      {!error && status && status.state !== "PASS" && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">{t(spec.titleKey)}</h3>
            <State value={status.state} />
          </div>
          <p className="text-sm text-muted-foreground">
            {t("feed.lb.fail_closed")}
          </p>
          {status.reason && <p className="text-xs text-muted-foreground">{status.reason}</p>}
        </div>
      )}

      {!error && status?.state === "PASS" && (
        <>
          <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold">{t(spec.titleKey)}</h3>
              <p className="text-xs text-muted-foreground">
                {spec.measure}. {t("feed.lb.as_certified")}
              </p>
              <p className="max-w-3xl text-xs text-muted-foreground">{ranking?.scopeBoundary || t(spec.boundaryKey)}</p>
              <p className="text-xs text-muted-foreground">{t("feed.lb.scope", { scope: status.scopeId || t("feed.lb.unresolved") })}</p>
              {plane === "asg" && (
                <p className="text-xs text-muted-foreground">
                  {t("feed.lb.accounting", { input: status.inputRecords ?? "?", excluded: status.outOfScopeRecords ?? "?", retained: status.retainedRecords ?? "?" })}
                </p>
              )}
              {status.consumerPackageSha256 && (
                <p
                  className="max-w-full overflow-hidden text-ellipsis whitespace-nowrap font-mono text-[11px] text-muted-foreground"
                  title={status.consumerPackageSha256}
                >
                  {t("feed.lb.package", { sha: status.consumerPackageSha256 })}
                </p>
              )}
            </div>
            <span className="shrink-0"><State value="PASS" /></span>
          </div>

          <FederationScrollRegion label={t("feed.lb.table")} axis="x" role="group" className="rounded-lg border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50 text-muted-foreground">
                <tr>
                  <th className="p-2">{t("feed.lb.col.rank")}</th>
                  <th className="p-2">{plane === "asg" ? t("feed.lb.col.supplier") : t("feed.lb.col.issuer")}</th>
                  <th className="p-2 text-right">{t(spec.amountKey)}</th>
                  <th className="p-2">{t("feed.lb.col.identity")}</th>
                </tr>
              </thead>
              <tbody>
                {(ranking?.rows || []).map((row) => (
                  <tr key={`${row.entityId}:${row.currency}`} className="border-t border-border">
                    <td className="p-2">#{row.rank}</td>
                    <td className="p-2">
                      <div className="font-medium">{row.entityDisplayName}</div>
                      <div className="font-mono text-xs text-muted-foreground">{row.entityId}</div>
                      {plane === "asg" && row.recordCount != null && (
                        <div className="text-xs text-muted-foreground">{row.recordCount === 1 ? t("feed.lb.purchases.one", { n: row.recordCount }) : t("feed.lb.purchases.other", { n: row.recordCount })}</div>
                      )}
                    </td>
                    <td className="p-2 text-right tabular-nums">
                      {row.currency === "USD" ? formatCurrency(row.metricValue, locale, "USD", { maximumFractionDigits: 2 }) : `${row.metricValue} ${row.currency}`}
                    </td>
                    <td className="p-2"><State value={row.entityResolutionState} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!ranking?.rows?.length && (
              <div className="p-4 text-sm text-muted-foreground">{t("feed.lb.empty")}</div>
            )}
          </FederationScrollRegion>
        </>
      )}
    </div>
  );
}
