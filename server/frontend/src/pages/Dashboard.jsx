import React, { useMemo } from "react";
import { useEntityData } from "@/hooks/useEntityData";
import PageHeader from "@/components/shared/PageHeader";
import StatCard from "@/components/shared/StatCard";
import ModuleGrid from "@/components/dashboard/ModuleGrid";
import TaskRollup from "@/components/dashboard/TaskRollup";
import ProgramTaskChart from "@/components/dashboard/ProgramTaskChart";
import VerificationGatePanel from "@/components/dashboard/VerificationGatePanel";
import ConfidenceTrendChart from "@/components/dashboard/ConfidenceTrendChart";
import CaseEvidenceTimeline from "@/components/dashboard/CaseEvidenceTimeline";
import ImmediateReviewQueue from "@/components/dashboard/ImmediateReviewQueue";
import GovernanceAlertsPanel from "@/components/dashboard/GovernanceAlertsPanel";
import ProgramTimeline from "@/components/ProgramTimeline";
import RiskHeatmap from "@/components/dashboard/RiskHeatmap";
import StatusChip from "@/components/shared/StatusChip";
import { GATE_STATUS } from "@/lib/chips";
import { isTaskOpen } from "@/lib/task-utils";
import { LayoutDashboard, FileStack, BookOpen, ListChecks, ShieldCheck, GitBranch, Lock } from "lucide-react";
import { Link } from "react-router-dom";
import { useT } from "@/i18n/useT";

// `title`, `detail` and `category` are message keys; the phase is the stored
// value the timeline sorts and colours by.
const PROGRAM_TIMELINE = [
  { id:"hub-receipts", phase:"NOW", title:"dashboard.timeline.receipts.title", detail:"dashboard.timeline.receipts.detail", category:"dashboard.category.federation", href:"/activity" },
  { id:"hub-freshness", phase:"NEXT", title:"dashboard.timeline.freshness.title", detail:"dashboard.timeline.freshness.detail", category:"dashboard.category.provenance", href:"/source-monitor" },
  { id:"hub-contradictions", phase:"NEXT", title:"dashboard.timeline.contradictions.title", detail:"dashboard.timeline.contradictions.detail", category:"dashboard.category.evidence", href:"/cases" },
  { id:"hub-pipeline", phase:"QUEUED", title:"dashboard.timeline.pipeline.title", detail:"dashboard.timeline.pipeline.detail", category:"dashboard.category.pipeline", href:"/tasks" },
  { id:"hub-freeze", phase:"BLOCKED", title:"dashboard.timeline.freeze.title", detail:"dashboard.timeline.freeze.detail", category:"dashboard.category.certification", href:"/gates" },
];

export default function Dashboard() {
  const { t } = useT();
  const timeline = useMemo(
    () => PROGRAM_TIMELINE.map((item) => ({ ...item, title: t(item.title), detail: t(item.detail), category: t(item.category) })),
    [t],
  );
  const { rows: programs } = useEntityData("Programs");
  const { rows: cases } = useEntityData("UnifiedCases");
  const { rows: sources } = useEntityData("UnifiedSources");
  const { rows: tasks } = useEntityData("FederationTasks");
  const { rows: gates } = useEntityData("ValidationGates");

  const openTasks = tasks.filter((t) => isTaskOpen(t.status)).length;
  const passedGates = gates.filter((g) => g.status === "Passed").length;
  const blockingOpen = gates.filter((g) => g.blocking && g.status !== "Passed").length;
  const syncReady = programs.filter((p) => p.github_sync_status === "Ready" || p.github_sync_status === "Connected").length;

  return (
    <div>
      <PageHeader
        icon={LayoutDashboard}
        title={t("dashboard.title")}
        description={t("dashboard.description")}
      />

      <div className="mb-6">
        <ProgramTimeline producerId="thehub-pr" items={timeline} />
      </div>

      <div className="mb-6">
        <ConfidenceTrendChart />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label={t("dashboard.stat.cases")} value={cases.length} icon={FileStack} />
        <StatCard label={t("dashboard.stat.sources")} value={sources.length} icon={BookOpen} />
        <StatCard label={t("dashboard.stat.open_tasks")} value={openTasks} icon={ListChecks} />
        <StatCard label={t("dashboard.stat.gates_passed")} value={`${passedGates}/${gates.length || 0}`} icon={ShieldCheck} accent="text-status-success-fg" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
        <div className="lg:col-span-2 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-2 mb-1">
            <Lock className="h-4 w-4 text-status-warning-fg" />
            <h3 className="text-sm font-semibold">{t("dashboard.readiness.title")}</h3>
          </div>
          <p className="text-xs text-muted-foreground mb-4">{t("dashboard.readiness.description")}</p>
          <div className="flex items-center gap-6">
            <div>
              <div className="text-2xl font-semibold font-mono-id text-foreground">{blockingOpen}</div>
              <div className="text-xs text-muted-foreground">{t("dashboard.readiness.blocking_open")}</div>
            </div>
            <div>
              <div className="text-2xl font-semibold font-mono-id text-foreground">{syncReady}</div>
              <div className="text-xs text-muted-foreground">{t("dashboard.readiness.sync_ready")}</div>
            </div>
            <Link to="/gates" className="ml-auto text-xs text-status-info-fg hover:underline flex items-center gap-1">
              <GitBranch className="h-3.5 w-3.5" /> {t("dashboard.readiness.review")}
            </Link>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold mb-3">{t("dashboard.recent_gates")}</h3>
          <div className="space-y-2">
            {gates.slice(0, 4).map((g) => (
              <div key={g.id} className="flex items-center justify-between text-xs">
                <span className="truncate text-muted-foreground mr-2">{g.gate_name}</span>
                <StatusChip map={GATE_STATUS} value={g.status} />
              </div>
            ))}
            {!gates.length && <p className="text-xs text-muted-foreground">{t("dashboard.no_gates")}</p>}
          </div>
        </div>
      </div>

      <div className="mb-8">
        <ImmediateReviewQueue />
      </div>

      <div className="mb-8">
        <GovernanceAlertsPanel />
      </div>

      <div className="mb-8">
        <RiskHeatmap />
      </div>

      <VerificationGatePanel />

      <h2 className="text-sm font-semibold text-foreground mb-3 uppercase tracking-wide">{t("dashboard.section.timeline")}</h2>
      <div className="mb-8">
        <CaseEvidenceTimeline />
      </div>

      <h2 className="text-sm font-semibold text-foreground mb-3 uppercase tracking-wide">{t("dashboard.section.tasks")}</h2>
      <div className="mb-6">
        <ProgramTaskChart />
      </div>
      <div className="mb-8">
        <TaskRollup />
      </div>

      <h2 className="text-sm font-semibold text-foreground mb-3 uppercase tracking-wide">{t("dashboard.section.modules")}</h2>
      <ModuleGrid programs={programs} />
    </div>
  );
}