import React, { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useT } from "@/i18n/useT";

function ago(ts, t) {
  if (!ts) return t("feed.live.never");
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return t("feed.live.seconds_ago", { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t("feed.live.minutes_ago", { n: m });
  return t("feed.live.hours_ago", { n: Math.floor(m / 60) });
}

// Live status badge: shows Live / Stale / Degraded honestly so the UI never
// claims "live" after a failure or a long gap. Self-ticks every second so the
// stale transition happens even when no query is firing.
export default function LiveIndicator({ dataUpdatedAt, isFetching, isError, intervalMs, staleAfterMs = 90000 }) {
  const { t } = useT();
  const [, tick] = useState(0);
  const qc = useQueryClient();

  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const refreshNow = () => {
    qc.invalidateQueries({ queryKey: ["entity", "LiveFeedItems"] });
    qc.invalidateQueries({ queryKey: ["entity", "LiveFeedSources"] });
    qc.invalidateQueries({ queryKey: ["entity", "LiveFeedRuns"] });
  };

  const stale = !!dataUpdatedAt && Date.now() - dataUpdatedAt > staleAfterMs;
  const degraded = isError || stale;

  const dot = degraded ? "bg-status-warning" : "bg-status-success";
  const text = degraded ? "text-status-warning-fg" : "text-status-success-fg";
  const label = isError ? t("feed.live.degraded") : stale ? t("feed.live.stale") : t("feed.live.live");

  return (
    <div className="flex items-center gap-3 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className="relative flex h-2 w-2">
          {!degraded && (
            <span className={`absolute inline-flex h-full w-full rounded-full ${dot} opacity-75 ${isFetching ? "animate-ping" : "animate-pulse"}`} />
          )}
          <span className={`relative inline-flex h-2 w-2 rounded-full ${dot}`} />
        </span>
        <span className={`${text} font-medium`}>{label}</span>
      </span>
      <span>{t("feed.live.updated", { when: ago(dataUpdatedAt, t) })}</span>
      {intervalMs && !degraded && <span className="hidden sm:inline">· {t("feed.live.auto", { n: Math.round(intervalMs / 1000) })}</span>}
      {isError && <span className="hidden sm:inline text-status-warning-fg/80">· {t("feed.live.error")}</span>}
      <Button size="sm" variant="ghost" className="h-7 px-2" aria-label={t("feed.live.refresh")} onClick={refreshNow}>
        <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
      </Button>
    </div>
  );
}