import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { federation } from "@/api/federationClient";
import { Signpost, RefreshCw, Download, ExternalLink, MapPin, FlaskConical } from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import StatCard from "@/components/shared/StatCard";
import EmptyState from "@/components/shared/EmptyState";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/use-toast";
import { useT } from "@/i18n/useT";
import { formatCurrency } from "@/lib/format";

const money = (amount, locale, currency) => formatCurrency(Number(amount) || 0, locale, currency || "USD");

function SignCard({ sign, onPreview }) {
  const { t, locale } = useT();
  const total = money(sign.total_amount, locale, sign.currency);
  return (
    <Card className="min-w-0 p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-foreground [overflow-wrap:anywhere]">{sign.title}</h2>
            {sign.synthetic && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-status-caution-fg/40 text-[11px] text-status-caution-fg">
                <FlaskConical className="h-3 w-3" aria-hidden="true" /> {t("signs.synthetic")}
              </span>
            )}
          </div>
          {sign.location && (
            <p className="text-sm text-muted-foreground flex items-center gap-1 mt-0.5">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {sign.location}
            </p>
          )}
        </div>
        <div className="text-right shrink-0">
          <div className="text-xs text-muted-foreground uppercase tracking-wide">{t("signs.total")}</div>
          <div className="text-lg font-semibold font-mono-id text-foreground">{total}</div>
        </div>
      </div>

      <ul className="flex flex-col gap-1.5">
        {sign.contributions.map((c) => (
          <li key={c.award_id} className="flex items-center justify-between text-sm border-t border-border pt-1.5">
            <div className="min-w-0">
              <div className="font-medium text-foreground truncate">{c.agency_name}</div>
              {c.officials.length > 0 && (
                <div className="text-xs text-muted-foreground truncate">
                  {c.officials.map((o) => o.name + (o.role ? ` (${o.role})` : "")).join(", ")}
                </div>
              )}
            </div>
            <span className="font-mono-id text-foreground shrink-0 ml-3">{money(c.amount, locale, c.currency)}</span>
          </li>
        ))}
      </ul>

      <div className="flex items-center gap-2 mt-1">
        <Button variant="secondary" size="sm" onClick={() => onPreview(sign)}>
          <ExternalLink className="h-4 w-4 mr-1.5" aria-hidden="true" /> {t("signs.preview")}
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <a href={federation.projectSigns.htmlUrl(sign.project_id)} download={`${sign.project_id}.html`}>
            <Download className="h-4 w-4 mr-1.5" aria-hidden="true" /> {t("signs.download")}
          </a>
        </Button>
      </div>
    </Card>
  );
}

export default function ProjectSigns() {
  const qc = useQueryClient();
  const { t, locale } = useT();
  const [preview, setPreview] = useState(null);
  const [generating, setGenerating] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["ProjectSigns"],
    queryFn: () => federation.projectSigns.list(),
    initialData: { count: 0, signs: [] },
  });

  const signs = data?.signs || [];
  const syntheticCount = signs.filter((s) => s.synthetic).length;

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const result = await federation.projectSigns.generate(true);
      await qc.invalidateQueries({ queryKey: ["ProjectSigns"] });
      toast({
        title: t("signs.generated_title"),
        description: result.count === 1
          ? t("signs.generated_body.one", { count: result.count })
          : t("signs.generated_body.other", { count: result.count }),
      });
    } catch (err) {
      toast({
        title: t("signs.generate_failed"),
        description: err?.message || t("signs.request_failed"),
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <PageHeader
        icon={Signpost}
        title={t("signs.title")}
        description={t("signs.description")}
        actions={
          <Button onClick={handleGenerate} disabled={generating}>
            <RefreshCw className={`h-4 w-4 mr-2 ${generating ? "animate-spin" : ""}`} aria-hidden="true" />
            {generating ? t("signs.generating") : t("signs.generate")}
          </Button>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-6">
        <StatCard label={t("signs.stat.projects")} value={signs.length} icon={Signpost} />
        <StatCard
          label={t("signs.stat.total")}
          value={money(signs.reduce((sum, s) => sum + (Number(s.total_amount) || 0), 0), locale)}
        />
        <StatCard label={t("signs.synthetic")} value={syntheticCount} icon={FlaskConical}
          alert={syntheticCount > 0} accent={syntheticCount > 0 ? "text-status-caution-fg" : "text-foreground"} />
      </div>

      {isLoading ? (
        <EmptyState icon={Signpost} title={t("signs.loading")} />
      ) : isError ? (
        <EmptyState icon={Signpost} title={t("signs.load_failed")}
          description={t("signs.load_failed_body")} />
      ) : signs.length === 0 ? (
        <EmptyState
          icon={Signpost}
          title={t("signs.empty")}
          description={t("signs.empty_body")}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {signs.map((sign) => (
            <SignCard key={sign.project_id} sign={sign} onPreview={setPreview} />
          ))}
        </div>
      )}

      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{preview?.title} — {preview?.location}</DialogTitle>
          </DialogHeader>
          {preview && (
            <iframe
              title={t("signs.preview_frame", { title: preview.title })}
              src={federation.projectSigns.htmlUrl(preview.project_id)}
              className="w-full rounded-lg border border-border"
              style={{ height: "70vh" }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
