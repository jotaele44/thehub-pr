# Twin capability integration

TheHub owns the census that maps the Twin reference application
(`twin.parapsychlab.io`) onto the Federation. The reference is used only as a
**capability** reference. Its styling, its Skinwalker Ranch content and its
category labels are not copied.

## Two separate denominators

| Manifest | Path | What it counts |
|---|---|---|
| `TWIN_OBSERVED_CAPABILITY_MANIFEST_V1` | `federation/twin/TWIN_OBSERVED_CAPABILITY_MANIFEST_V1.json` | Exactly the 223 elements in the operator's frame-by-frame census of a 36.37 s recording, each with one Federation disposition |
| `FEDERATION_TWIN_DERIVED_EXTENSION_MANIFEST_V1` | `federation/twin/FEDERATION_TWIN_DERIVED_EXTENSION_MANIFEST_V1.json` | Federation-native extensions inspired by the reference. Every entry has `origin: FEDERATION_DERIVED` |

A derived entry is never counted as a Twin capability. The validator rejects
any derived name or alias that repeats an observed element.

## Evidence for the observed census

| `evidence_status` | Meaning |
|---|---|
| `RECORDED` | The element was rendered or exercised in the recording |
| `INFERRED_FROM_LABEL` | Only a navigation label or descriptive text was seen; the workspace body was not opened. This applies to rows 211–217 (Archive semantics taken from the Data page), 221 and 222 |
| `LIVE_VERIFIED` | Not used. A crawler of the live endpoint sees only the application shell |

`live_bundle_corroboration` records the SHA-256 of each client bundle file
captured on 2026-09-25, plus the literal label found per row. It is T1
technical corroboration only. It never changes `evidence_status` and never
adds a row. Bundle modules that are not in the recording, such as the
password-gated visitor analytics module, are listed under
`unrecorded_bundle_modules` and are not counted.

## Disposition fields

| Field | Values and rules |
|---|---|
| `canonical_repo` / `producer` | Exactly one in-scope repo per row, and the two fields must be equal. `centinelas-pr` is out of scope |
| `implementation_status` | `EXISTING` and `EXTEND` must cite `existing_equivalent`. `NEW` records `search_terms_without_equivalent`. `NOT_APPLICABLE` requires a `rationale`. `BLOCKED` requires a `blocker` |
| `canonical_gui_home` | Always a TheHub route, because TheHub is the only product surface (ADR 0001). `producer_diagnostic_gui` names the producer's diagnostic surface |
| `phase` | 1–10 of the Federation Max Implementation Directive |
| `delivery_state` | One of the values below, and it must agree with `implementation_status` |

`delivery_state` values:

- `ALREADY_PRESENT`
- `SCHEDULED_THIS_RUN`, `PARTIAL_THIS_RUN` and `IMPLEMENTED_THIS_RUN`. These three record run 1 and are only valid for Phases 1–3.
- `SCHEDULED_RUN_2`, `PARTIAL_RUN_2` and `IMPLEMENTED_RUN_2`. These record run 2 and are only valid for Phases 4 (OVNIS), 5 (Spiderweb) and 6 (Skywatcher). A later run never rewrites what an earlier run recorded.
- `SCHEDULED_RUN_3`, `PARTIAL_RUN_3` and `IMPLEMENTED_RUN_3`. These record run 3 and are only valid for Phase 7 (AguaYLuz).
- `DEFERRED`
- `BLOCKED`
- `NOT_APPLICABLE`

### Category labels

Category labels come from Federation data. For example, the Twin "Cattle"
category maps to OVNIS's own `Mutilation` object type. Twin-only categories
with no Federation data behind them are `NOT_APPLICABLE`: Portal, Mesa,
Hitchhiker, History, and drilling correlations.

## Validation

```bash
python3 scripts/validate_twin_manifests.py          # CI check
python3 scripts/validate_twin_manifests.py --write  # refresh reconciliation blocks
pytest tests/test_twin_capability_manifests.py
```

