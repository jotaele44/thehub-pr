// Shared status-chip color maps for the Federation control plane.
// Each map keys a controlled vocabulary value to tailwind classes
// (background / text / border). Rendered via <StatusChip map={...} value={...} />,
// which resolves classes through chipClass(map, value).

const NEUTRAL = "bg-secondary text-muted-foreground border-border";

// Build a chip class triple from a semantic status token. `role` is a token
// family declared in index.css / tailwind.config (status.<role> + its `-fg`).
const tone = (role) => `bg-status-${role}/15 text-status-${role}-fg border-status-${role}/30`;

// Resolve the chip classes for a value; falls back to a neutral chip so
// unknown / legacy values still render instead of breaking the UI.
export function chipClass(map, value) {
  if (!map || value === undefined || value === null) return NEUTRAL;
  return map[value] || map[String(value)] || NEUTRAL;
}

// --- Shared tone shortcuts -------------------------------------------------
// Each tone resolves to a semantic status token (see index.css). Views never
// reference raw palette colors — they go through these maps and StatusChip.
const BLUE = tone("info");
const GREEN = tone("success");
const AMBER = tone("warning");
const RED = tone("danger");
const VIOLET = tone("process");
const SLATE = tone("neutral");
const TEAL = tone("tier");
const YELLOW = tone("caution");
const ORANGE = tone("elevated");

// --- Cases -----------------------------------------------------------------
export const CASE_STATUS = {
  New: BLUE,
  Reviewing: AMBER,
  Corroborated: GREEN,
  Contradicted: RED,
  Archived: SLATE,
};

// --- Evidence / confidence -------------------------------------------------
export const CONFIDENCE = {
  Low: SLATE,
  Medium: AMBER,
  High: GREEN,
  Unknown: NEUTRAL,
};

export const SENSITIVITY = {
  Public: SLATE,
  Internal: AMBER,
  Restricted: RED,
};

export const TIER = {
  T1: GREEN,
  T2: TEAL,
  T3: AMBER,
  T4: SLATE,
};

export const SEVERITY = {
  Low: SLATE,
  Medium: YELLOW,
  High: ORANGE,
  Critical: RED,
};

export const PRIORITY = {
  Low: SLATE,
  Medium: BLUE,
  High: ORANGE,
  Critical: RED,
};

// --- Review / verification -------------------------------------------------
export const REVIEW_STATUS = {
  // Open / Acknowledged / Closed come from the federation alert projection
  // (src/hub/ingest.py `_ALERT_REVIEW_STATUS`); without them every ingested alert
  // rendered on the neutral fallback chip.
  Open: AMBER,
  Acknowledged: BLUE,
  Closed: SLATE,
  Proposed: BLUE,
  New: BLUE,
  Reviewing: AMBER,
  PendingReview: AMBER,
  Accepted: GREEN,
  Correlated: GREEN,
  Verified: GREEN,
  Disputed: ORANGE,
  Inconclusive: YELLOW,
  Rejected: RED,
  RuledOut: RED,
  Archived: SLATE,
  Low: SLATE,
  Medium: AMBER,
  High: GREEN,
  Unknown: NEUTRAL,
};

export const VERIFICATION = {
  Unreviewed: SLATE,
  Verified: GREEN,
  Disputed: AMBER,
  Rejected: RED,
};

// --- Generic / module ledgers ----------------------------------------------
export const GENERIC_STATUS = {
  New: BLUE,
  Draft: SLATE,
  Proposed: BLUE,
  Reviewing: AMBER,
  Active: GREEN,
  Correlated: GREEN,
  Accepted: GREEN,
  Verified: GREEN,
  Resolved: GREEN,
  Monitored: TEAL,
  Public: SLATE,
  Internal: AMBER,
  Restricted: RED,
  RuledOut: RED,
  Rejected: RED,
  Inactive: SLATE,
  Archived: SLATE,
};

export const DICTIONARY_STATUS = {
  Proposed: BLUE,
  Approved: GREEN,
  Deprecated: SLATE,
};

// --- Governance / control plane ---------------------------------------------
export const PROGRAM_STATUS = {
  Planned: SLATE,
  Active: GREEN,
  Paused: AMBER,
  Archived: SLATE,
};

export const FEDERATION_STATUS = {
  Draft: SLATE,
  Reviewing: AMBER,
  Stable: GREEN,
  NeedsRevision: ORANGE,
  Deprecated: SLATE,
};

export const GITHUB_STATUS = {
  NotConnected: SLATE,
  Blocked: RED,
  Ready: BLUE,
  Connected: GREEN,
};

