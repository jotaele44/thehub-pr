# PRII Federation — Architecture

## Roles

| Role | Repos | Responsibility |
|------|-------|----------------|
| **Hub** | `thehub-pr` (this repo) | Owns canonical schemas; discovers producers; validates + aggregates their exports; correlates entities across producers into derived relationship edges. |
| **Producer** | `moneysweep-pr`, `spiderweb-pr`, `aguayluz-pr`, `ovnis-pr`, `skywatcher-pr`, `centinelas-pr` | Domain node. Emits `federation.json` + an export package of JSONL streams. |
| **Consumer** | `Puerto-Rico-Integrated-Intelligence-System` (PRIIS) | Downstream analytics. Reads Hub aggregate outputs to rank leads. **Not** the hub. |

The **producer boundary** is artifact-based, not a live network service: producers publish export
packages in their own repos; the Hub fetches and merges them. Producers never share a database with
the Hub and do not depend on Hub RPC. This constraint does not make the Hub's own product surface
artifact-only: under ADR 0001 and ADR 0003, `server/backend` is a live application and may host the
Control Plane and read-only Intelligence API. Evidence ingestion runs as separate workers inside the
Hub deployment boundary. Those workers exchange data with the API only through promoted snapshots;
no producer contract or producer runtime boundary changes.

**One deliberate, scoped exception (ADR 0001, Phase 3):** `packages/prii_maintenance/` is a
dependency-free stdlib package hosted in this repo and consumed by producers as a pinned
git-URL pip dependency — the first time a producer takes a *build-time* dependency on
`thehub-pr`. This does not reverse the artifact-only design: it is one shared library with
no runtime coupling, versioned by tag, bumped one producer at a time.

**A second scoped exception, now ended (ADR 0012): the Source Monitor.** A hub-side registry
reader (`hub source-monitor`) once read producers' own source registries from a workspace
checkout, outside the frozen contract. ADR 0013 retired it producer by producer, and it was
deleted on 2026-11-17 once the last producer (`moneysweep-pr`) emitted the `source_monitors`
stream. Every producer now reports its sources through that stream; `hub ingest` projects it
into `MonitoredSources` and flags any producer in its `MONITOR_STREAM_PRODUCERS` set whose
rows are missing from the aggregate.

## Data flow

```
producer repo                         thehub-pr
─────────────                         ─────────
federation.json   ──(discover)──▶  registry/producers.yaml
exports/…/manifest.json + *.jsonl ─(fetch)──▶ hub.validate.validate_package
                                       │  schema-validate every row, verify sha256 + counts
                                       ▼
                                  hub.aggregate.aggregate
                                       │  dedup by deterministic id, record _producers provenance
                                       ▼
                            data/aggregate/{sources,entities,relationships,…}.jsonl
                            data/aggregate/graph_summary.json
                                       │
                                  hub.correlate.correlate
                                       │  link cross-producer entities (name / external-id / location /
                                       │  funding-date / alert / observation footprint)
                                       ▼
                            data/aggregate/correlations.jsonl  (derived federation_relationship rows)

data/aggregate/source_monitors.jsonl ──(hub ingest, ADR 0013)──▶ MonitoredSources + SourceMonitorSummary
  (every producer emits the stream; an expected producer with no rows is reported as a gap)
```

## Canonical streams & id namespaces

| Stream | Id pattern | Schema | Required? |
|--------|-----------|--------|-----------|
| `sources` | `src_[a-f0-9]{32}` | `federation_source.schema.json` | yes |
| `entities` | `ent_[a-f0-9]{32}` | `federation_entity.schema.json` | yes |
| `relationships` | `rel_[a-f0-9]{32}` | `federation_relationship.schema.json` | yes |
| `funding_awards` | `awd_[a-f0-9]{32}` | `federation_funding_award.schema.json` | optional |
| `transactions` | `txn_[a-f0-9]{32}` | `federation_transaction.schema.json` | optional |
| `observations` | producer-defined | producer-specific (e.g. airspace) | optional |
| `alerts` | `alrt_[a-f0-9]{32}` | `federation_alert.schema.json` | optional |
| `source_monitors` | `mon_[a-f0-9]{32}` | `federation_source_monitor.schema.json` | optional |

Ids are **deterministic functions of row content**, so the same fact emitted by two producers
collapses to one aggregated row whose `_producers` list records every contributor.

## Producer registration protocol

1. Add `federation.json` to the producer repo root (validate with `hub validate-manifest`).
2. Produce an export package and validate it with `hub validate-package`.
3. Add an entry to [`registry/producers.yaml`](registry/producers.yaml) here, with `status`:
   - `planned` → repo not yet created
   - `pending` → repo exists, not yet conformant
   - `ready_for_discovery` → `federation.json` on `main`, exports validate