The `reconciliation` block in each manifest is derived from the rows by
`hub.twin_manifest` and is never edited by hand. The observed census counts as
closed only when all of the following hold:

- `OBSERVED_TOTAL = 223`
- `ACCOUNTED_FOR = 223`
- `UNACCOUNTED = 0`

A closed census does **not** mean all 223 capabilities are implemented. It
means each one has an explicit disposition backed by evidence.

## Run 1 record

[`TWIN_RUN1_RECONCILIATION.md`](TWIN_RUN1_RECONCILIATION.md) is the closing record for run 1 (Phases 1–3). It lists the delivery counts, every pull request and merged SHA, and the producer verification. It also records:

- MoneySweep's BLOCKED status;
- why the evidence contracts remain CANDIDATE;
- the leads logged for later phases.

## Run 2 (Phases 4, 5 and 6)

Run 2 delivers Phase 4 (OVNIS), Phase 5 (Spiderweb) and Phase 6 (Skywatcher). Its records are marked `IMPLEMENTED_RUN_2`, `PARTIAL_RUN_2` or a reasoned `DEFERRED`.

| Delivery | Document |
|---|---|
| Event timeline (`/timeline`) | [`EVENT_TIMELINE_V1.md`](EVENT_TIMELINE_V1.md) |
| Research Hub (`/research`), case reconstruction (`/research/case/:caseId`), and the `/ovnis` reports workspace and show log | [`RESEARCH_HUB_V1.md`](RESEARCH_HUB_V1.md) |
| Property Map (`/gis?view=property-map`): precision-styled records, Location Intel, municipality-level OVNIS cases and layer provenance (Phase 5, P5-A) | [`PROPERTY_MAP_V1.md`](PROPERTY_MAP_V1.md) |
| Digital Twin (`/gis?view=digital-twin`): four synchronized panels over uniform-datum NOAA CUDEM terrain, DEM and imagery provenance, temporal playback, honest finding and live counters, and GeoJSON/USD export (Phase 5, P5-B) | [`DIGITAL_TWIN_V1.md`](DIGITAL_TWIN_V1.md) |
| Datum awareness (GEOID18 applied to the Digital Twin's heights), the subsurface separation view (`/gis?view=interpretive-layers`) and the AOI comparison with negative controls (`/gis?view=aoi-comparison`) (Phase 5, P5-C) | [`SUBSURFACE_AND_CONTROLS_V1.md`](SUBSURFACE_AND_CONTROLS_V1.md) |
| Sky workspace (`/skywatcher?view=sky`): the Sun, Moon and naked-eye planets for an explicit observer and UTC instant, computed in the browser and held to JPL Horizons and USNO, plus the latest NOAA SWPC Kp, solar-wind speed and IMF Bz (Phase 6, P6-A) | [`SKY_WORKSPACE_V1.md`](SKY_WORKSPACE_V1.md) |
| Satellites in the Sky workspace: the ISS, Hubble and the Chinese space station placed in the sky, with their passes, sunlit state and a geometry-only visible-pass candidate, from CelesTrak GP elements propagated with SGP4 in the browser and held to the Vallado verification set and an independent Skyfield reference (Phase 6, P6-B) | [`SKY_WORKSPACE_V1.md`](SKY_WORKSPACE_V1.md) |
| "Rule out the ordinary" in the Sky workspace: a reported sight line (or camera field of view) checked in the browser against the Sun, Moon, planets and bright stars, the three satellites, aircraft tracks the person loads (CSV, a provider playback export as it is, or GeoJSON) and the NOAA CUDEM terrain horizon, held to Skyfield, the US Naval Observatory and closed forms, with an optional 3D view of the check's sky over CUDEM terrain (opened on the person's word; TWIN-120 partial), ending in a downloadable `sky-exclusion-v1` receipt that is NOT_CERTIFIED and lists geometric coincidences, what was not checked and what such a check cannot assess (Phase 6, P6-C; TWIN-118, TWIN-117 partial, FDX-032 to FDX-040) | [`SKY_WORKSPACE_V1.md`](SKY_WORKSPACE_V1.md) |
| Line of sight between two places, other sources on one timeline and a time scrubber in the Sky workspace: a point-to-point line of sight over NOAA CUDEM that downloads a `sky-line-of-sight-record-v1` record, the times a person types for a camera, a witness or a sensor aligned with the reported window and recorded in the receipt's `alignment` section (held to Skywatcher's own replay code on 259 scenarios), and a slider with step buttons, a way back and an optional Play over the Rule-out chart, which shows the sky at any instant of the window as a view that does not change the receipt (`scrub.js`, `ScrubPanel.jsx`) (Phase 6, P6-D; FDX-032, FDX-038 and FDX-040 implemented) | [`SKY_WORKSPACE_V1.md`](SKY_WORKSPACE_V1.md) |

