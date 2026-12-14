import React from "react";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Button } from "@/components/ui/button";
import { Check, Clock, AlertCircle, ExternalLink, ShieldCheck } from "lucide-react";
import { useT } from "@/i18n/useT";

const SYNC = {
  New: "bg-status-info/15 text-status-info-fg border-status-info/30",
  Updated: "bg-status-info/15 text-status-info-fg border-status-info/30",
  "Matched": "bg-status-success/15 text-status-success-fg border-status-success/30",
  NeedsReview: "bg-status-warning/15 text-status-warning-fg border-status-warning/30",
  Verified: "bg-status-success/15 text-status-success-fg border-status-success/30",
  Promoted: "bg-status-success/15 text-status-success-fg border-status-success/30",
  Deferred: "bg-muted text-muted-foreground border-border",
  Failed: "bg-status-danger/15 text-status-danger-fg border-status-danger/30",
};

// renderMeta(item) -> small inline metadata node (module-specific).
export default function StagingQueue({ items, onSetStatus, renderMeta, saving }) {
  const { t } = useT();
  if (!items.length) {
    return <p className="text-sm text-muted-foreground p-6 text-center">{t("feed.staging.empty")}</p>;
  }
  return (
    <div className="space-y-2">
      {items.map((it) => (
        <div key={it.id} className="rounded-lg border border-border bg-card p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <StatusChip map={SYNC} value={it.sync_status} />
                <span className="text-xs text-muted-foreground">{it.source_system}</span>
                {it.evidence_tier && <span className="text-[10px] font-mono-id text-muted-foreground">{it.evidence_tier}</span>}
              </div>
              <div className="font-medium text-sm mt-1 truncate">{it.title}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{renderMeta ? renderMeta(it) : it.summary}</div>
              <div className="mt-1"><IdCode>{it.feed_item_id}</IdCode></div>
            </div>
            <div className="flex flex-col gap-1.5 shrink-0">
              {it.sync_status !== "Verified" && (
                <Button size="sm" disabled={saving} onClick={() => onSetStatus(it, "Verified")}>
                  <ShieldCheck className="h-3.5 w-3.5 mr-1" /> {t("feed.staging.verify")}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                disabled={saving || it.sync_status !== "Verified"}
                title={it.sync_status !== "Verified" ? t("feed.staging.verify_first") : undefined}
                onClick={() => onSetStatus(it, "Promoted")}
              >
                <Check className="h-3.5 w-3.5 mr-1" /> {t("feed.staging.promote")}
              </Button>
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => onSetStatus(it, "NeedsReview")}>
                <AlertCircle className="h-3.5 w-3.5 mr-1" /> {t("field.review")}
              </Button>
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => onSetStatus(it, "Deferred")}>
                <Clock className="h-3.5 w-3.5 mr-1" /> {t("feed.staging.defer")}
              </Button>
              {it.source_url && (
                <a href={it.source_url} target="_blank" rel="noreferrer" className="text-xs text-status-info-fg flex items-center gap-1 px-2">
                  <ExternalLink className="h-3 w-3" /> {t("shared.source_link")}
                </a>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}