4. The Hub's `aggregate` step then includes the producer automatically.

## Readiness gates

`federation_readiness_gate.ready_for_hub_discovery` lets the Hub list/aggregate a producer's
already-published exports. `ready_for_hub_live_execution` (running the producer's
`hub_callable_commands` against live sources) is a stricter gate, typically blocked until manual
sources are materialized and runtime keys are supplied. `hub fetch --run` enforces it for the
one command it runs: a producer's `export_canonical` in `--mode production` is refused unless the
gate is `true`, while a `--mode test` export runs with the gate closed.
`hub validate-federation` also reports, per producer, where the gate, the mode named in
`export_canonical` and the `mode` stamped in a committed package disagree (`mode_disagreements`).
That is a report: it changes no blocker class or exit code.

## Evidence Object and epistemic state (candidate)

Any canonical stream row can be viewed as a `FEDERATION_EVIDENCE_OBJECT_V1`. The view keeps these
axes independent of one another:

- data stage;
- epistemic class: MEASURED, COMPUTED, CURATED or INTERPRETIVE;
- identity state;
- source state;
- temporal state and temporal precision;
- observation semantics;
- geometry precision.

Every Evidence Object also carries its lineage, contradictions, citations and a row SHA-256.
Three contracts define it. All three are **CANDIDATE** and are not yet pinned in
`schemas/FROZEN.sha256`:

- `schemas/federation/epistemic_state.v1.schema.json`
- `schemas/federation/evidence_object.v1.schema.json`
- `schemas/federation/evidence_lineage.v1.schema.json`

`hub.evidence_object.project_evidence_object` builds the view as a read-only projection, and
`GET /api/evidence/{collection}/{record_id}` serves it. It is rendered at
`/evidence/:collection/:id`.

Producers can declare state by attaching an additive `evidence_state` object to a row. Anything a
producer does not declare fails closed and is never guessed. See
[`docs/federation/EVIDENCE_OBJECT_V1.md`](docs/federation/EVIDENCE_OBJECT_V1.md).

### Search and entity composition (candidate)

`GET /api/search` (`hub.federated_search`) is a lexical index over the entities, sources,
observations and alerts the Hub store already holds:

- every query word must match;
- synthetic rows are excluded by default and counted;
- each producer is reported `AVAILABLE` or `NO_DATA`.

`GET /api/entity/{record_id}` (`hub.entity_composition`, contract
`FEDERATION_ENTITY_COMPOSITION_V1`) composes one entity from the rows linked to it. It
reports identity exactly as recorded and runs no matching.

Both are rendered at `/search` and `/entity/:id`, and the command palette (Ctrl/Cmd+K) reaches
them. See [`docs/federation/SEARCH_AND_ENTITY_V1.md`](docs/federation/SEARCH_AND_ENTITY_V1.md).

`GET /api/timeline` (`hub.event_timeline`) orders the OVNIS case observations the store holds,
keeping each date at its recorded precision and each place as the source gives it. It is
rendered at `/timeline`. See [`docs/federation/EVENT_TIMELINE_V1.md`](docs/federation/EVENT_TIMELINE_V1.md).

`GET /api/constellation` (`hub.constellation`, contract `federation-constellation-v1`) draws the
seven apps as one graph with two lenses:

- **Code:** each app's components and the CALL / HANDOFF / RESULT edges between them, declared in
  `registry/constellation.v1.json` and checked against the repo by its tests.
- **Content:** the records they move, with exported totals, rows stored in this Hub, lineage,
  sample rows and synthetic correlation candidates.

It is rendered at `/constellation` as an animated stage tour. See
[`docs/federation/CONSTELLATION_V1.md`](docs/federation/CONSTELLATION_V1.md).

`GET /api/research` (`hub.research_composition`, contract `federation-research-v1`) serves the
research record OVNIS curates and exports as typed entity rows:

- topics, findings, hypotheses with their falsification checks, and contradictions;
- duplicate-case adjudications, the research queue, media episodes and per-case reports.

Empty ledgers report `NONE_RECORDED`, and a computed duplicate pair stays an unreviewed
CANDIDATE. The record is rendered at `/research`, `/research/case/:caseId` and the `/ovnis`
Reports and Show Log tabs. See [`docs/federation/RESEARCH_HUB_V1.md`](docs/federation/RESEARCH_HUB_V1.md).

