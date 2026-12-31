import React from "react";
import { useT } from "@/i18n/useT";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import StatusChip from "@/components/shared/StatusChip";
import { MODULE_SHORT, TYPE_CHIP } from "@/lib/crossover-config";
import { TIER } from "@/lib/chips";
import { cn } from "@/lib/utils";

export default function CrossoverMatrix({ matrix, onSelectPair }) {
  const { t } = useT();
  return (
    <div className="rounded-xl border border-border bg-card shadow-sm overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("crossover.matrix.pair")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.total")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.verified")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.pending")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.contradicted")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.top_score")}</TableHead>
            <TableHead>{t("crossover.matrix.tier")}</TableHead>
            <TableHead>{t("crossover.matrix.type")}</TableHead>
            <TableHead className="text-right">{t("crossover.matrix.gaps")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {matrix.map((m) => (
            <TableRow
              key={m.key}
              className={cn("cursor-pointer", m.count === 0 && "opacity-50")}
              onClick={() => m.count > 0 && onSelectPair?.(m.key)}
            >
              <TableCell className="font-medium whitespace-nowrap">
                {MODULE_SHORT[m.a]} ↔ {MODULE_SHORT[m.b]}
              </TableCell>
              <TableCell className="text-right font-mono-id">{m.count}</TableCell>
              <TableCell className="text-right font-mono-id text-status-success-fg">{m.verified}</TableCell>
              <TableCell className="text-right font-mono-id text-status-info-fg">{m.pending}</TableCell>
              <TableCell className="text-right font-mono-id text-status-warning-fg">{m.contradicted}</TableCell>
              <TableCell className="text-right font-mono-id">{m.topScore || "—"}</TableCell>
              <TableCell>{m.dominantTier !== "—" ? <StatusChip map={TIER} value={m.dominantTier} /> : "—"}</TableCell>
              <TableCell>{m.commonType !== "—" ? <StatusChip map={TYPE_CHIP} value={m.commonType} /> : "—"}</TableCell>
              <TableCell className="text-right font-mono-id text-status-caution-fg">{m.gaps || "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}