OVNIS owns the research record. Its ledgers, validator, duplicate candidates and case reports are documented in the [ovnis-pr research-ledger doc](https://github.com/jotaele44/ovnis-pr/blob/main/docs/RESEARCH_LEDGERS.md).

## Run 3 (Phase 7)

Run 3 delivers Phase 7 (AguaYLuz) in parts, one pull request at a time. Its records are marked `IMPLEMENTED_RUN_3`, `PARTIAL_RUN_3` or a reasoned `DEFERRED`. Under ADR 0006 the Hub owns external acquisition, so each part reads its public source directly from the browser, with no key and nothing stored, and the AguaYLuz page is its home (`/aguayluz`, tab `environment`).

| Delivery | Document |
|---|---|
| Earthquakes around a place, in a window, at or above a magnitude, read once from the U.S. Geological Survey's FDSN event service, with each count carrying its radius, window and floor, a failed read never shown as zero, and a real frozen answer as its reference (Phase 7, P7-A: TWIN-026, 027, 103, 104, 105, 110) | [`ENVIRONMENT_WORKSPACE_V1.md`](ENVIRONMENT_WORKSPACE_V1.md) |
| The latest report of a weather station of Puerto Rico from the National Weather Service's station API, with each quantity set beside the raw METAR decoded in the browser (the service's parsed fields lose what the raw report says), cloud cover as layers, a station with no report said so and a failed read showing no value, held to 164 real reports and to values read off real raw reports by hand (Phase 7, P7-B: TWIN-034, 035, 036, 037, 038) | [`ENVIRONMENT_WORKSPACE_V1.md`](ENVIRONMENT_WORKSPACE_V1.md) |
| A registry of the stations the National Weather Service lists for Puerto Rico, opened on the person's word and filtered in the browser, and an on-demand check of one station's latest report with six flags (the service's own quality codes, what is not reported, the age of the report, two dew-point rules and calibration, which no source read covers), each a screening rule with its method and none a finding about an instrument; recorded `PARTIAL_RUN_3` because no source read gives an instrument, an operator or a calibration, and the USGS gauges are not in this registry but have their own panel (Phase 7, P7-C: FDX-042, 044) | [`ENVIRONMENT_WORKSPACE_V1.md`](ENVIRONMENT_WORKSPACE_V1.md) |
| The stream and lake gauges the U.S. Geological Survey lists for Puerto Rico, read only when the person presses a button (three plain GETs, no key, nothing stored): one row for each gauge and parameter (streamflow and gage height) with the latest reading and the newest daily mean as two different statistics, the Survey's own Provisional or Approved label on every value, a value the service leaves empty shown as no value and never 0, a gauge that has stopped reporting shown with its last time, and a failed or rate-limited read showing no row and no count; held to real frozen answers, to hand-built hostile answers and to mutation checks; recorded `PARTIAL_RUN_3` because the watershed, river and reservoir relationships (EPA WATERS, NHDPlus) stay deferred and only two parameters are read (Phase 7, P7-F: FDX-046 in part) | [`ENVIRONMENT_WORKSPACE_V1.md`](ENVIRONMENT_WORKSPACE_V1.md) |
