// P7-C (FDX-044): the quality flags of one station's latest report.
//
// A flag says what a source gave, or what a stated rule makes of it, and never more:
//   GIVEN       the service's own quality-control code for a value, as it gave it (OBSERVED: the service decided it, not this page);
//   LISTED/NONE the quantities that neither the service nor the raw report gives (a listing, not a judgement: this page does not know what a station is meant to report);
//   FLAGGED     a rule of this page found something (COMPUTED: the rule's method is part of the flag, and it is a screening rule, never a finding about the instrument);
//   CLEAR       the rule did not flag it (never "verified": a report can pass every rule here and still be wrong);
//   NOT_CHECKED an input of the rule is missing or the sources disagree: this is never read as clear, and the reason is given;
//   NOT_COVERED no source this page reads says (calibration).
// Nothing is corrected, dropped or scored: the values a rule used are returned as the report gave them.
export const STALE_AFTER_MS = 3 * 3_600_000;
export const DEPRESSION_LIMIT_C = 25;
export const DEW_POINT_ABOVE_LIMIT_C = 1;
export const FLAG_KEYS = Object.freeze(['SOURCE_QC', 'NOT_REPORTED', 'STALE', 'DEW_POINT_ABOVE_TEMPERATURE', 'DEW_POINT_DEPRESSION', 'CALIBRATION']);

const NO_REPORT_READ = 'no report was read';
const NOT_A_FINDING = 'It is a screening rule of this page, not a finding about the instrument: the cause (the sensor, the report, its transmission) is not known.';
const METHOD = Object.freeze({
  SOURCE_QC: 'The service\'s own quality-control code for each value it gave, as it gave it (the codes are defined by the Meteorological Assimilation Data Ingest System). A value decoded from the raw report has no code of its own and is not counted here.',
  NOT_REPORTED: 'Neither the service nor the raw report gives a value. Some are normally absent (a gust is reported only when there is one, a calm wind has no direction), and this page does not know which quantities a station is meant to report (its instruments are not covered by any source read), so it lists them and does not judge.',
  STALE: `The report is more than ${STALE_AFTER_MS / 3_600_000} hours older than the moment it was read. This is this page's own limit: the station's reporting schedule is not known (no source read gives it), so a station that reports less often is flagged by it and one that reports more often is not. ${NOT_A_FINDING}`,
  DEW_POINT_ABOVE_TEMPERATURE: `The dew point is more than ${DEW_POINT_ABOVE_LIMIT_C} °C above the temperature. In air a dew point is at most the temperature (two whole-degree values can differ by ${DEW_POINT_ABOVE_LIMIT_C} °C by rounding alone, which is why the limit is ${DEW_POINT_ABOVE_LIMIT_C}). ${NOT_A_FINDING}`,
  DEW_POINT_DEPRESSION: `The temperature minus the dew point is more than ${DEPRESSION_LIMIT_C} °C. Every other real report this rule was checked against differed by less than 10 °C, so the limit sits in a wide gap, but it is a convention of this page. ${NOT_A_FINDING}`,
  CALIBRATION: 'Whether a station\'s instruments are calibrated.',
});

const deepFreeze = (value) => {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) deepFreeze(inner);
    Object.freeze(value);
  }
  return value;
};

const flag = (key, status, extra = {}) => ({ key, status, method: METHOD[key], ...extra });
const calibration = () => flag('CALIBRATION', 'NOT_COVERED', { reason: 'No source this page reads says whether a station\'s instruments are calibrated, so nothing here says or implies it.' });

function sourceQuality(assessment) {
  const byCode = new Map();
  const withoutCode = [];
  for (const q of assessment.quantities) {
    if (q.field === null) continue; // the service gave no value: there is no code of its to count
    const code = q.field.qc;
    if (typeof code !== 'string') { withoutCode.push(q.key); continue; }
    if (!byCode.has(code)) byCode.set(code, []);
    byCode.get(code).push(q.key);
  }
  const codes = [...byCode.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([code, quantities]) => ({ code, count: quantities.length, quantities }));
  if (codes.length === 0 && withoutCode.length === 0) return flag('SOURCE_QC', 'NOT_CHECKED', { reason: 'the service gave no value with a code' });
  return flag('SOURCE_QC', 'GIVEN', { codes, withoutCode });
}

