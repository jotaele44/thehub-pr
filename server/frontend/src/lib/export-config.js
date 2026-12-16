// Exportable federation ledgers + export-status chip map.

const GREEN = "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
const BLUE = "bg-sky-500/15 text-sky-300 border-sky-500/30";
const RED = "bg-red-500/15 text-red-300 border-red-500/30";
const SLATE = "bg-slate-500/15 text-slate-300 border-slate-500/30";

export const EXPORTS_STATUS = {
  "Generated": BLUE,
  "Downloaded": GREEN,
  "Failed": RED,
  "Expired": SLATE,
};

// Each ledger: entity (federation entity name), label (the English name, also
// written to the audit log), labelKey (the name on screen), owning module,
// geo (GeoJSON exportable), and preferred CSV column order (undefined = all).
export const EXPORT_LEDGERS = [
  {
    entity: "UnifiedCases",
    label: "Unified Cases",
    labelKey: "exports.ledger.unified_cases",
    module: "Hub",
    geo: true,
    columns: ["case_id", "case_code", "program_id", "title", "case_type", "status", "event_date", "date_precision", "municipality", "region", "latitude", "longitude", "confidence", "sensitivity", "summary_public"],
  },
  {
    entity: "UnifiedSources",
    label: "Unified Sources",
    labelKey: "exports.ledger.unified_sources",
    module: "Hub",
    geo: false,
    columns: ["source_id", "program_id", "title", "source_type", "evidence_tier", "reliability", "verification_status", "sensitivity", "url"],
  },
  {
    entity: "GraphNodes",
    label: "Graph Nodes",
    labelKey: "exports.ledger.graph_nodes",
    module: "Spiderweb-PR",
    geo: true,
    columns: ["node_id", "label", "node_type", "confidence", "sensitivity", "municipality", "latitude", "longitude", "summary"],
  },
  {
    entity: "GraphEdges",
    label: "Graph Edges",
    labelKey: "exports.ledger.graph_edges",
    module: "Spiderweb-PR",
    geo: false,
    columns: ["edge_id", "source_node_id", "target_node_id", "relationship_type", "evidence_tier", "confidence", "status", "sensitivity"],
  },
  {
    entity: "AirspaceEvents",
    label: "Airspace Events",
    labelKey: "exports.ledger.airspace_events",
    module: "Skywatcher-PR",
    geo: true,
    columns: ["event_id", "event_type", "event_date", "region", "municipality", "latitude", "longitude", "confidence", "status", "summary"],
  },
  {
    entity: "InfrastructureAssets",
    label: "Infrastructure Assets",
    labelKey: "exports.ledger.infrastructure_assets",
    module: "AguaYLuz-PR",
    geo: true,
    columns: ["asset_id", "name", "asset_type", "municipality", "latitude", "longitude", "status", "sensitivity"],
  },
  {
    entity: "ContinuityRisks",
    label: "Continuity Risks",
    labelKey: "exports.ledger.continuity_risks",
    module: "AguaYLuz-PR",
    geo: false,
    columns: ["risk_id", "risk_type", "severity", "confidence", "status", "municipality", "summary"],
  },
  {
    entity: "OutdoorConditions",
    label: "Outdoor Conditions",
    labelKey: "exports.ledger.outdoor_conditions",
    module: "AguaYLuz-PR",
    geo: true,
    // Each measurement is followed by its component's state, so a carried (STALE) or
    // missing value keeps its qualification in the CSV.
    columns: [
      "municipality", "level", "driver_summary",
      "rip_current_risk", "surf_ft", "rip_current_state",
      "wave_height_ft", "water_temp_f", "sea_state_state",
      "uv_index", "uv_state",
      "heat_band", "heat_state",
      "aqi", "air_quality_state",
      "beach_advisories", "beach_water_quality_state",
      "river_flood_category", "river_flood_state",
      "rain_24h_max_in", "rainfall_24h_state",
      "nws_alerts", "nws_alerts_state",
      "marine_alerts", "marine_alerts_state",
      "storms", "tropical_cyclone_state",
      "closures", "access_closures_state",
      "quake_max_magnitude", "earthquakes_state",
      "as_of", "latitude", "longitude",
    ],
  },
  {
    entity: "Contracts",
    label: "Contracts",
    labelKey: "exports.ledger.contracts",
    module: "MoneySweep-PR",
    geo: false,
    columns: ["contract_id", "title", "agency", "vendor_name", "amount", "award_date", "municipality", "status", "sensitivity"],
  },
  {
    entity: "Vendors",
    label: "Vendors",
    labelKey: "exports.ledger.vendors",
    module: "MoneySweep-PR",
    geo: false,
    columns: ["vendor_id", "name", "status", "review_status", "municipality"],
  },
  {
    entity: "AnomalyFlags",
    label: "Anomaly Flags",
    labelKey: "exports.ledger.anomaly_flags",
    module: "Ovnis-PR",
    geo: true,
    columns: ["anomaly_id", "severity", "confidence", "review_status", "municipality", "region", "latitude", "longitude", "summary"],
  },
  {
    entity: "CrossoverLinks",
    label: "Crossover Links",
    labelKey: "exports.ledger.crossover_links",
    module: "Hub",
    geo: false,
    columns: ["crossover_id", "source_module", "source_record_id", "target_module", "target_record_id", "status", "correlation_type", "confidence_score", "evidence_tier", "rationale"],
  },
  {
    entity: "FederationTasks",
    label: "Federation Tasks",
    labelKey: "exports.ledger.federation_tasks",
    module: "Hub",
    geo: false,
    columns: ["task_id", "program_id", "title", "task_type", "priority", "status", "sensitivity", "assigned_to", "due_date", "summary"],
  },
];
