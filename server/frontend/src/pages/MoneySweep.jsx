import React from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import MoneySweepFeedTab from "@/components/feed/MoneySweepFeedTab";
import MoneySweepLeaderboardsTab from "@/components/feed/MoneySweepLeaderboardsTab";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Banknote } from "lucide-react";
import { MODULES } from "@/lib/federation";
import { GENERIC_STATUS, SEVERITY, CONFIDENCE, REVIEW_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { formatCurrency } from "@/lib/format";
import { useT } from "@/i18n/useT";

const MODULE = MODULES.find((m) => m.name === "MoneySweep-PR");
const PROC_TYPES = ["Competitive", "Emergency", "SoleSource", "Grant", "Unknown", "Other"];
const FLAG_TYPES = ["DuplicateVendor", "UnusualAmount", "EmergencyPattern", "SoleSourcePattern", "MissingData", "RepeatedAward", "TimingAnomaly", "Other"];
const MONEYSWEEP_TABS = ["feed", "leaderboards", "contracts", "vendors", "flags", "sources"];

export default function MoneySweep() {
  const { t, locale } = useT();
  // Whole dollars stay whole; cents show when the record has them.
  const fmtMoney = (n) => formatCurrency(n, locale, "USD", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) || "—";
  // The tab is URL state, so /moneysweep?tab=sources deep-links the Monitor tab.
  const [params, setParams] = useSearchParams();
  const tab = MONEYSWEEP_TABS.includes(params.get("tab")) ? params.get("tab") : "feed";
  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next);
  };
  const contractFields = [
    { key: "contract_id", label: t("workspace.moneysweep.label.contract_id"), required: true },
    { key: "title", label: t("field.title"), required: true, full: true },
    { key: "agency", label: t("workspace.moneysweep.label.agency"), required: true },
    { key: "municipality", label: t("field.municipality") },
    { key: "vendor_id", label: t("workspace.moneysweep.label.vendor_id") },
    { key: "award_amount", label: t("workspace.moneysweep.label.award_amount"), type: "number" },
    { key: "award_date", label: t("workspace.moneysweep.label.award_date"), type: "date" },
    { key: "procurement_type", label: t("workspace.moneysweep.label.procurement"), type: "select", options: PROC_TYPES },
    { key: "funding_source", label: t("workspace.moneysweep.label.funding_source") },
    { key: "source_url", label: t("workspace.moneysweep.label.source_url"), full: true },
    { key: "status", label: t("field.status"), type: "select", options: ["New", "Reviewing", "Flagged", "Cleared", "Archived"], required: true },
    { key: "summary", label: t("field.summary"), type: "textarea" },
  ];
  const contractColumns = [
    { key: "contract_id", label: t("field.id"), render: (r) => <IdCode>{r.contract_id}</IdCode> },
    { key: "title", label: t("field.title"), render: (r) => <span className="font-medium">{r.title}</span> },
    { key: "agency", label: t("workspace.moneysweep.label.agency"), render: (r) => <span className="text-muted-foreground">{r.agency}</span> },
    { key: "award_amount", label: t("workspace.moneysweep.label.amount"), render: (r) => <span className="font-mono-id text-xs">{fmtMoney(r.award_amount)}</span> },
    { key: "procurement_type", label: t("workspace.moneysweep.label.procurement"), render: (r) => enumLabel(t, r.procurement_type) },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
  ];

  const vendorFields = [
    { key: "vendor_id", label: t("workspace.moneysweep.label.vendor_id"), required: true },
    { key: "name", label: t("field.name"), required: true, full: true },
    { key: "normalized_name", label: t("workspace.moneysweep.label.normalized_name"), required: true, full: true },
    { key: "municipality", label: t("field.municipality") },
    { key: "linked_contract_count", label: t("workspace.moneysweep.label.contract_count"), type: "number" },
    { key: "total_award_amount", label: t("workspace.moneysweep.label.total_awards"), type: "number" },
    { key: "review_status", label: t("workspace.moneysweep.label.review_status"), type: "select", options: ["Unreviewed", "Reviewing", "Reviewed", "NeedsFollowup"], required: true },
    { key: "risk_notes", label: t("workspace.moneysweep.label.risk_notes"), type: "textarea" },
  ];
  const vendorColumns = [
    { key: "vendor_id", label: t("field.id"), render: (r) => <IdCode>{r.vendor_id}</IdCode> },
    { key: "name", label: t("field.name"), render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "linked_contract_count", label: t("workspace.moneysweep.label.contracts") },
    { key: "total_award_amount", label: t("workspace.moneysweep.label.total"), render: (r) => <span className="font-mono-id text-xs">{fmtMoney(r.total_award_amount)}</span> },
    { key: "review_status", label: t("field.review"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.review_status} /> },
  ];

  const flagFields = [
    { key: "flag_id", label: t("workspace.moneysweep.label.flag_id"), required: true },
    { key: "contract_id", label: t("workspace.moneysweep.label.contract_id"), required: true },
    { key: "flag_type", label: t("workspace.moneysweep.label.flag_type"), type: "select", options: FLAG_TYPES, required: true },
    { key: "severity", label: t("field.severity"), type: "select", options: ["Low", "Medium", "High", "Critical"], required: true },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "review_status", label: t("workspace.moneysweep.label.review_status"), type: "select", options: ["Proposed", "Reviewing", "Accepted", "Rejected", "FalsePositive"], required: true },
    { key: "source_id", label: t("field.source_id") },
    { key: "rationale", label: t("field.rationale"), type: "textarea", required: true },
    { key: "false_positive_reason", label: t("workspace.moneysweep.label.false_positive_reason"), type: "textarea" },
  ];
  const flagColumns = [
    { key: "flag_id", label: t("field.id"), render: (r) => <IdCode>{r.flag_id}</IdCode> },
    { key: "contract_id", label: t("workspace.moneysweep.label.contract"), render: (r) => <IdCode>{r.contract_id}</IdCode> },
    { key: "flag_type", label: t("field.type"), render: (r) => <span className="font-medium">{enumLabel(t, r.flag_type)}</span> },
    { key: "severity", label: t("field.severity"), render: (r) => <StatusChip map={SEVERITY} value={r.severity} /> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "review_status", label: t("field.review"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.review_status} /> },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Banknote} />
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList className="mb-4 flex h-auto min-h-11 flex-wrap justify-center">
          <TabsTrigger value="feed" className="min-h-11">{t("workspace.moneysweep.tab.procurement_funding_feed")}</TabsTrigger>
          <TabsTrigger value="leaderboards" className="min-h-11">{t("workspace.moneysweep.tab.leaderboards")}</TabsTrigger>
          <TabsTrigger value="contracts" className="min-h-11">{t("workspace.moneysweep.tab.contracts")}</TabsTrigger>
          <TabsTrigger value="vendors" className="min-h-11">{t("workspace.moneysweep.tab.vendors")}</TabsTrigger>
          <TabsTrigger value="flags" className="min-h-11">{t("workspace.moneysweep.tab.anomaly_flags")}</TabsTrigger>
          <TabsTrigger value="sources" className="min-h-11">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="feed">
          <MoneySweepFeedTab />
        </TabsContent>
        <TabsContent value="leaderboards">
          <MoneySweepLeaderboardsTab />
        </TabsContent>
        <TabsContent value="contracts">
          <EntityLedger entityName="Contracts" fields={contractFields} columns={contractColumns}
            searchKeys={["title", "contract_id", "agency", "municipality"]}
            filterDefs={[{ key: "procurement_type", label: t("workspace.moneysweep.label.procurement"), options: PROC_TYPES }, { key: "status", label: t("field.status"), options: ["New", "Reviewing", "Flagged", "Cleared", "Archived"] }]}
            addLabel={t("workspace.moneysweep.new.contract")} editLabel={t("workspace.moneysweep.edit.contract")} emptyTitle={t("workspace.moneysweep.empty.contracts")} searchPlaceholder={t("workspace.moneysweep.search.contracts")} />
        </TabsContent>
        <TabsContent value="vendors">
          <EntityLedger entityName="Vendors" fields={vendorFields} columns={vendorColumns}
            searchKeys={["name", "vendor_id", "normalized_name", "municipality"]}
            filterDefs={[{ key: "review_status", label: t("field.review"), options: ["Unreviewed", "Reviewing", "Reviewed", "NeedsFollowup"] }]}
            addLabel={t("workspace.moneysweep.new.vendor")} editLabel={t("workspace.moneysweep.edit.vendor")} emptyTitle={t("workspace.moneysweep.empty.vendors")} searchPlaceholder={t("workspace.moneysweep.search.vendors")} />
        </TabsContent>
        <TabsContent value="flags">
          <EntityLedger entityName="AnomalyFlags" fields={flagFields} columns={flagColumns}
            searchKeys={["flag_id", "contract_id", "rationale"]}
            filterDefs={[{ key: "flag_type", label: t("field.type"), options: FLAG_TYPES }, { key: "severity", label: t("field.severity"), options: ["Low", "Medium", "High", "Critical"] }]}
            addLabel={t("workspace.moneysweep.new.flag")} editLabel={t("workspace.moneysweep.edit.flag")} emptyTitle={t("workspace.moneysweep.empty.anomaly_flags")}
            emptyDescription={t("workspace.moneysweep.empty.anomaly_flags_description")}
            searchPlaceholder={t("workspace.moneysweep.search.flags")} />
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="moneysweep-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}