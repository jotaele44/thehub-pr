// Visual semantics for FEDERATION_EPISTEMIC_STATE_CONTRACT_V1 (schemas/federation/
// epistemic_state.v1.schema.json; Python mirror src/hub/epistemic.py).
//
// Every axis is rendered as "<axis>: <value label>" text. Colour only reinforces
// the text and is never the sole carrier of meaning (INTELLIGENCE_UI_ARCHITECTURE_V1).
// Unknown or missing values fail closed to the axis sentinel.

const TONE = {
  measured: 'bg-status-success/15 text-status-success-fg border-status-success/40',
  computed: 'bg-status-info/15 text-status-info-fg border-status-info/40',
  curated: 'bg-status-warning/15 text-status-warning-fg border-status-warning/40',
  interpretive: 'bg-status-process/15 text-status-process-fg border-status-process/40',
  good: 'bg-status-success/15 text-status-success-fg border-status-success/40',
  caution: 'bg-status-caution/15 text-status-caution-fg border-status-caution/40',
  danger: 'bg-status-danger/15 text-status-danger-fg border-status-danger/40',
  neutral: 'bg-status-neutral/15 text-status-neutral-fg border-status-neutral/40',
};

// `label` and `description` are English, for callers that have no language in
// hand; `labelKey` and `noteKey` are the same words as catalogue keys.
const v = (label, tone, description, labelKey, noteKey) => ({ label, tone, description, labelKey, noteKey });

