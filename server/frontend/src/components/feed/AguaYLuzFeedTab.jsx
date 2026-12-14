import React, { useState } from "react";
import { useLiveFeed } from "@/hooks/useLiveFeed";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import RecordSheet from "@/components/shared/RecordSheet";
import FeedKpiCards from "@/components/feed/FeedKpiCards";
import LiveIndicator from "@/components/feed/LiveIndicator";
import StagingQueue from "@/components/feed/StagingQueue";
import SourceHealthPanel from "@/components/feed/SourceHealthPanel";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Plus, Zap, Droplet, MapPin, AlertTriangle } from "lucide-react";
import { promoteFeedItem } from "@/lib/promote-feed";
import { requireReviewerEmail } from "@/lib/reviewerIdentity";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui/use-toast";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";
import { formatNumber } from "@/lib/format";

const STATUS = {
  New: "bg-status-info/15 text-status-info-fg border-status-info/30",
  Verified: "bg-status-success/15 text-status-success-fg border-status-success/30",
  Promoted: "bg-status-success/15 text-status-success-fg border-status-success/30",
  NeedsReview: "bg-status-warning/15 text-status-warning-fg border-status-warning/30",
  Deferred: "bg-muted text-muted-foreground border-border",
};
const DOMAINS = ["Water", "Power", "Wastewater", "Hydrology"];
const SOURCE_SYSTEMS = ["LUMA", "PRASA", "EPA SDWIS", "EPA ECHO", "USGS", "manual"];

// The two id placeholders are example ids, not words.
const eventFields = (t) => [
  { key: "feed_item_id", label: t("feed.field.feed_item_id"), required: true, placeholder: "ayl-001" },
  { key: "source_id", label: t("field.source_id"), required: true, placeholder: "luma-outages" },
  { key: "source_system", label: t("feed.field.source_system"), type: "select", options: SOURCE_SYSTEMS, required: true },
  { key: "utility_domain", label: t("feed.ayl.field.utility_domain"), type: "select", options: DOMAINS, required: true },
  { key: "event_type", label: t("feed.ayl.field.event_type"), placeholder: t("feed.ayl.field.event_type_hint") },
  { key: "title", label: t("field.title"), required: true, full: true },
  { key: "facility_name", label: t("feed.ayl.field.facility_name") },
  { key: "facility_type", label: t("feed.ayl.field.facility_type") },
  { key: "municipality", label: t("field.municipality") },
  { key: "customers_affected", label: t("feed.ayl.field.customers_affected"), type: "number" },
  { key: "latitude", label: t("field.latitude"), type: "number" },
  { key: "longitude", label: t("field.longitude"), type: "number" },
  { key: "source_url", label: t("feed.field.source_url"), full: true },
  { key: "evidence_tier", label: t("feed.field.evidence_tier"), type: "select", options: ["T1", "T2", "T3", "T4"] },
  { key: "summary", label: t("field.summary"), type: "textarea" },
];

