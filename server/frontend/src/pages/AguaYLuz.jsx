import React, { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ModulePageHeader from "@/components/shared/ModulePageHeader";
import EntityLedger from "@/components/shared/EntityLedger";
import SourceMonitorLedger from "@/components/sources/SourceMonitorLedger";
import AguaYLuzFeedTab from "@/components/feed/AguaYLuzFeedTab";
import IntelligenceWorkspace from "@/components/intelligence/IntelligenceWorkspace";
import StatusChip from "@/components/shared/StatusChip";
import IdCode from "@/components/shared/IdCode";
import { Droplets } from "lucide-react";
import { MODULES, REGIONS } from "@/lib/federation";
import { INTELLIGENCE_ADAPTERS } from "@/lib/intelligenceAdapters";
import {
  GENERIC_STATUS, SENSITIVITY, SEVERITY, CONFIDENCE, REVIEW_STATUS,
  OUTDOOR_LEVEL, OUTDOOR_STATE, RIP_RISK, HEAT_BAND, UV_CATEGORY, AQI_CATEGORY,
} from "@/lib/chips";
import { enumLabel } from "@/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import { useT } from "@/i18n/useT";

const MODULE = MODULES.find((m) => m.name === "AguaYLuz-PR");
const ASSET_TYPES = ["Reservoir", "Dam", "PumpStation", "WaterPlant", "PowerPlant", "Substation", "Transmission", "Distribution", "Canal", "Other"];
const RISK_TYPES = ["Dependency", "Outage", "Maintenance", "Capacity", "DocumentationGap", "SourceGap", "Other"];
const AGUAYLUZ_TABS = ["workspace", "feed", "assets", "alerts", "risks", "outdoor", "environment", "sources"];
// Phase 7: public observation (earthquakes first) read in the browser from the agency that publishes it; loaded only when its tab opens.
const EnvironmentWorkspace = lazy(() => import("@/components/environment/EnvironmentWorkspace"));

// AguaYLuz's alert-system modules (its config/alert_modules.yaml). Continuity Risks
// covers only the water/power continuity subset, and the Water + Power Feed only the
// four modules that map to a utility domain — so hazard modules (seismic, weather)
// reached the hub in the `alerts` stream but had nowhere to be read. This tab is
// where the whole layer lands.
const ALERT_MODULES = [
  "CONTAMINATION", "HYDRO_OPS", "POWER_OPS", "WEATHER_HAZARD", "SEISMIC_GEO",
  "DAM_SAFETY", "PUBLIC_NOTICE", "TRANSPORT_ACCESS", "TELECOM_SCADA", "INDUSTRIAL",
];
const ALERT_REVIEW_STATES = ["Open", "Acknowledged", "Closed", "Rejected"];

// Producer alerts carry the workbook's 0–5 operational severity; the hub's chips speak
// Low/Medium/High/Critical. Same banding as `_SEVERITY_BAND` in src/hub/ingest.py.
const SEVERITY_BAND = { 0: "Low", 1: "Low", 2: "Medium", 3: "High", 4: "Critical", 5: "Critical" };
const severityBand = (s) => (typeof s === "number" ? SEVERITY_BAND[s] : undefined);

// GovernanceAlerts (and any federation-wide collection) holds every producer's rows;
// scope AguaYLuz's read-only tabs to the rows aguayluz-pr contributed.
const isAguayluzRow = (row) => (row?._producers || []).includes("aguayluz-pr");

// OutdoorConditions is projected from aguayluz-pr's `outdoor_condition` entities
// (`project_outdoor_conditions` in src/hub/ingest.py): one row per municipio, every
// component's value beside its `<component>_state`.
const OUTDOOR_LEVELS = Object.keys(OUTDOOR_LEVEL);
const RIP_RISKS = Object.keys(RIP_RISK);
const HEAT_BANDS = Object.keys(HEAT_BAND);
const present = (v) => v !== undefined && v !== null && v !== "";

// A cell without a value says why (NOT_COVERED, SOURCE_FAILED, …) instead of going
// blank: an empty cell would read as "all clear", which missing data never is. A
// value carried past its source's freshness keeps a STALE chip beside it.
function OutdoorCell({ state, children }) {
  if (!present(children)) return <StatusChip map={OUTDOOR_STATE} value={state} />;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {children}
      {state === "STALE" && <StatusChip map={OUTDOOR_STATE} value="STALE" />}
    </span>
  );
}