export const EVIDENCE_AXES = Object.freeze([
  {
    key: 'epistemic_class',
    label: 'Class', labelKey: 'evidence.axis.epistemic_class',
    basisKey: 'epistemic_class_basis',
    sentinel: 'UNCLASSIFIED',
    values: {
      MEASURED: v('Measured', TONE.measured, 'Observed by an instrument or provider measurement.', 'evidence.epistemic_class.MEASURED', 'evidence.epistemic_class.MEASURED.note'),
      COMPUTED: v('Computed', TONE.computed, 'Derived by software from inputs; reproducible, not observed.', 'evidence.epistemic_class.COMPUTED', 'evidence.epistemic_class.COMPUTED.note'),
      CURATED: v('Curated', TONE.curated, 'Documentary or human-curated record with sources.', 'evidence.epistemic_class.CURATED', 'evidence.epistemic_class.CURATED.note'),
      INTERPRETIVE: v('Interpretive', TONE.interpretive, 'A model or interpretation; explicitly not a measurement.', 'evidence.epistemic_class.INTERPRETIVE', 'evidence.epistemic_class.INTERPRETIVE.note'),
      UNCLASSIFIED: v('Unclassified', TONE.neutral, 'The producer has not declared how this was known; nothing is assumed.', 'evidence.epistemic_class.UNCLASSIFIED', 'evidence.epistemic_class.UNCLASSIFIED.note'),
    },
  },
  {
    key: 'data_stage',
    label: 'Stage', labelKey: 'evidence.axis.data_stage',
    sentinel: 'UNKNOWN',
    values: {
      RAW: v('Raw', TONE.neutral, undefined, 'evidence.data_stage.RAW'), NORMALIZED: v('Normalized', TONE.neutral, undefined, 'evidence.data_stage.NORMALIZED'), CANONICAL: v('Canonical', TONE.neutral, undefined, 'evidence.data_stage.CANONICAL'),
      EVIDENCE_CLASSIFICATION: v('Evidence classification', TONE.neutral, undefined, 'evidence.data_stage.EVIDENCE_CLASSIFICATION'), FINDING: v('Finding', TONE.curated, undefined, 'evidence.data_stage.FINDING'),
      COMPUTATION: v('Computation', TONE.computed, undefined, 'evidence.data_stage.COMPUTATION'), INTERPRETATION: v('Interpretation', TONE.interpretive, undefined, 'evidence.data_stage.INTERPRETATION'),
      REPORT: v('Report', TONE.neutral, undefined, 'evidence.data_stage.REPORT'), UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.data_stage.UNKNOWN'),
    },
  },
  {
    key: 'identity_state',
    label: 'Identity', labelKey: 'evidence.axis.identity_state',
    basisKey: 'identity_basis',
    sentinel: 'UNRESOLVED',
    values: {
      BOUND: v('Bound', TONE.good, 'Identity bound by an adjudicated decision.', 'evidence.identity_state.BOUND', 'evidence.identity_state.BOUND.note'),
      CANDIDATE: v('Candidate', TONE.caution, 'Candidate identity; not a decision.', 'evidence.identity_state.CANDIDATE', 'evidence.identity_state.CANDIDATE.note'),
      UNRESOLVED: v('Unresolved', TONE.neutral, 'No identity adjudication.', 'evidence.identity_state.UNRESOLVED', 'evidence.identity_state.UNRESOLVED.note'),
      CONFLICTING: v('Conflicting', TONE.danger, 'Contradicting identity assertions exist.', 'evidence.identity_state.CONFLICTING', 'evidence.identity_state.CONFLICTING.note'),
    },
  },
  {
    key: 'source_state',
    label: 'Source', labelKey: 'evidence.axis.source_state',
    basisKey: 'source_state_basis',
    sentinel: 'SOURCE_MISSING',
    values: {
      SOURCE_BOUND: v('Bound', TONE.good, 'Source record resolves with a retrievable locator.', 'evidence.source_state.SOURCE_BOUND', 'evidence.source_state.SOURCE_BOUND.note'),
      SOURCE_REPORTED: v('Reported', TONE.caution, 'A source is cited but the Hub cannot bind it.', 'evidence.source_state.SOURCE_REPORTED', 'evidence.source_state.SOURCE_REPORTED.note'),
      SOURCE_MISSING: v('Missing', TONE.danger, 'No source reference.', 'evidence.source_state.SOURCE_MISSING', 'evidence.source_state.SOURCE_MISSING.note'),
      SOURCE_BLOCKED: v('Blocked', TONE.danger, 'Source exists but is blocked or unavailable.', 'evidence.source_state.SOURCE_BLOCKED', 'evidence.source_state.SOURCE_BLOCKED.note'),
    },
  },
  {
    key: 'temporal_state',
    label: 'Time state', labelKey: 'evidence.axis.temporal_state',
    basisKey: 'temporal_state_basis',
    sentinel: 'UNKNOWN',
    values: {
      LIVE: v('Live', TONE.good, undefined, 'evidence.temporal_state.LIVE'), CURRENT: v('Current', TONE.good, undefined, 'evidence.temporal_state.CURRENT'), STALE: v('Stale', TONE.danger, undefined, 'evidence.temporal_state.STALE'),
      HISTORICAL: v('Historical', TONE.neutral, undefined, 'evidence.temporal_state.HISTORICAL'), UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.temporal_state.UNKNOWN'),
    },
  },
  {
    key: 'temporal_precision',
    label: 'Time precision', labelKey: 'evidence.axis.temporal_precision',
    basisKey: 'temporal_basis',
    sentinel: 'UNKNOWN',
    values: {
      EXACT_TIMESTAMP: v('Exact timestamp', TONE.good, undefined, 'evidence.temporal_precision.EXACT_TIMESTAMP'), BOUNDED_INTERVAL: v('Bounded interval', TONE.caution, undefined, 'evidence.temporal_precision.BOUNDED_INTERVAL'),
      DATE_ONLY: v('Date only', TONE.neutral, undefined, 'evidence.temporal_precision.DATE_ONLY'), MONTH_YEAR: v('Month/year', TONE.neutral, undefined, 'evidence.temporal_precision.MONTH_YEAR'),
      YEAR_ONLY: v('Year only', TONE.neutral, undefined, 'evidence.temporal_precision.YEAR_ONLY'), APPROXIMATE: v('Approximate', TONE.caution, undefined, 'evidence.temporal_precision.APPROXIMATE'), UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.temporal_precision.UNKNOWN'),
    },
  },
  {
    key: 'observation_state',
    label: 'Observation', labelKey: 'evidence.axis.observation_state',
    basisKey: 'observation_state_basis',
    sentinel: 'UNKNOWN',
    values: {
      OBSERVED_PRESENT: v('Observed present', TONE.good, undefined, 'evidence.observation_state.OBSERVED_PRESENT'),
      OBSERVED_ABSENT: v('Observed absent', TONE.caution, 'Absence declared with a coverage basis.', 'evidence.observation_state.OBSERVED_ABSENT', 'evidence.observation_state.OBSERVED_ABSENT.note'),
      NOT_OBSERVED: v('Not observed', TONE.neutral, 'Not observed is not the same as observed absent.', 'evidence.observation_state.NOT_OBSERVED', 'evidence.observation_state.NOT_OBSERVED.note'),
      UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.observation_state.UNKNOWN'),
    },
  },
  {
    key: 'geometry_precision',
    label: 'Geometry', labelKey: 'evidence.axis.geometry_precision',
    basisKey: 'geometry_basis',
    sentinel: 'UNKNOWN',
    values: {
      OBSERVED_POINT: v('Observed point', TONE.good, undefined, 'evidence.geometry_precision.OBSERVED_POINT'), INTERPRETED_POINT: v('Interpreted point', TONE.caution, undefined, 'evidence.geometry_precision.INTERPRETED_POINT'),
      REPRESENTATIVE_POINT: v('Representative point', TONE.caution, 'A point standing in for an area; not an observed location.', 'evidence.geometry_precision.REPRESENTATIVE_POINT', 'evidence.geometry_precision.REPRESENTATIVE_POINT.note'),
      AREA_REFERENCE: v('Area reference', TONE.neutral, undefined, 'evidence.geometry_precision.AREA_REFERENCE'), UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.geometry_precision.UNKNOWN'),
    },
  },
]);

