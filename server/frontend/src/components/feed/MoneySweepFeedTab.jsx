import React, { useState } from "react";
import { federation } from "@/api/federationClient";
import { useLiveFeed } from "@/hooks/useLiveFeed";
import { useQueryClient } from "@tanstack/react-query";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import FeedKpiCards from "@/components/feed/FeedKpiCards";
import LiveIndicator from "@/components/feed/LiveIndicator";
import StagingQueue from "@/components/feed/StagingQueue";
import SourceHealthPanel from "@/components/feed/SourceHealthPanel";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RefreshCw, FileStack, DollarSign, UserPlus, AlertTriangle, ExternalLink } from "lucide-react";
import { promoteFeedItem } from "@/lib/promote-feed";
import { requireReviewerEmail } from "@/lib/reviewerIdentity";
import { toast } from "@/components/ui/use-toast";
import { useT } from "@/i18n/useT";
import { formatCurrency, formatDateTime } from "@/lib/format";

const SYNC = {
  New: "bg-status-info/15 text-status-info-fg border-status-info/30",
  Verified: "bg-status-success/15 text-status-success-fg border-status-success/30",
  Promoted: "bg-status-success/15 text-status-success-fg border-status-success/30",
  NeedsReview: "bg-status-warning/15 text-status-warning-fg border-status-warning/30",
  Deferred: "bg-muted text-muted-foreground border-border",
};

export default function MoneySweepFeedTab() {
  const { isLoading, items, sources, staging, lastRefresh, isFetching, isError, dataUpdatedAt, intervalMs, staleAfterMs, sourceFreshness, updateItem, saving } = useLiveFeed("MoneySweep-PR");
  const { t, locale } = useT();
  const fmtMoney = (n) => formatCurrency(n, locale, "USD", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) || "—";
  const [refetching, setRefetching] = useState(false);
  const qc = useQueryClient();

  const newCount = items.filter((i) => i.sync_status === "New").length;
  const totalValue = items.reduce((s, i) => s + (Number(i.amount) || 0), 0);
  const vendors = new Set(items.map((i) => i.vendor_name).filter(Boolean)).size;
  const needsReview = items.filter((i) => i.sync_status === "NeedsReview").length;

  const refetch = async () => {
    setRefetching(true);
    try {
      const res = await federation.functions.invoke("refetchUSASpending", { source_id: "usaspending-pr", limit: 25 });
      const d = res.data || {};
      if (d.error) toast({ title: t("feed.ms.toast.refetch_failed", { error: d.error }), variant: "destructive" });
      else toast({ title: t("feed.ms.toast.fetched", { fetched: d.items_fetched, fresh: d.items_new }) });
      qc.invalidateQueries({ queryKey: ["entity", "LiveFeedItems"] });
      qc.invalidateQueries({ queryKey: ["entity", "LiveFeedSources"] });
      qc.invalidateQueries({ queryKey: ["entity", "LiveFeedRuns"] });
    } catch (e) {
      toast({ title: t("feed.ms.toast.refetch_error", { error: e.message }), variant: "destructive" });
    }
    setRefetching(false);
  };

  const setStatus = async (item, sync_status) => {
    try {
      if (sync_status === "Promoted") {
        const recordId = await promoteFeedItem(item);
        await updateItem({ id: item.id, data: { sync_status, promoted_record_id: recordId } });
        toast({ title: t("feed.ms.toast.promoted", { id: recordId }) });
        qc.invalidateQueries({ queryKey: ["entity", "Contracts"] });
        qc.invalidateQueries({ queryKey: ["entity", "Vendors"] });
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
          ? t("feed.ms.toast.retry", { message: e.message })
          : e.message,
        variant: "destructive",
      });
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex items-center gap-4 flex-wrap">
          <LiveIndicator dataUpdatedAt={dataUpdatedAt} isFetching={isFetching} isError={isError} intervalMs={intervalMs} staleAfterMs={staleAfterMs} />
          <span className="text-xs text-muted-foreground">
            {lastRefresh ? t("feed.ms.last_run", { when: formatDateTime(lastRefresh, locale) }) : t("feed.ms.no_runs")}
          </span>
        </div>
        <Button size="sm" onClick={refetch} disabled={refetching}>
          <RefreshCw className={`h-4 w-4 mr-2 ${refetching ? "animate-spin" : ""}`} /> {t("feed.ms.refetch")}
        </Button>
      </div>

      <FeedKpiCards cards={[
        { label: t("feed.ms.kpi.new_awards"), value: newCount, icon: FileStack },
        { label: t("feed.ms.kpi.total_value"), value: fmtMoney(totalValue), icon: DollarSign, accent: "text-status-success-fg" },
        { label: t("feed.ms.kpi.vendors"), value: vendors, icon: UserPlus },
        { label: t("feed.kpi.needs_review"), value: needsReview, icon: AlertTriangle, alert: needsReview > 0 },
      ]} />

      <Tabs defaultValue="feed">
        <TabsList className="mb-4">
          <TabsTrigger value="feed">{t("feed.ms.tab.feed")}</TabsTrigger>
          <TabsTrigger value="staging">{t("feed.tab.staging", { n: staging.length })}</TabsTrigger>
          <TabsTrigger value="sources">{t("feed.tab.sources")}</TabsTrigger>
        </TabsList>

        <TabsContent value="feed">
          {isLoading ? (
            <p className="text-sm text-muted-foreground p-6 text-center">{t("feed.loading")}</p>
          ) : !items.length ? (
            <p className="text-sm text-muted-foreground p-6 text-center">{t("feed.ms.empty")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("feed.ms.col.vendor")}</TableHead>
                  <TableHead>{t("workspace.moneysweep.label.agency")}</TableHead>
                  <TableHead>{t("workspace.moneysweep.label.amount")}</TableHead>
                  <TableHead>{t("feed.ms.col.stream")}</TableHead>
                  <TableHead>{t("field.status")}</TableHead>
                  <TableHead>{t("feed.ms.col.award")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell><span className="font-medium">{i.vendor_name || "—"}</span></TableCell>
                    <TableCell className="text-muted-foreground">{i.agency_name || "—"}</TableCell>
                    <TableCell className="font-mono-id text-xs">{fmtMoney(i.amount)}</TableCell>
                    <TableCell className="text-muted-foreground text-xs">{i.funding_stream}</TableCell>
                    <TableCell><StatusChip map={SYNC} value={i.sync_status} /></TableCell>
                    <TableCell>
                      {i.source_url
                        ? <a href={i.source_url} target="_blank" rel="noreferrer" className="text-status-info-fg flex items-center gap-1"><IdCode>{i.award_id}</IdCode><ExternalLink className="h-3 w-3" /></a>
                        : <IdCode>{i.award_id}</IdCode>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </TabsContent>

        <TabsContent value="staging">
          <StagingQueue
            items={staging}
            saving={saving}
            onSetStatus={setStatus}
            renderMeta={(it) => `${it.agency_name || "—"} · ${fmtMoney(it.amount)}`}
          />
        </TabsContent>

        <TabsContent value="sources">
          <SourceHealthPanel sources={sources} freshness={sourceFreshness} />
        </TabsContent>
      </Tabs>
    </div>
  );
}