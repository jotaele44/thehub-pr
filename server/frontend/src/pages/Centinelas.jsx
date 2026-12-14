import React from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import ModuleMapTab from "@/components/shared/ModuleMapTab";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Radio } from "lucide-react";
import { MODULES, REGIONS } from "@/lib/federation";
import { GENERIC_STATUS, CONFIDENCE } from "@/lib/chips";
import { useT } from "@/i18n/useT";

const MODULE = MODULES.find((m) => m.name === "Centinelas-PR");
const MATTER_STATUSES = ["New", "Reviewing", "Routed", "Officialized", "Dismissed"];
const ROUTE_TARGETS = ["MoneySweep-PR", "Spiderweb-PR", "AguaYLuz-PR", "Ovnis-PR", "Skywatcher-PR", "Hub"];
const CENTINELAS_TABS = ["matters", "map", "sources"];

export default function Centinelas() {
  const { t } = useT();
  // The tab is URL state, so /centinelas?tab=sources deep-links the Monitor tab.
  const [params, setParams] = useSearchParams();
  const tab = CENTINELAS_TABS.includes(params.get("tab")) ? params.get("tab") : "matters";
  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next);
  };
  const matterFields = [
    { key: "matter_id", label: t("workspace.centinelas.label.matter_id"), required: true },
    { key: "title", label: t("field.title"), required: true, full: true },
    { key: "entity_type", label: t("field.type") },
    { key: "municipality", label: t("field.municipality") },
    { key: "region", label: t("field.region"), type: "select", options: REGIONS },
    { key: "routed_to", label: t("workspace.centinelas.label.routed_to"), type: "select", options: ROUTE_TARGETS },
    { key: "source_id", label: t("field.source_id") },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: MATTER_STATUSES, required: true },
    { key: "summary", label: t("field.summary"), type: "textarea" },
  ];
  const matterColumns = [
    { key: "matter_id", label: t("field.id"), render: (r) => <IdCode>{r.matter_id}</IdCode> },
    { key: "title", label: t("field.title"), render: (r) => <span className="font-medium">{r.title}</span> },
    { key: "municipality", label: t("field.municipality") },
    { key: "routed_to", label: t("workspace.centinelas.label.routed_to"), render: (r) => <span className="text-muted-foreground">{r.routed_to}</span> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Radio} />
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="matters">{t("workspace.centinelas.tab.public_matters")}</TabsTrigger>
          <TabsTrigger value="map">{t("workspace.tab.map")}</TabsTrigger>
          <TabsTrigger value="sources">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="matters">
          <EntityLedger entityName="PublicMatters" fields={matterFields} columns={matterColumns}
            searchKeys={["title", "matter_id", "municipality"]}
            filterDefs={[{ key: "status", label: t("field.status"), options: MATTER_STATUSES }, { key: "confidence", label: t("field.confidence"), options: ["Low", "Medium", "High"] }]}
            addLabel={t("workspace.centinelas.new.matter")} editLabel={t("workspace.centinelas.edit.matter")} emptyTitle={t("workspace.centinelas.empty.public_matters")}
            emptyDescription={t("workspace.centinelas.empty.public_matters_description")}
            searchPlaceholder={t("workspace.centinelas.search.matters")} />
        </TabsContent>
        <TabsContent value="map">
          <ModuleMapTab
            entityName="PublicMatters"
            buildPoint={(r) => ({
              id: r.id,
              lat: r.latitude,
              lon: r.longitude,
              title: r.title || r.name,
              subtitle: [r.entity_type, r.municipality].filter(Boolean).join(" · "),
            })}
          />
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="centinelas-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
