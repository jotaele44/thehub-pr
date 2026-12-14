import React, { Suspense, lazy } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import ModuleMapTab from "@/components/shared/ModuleMapTab";
import IntelligenceWorkspace from "@/components/intelligence/IntelligenceWorkspace";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Plane } from "lucide-react";
import { MODULES, REGIONS } from "@/lib/federation";
import { INTELLIGENCE_ADAPTERS } from "@/lib/intelligenceAdapters";
import { GENERIC_STATUS, CONFIDENCE, REVIEW_STATUS } from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { useT } from "@/i18n/useT";

// The Sky workspace pulls in the astronomy engine, so it loads only when its tab is opened.
const SkyWorkspace = lazy(() => import("@/components/sky/SkyWorkspace"));

const MODULE = MODULES.find((m) => m.name === "Skywatcher-PR");
// The view is URL state: /skywatcher?view=sky opens the Sky workspace (with ?lat&lon&elev&tz&t for the observer and
// the time); the Workspace tab stays the default, so existing /skywatcher links keep working.
const SKYWATCHER_VIEWS = ["workspace", "sky", "events", "map", "corr", "sources"];
const SKY_PARAMS = ["lat", "lon", "elev", "tz", "t"];
const EVENT_TYPES = ["Aviation", "Launch", "Satellite", "Drone", "MilitaryExercise", "WeatherBalloon", "SensorReport", "Other"];
const CORR_TYPES = ["Temporal", "Spatial", "TemporalSpatial", "SourceBased", "RuledOut", "Other"];

export default function Skywatcher() {
  const { t } = useT();
  const [params, setParams] = useSearchParams();
  const view = SKYWATCHER_VIEWS.includes(params.get("view")) ? params.get("view") : "workspace";
  const selectView = (value) => {
    const next = new URLSearchParams(params);
    if (value === "workspace") next.delete("view"); else next.set("view", value);
    if (value !== "sky") SKY_PARAMS.forEach((key) => next.delete(key));
    setParams(next);
  };
  const eventFields = [
    { key: "event_id", label: t("workspace.skywatcher.label.event_id"), required: true },
    { key: "title", label: t("field.title"), required: true, full: true },
    { key: "event_type", label: t("field.type"), type: "select", options: EVENT_TYPES, required: true },
    { key: "event_date", label: t("workspace.skywatcher.label.event_date"), type: "date" },
    { key: "date_precision", label: t("workspace.skywatcher.label.date_precision"), type: "select", options: ["Exact", "Day", "Month", "Year", "Undated"], required: true },
    { key: "municipality", label: t("field.municipality") },
    { key: "region", label: t("field.region"), type: "select", options: REGIONS },
    { key: "latitude", label: t("field.latitude"), type: "number" },
    { key: "longitude", label: t("field.longitude"), type: "number" },
    { key: "source_id", label: t("field.source_id") },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: ["New", "Reviewing", "Correlated", "RuledOut", "Archived"], required: true },
    { key: "summary", label: t("field.summary"), type: "textarea" },
  ];
  const eventColumns = [
    { key: "event_id", label: t("field.id"), render: (r) => <IdCode>{r.event_id}</IdCode> },
    { key: "title", label: t("field.title"), render: (r) => <span className="font-medium">{r.title}</span> },
    { key: "event_type", label: t("field.type"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, r.event_type)}</span> },
    { key: "municipality", label: t("field.municipality") },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
  ];

  const corrFields = [
    { key: "review_id", label: t("workspace.skywatcher.label.review_id"), required: true },
    { key: "airspace_event_id", label: t("workspace.skywatcher.label.airspace_event_id"), required: true },
    { key: "linked_ovnis_case_id", label: t("workspace.skywatcher.label.linked_ovnis_case_id") },
    { key: "correlation_type", label: t("workspace.skywatcher.label.correlation_type"), type: "select", options: CORR_TYPES, required: true },
    { key: "time_window_minutes", label: t("workspace.skywatcher.label.time_window_min"), type: "number" },
    { key: "distance_km", label: t("workspace.skywatcher.label.distance_km"), type: "number" },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: ["Proposed", "Reviewing", "Accepted", "Rejected", "Inconclusive"], required: true },
    { key: "rationale", label: t("field.rationale"), type: "textarea", required: true },
  ];
  const corrColumns = [
    { key: "review_id", label: t("field.id"), render: (r) => <IdCode>{r.review_id}</IdCode> },
    { key: "airspace_event_id", label: t("workspace.skywatcher.label.event"), render: (r) => <IdCode>{r.airspace_event_id}</IdCode> },
    { key: "correlation_type", label: t("field.type"), render: (r) => <span className="font-medium">{enumLabel(t, r.correlation_type)}</span> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.status} /> },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Plane} />
      <Tabs value={view} onValueChange={selectView}>
        <TabsList className="mb-4 flex h-auto flex-wrap justify-center">
          <TabsTrigger value="workspace">{t("workspace.tab.workspace")}</TabsTrigger>
          <TabsTrigger value="sky">{t("workspace.skywatcher.tab.sky")}</TabsTrigger>
          <TabsTrigger value="events">{t("workspace.skywatcher.tab.airspace_events")}</TabsTrigger>
          <TabsTrigger value="map">{t("workspace.tab.map")}</TabsTrigger>
          <TabsTrigger value="corr">{t("workspace.skywatcher.tab.correlation_reviews")}</TabsTrigger>
          <TabsTrigger value="sources">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="workspace">
          <IntelligenceWorkspace adapter={INTELLIGENCE_ADAPTERS.skywatcher} />
        </TabsContent>
        <TabsContent value="sky">
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">{t("workspace.skywatcher.sky_loading")}</p>}>
            <SkyWorkspace />
          </Suspense>
        </TabsContent>
        <TabsContent value="events">
          <EntityLedger entityName="AirspaceEvents" fields={eventFields} columns={eventColumns}
            searchKeys={["title", "event_id", "municipality"]}
            filterDefs={[{ key: "event_type", label: t("field.type"), options: EVENT_TYPES }, { key: "status", label: t("field.status"), options: ["New", "Reviewing", "Correlated", "RuledOut", "Archived"] }]}
            addLabel={t("workspace.skywatcher.new.event")} editLabel={t("workspace.skywatcher.edit.event")} emptyTitle={t("workspace.skywatcher.empty.events")}
            emptyDescription={t("workspace.skywatcher.empty.events_description")}
            searchPlaceholder={t("workspace.skywatcher.search.events")} />
        </TabsContent>
        <TabsContent value="map">
          <ModuleMapTab
            entityName="AirspaceEvents"
            buildPoint={(r) => ({
              id: r.id,
              lat: r.latitude,
              lon: r.longitude,
              title: r.title,
              subtitle: [r.event_type, r.municipality].filter(Boolean).join(" · "),
            })}
          />
        </TabsContent>
        <TabsContent value="corr">
          <EntityLedger entityName="CorrelationReviews" fields={corrFields} columns={corrColumns}
            searchKeys={["review_id", "airspace_event_id", "rationale"]}
            filterDefs={[{ key: "correlation_type", label: t("field.type"), options: CORR_TYPES }, { key: "confidence", label: t("field.confidence"), options: ["Low", "Medium", "High"] }]}
            addLabel={t("workspace.skywatcher.new.review")} editLabel={t("workspace.skywatcher.edit.review")} emptyTitle={t("workspace.skywatcher.empty.reviews")}
            emptyDescription={t("workspace.skywatcher.empty.reviews_description")}
            searchPlaceholder={t("workspace.skywatcher.search.reviews")} />
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="skywatcher-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