export default function AguaYLuzFeedTab() {
  const { isLoading, items, sources, staging, isFetching, isError, dataUpdatedAt, intervalMs, staleAfterMs, sourceFreshness, createItem, updateItem, saving } = useLiveFeed("AguaYLuz-PR");
  const { t, locale } = useT();
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();

  const powerActive = items.filter((i) => i.utility_domain === "Power" && i.sync_status !== "Deferred").length;
  const waterActive = items.filter((i) => i.utility_domain === "Water" && i.sync_status !== "Deferred").length;
  const munis = new Set(items.map((i) => i.municipality).filter(Boolean)).size;
  const needsReview = items.filter((i) => i.sync_status === "NeedsReview").length;

  const setStatus = async (item, sync_status) => {
    try {
      if (sync_status === "Promoted") {
        const recordId = await promoteFeedItem(item);
        await updateItem({ id: item.id, data: { sync_status, promoted_record_id: recordId } });
        toast({ title: t("feed.ayl.toast.promoted", { id: recordId }) });
        qc.invalidateQueries({ queryKey: ["entity", "InfrastructureAssets"] });
      } else if (sync_status === "Verified") {
        const reviewer = await requireReviewerEmail();
        await updateItem({ id: item.id, data: { sync_status, verified_by: reviewer, verified_at: new Date().toISOString() } });
        toast({ title: t("feed.toast.verified") });
      } else {
        await updateItem({ id: item.id, data: { sync_status } });
      }
    } catch (e) {
      const promotion = sync_status === "Promoted";
      toast({
        title: promotion ? t("feed.toast.promotion_failed") : t("feed.toast.status_failed"),
        description: promotion
          ? t("feed.ayl.toast.retry", { message: e.message })
          : e.message,
        variant: "destructive",
      });
    }
  };
  const handleSave = async (data) => {
    await createItem({ ...data, module: "AguaYLuz-PR", sync_status: "New", last_refetched_at: new Date().toISOString() });
    setOpen(false);
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-4 flex-wrap">
          <LiveIndicator dataUpdatedAt={dataUpdatedAt} isFetching={isFetching} isError={isError} intervalMs={intervalMs} staleAfterMs={staleAfterMs} />
          <span className="text-xs text-muted-foreground">
            {t("feed.ayl.note")}
          </span>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}><Plus className="h-4 w-4 mr-2" /> {t("feed.ayl.add")}</Button>
      </div>

      <FeedKpiCards cards={[
        { label: t("feed.ayl.kpi.power"), value: powerActive, icon: Zap, accent: "text-status-warning-fg" },
        { label: t("feed.ayl.kpi.water"), value: waterActive, icon: Droplet, accent: "text-status-info-fg" },
        { label: t("feed.ayl.kpi.municipalities"), value: munis, icon: MapPin },
        { label: t("feed.kpi.needs_review"), value: needsReview, icon: AlertTriangle, alert: needsReview > 0 },
      ]} />

      <Tabs defaultValue="feed">
        <TabsList className="mb-4">
          <TabsTrigger value="feed">{t("feed.ayl.tab.feed")}</TabsTrigger>
          <TabsTrigger value="staging">{t("feed.tab.staging", { n: staging.length })}</TabsTrigger>
          <TabsTrigger value="sources">{t("feed.tab.sources")}</TabsTrigger>
        </TabsList>

        <TabsContent value="feed">
          {isLoading ? (
            <p className="text-sm text-muted-foreground p-6 text-center">{t("feed.loading")}</p>
          ) : !items.length ? (
            <p className="text-sm text-muted-foreground p-6 text-center">{t("feed.ayl.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("field.domain")}</TableHead>
                  <TableHead>{t("feed.ayl.col.event")}</TableHead>
                  <TableHead>{t("feed.ayl.col.facility")}</TableHead>
                  <TableHead>{t("field.municipality")}</TableHead>
                  <TableHead>{t("feed.ayl.col.affected")}</TableHead>
                  <TableHead>{t("field.status")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="text-muted-foreground">{i.utility_domain ? enumLabel(t, i.utility_domain) : "—"}</TableCell>
                    <TableCell><span className="font-medium">{i.title}</span><div><IdCode>{i.event_type}</IdCode></div></TableCell>
                    <TableCell className="text-muted-foreground">{i.facility_name || "—"}</TableCell>
                    <TableCell>{i.municipality || "—"}</TableCell>
                    <TableCell className="font-mono-id text-xs">{formatNumber(i.customers_affected, locale) || "—"}</TableCell>
                    <TableCell><StatusChip map={STATUS} value={i.sync_status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="staging">
          <StagingQueue items={staging} saving={saving} onSetStatus={setStatus}
            renderMeta={(it) => `${it.utility_domain ? enumLabel(t, it.utility_domain) : "—"} · ${it.municipality || "—"}${it.customers_affected ? ` · ${t("feed.ayl.affected", { n: formatNumber(it.customers_affected, locale) })}` : ""}`} />
        </TabsContent>

        <TabsContent value="sources">
          <SourceHealthPanel sources={sources} freshness={sourceFreshness} />
        </TabsContent>
      </Tabs>

      <RecordSheet open={open} onOpenChange={setOpen} title={t("feed.ayl.add")} fields={eventFields(t)} onSave={handleSave} saving={saving} />
    </div>
  );
}