`GET /api/spatial/features` and `GET /api/spatial/intel` (`hub.spatial_features`, contract
`federation-spatial-features-v1`) place Hub-held records on the Property Map
(`/gis?view=property-map`). A record is drawn only where its producer declared a point
precision, and it is styled by that precision. Every other record is counted, and a recorded
municipality is passed through as recorded and outlined on its municipio by exact name. Nothing
is geocoded. See [`docs/federation/PROPERTY_MAP_V1.md`](docs/federation/PROPERTY_MAP_V1.md).

The same features carry each record's time at the precision its producer recorded (`time_start`
and `time_end`, with `time_basis` and `temporal_state`). The Digital Twin (`/gis?view=digital-twin`)
draws them in four synchronized panels over NOAA CUDEM terrain. CUDEM is bound only because its one
declared vertical datum (PRVD02) passes the fail-closed 3D source gate. The view adds temporal
playback and exports exactly what is shown as GeoJSON and USD. The browser reads the terrain
directly from NOAA's cloud-optimized GeoTIFFs. See
[`docs/federation/DIGITAL_TWIN_V1.md`](docs/federation/DIGITAL_TWIN_V1.md).

The same endpoint reports `store`, how the served store was built (the committed fixture is a bounded
sample, so its counts are never totals), and each feature's `declared_epistemic_class` and
`declared_data_stage`. Three more `/gis` views use them. The Digital Twin applies the NOAA GEOID18
separation to its CUDEM heights and shows both the PRVD02 and the ellipsoidal height. The subsurface
view (`/gis?view=interpretive-layers`) keeps documented layers apart from records a producer declared
INTERPRETIVE, which is empty today, and draws a terrain profile with gaps kept as gaps. The AOI
comparison (`/gis?view=aoi-comparison`) tests a study area against disjoint control areas with an exact
binomial test and labels the result a background comparison, not a finding. See
[`docs/federation/SUBSURFACE_AND_CONTROLS_V1.md`](docs/federation/SUBSURFACE_AND_CONTROLS_V1.md).

The Sky workspace (`/skywatcher?view=sky`) computes the Sun, Moon and naked-eye planets for an explicit
observer and UTC instant in the browser, with astronomy-engine, and reads the latest Kp, solar-wind speed and
IMF Bz directly from NOAA SWPC. It also places the International Space Station, Hubble and the Chinese space
station and lists their passes in the next 24 hours, with SGP4 from CelesTrak's current element sets (read once,
kept two hours); a pass is only a geometric visible-pass candidate, with brightness not estimated. It has no
backend endpoint, stores nothing and calls no producer; its agreement with JPL Horizons and USNO, with the Vallado
SGP4 verification set and with an independent Skyfield reference is measured and frozen in the tests, and a product
or element set that cannot be read is shown as unavailable, never as zero. See
[`docs/federation/SKY_WORKSPACE_V1.md`](docs/federation/SKY_WORKSPACE_V1.md).

## Governance

Cross-repository dependencies, contract versions, compatibility dispositions, impact detection,
and documentation-drift gates are defined under `governance/` and enforced by
`.github/workflows/federation-governance.yml`. Undeclared dependencies and unresolved impacted-repo
compatibility fail closed.

Every repository also runs the shared `docs-sync` gate (`tools/check_docs_sync.py`, configured per
repository by `.federation/docs-sync.json`): a change to paths a document covers must update that
document, and no change may leave a document pointing at a path that no longer exists. The checker
is rendered from `federation-templates/baseline/`; ADR 0010 records the decision.

## Decision records

Architecture decisions are recorded under [`docs/adr/`](docs/adr/):

- [ADR 0001 — Federated engines, one hub app](docs/adr/0001-federated-engines-single-hub.md):
  keep the six producers independent as engines and consolidate the final product into the
  single `thehub-pr` app, rather than merging the repositories into a monorepo.
- [ADR 0004 — Federation governance layer](docs/adr/0004-federation-governance-layer.md):
  make cross-repo dependencies, contract compatibility, impact disposition, and documentation
  synchronization machine-enforced merge gates.
- [ADR 0010 — Change-coupled documentation gate](docs/adr/0010-change-coupled-documentation-gate.md):
  generalize ADR 0004's documentation-drift rule into one shared checker that requires a document
  to change with the paths it covers and forbids new dangling references.
- [ADR 0012 — Source monitor reads producer registries hub-side](docs/adr/0012-source-monitor-registry-adapter.md):
  a read-only, fail-soft adapter normalizes producer source registries for the Source Monitor, with
  producer-level freshness (the export-package age). Superseded by ADR 0013; retired 2026-11-17.
- [ADR 0013 — Producers report monitored sources in a `source_monitors` stream](docs/adr/0013-source-monitors-stream.md):
  an optional frozen stream (`federation_export_manifest` 1.1.0) with a per-source last success and its
  basis. All six producers emit it, and the ADR 0012 registry reader is deleted.
