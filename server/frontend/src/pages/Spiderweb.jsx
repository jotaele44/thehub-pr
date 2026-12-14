import React from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import ModuleMapTab from "@/components/shared/ModuleMapTab";
import IntelligenceWorkspace from "@/components/intelligence/IntelligenceWorkspace";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Network } from "lucide-react";
import { MODULES } from "@/lib/federation";
import { INTELLIGENCE_ADAPTERS } from "@/lib/intelligenceAdapters";
import { CONFIDENCE, SENSITIVITY, TIER, REVIEW_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

const MODULE = MODULES.find((m) => m.name === "Spiderweb-PR");
const NODE_TYPES = ["Program", "Case", "Source", "Organization", "Person", "Location", "Event", "Asset", "Vendor"];
const REL_TYPES = ["RelatedTo", "LocatedAt", "FundedBy", "OperatedBy", "ReportedBy", "CorrelatesWith", "Contradicts", "Supports", "DependsOn"];
const TIERS = ["T1", "T2", "T3", "T4"];
const SPIDERWEB_TABS = ["workspace", "nodes", "map", "edges", "sources"];

export default function Spiderweb() {
  const { t } = useT();
  // The tab is URL state, so /spiderweb?tab=sources deep-links the Monitor tab.
  const [params, setParams] = useSearchParams();
  const tab = SPIDERWEB_TABS.includes(params.get("tab")) ? params.get("tab") : "workspace";
  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next);
  };
  const nodeFields = [
    { key: "node_id", label: t("workspace.spiderweb.label.node_id"), required: true },
    { key: "label", label: t("workspace.spiderweb.label.label"), required: true, full: true },
    { key: "node_type", label: t("field.type"), type: "select", options: NODE_TYPES, required: true },
    { key: "municipality", label: t("field.municipality") },
    { key: "latitude", label: t("field.latitude"), type: "number" },
    { key: "longitude", label: t("field.longitude"), type: "number" },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "sensitivity", label: t("field.sensitivity"), type: "select", options: ["Public", "Internal", "Restricted"], required: true },
    { key: "summary", label: t("field.summary"), type: "textarea" },
  ];
  const nodeColumns = [
    { key: "node_id", label: t("field.id"), render: (r) => <IdCode>{r.node_id}</IdCode> },
    { key: "label", label: t("workspace.spiderweb.label.label"), render: (r) => <span className="font-medium">{r.label}</span> },
    { key: "node_type", label: t("field.type"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, r.node_type)}</span> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "sensitivity", label: t("field.sensitivity"), render: (r) => <StatusChip map={SENSITIVITY} value={r.sensitivity} /> },
  ];

  const edgeFields = [
    { key: "edge_id", label: t("workspace.spiderweb.label.edge_id"), required: true },
    { key: "source_node_id", label: t("workspace.spiderweb.label.source_node_id"), required: true },
    { key: "target_node_id", label: t("workspace.spiderweb.label.target_node_id"), required: true },
    { key: "relationship_type", label: t("workspace.spiderweb.label.relationship"), type: "select", options: REL_TYPES, required: true },
    { key: "evidence_tier", label: t("workspace.spiderweb.label.evidence_tier"), type: "select", options: TIERS, required: true },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: ["Proposed", "Reviewing", "Accepted", "Disputed", "Rejected"], required: true },
    { key: "sensitivity", label: t("field.sensitivity"), type: "select", options: ["Public", "Internal", "Restricted"], required: true },
    { key: "rationale", label: t("field.rationale"), type: "textarea", required: true },
  ];
  const edgeColumns = [
    { key: "edge_id", label: t("field.id"), render: (r) => <IdCode>{r.edge_id}</IdCode> },
    { key: "source_node_id", label: t("workspace.spiderweb.label.source"), render: (r) => <IdCode>{r.source_node_id}</IdCode> },
    { key: "target_node_id", label: t("workspace.spiderweb.label.target"), render: (r) => <IdCode>{r.target_node_id}</IdCode> },
    { key: "relationship_type", label: t("workspace.spiderweb.label.relationship"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, r.relationship_type)}</span> },
    { key: "evidence_tier", label: t("field.tier"), render: (r) => <StatusChip map={TIER} value={r.evidence_tier} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.status} /> },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Network} />
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList className="mb-4 flex h-auto flex-wrap justify-center">
          <TabsTrigger value="workspace">{t("workspace.tab.workspace")}</TabsTrigger>
          <TabsTrigger value="nodes">{t("workspace.spiderweb.tab.graph_nodes")}</TabsTrigger>
          <TabsTrigger value="map">{t("workspace.tab.map")}</TabsTrigger>
          <TabsTrigger value="edges">{t("workspace.spiderweb.tab.graph_edges")}</TabsTrigger>
          <TabsTrigger value="sources">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="workspace">
          <IntelligenceWorkspace adapter={INTELLIGENCE_ADAPTERS.spiderweb} />
        </TabsContent>
        <TabsContent value="nodes">
          <EntityLedger entityName="GraphNodes" fields={nodeFields} columns={nodeColumns}
            searchKeys={["label", "node_id", "municipality"]}
            filterDefs={[{ key: "node_type", label: t("field.type"), options: NODE_TYPES }, { key: "confidence", label: t("field.confidence"), options: ["Low", "Medium", "High"] }]}
            addLabel={t("workspace.spiderweb.new.node")} editLabel={t("workspace.spiderweb.edit.node")} emptyTitle={t("workspace.spiderweb.empty.nodes")} searchPlaceholder={t("workspace.spiderweb.search.nodes")} />
        </TabsContent>
        <TabsContent value="map">
          <ModuleMapTab
            entityName="GraphNodes"
            buildPoint={(r) => ({
              id: r.id,
              lat: r.latitude,
              lon: r.longitude,
              title: r.label,
              subtitle: [r.node_type, r.municipality].filter(Boolean).join(" · "),
            })}
          />
        </TabsContent>
        <TabsContent value="edges">
          <EntityLedger entityName="GraphEdges" fields={edgeFields} columns={edgeColumns}
            searchKeys={["edge_id", "source_node_id", "target_node_id", "rationale"]}
            filterDefs={[{ key: "relationship_type", label: t("workspace.spiderweb.label.relationship"), options: REL_TYPES }, { key: "evidence_tier", label: t("field.tier"), options: TIERS }]}
            addLabel={t("workspace.spiderweb.new.edge")} editLabel={t("workspace.spiderweb.edit.edge")} emptyTitle={t("workspace.spiderweb.empty.edges")} searchPlaceholder={t("workspace.spiderweb.search.edges")} />
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="spiderweb-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