// Some PR buoys report wind only; say so rather than showing a bare dash.
const buoyText = (r, t) => [
  present(r.wave_height_ft) && `${r.wave_height_ft} ft`,
  present(r.water_temp_f) && `${r.water_temp_f} °F`,
].filter(Boolean).join(" · ") || (present(r.wind_speed_kt)
  ? t("workspace.aguayluz.outdoor.buoy_wind_only", { speed: r.wind_speed_kt })
  : t("workspace.aguayluz.outdoor.buoy_no_waves"));

const closureText = (r, t) => t(
  r.closures === 1 ? "workspace.aguayluz.outdoor.closure.one" : "workspace.aguayluz.outdoor.closure.other",
  { count: r.closures, assets: r.closure_assets },
);
// Dates as numbers, in the language on screen.
const DAY = { year: "numeric", month: "numeric", day: "numeric" };
const DAY_TIME = { ...DAY, hour: "numeric", minute: "2-digit", second: "2-digit" };
// The alerts column folds four components together; each keeps its own state, so a
// carried marine alert or closure still shows STALE while NWS land alerts are fresh.
const outdoorAlertParts = (r, t) => [
  ["nws_alerts", r.nws_alerts, r.nws_alerts_state],
  ["marine_alerts", r.marine_alerts, r.marine_alerts_state],
  ["tropical_cyclone", r.storms ? t("workspace.aguayluz.outdoor.storm", { name: r.storms }) : null, r.tropical_cyclone_state],
  ["access_closures", r.closures ? closureText(r, t) : null, r.access_closures_state],
];
// States that need no chip of their own when the component has nothing to show.
const QUIET_STATES = new Set(["NONE_ACTIVE", "NOT_COVERED", "REPORTED", undefined, null]);

// Shows every component that has a value or a state worth flagging (failed, stale,
// not configured, not ingested). Only when all four are quiet does it fall back to
// the NWS land-alert state, usually NONE_ACTIVE.
function OutdoorAlertsCell({ row }) {
  const { t } = useT();
  const shown = outdoorAlertParts(row, t).filter(([, value, state]) => present(value) || !QUIET_STATES.has(state));
  if (!shown.length) return <StatusChip map={OUTDOOR_STATE} value={row.nws_alerts_state} />;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {shown.map(([name, value, state]) => (
        <OutdoorCell key={name} state={state}>{present(value) ? value : null}</OutdoorCell>
      ))}
    </span>
  );
}

