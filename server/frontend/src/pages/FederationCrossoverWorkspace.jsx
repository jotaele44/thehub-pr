import React from "react";
import { useT } from "@/i18n/useT";
import { useCrossover } from "@/hooks/useCrossover";
import { exportCrossoversCsv } from "@/lib/crossover-export";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import CrossoverSummary from "@/components/crossover/CrossoverSummary";
import CrossoverMatrix from "@/components/crossover/CrossoverMatrix";
import CrossoverFilters from "@/components/crossover/CrossoverFilters";
import CrossoverCard from "@/components/crossover/CrossoverCard";
import PairPanel from "@/components/crossover/PairPanel";
import ConvergenceView from "@/components/crossover/ConvergenceView";
import IlapPanel from "@/components/crossover/IlapPanel";
import EmptyState from "@/components/shared/EmptyState";
import { GitCompareArrows, Download, Search, AlertTriangle } from "lucide-react";

export default function FederationCrossoverWorkspace() {
  const { t } = useT();
  const cx = useCrossover();
  const { isLoading, isError, filtered, crossovers, ilapNodes, summary, matrix, municipalities, agencies, vendorsList, filters, setFilters, resetFilters } = cx;

  return (
    <div>
      <PageHeader
        icon={GitCompareArrows}
        title={t("crossover.title")}
        description={t("crossover.description")}
        actions={
          <Button variant="outline" size="sm" onClick={() => exportCrossoversCsv(filtered)} disabled={!filtered.length}>
            <Download className="h-4 w-4 mr-2" aria-hidden="true" /> {t("crossover.export_csv")}
          </Button>
        }
      />

      {isError ? (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 flex items-start gap-3">
          <AlertTriangle className="h-5 w-5 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-sm font-medium text-destructive">{t("crossover.load_failed")}</p>
            <p className="text-xs text-muted-foreground mt-1">{t("crossover.load_failed_body")}</p>
          </div>
        </div>
      ) : isLoading ? (
        <p role="status" className="text-sm text-muted-foreground p-6 text-center">{t("crossover.computing")}</p>
      ) : (
        <div className="space-y-6">
          <CrossoverSummary summary={summary} />

          <div className="rounded-xl border border-border bg-card/50 p-3">
            <CrossoverFilters filters={filters} setFilters={setFilters} resetFilters={resetFilters} municipalities={municipalities} agencies={agencies} vendorsList={vendorsList} />
          </div>

          <Tabs defaultValue="matrix">
            <TabsList>
              <TabsTrigger value="matrix">{t("crossover.tab.matrix")}</TabsTrigger>
              <TabsTrigger value="pairs">{t("crossover.tab.pairs")}</TabsTrigger>
              <TabsTrigger value="convergence">{t("crossover.tab.convergence", { count: summary.multiModule })}</TabsTrigger>
              <TabsTrigger value="ilap">{t("crossover.tab.ilap", { count: ilapNodes.length })}</TabsTrigger>
              <TabsTrigger value="all">{t("crossover.tab.all", { count: filtered.length })}</TabsTrigger>
            </TabsList>

            <TabsContent value="matrix" className="mt-4">
              <CrossoverMatrix matrix={matrix} onSelectPair={(key) => setFilters((f) => ({ ...f, pair: key }))} />
              <p className="text-xs text-muted-foreground mt-2">{t("crossover.matrix_hint")}</p>
            </TabsContent>

            <TabsContent value="pairs" className="mt-4">
              <PairPanel crossovers={crossovers} />
            </TabsContent>

            <TabsContent value="convergence" className="mt-4">
              <ConvergenceView crossovers={crossovers} />
            </TabsContent>

            <TabsContent value="ilap" className="mt-4">
              <IlapPanel ilapNodes={ilapNodes} />
            </TabsContent>

            <TabsContent value="all" className="mt-4">
              {filtered.length === 0 ? (
                <EmptyState
                  icon={Search}
                  title={t("crossover.no_match")}
                  description={t("crossover.no_match_body")}
                />
              ) : (
                <div className="grid md:grid-cols-2 gap-3">
                  {filtered.map((c) => <CrossoverCard key={c.crossover_id} c={c} />)}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}