export const INTEGRATION_STATUS = {
  NotConnected: SLATE,
  Blocked: RED,
  Ready: BLUE,
  Connected: GREEN,
  Error: RED,
};

export const GATE_STATUS = {
  NotStarted: SLATE,
  InProgress: BLUE,
  Passed: GREEN,
  Failed: RED,
  Blocked: AMBER,
};

// --- Task control plane ------------------------------------------------------
export const TASK_LIFECYCLE = {
  Backlog: SLATE,
  Ready: BLUE,
  InProgress: VIOLET,
  Review: AMBER,
  Blocked: RED,
  Done: GREEN,
  Deferred: NEUTRAL,
};

export const GAP_CHIP = {
  "Program Gap": RED,
  "Linkage Gap": AMBER,
  "Due Date Gap": YELLOW,
  "Assignee Gap": ORANGE,
  "Sensitivity Gap": VIOLET,
};

// --- Federation Manager operations plane -------------------------------------
// Machine-derived gate status. Note there is no "Passed by annotation" value:
// the evaluator only ever emits these, and a human note cannot introduce one.
export const MANAGER_GATE_STATUS = {
  passed: GREEN,
  failed: RED,
  'not_run': SLATE,
  'blocked_not_certified': AMBER,
  'deferred': NEUTRAL,
};

export const RUN_STATUS = {
  'succeeded': GREEN,
  failed: RED,
  'cancelled': SLATE,
  'timed_out': AMBER,
  'rolled_back': VIOLET,
  'quarantined': RED,
  running: BLUE,
};

// Ascending blast radius. R0 reads, R3 changes what is installed.
export const RISK_CLASS = {
  R0_READ_ONLY: GREEN,
  R1_DERIVED_WRITE: BLUE,
  R2_DATA_MUTATION: AMBER,
  R2_NETWORK_INGEST: AMBER,
  R3_LIFECYCLE: RED,
};

export const SECRET_PRESENCE = {
  present: GREEN,
  'absent': AMBER,
  unavailable: RED,
};

// --- AguaYLuz outdoor conditions ---------------------------------------------
// The producer's summary level. NO_DRIVER_REPORTED is neutral, not green: no
// reported driver is not a finding that conditions are safe.
export const OUTDOOR_LEVEL = {
  ELEVATED: ORANGE,
  CAUTION: YELLOW,
  NO_DRIVER_REPORTED: SLATE,
  INSUFFICIENT_DATA: AMBER,
};

// Why a component has (or lacks) a value.
export const OUTDOOR_STATE = {
  REPORTED: BLUE,
  NONE_ACTIVE: SLATE,
  STALE: AMBER,
  NOT_COVERED: SLATE,
  NOT_INGESTED: SLATE,
  NOT_CONFIGURED: VIOLET,
  SOURCE_FAILED: RED,
};

// NWS Surf Zone Forecast rip current risk.
export const RIP_RISK = {
  LOW: SLATE,
  MODERATE: YELLOW,
  HIGH: RED,
};

// NWS heat-index chart bands.
export const HEAT_BAND = {
  BELOW_CAUTION: SLATE,
  CAUTION: YELLOW,
  EXTREME_CAUTION: ORANGE,
  DANGER: RED,
  EXTREME_DANGER: RED,
};

// EPA/WHO UV index exposure categories.
export const UV_CATEGORY = {
  LOW: SLATE,
  MODERATE: YELLOW,
  HIGH: ORANGE,
  VERY_HIGH: RED,
  EXTREME: RED,
};

// AirNow / EPA AQI categories.
export const AQI_CATEGORY = {
  GOOD: GREEN,
  MODERATE: YELLOW,
  UNHEALTHY_FOR_SENSITIVE_GROUPS: ORANGE,
  UNHEALTHY: RED,
  VERY_UNHEALTHY: RED,
  HAZARDOUS: RED,
  UNAVAILABLE: SLATE,
};

// --- Source Monitor (ADR 0013) ----------------------------------------------
// Declared status is what a producer says about a source in its source_monitors
// stream (`declared_status`); it is not a health check. Keyed by display label
// (formatLabel in lib/sourceMonitor.js turns `not_active` into "not active").
export const MONITOR_STATUS = {
  active: GREEN,
  partial: AMBER,
  "not active": SLATE,
  manual: BLUE,
  inactive: SLATE,
  unknown: NEUTRAL,
};

// Freshness compares a source's age with its cadence window, measured from the
// source's own last success when its producer reports one (ADR 0013) and otherwise
// from the producer's last export package (see lib/sourceMonitor.js).
export const FRESHNESS = {
  Fresh: GREEN,
  Due: AMBER,
  Stale: RED,
  Static: SLATE,
  Unknown: NEUTRAL,
};