export const EDGE_STATES = Object.freeze({
  DOCUMENTED: v('Documented', TONE.good, undefined, 'evidence.edge.DOCUMENTED'),
  COMPUTED: v('Computed', TONE.computed, undefined, 'evidence.edge.COMPUTED'),
  CANDIDATE: v('Candidate', TONE.caution, 'A discovery signal, not a relationship claim.', 'evidence.edge.CANDIDATE', 'evidence.edge.CANDIDATE.note'),
  CONFLICTING: v('Conflicting', TONE.danger, undefined, 'evidence.edge.CONFLICTING'),
  REJECTED: v('Rejected', TONE.neutral, undefined, 'evidence.edge.REJECTED'),
  UNKNOWN: v('Unknown', TONE.neutral, undefined, 'evidence.edge.UNKNOWN'),
});

export const CONTRADICTION_STATES = Object.freeze({
  OPEN: v('Open', TONE.danger, undefined, 'evidence.contradiction.OPEN'), NARROWED: v('Narrowed', TONE.caution, undefined, 'evidence.contradiction.NARROWED'), RESOLVED: v('Resolved', TONE.good, undefined, 'evidence.contradiction.RESOLVED'),
  SUPERSEDED: v('Superseded', TONE.neutral, undefined, 'evidence.contradiction.SUPERSEDED'), UNRESOLVABLE: v('Unresolvable', TONE.caution, undefined, 'evidence.contradiction.UNRESOLVABLE'),
});

export const SYNTHETIC_TONE = TONE.danger;

/** The display value for one axis of an Evidence Object; fails closed to the axis sentinel. */
export function axisValue(axis, value) {
  const key = typeof value === 'string' && axis.values[value] ? value : axis.sentinel;
  return { value: key, ...axis.values[key] };
}

export function edgeState(value) {
  const key = typeof value === 'string' && EDGE_STATES[value] ? value : 'UNKNOWN';
  return { value: key, ...EDGE_STATES[key] };
}

export function contradictionState(value) {
  const key = typeof value === 'string' && CONTRADICTION_STATES[value] ? value : 'OPEN';
  return { value: key, ...CONTRADICTION_STATES[key] };
}

/** Deep link to the provenance inspector for a Hub store record. */
export function evidenceHref(collection, recordId) {
  return `/evidence/${encodeURIComponent(collection)}/${encodeURIComponent(recordId)}`;
}

/**
 * The canonical Evidence Object reference for a UI row, or null.
 * Only rows projected from a producer's canonical stream (they carry
 * `_producers`) have one; locally created or seeded rows do not.
 */
export function canonicalEvidenceRef(row) {
  if (!row || !Array.isArray(row._producers) || row._producers.length === 0) return null;
  if (row.observation_id) return { collection: 'Observations', id: String(row.observation_id) };
  if (row.relationship_id) return { collection: 'Relationships', id: String(row.relationship_id) };
  if (row.alert_id) return { collection: 'Alerts', id: String(row.alert_id) };
  if (row.entity_id) return { collection: 'Entities', id: String(row.entity_id) };
  if (row.source_id && 'source_name' in row) return { collection: 'Sources', id: String(row.source_id) };
  return null;
}