function notReported(assessment) {
  const missing = [...assessment.quantities, assessment.clouds].filter((q) => q.status === 'NOT_REPORTED').map((q) => q.label);
  return flag('NOT_REPORTED', missing.length ? 'LISTED' : 'NONE', { missing });
}

function stale(assessment) {
  const age = assessment.ageMs;
  if (!Number.isFinite(age)) return flag('STALE', 'NOT_CHECKED', { reason: 'the age of the report is not known' });
  if (age < 0) return flag('STALE', 'NOT_CHECKED', { reason: 'the report is dated after the time of the read (the clocks differ), so its age is not known' });
  return flag('STALE', age > STALE_AFTER_MS ? 'FLAGGED' : 'CLEAR', { ageMs: age, limitMs: STALE_AFTER_MS });
}

// The value a rule may use: the one both sources agree on, or the only one there is. Where they disagree neither is chosen (the page does not choose), and where
// there is none the rule cannot be applied.
function usable(q) {
  if (q.shown) return { value: q.shown.value, source: q.shown.source };
  if (q.status === 'DISAGREE') return { reason: `the service and the raw report disagree about the ${q.label.toLowerCase()}, so neither value is used here` };
  return { reason: `${q.label} is not reported` };
}

function dewPointRules(assessment) {
  const t = usable(assessment.quantities.find((q) => q.key === 'temperature'));
  const td = usable(assessment.quantities.find((q) => q.key === 'dewpoint'));
  if (t.reason || td.reason) {
    const reason = [t.reason, td.reason].filter(Boolean).join('; ');
    return [flag('DEW_POINT_ABOVE_TEMPERATURE', 'NOT_CHECKED', { reason }), flag('DEW_POINT_DEPRESSION', 'NOT_CHECKED', { reason })];
  }
  const depressionC = t.value - td.value;
  const values = { temperature: t, dewpoint: td };
  return [
    flag('DEW_POINT_ABOVE_TEMPERATURE', -depressionC > DEW_POINT_ABOVE_LIMIT_C ? 'FLAGGED' : 'CLEAR', { depressionC, limitC: DEW_POINT_ABOVE_LIMIT_C, values }),
    flag('DEW_POINT_DEPRESSION', depressionC > DEPRESSION_LIMIT_C ? 'FLAGGED' : 'CLEAR', { depressionC, limitC: DEPRESSION_LIMIT_C, values }),
  ];
}

// The flags of one read of a station (the result of `loadObservation`). A read with no report has nothing to check: every flag but calibration is NOT_CHECKED.
export function qualityOf(result) {
  // Reported only when there is a report to read: a read that is not well formed (an OK with no assessment, an unknown state, nothing at all) is unavailable, not reported.
  const reported = result?.state === 'OK' && Boolean(result.assessment);
  const availability = reported ? 'REPORTED' : (result?.state === 'NO_REPORT' || result?.state === 'REFUSED') ? result.state : 'UNAVAILABLE';
  if (!reported) {
    const none = (key) => flag(key, 'NOT_CHECKED', { reason: NO_REPORT_READ });
    return deepFreeze({
      availability, ageMs: null,
      flags: [none('SOURCE_QC'), none('NOT_REPORTED'), none('STALE'), none('DEW_POINT_ABOVE_TEMPERATURE'), none('DEW_POINT_DEPRESSION'), calibration()],
    });
  }
  const { assessment } = result;
  const [above, depression] = dewPointRules(assessment);
  return deepFreeze({
    availability, ageMs: assessment.ageMs,
    flags: [sourceQuality(assessment), notReported(assessment), stale(assessment), above, depression, calibration()],
  });
}
