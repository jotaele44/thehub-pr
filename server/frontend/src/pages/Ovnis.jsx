import React from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Radar } from "lucide-react";
import { ReportsWorkspace, ShowLog } from "@/components/research/OvnisResearchTabs";
import { MODULES } from "@/lib/federation";
import { CONFIDENCE, REVIEW_STATUS, VERIFICATION, GENERIC_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const MODULE = MODULES.find((m) => m.name === "Ovnis-PR");
const OVNIS_TABS = ["patterns", "witness", "reports", "showlog", "sources"];
const PATTERN_TYPES = ["Light", "Object", "Formation", "Maneuver", "Sound", "Electromagnetic", "RepeatedLocation", "TimeCluster", "Other"];

export default function Ovnis() {
  const { t } = useT();
  // The tab is URL state, so /ovnis?tab=reports deep-links the reports workspace.
  const [params, setParams] = useSearchParams();
  const tab = OVNIS_TABS.includes(params.get("tab")) ? params.get("tab") : "patterns";
  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next);
  };
  const patternFields = [
    { key: "pattern_id", label: t("workspace.ovnis.label.pattern_id"), required: true },
    { key: "linked_case_id", label: t("workspace.ovnis.label.linked_case_id"), required: true },
    { key: "pattern_type", label: t("workspace.ovnis.label.pattern_type"), type: "select", options: PATTERN_TYPES, required: true },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: ["Proposed", "Reviewing", "Accepted", "Disputed", "Rejected"], required: true },
    { key: "source_id", label: t("field.source_id") },
    { key: "description", label: t("field.description"), type: "textarea" },
  ];
  const patternColumns = [
    { key: "pattern_id", label: t("field.id"), render: (r) => <IdCode>{r.pattern_id}</IdCode> },
    { key: "pattern_type", label: t("field.type"), render: (r) => <span className="font-medium">{enumLabel(t, r.pattern_type)}</span> },
    { key: "linked_case_id", label: t("workspace.ovnis.label.case"), render: (r) => <IdCode>{r.linked_case_id}</IdCode> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.status} /> },
  ];

  const witnessFields = [
    { key: "witness_report_id", label: t("workspace.ovnis.label.report_id"), required: true },
    { key: "linked_case_id", label: t("workspace.ovnis.label.linked_case_id"), required: true },
    { key: "witness_count", label: t("workspace.ovnis.label.witness_count"), type: "number" },
    { key: "privacy_status", label: t("workspace.ovnis.label.privacy_status"), type: "select", options: ["Sanitized", "Restricted", "Excluded"], required: true },
    { key: "verification_status", label: t("field.verification"), type: "select", options: ["Unreviewed", "Verified", "Disputed", "Rejected"], required: true },
    { key: "testimony_summary", label: t("workspace.ovnis.label.sanitized_testimony_summary"), type: "textarea" },
  ];
  const witnessColumns = [
    { key: "witness_report_id", label: t("field.id"), render: (r) => <IdCode>{r.witness_report_id}</IdCode> },
    { key: "linked_case_id", label: t("workspace.ovnis.label.case"), render: (r) => <IdCode>{r.linked_case_id}</IdCode> },
    { key: "witness_count", label: t("workspace.ovnis.label.witnesses") },
    { key: "privacy_status", label: t("workspace.ovnis.label.privacy"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.privacy_status} /> },
    { key: "verification_status", label: t("field.verification"), render: (r) => <StatusChip map={VERIFICATION} value={r.verification_status} /> },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Radar} />
      <div className="mb-4 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
        {t("workspace.ovnis.notice")}
      </div>
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="patterns">{t("workspace.ovnis.tab.pattern_observations")}</TabsTrigger>
          <TabsTrigger value="witness">{t("workspace.ovnis.tab.witness_reports")}</TabsTrigger>
          <TabsTrigger value="reports">{t("workspace.ovnis.tab.reports")}</TabsTrigger>
          <TabsTrigger value="showlog">{t("workspace.ovnis.tab.show_log")}</TabsTrigger>
          <TabsTrigger value="sources">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="patterns">
          <EntityLedger entityName="PatternObservations" fields={patternFields} columns={patternColumns}
            searchKeys={["pattern_id", "linked_case_id", "description"]}
            filterDefs={[{ key: "pattern_type", label: t("field.type"), options: PATTERN_TYPES }, { key: "confidence", label: t("field.confidence"), options: ["Low", "Medium", "High"] }]}
            addLabel={t("workspace.ovnis.new.pattern")} editLabel={t("workspace.ovnis.edit.pattern")} emptyTitle={t("workspace.ovnis.empty.patterns")} searchPlaceholder={t("workspace.ovnis.search.patterns")} />
        </TabsContent>
        <TabsContent value="witness">
          <EntityLedger entityName="WitnessReports" fields={witnessFields} columns={witnessColumns}
            searchKeys={["witness_report_id", "linked_case_id"]}
            filterDefs={[{ key: "privacy_status", label: t("workspace.ovnis.label.privacy"), options: ["Sanitized", "Restricted", "Excluded"] }, { key: "verification_status", label: t("field.verification"), options: ["Unreviewed", "Verified", "Disputed", "Rejected"] }]}
            addLabel={t("workspace.ovnis.new.report")} editLabel={t("workspace.ovnis.edit.report")} emptyTitle={t("workspace.ovnis.empty.witness_reports")}
            emptyDescription={t("workspace.ovnis.empty.witness_reports_description")}
            searchPlaceholder={t("workspace.ovnis.search.reports")} />
        </TabsContent>
        <TabsContent value="reports">
          <ReportsWorkspace />
        </TabsContent>
        <TabsContent value="showlog">
          <ShowLog />
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="ovnis-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}