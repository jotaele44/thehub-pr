import React from "react";
import { Info } from "lucide-react";
import StatusChip from "@/components/shared/StatusChip";
import { MANAGER_GATE_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

// Readiness gates, rendered exactly as the evaluator computed them.
//
// This panel has no control that changes a status, because there is no such
// control anywhere: status is derived from signed receipts server-side. An
// operator's note is displayed as commentary next to the machine verdict, never
// in place of it -- which is the point of gate binding.
export default function GateStatusPanel({ evidence }) {
  const { t } = useT();
  if (!evidence?.gates?.length) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('ops.gates.empty')}
      </p>
    );
  }

  // A gate list means nothing without the scope it was measured against, so the
  // profile is stated above the gates rather than left for the reader to infer.
  // Omitting it is how a slice-scoped result gets read as a federation-wide one.
  const otherProfiles = Object.entries(evidence.additional_profiles || {});

  return (
    <div className="space-y-2" data-testid="gate-panel">
      {evidence.profile_id && (
        <div className="rounded-lg border border-border bg-muted/40 p-3" data-testid="gate-profile">
          <p className="text-sm font-medium">
            {t('ops.gates.scope')} <span className="font-mono">{evidence.profile_id}</span>
          </p>
          {evidence.profile_scope && (
            <p className="text-xs text-muted-foreground mt-1">{evidence.profile_scope}</p>
          )}
          {otherProfiles.map(([profileId, profile]) => (
            <p key={profileId} className="text-xs text-muted-foreground mt-1.5">
              {t('ops.gates.also')} <span className="font-mono">{profileId}</span>:{" "}
              {Object.entries(profile.summary || {})
                .map(([status, count]) => `${count} ${enumLabel(t, status).replace(/_/g, " ")}`)
                .join(", ")}
            </p>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t('ops.gates.derived_note')}
      </p>
      <ul className="divide-y divide-border rounded-lg border border-border">
        {evidence.gates.map((gate) => (
          <li key={gate.gate_id} className="p-3" data-gate-id={gate.gate_id}>
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="min-w-0">
                <p className="text-sm font-medium font-mono break-all">{gate.gate_id}</p>
                {gate.requirement && (
                  <p className="text-xs text-muted-foreground mt-0.5">{gate.requirement}</p>
                )}
              </div>
              <StatusChip map={MANAGER_GATE_STATUS} value={gate.status} />
            </div>

            {gate.status_reason && (
              <p className="text-xs text-muted-foreground mt-1.5">{gate.status_reason}</p>
            )}

            {gate.derived_from?.length > 0 && (
              <p className="text-[11px] text-muted-foreground mt-1.5 font-mono">
                {t(gate.derived_from.length === 1 ? 'ops.gates.receipts.one' : 'ops.gates.receipts.other', { n: gate.derived_from.length })}{" "}
                {gate.derived_from.map((source) => source.receipt_sha256.slice(0, 8)).join(", ")}
              </p>
            )}

            {gate.attested_by?.length > 0 && (
              <p className="text-[11px] text-muted-foreground mt-1.5 font-mono">
                {t(gate.attested_by.length === 1 ? 'ops.gates.attestations.one' : 'ops.gates.attestations.other', { n: gate.attested_by.length })}{" "}
                {gate.attested_by
                  .map((source) => `${source.attestation_id} (${source.result})`)
                  .join(", ")}
              </p>
            )}

            {gate.annotations?.map((annotation) => (
              <p
                key={`${annotation.author}-${annotation.recorded_at}`}
                className="text-[11px] text-muted-foreground mt-1.5 flex items-start gap-1"
              >
                <Info className="h-3 w-3 mt-0.5 shrink-0" />
                <span>
                  <span className="font-medium">{annotation.author}</span> {t('ops.gates.note_not_evidence')}{" "}
                  {annotation.note}
                </span>
              </p>
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
