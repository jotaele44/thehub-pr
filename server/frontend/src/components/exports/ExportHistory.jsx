import React from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import EmptyState from "@/components/shared/EmptyState";
import { EXPORTS_STATUS } from "@/lib/export-config";
import { SENSITIVITY } from "@/lib/chips";
import { History } from "lucide-react";
import { formatDateTime } from "@/lib/format";
import { useT } from "@/i18n/useT";

// Recorded export ledger — provenance trail of who exported what, when.
export default function ExportHistory({ records }) {
  const { t, locale } = useT();
  if (!records.length) {
    return (
      <EmptyState
        icon={History}
        title={t("exports.history.empty")}
        description={t("exports.history.empty_description")}
      />
    );
  }

  return (
    <div className="rounded-lg border border-border overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("exports.col.id")}</TableHead>
            <TableHead>{t("exports.col.ledger")}</TableHead>
            <TableHead>{t("exports.col.format")}</TableHead>
            <TableHead>{t("exports.col.records")}</TableHead>
            <TableHead>{t("field.sensitivity")}</TableHead>
            <TableHead>{t("field.status")}</TableHead>
            <TableHead>{t("exports.col.generated")}</TableHead>
            <TableHead>{t("exports.col.by")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {records.map((r) => (
            <TableRow key={r.id || r.export_id}>
              <TableCell><IdCode>{r.export_id}</IdCode></TableCell>
              <TableCell className="text-xs">{r.ledger} <span className="text-muted-foreground">· {r.module}</span></TableCell>
              <TableCell className="text-xs">{r.export_format}</TableCell>
              <TableCell className="text-xs">{r.record_count}</TableCell>
              <TableCell><StatusChip map={SENSITIVITY} value={r.sensitivity_max} /></TableCell>
              <TableCell><StatusChip map={EXPORTS_STATUS} value={r.status} /></TableCell>
              <TableCell className="text-xs text-muted-foreground">{formatDateTime(r.generated_at, locale) || "—"}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{r.generated_by || "—"}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}