export default function AguaYLuz() {
  const { t, locale } = useT();
  // The tab is URL state, so /aguayluz?tab=sources deep-links the Monitor tab.
  const [params, setParams] = useSearchParams();
  const tab = AGUAYLUZ_TABS.includes(params.get("tab")) ? params.get("tab") : "workspace";
  const selectTab = (value) => {
    const next = new URLSearchParams(params);
    next.set("tab", value);
    setParams(next);
  };
  const assetFields = [
    { key: "asset_id", label: t("workspace.aguayluz.label.asset_id"), required: true },
    { key: "name", label: t("field.name"), required: true, full: true },
    { key: "asset_type", label: t("field.type"), type: "select", options: ASSET_TYPES, required: true },
    { key: "municipality", label: t("field.municipality") },
    { key: "region", label: t("field.region"), type: "select", options: REGIONS },
    { key: "operator", label: t("workspace.aguayluz.label.operator") },
    { key: "owner_agency", label: t("workspace.aguayluz.label.owner_agency") },
    { key: "latitude", label: t("field.latitude"), type: "number" },
    { key: "longitude", label: t("field.longitude"), type: "number" },
    { key: "status", label: t("field.status"), type: "select", options: ["Active", "Inactive", "Unknown", "UnderReview"], required: true },
    { key: "sensitivity", label: t("field.sensitivity"), type: "select", options: ["Public", "Internal", "Restricted"], required: true },
    { key: "summary", label: t("workspace.aguayluz.label.sanitized_summary"), type: "textarea" },
  ];
  const assetColumns = [
    { key: "asset_id", label: t("field.id"), render: (r) => <IdCode>{r.asset_id}</IdCode> },
    { key: "name", label: t("field.name"), render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "asset_type", label: t("field.type"), render: (r) => <span className="text-muted-foreground">{enumLabel(t, r.asset_type)}</span> },
    { key: "municipality", label: t("field.municipality") },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
    { key: "sensitivity", label: t("field.sensitivity"), render: (r) => <StatusChip map={SENSITIVITY} value={r.sensitivity} /> },
  ];

  const riskFields = [
    { key: "risk_id", label: t("workspace.aguayluz.label.risk_id"), required: true },
    { key: "asset_id", label: t("workspace.aguayluz.label.asset_id"), required: true },
    { key: "risk_type", label: t("workspace.aguayluz.label.risk_type"), type: "select", options: RISK_TYPES, required: true },
    { key: "dependency_type", label: t("workspace.aguayluz.label.dependency"), type: "select", options: ["WaterToPower", "PowerToWater", "Transport", "Communications", "Funding", "Unknown"] },
    { key: "related_asset_id", label: t("workspace.aguayluz.label.related_asset_id") },
    { key: "severity", label: t("field.severity"), type: "select", options: ["Low", "Medium", "High", "Critical"], required: true },
    { key: "confidence", label: t("field.confidence"), type: "select", options: ["Low", "Medium", "High"], required: true },
    { key: "status", label: t("field.status"), type: "select", options: ["New", "Reviewing", "Mitigated", "Archived"], required: true },
    { key: "summary", label: t("field.summary"), type: "textarea" },
  ];
  const riskColumns = [
    { key: "risk_id", label: t("field.id"), render: (r) => <IdCode>{r.risk_id}</IdCode> },
    { key: "asset_id", label: t("workspace.aguayluz.label.asset"), render: (r) => <IdCode>{r.asset_id}</IdCode> },
    { key: "risk_type", label: t("field.type"), render: (r) => <span className="font-medium">{enumLabel(t, r.risk_type)}</span> },
    { key: "severity", label: t("field.severity"), render: (r) => <StatusChip map={SEVERITY} value={r.severity} /> },
    { key: "confidence", label: t("field.confidence"), render: (r) => <StatusChip map={CONFIDENCE} value={r.confidence} /> },
    { key: "status", label: t("field.status"), render: (r) => <StatusChip map={GENERIC_STATUS} value={r.status} /> },
  ];

  const alertColumns = [
    { key: "module", label: t("workspace.aguayluz.label.module"), render: (r) => <span className="font-medium">{r.module || "—"}</span> },
    {
      key: "severity",
      label: t("field.severity"),
      render: (r) => <StatusChip map={SEVERITY} value={severityBand(r.severity)} />,
    },
    {
      key: "is_critical",
      label: t("workspace.aguayluz.label.critical"),
      render: (r) => (r.is_critical
        ? <StatusChip map={SEVERITY} value="Critical" />
        : <span className="text-muted-foreground text-xs">—</span>),
    },
    { key: "review_status", label: t("field.review"), render: (r) => <StatusChip map={REVIEW_STATUS} value={r.review_status} /> },
    { key: "alert_type", label: t("field.type"), render: (r) => <span className="text-muted-foreground">{r.alert_type || "—"}</span> },
    { key: "summary", label: t("field.summary"), render: (r) => <span className="truncate">{r.summary || "—"}</span> },
    { key: "record_id", label: t("workspace.aguayluz.label.entity"), render: (r) => (r.record_id ? <IdCode>{r.record_id}</IdCode> : <span className="text-muted-foreground text-xs">—</span>) },
    {
      key: "occurred_at",
      label: t("workspace.aguayluz.label.observed"),
      render: (r) => <span className="text-muted-foreground text-xs">{formatDate(r.occurred_at, locale, DAY) || "—"}</span>,
    },
  ];

  const outdoorColumns = [
    { key: "municipality", label: t("workspace.aguayluz.label.municipio"), render: (r) => <span className="font-medium">{r.municipality}</span> },
    {
      key: "level",
      label: t("workspace.aguayluz.label.level"),
      render: (r) => <span title={r.driver_summary || undefined}><StatusChip map={OUTDOOR_LEVEL} value={r.level} /></span>,
    },
    {
      key: "rip_current_risk",
      label: t("workspace.aguayluz.label.rip_risk"),
      render: (r) => (
        <OutdoorCell state={r.rip_current_state}>
          {present(r.rip_current_risk) ? <StatusChip map={RIP_RISK} value={r.rip_current_risk} /> : null}
        </OutdoorCell>
      ),
    },
    {
      key: "surf_ft",
      label: t("workspace.aguayluz.label.surf"),
      render: (r) => <OutdoorCell state={r.rip_current_state}>{present(r.surf_ft) ? `${r.surf_ft} ft` : null}</OutdoorCell>,
    },
    {
      key: "wave_height_ft",
      label: t("workspace.aguayluz.label.nearest_buoy"),
      render: (r) => (
        <OutdoorCell state={r.sea_state_state}>
          {present(r.buoy_station) ? (
            <span title={t("workspace.aguayluz.outdoor.buoy_title", { station: r.buoy_station, distance: r.buoy_distance_km })}>
              {buoyText(r, t)}
            </span>
          ) : null}
        </OutdoorCell>
      ),
    },
    {
      key: "uv_index",
      label: t("workspace.aguayluz.label.uv"),
      render: (r) => (
        <OutdoorCell state={r.uv_state}>
          {present(r.uv_index) ? <>{r.uv_index} <StatusChip map={UV_CATEGORY} value={r.uv_category} /></> : null}
        </OutdoorCell>
      ),
    },
    {
      key: "heat_band",
      label: t("workspace.aguayluz.label.heat"),
      render: (r) => (
        <OutdoorCell state={r.heat_state}>
          {present(r.heat_band) ? (
            <span title={present(r.heat_index_max_f) ? t("workspace.aguayluz.outdoor.heat_title", { value: r.heat_index_max_f }) : undefined}>
              <StatusChip map={HEAT_BAND} value={r.heat_band} />
            </span>
          ) : null}
        </OutdoorCell>
      ),
    },
    {
      key: "aqi",
      label: t("workspace.aguayluz.label.aqi"),
      render: (r) => (
        <OutdoorCell state={r.air_quality_state}>
          {present(r.aqi) ? <>{r.aqi} <StatusChip map={AQI_CATEGORY} value={r.aqi_category} /></> : null}
        </OutdoorCell>
      ),
    },
    {
      key: "beach_advisories",
      label: t("workspace.aguayluz.label.beach"),
      render: (r) => (
        <OutdoorCell state={r.beach_water_quality_state}>
          {r.beach_advisories ? <span title={r.beach_advisory_names}>{t(r.beach_advisories === 1 ? "workspace.aguayluz.outdoor.advisory.one" : "workspace.aguayluz.outdoor.advisory.other", { count: r.beach_advisories })}</span> : null}
        </OutdoorCell>
      ),
    },
    {
      key: "river_flood_category",
      label: t("workspace.aguayluz.label.river"),
      render: (r) => (
        <OutdoorCell state={r.river_flood_state}>
          {present(r.river_flood_category)
            ? t("workspace.aguayluz.outdoor.river_stage", { category: r.river_flood_category })
            : r.river_flood_state === "REPORTED" ? t("workspace.aguayluz.outdoor.river_none") : null}
        </OutdoorCell>
      ),
    },
    {
      key: "rain_24h_max_in",
      label: t("workspace.aguayluz.label.rain_24_h"),
      render: (r) => (
        <OutdoorCell state={r.rainfall_24h_state}>
          {present(r.rain_24h_max_in) ? <span title={t("workspace.aguayluz.outdoor.rain_title", { date: r.rain_date, mean: r.rain_24h_mean_in })}>{t("workspace.aguayluz.outdoor.rain_max", { value: r.rain_24h_max_in })}</span> : null}
        </OutdoorCell>
      ),
    },
    {
      key: "nws_alerts",
      label: t("workspace.aguayluz.label.alerts_closures"),
      render: (r) => <OutdoorAlertsCell row={r} />,
    },
    {
      key: "as_of",
      label: t("workspace.aguayluz.label.as_of"),
      render: (r) => <span className="text-muted-foreground text-xs">{formatDateTime(r.as_of, locale, DAY_TIME) || "—"}</span>,
    },
  ];

  return (
    <div>
      <ModulePageHeader module={MODULE} icon={Droplets} />
      <div className="mb-4 rounded-lg border border-border bg-card px-4 py-2.5 text-xs text-muted-foreground">
        {t("workspace.aguayluz.notice")}
      </div>
      <Tabs value={tab} onValueChange={selectTab}>
        <TabsList className="mb-4 flex h-auto flex-wrap justify-center">
          <TabsTrigger value="workspace">{t("workspace.tab.workspace")}</TabsTrigger>
          <TabsTrigger value="feed">{t("workspace.aguayluz.tab.water_power_feed")}</TabsTrigger>
          <TabsTrigger value="assets">{t("workspace.aguayluz.tab.infrastructure_assets")}</TabsTrigger>
          <TabsTrigger value="alerts">{t("workspace.aguayluz.tab.operational_alerts")}</TabsTrigger>
          <TabsTrigger value="risks">{t("workspace.aguayluz.tab.continuity_risks")}</TabsTrigger>
          <TabsTrigger value="outdoor">{t("workspace.aguayluz.tab.outdoor_conditions")}</TabsTrigger>
          <TabsTrigger value="environment">{t("workspace.aguayluz.tab.environment")}</TabsTrigger>
          <TabsTrigger value="sources">{t("workspace.tab.monitor")}</TabsTrigger>
        </TabsList>
        <TabsContent value="workspace">
          <IntelligenceWorkspace adapter={INTELLIGENCE_ADAPTERS.aguayluz} />
        </TabsContent>
        <TabsContent value="feed">
          <AguaYLuzFeedTab />
        </TabsContent>
        <TabsContent value="assets">
          <EntityLedger entityName="InfrastructureAssets" fields={assetFields} columns={assetColumns}
            searchKeys={["name", "asset_id", "municipality", "operator"]}
            filterDefs={[{ key: "asset_type", label: t("field.type"), options: ASSET_TYPES }, { key: "status", label: t("field.status"), options: ["Active", "Inactive", "Unknown", "UnderReview"] }]}
            addLabel={t("workspace.aguayluz.new.asset")} editLabel={t("workspace.aguayluz.edit.asset")} emptyTitle={t("workspace.aguayluz.empty.assets")} searchPlaceholder={t("workspace.aguayluz.search.assets")} />
        </TabsContent>
        <TabsContent value="alerts">
          <p className="mb-3 text-xs text-muted-foreground">
            {t("workspace.aguayluz.alerts.intro")}
          </p>
          <EntityLedger entityName="GovernanceAlerts" columns={alertColumns} readOnly
            rowFilter={isAguayluzRow}
            searchKeys={["summary", "module", "alert_type", "record_id"]}
            filterDefs={[
              { key: "module", label: t("workspace.aguayluz.label.module"), options: ALERT_MODULES },
              { key: "review_status", label: t("field.review"), options: ALERT_REVIEW_STATES },
            ]}
            emptyTitle={t("workspace.aguayluz.empty.aguayluz_alerts")}
            emptyDescription={t("workspace.aguayluz.empty.aguayluz_alerts_description")}
            searchPlaceholder={t("workspace.aguayluz.search.alerts")} />
        </TabsContent>
        <TabsContent value="risks">
          <EntityLedger entityName="ContinuityRisks" fields={riskFields} columns={riskColumns}
            searchKeys={["risk_id", "asset_id", "summary"]}
            filterDefs={[{ key: "risk_type", label: t("field.type"), options: RISK_TYPES }, { key: "severity", label: t("field.severity"), options: ["Low", "Medium", "High", "Critical"] }]}
            addLabel={t("workspace.aguayluz.new.risk")} editLabel={t("workspace.aguayluz.edit.risk")} emptyTitle={t("workspace.aguayluz.empty.risks")}
            emptyDescription={t("workspace.aguayluz.empty.risks_description")}
            searchPlaceholder={t("workspace.aguayluz.search.risks")} />
        </TabsContent>
        <TabsContent value="outdoor">
          <p className="mb-3 text-xs text-muted-foreground">
            {t("workspace.aguayluz.outdoor.intro")}
          </p>
          <EntityLedger entityName="OutdoorConditions" columns={outdoorColumns} readOnly
            rowFilter={isAguayluzRow}
            searchKeys={["municipality", "driver_summary", "nws_alerts", "marine_alerts", "closure_assets"]}
            filterDefs={[
              { key: "level", label: t("workspace.aguayluz.label.level"), options: OUTDOOR_LEVELS },
              { key: "rip_current_risk", label: t("workspace.aguayluz.label.rip_risk"), options: RIP_RISKS },
              { key: "heat_band", label: t("workspace.aguayluz.label.heat"), options: HEAT_BANDS },
            ]}
            emptyTitle={t("workspace.aguayluz.empty.outdoor_conditions")}
            emptyDescription={t("workspace.aguayluz.empty.outdoor_conditions_description")}
            searchPlaceholder={t("workspace.aguayluz.search.municipios_drivers_alerts")} />
        </TabsContent>
        <TabsContent value="environment">
          <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">{t("workspace.aguayluz.environment.loading")}</p>}>
            <EnvironmentWorkspace />
          </Suspense>
        </TabsContent>
        <TabsContent value="sources">
          <SourceMonitorLedger producer="aguayluz-pr" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
