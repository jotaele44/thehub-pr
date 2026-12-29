import React from "react";
import { Lock } from "lucide-react";
import StatusChip from "@/components/shared/StatusChip";
import { INTEGRATION_STATUS } from "@/lib/chips";
import { useT } from "@/i18n/useT";

export default function SyncBlockCard({ github }) {
  const { t } = useT();
  return (
    <div className="rounded-xl border border-status-danger/30 bg-status-danger/5 p-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-widest text-status-danger-fg">
          <Lock className="h-3.5 w-3.5" aria-hidden="true" /> {t("transition.sync.title")}
        </h2>
        <StatusChip map={INTEGRATION_STATUS} value={github?.status || "Blocked"} />
      </div>
      <p className="text-sm text-foreground">
        {github?.blocking_reason || t("transition.sync.default_reason")}
      </p>
      {github?.next_action && (
        <p className="text-xs text-muted-foreground mt-2">{t("transition.sync.next_action", { action: github.next_action })}</p>
      )}
    </div>
  );
}