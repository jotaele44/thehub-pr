# thehub-pr — PRII Federation Hub

`thehub-pr` is the central control-plane and aggregation node for the Puerto Rico Integrated Intelligence (PRII) federation.

The Hub does not own domain data collection. It discovers producer repositories, validates their manifests and export packages, aggregates canonical streams, and derives cross-producer relationships from normalized names, external identifiers, locations, dates, source lineage, and confidence metadata.

```text
            ┌──────────────────────────── thehub-pr ────────────────────────────┐
            │ registry → fetch federation.json → validate exports → aggregate    │
            │ aggregate → correlate → publish federation graph                   │
            └───────────────▲───────────────▲───────────────▲───────────────▲────┘
                            │               │               │               │
   moneysweep-pr │ spiderweb-pr │ aguayluz-pr │ ovnis-pr │ skywatcher-pr │ centinelas-pr
   (public money)  (spatial/ops)  (water/grid) (case corpus) (airspace)   (pre-signal)
                   PRODUCERS emit federation.json + canonical export packages
```

A separate analytical consumer may read Hub aggregate outputs to rank leads. It is not the Hub.

## Active producer map

| Federation id | Repository | Domain | Hub stance |
|---|---|---|---|
| `moneysweep-pr` | [`moneysweep-pr`](https://github.com/jotaele44/moneysweep-pr) | Public money, procurement, grants, recovery, influence, fiscal-control records | Producer; not production-certified master dataset until gates pass |
| `spiderweb-pr` | [`spiderweb-pr`](https://github.com/jotaele44/spiderweb-pr) | Spatial / operational evidence and GIS bridge exports | Producer; no longer active FR24 owner |
| `aguayluz-pr` | [`aguayluz-pr`](https://github.com/jotaele44/aguayluz-pr) | Water, wastewater, power, outage, and recovery-project monitoring | Real-data partial producer |
| `ovnis-pr` | [`OVNIS`](https://github.com/jotaele44/ovnis-pr) | Puerto Rico historical case corpus | Case-corpus producer |
| `skywatcher-pr` | [`skywatcher-pr`](https://github.com/jotaele44/skywatcher-pr) | Airspace / aircraft intelligence and FR24 ingestion | Airspace producer; live execution blocked until non-synthetic observation export exists |
| `centinelas-pr` | [`centinelas-pr`](https://github.com/jotaele44/centinelas-pr) | Pre-officialization public-interest signal monitoring (upstream of moneysweep-pr) | Pre-signal producer; exports its real signal ledger in production mode, with its live-execution gate open |

## The producer contract

1. Root `federation.json` conforming to [`schemas/repo_federation_manifest.schema.json`](schemas/repo_federation_manifest.schema.json).
2. Offline-safe `hub_callable_commands` such as `setup`, `test_suite`, and export commands.
3. `canonical_outputs` describing where export packages and reports are emitted.
4. A `federation_readiness_gate` stating discovery/live-execution status and blockers.
5. Export package with `manifest.json` plus JSONL streams such as:

```text
sources.jsonl
entities.jsonl
relationships.jsonl
funding_awards.jsonl
transactions.jsonl
observations.jsonl
alerts.jsonl
```

Every row should carry deterministic ids, lineage, confidence, synthetic/test flags where applicable, and ISO timestamps. The package manifest records each file's SHA-256 and record count.

## Usage

```bash
make setup                                   # pip install -e ".[dev]"
hub list                                     # show registered producers
hub validate-federation --root ..            # roll up all producer manifests/packages
hub validate-federation --root .. --json     # machine-readable readiness report
hub validate-manifest ../moneysweep-pr/federation.json
hub validate-package <export-dir>            # validate producer export package
hub fetch --run --root ws                    # clone/refresh producers and run exports when allowed
hub aggregate --root .. --out data/aggregate # merge discoverable packages
hub correlate --in data/aggregate            # derive cross-producer relationship edges
hub project-signs --in data/aggregate --out reports/signs  # render per-project consolidation signs
hub ingest --in data/aggregate --db data/hub.db  # load the aggregate into the app store
make federation-status                       # snapshot readiness for the control-plane pages
make test
```

`make federation-status` runs `hub validate-federation` against the producer checkouts and
commits the result to `data/federation_status.json`. The server seeds the Gates, Integrations
and Manifest pages from that snapshot at startup — it cannot recompute it, because a deployed
hub has no producer checkouts to measure. Re-run it when a producer's manifest or export
package changes.

### Keeping the fixture fresh

`data/aggregate/*.jsonl` is a committed bounded sample, so it goes stale as producers publish.
`.github/workflows/federation-ingest.yml` closes that loop: on each producer
`repository_dispatch` (`moneysweep-export`, `aguayluz-export`, `centinelas-export`) or a
manual dispatch, it re-runs every producer's `export_canonical`, rebuilds the bounded
fixture, and **opens a draft pull request** when the data actually changed. Nothing lands on
`main` without review. Each refresh pushes its own `fixture-refresh-<run>-<attempt>` branch and
never force-pushes, so a PR under review is never overwritten; if the PR cannot be opened, the
run deletes the branch it pushed.

Two details worth knowing before touching that workflow:

- **`hub fetch` must be run with `--run`.** Only moneysweep-pr commits its canonical export
  package; the other five materialise theirs by running their own export command. Without
  `--run` the aggregate sees one producer and collapses to 200 entities / 9 collections,
  against 35,888 / 20 with it — a fixture built that way would replace real federation data
  with a stub.
- **PRs are gated on substantive drift.** Producers stamp `created_at` and `extracted_at` into
  every record on every run, so a plain `git status` reports drift every time.
  `scripts/fixture_drift.py` compares content with those fields removed, so a PR appears only
  when producer data really moved.

Publishing the PR uses no stored secret. The producer repos are public and the PR is
same-repo, so the built-in `GITHUB_TOKEN` pushes the branch and opens the PR, provided the repository allows that
(Settings → Actions → General → *Allow GitHub Actions to create and approve pull requests*).
Without that setting, a run with new data fails at opening the PR with an error naming it.
CI runs on a PR that token opens wait for a maintainer to approve them, so the workflow runs
`tools/check_docs_sync.py` itself and records the `docs-sync` status, the one check `main`
requires, on the PR's head. Approve the PR's runs to see the rest of CI.

## Mirror backup

`tools/mirror_federation.py` keeps a verified local mirror of all seven repositories. Setup,
schedule and restore steps are in
[`docs/federation/MIRROR_BACKUP.md`](docs/federation/MIRROR_BACKUP.md).

## Desktop app

Double-click launchers at the repo root start the local desktop app. The first
run sets the app up by itself (it needs the internet once and shows numbered
steps); later runs start directly and work offline:

- `PRII-THEHUB.command` (macOS) / `PRII-THEHUB.app`
- `PRII-THEHUB.bat` (Windows)
- `PRII-THEHUB.sh` (Linux)

See [`desktop/README.md`](desktop/README.md) for details. The app opens on its
**Launch Pad**, where you choose Guest (read-only) or Operator (writes enabled
for that session), the starting page and the launch options before anything
runs. The launcher opens
the hub app with an empty database — the manual steps below (`hub aggregate`,
`hub correlate`, `hub ingest`) are how you populate it with real federation
data; they aren't a prerequisite for the app to open.

## The hub app (single product)

The hub ships as one product — a FastAPI backend that serves both the JSON API and the
React UI, so operators use a single app instead of switching between per-producer dashboards.

```bash
# 1. Load real federation data into the app store (data/hub.db)
hub aggregate --root .. --out data/aggregate && hub correlate --in data/aggregate
hub ingest --in data/aggregate --db data/hub.db

# 2. Build the UI once (outputs server/frontend/dist/, git-ignored)
npm --prefix server/frontend ci
npm --prefix server/frontend run build

# 3. Install the backend serving deps (FastAPI/uvicorn live in the `server` extra,
#    which `make setup`'s `.[dev]` install does not include)
pip install -e ".[server]"        # or: pip install -r server/backend/requirements.txt

# 4. Serve UI + API on one origin
python -m uvicorn server.backend.main:app --port 8000   # open http://localhost:8000/
```

### Authentication and write access

The hub ships **no authentication**. `/api/auth/me` returns 401 and
`/api/apps/public-settings` reports `requires_auth: false`, so the UI renders
anonymously and the `/login`, `/register`, `/forgot-password` and `/reset-password`
routes redirect to `/` rather than presenting a sign-in that cannot succeed. They
return if the backend reports `requires_auth: true` or `VITE_FEDERATION_REQUIRE_AUTH=true`.

Mutating routes (`POST`/`PATCH`/`DELETE` on `/api/entities/*`, and the notification
writes) are guarded:

| `PRII_WRITE_TOKEN` | Behaviour |
|---|---|
| set | every mutating request needs `Authorization: Bearer <token>` |
| unset | every mutating request is refused (`503`, fail-closed) — no exception for local-network callers |

Reads are never affected. **Set the token before writes are needed** — without it, there is
no fallback that lets any caller (including loopback or the Docker bridge address under
`docker compose up`) through. The browser UI supplies the token in one of three ways: the
desktop Launch Pad's Operator mode sets a one-time token and passes it to the window; loading
the app with `?write_token=<token>`; or pasting it under Operator Settings. All three keep it
in tab-scoped session storage (see [`server/frontend/README.md`](server/frontend/README.md)).

`hub ingest` maps the canonical aggregate streams onto the collections the UI reads
(`sources → UnifiedSources`, `entities → GraphNodes`, `relationships → GraphEdges`,
`alerts → GovernanceAlerts`, `correlations → CrossoverLinks`); the mapping lives in
[`src/hub/ingest.py`](src/hub/ingest.py), where `ingest_aggregate` drives the canonical
streams through `_project_ui` and the `project_*` helpers (`project_producer_collections`,
`project_crossover_links`, `project_continuity_risks`, `project_livefeed`). It also builds
`MonitoredSources` with `project_source_monitors`, replacing that collection on each run, from
the `source_monitors` stream every producer emits
([ADR 0013](docs/adr/0013-source-monitors-stream.md); canonical rows land in `SourceMonitors`),
with each source's last success and how that time is known. A producer whose stream rows are
missing from the aggregate is reported as a gap, not dropped silently. (The ADR 0012 hub-side
registry reader, `hub source-monitor`, is retired.) The read-only Source Monitor
(`/source-monitor` and a Monitor tab on each producer page) reads it. Pages backed by these
collections (Sources, the Spiderweb graph, cross-producer links) render live aggregate data;
domain-heavy pages that need per-domain fields the aggregate does not yet carry (contracts,
feeds, cases) stay empty until producers emit that data. If `dist/` is not built, the backend
runs API-only and the UI can be served separately with `npm --prefix server/frontend run dev`
(Vite on :5173). The hub app is where every cross-producer view lives. Each producer's own
`dashboard/`/`frontend/` app is the complete GUI for its domain, built from the shared
federation template and rules in [`docs/FEDERATION_GUI_STANDARD.md`](docs/FEDERATION_GUI_STANDARD.md)
([ADR 0014](docs/adr/0014-spoke-guis-are-complete-domain-apps.md)).

After consolidation, `hub project-signs` groups each project's funding awards (by recipient +
location) into a public-works style **sign** — project title, location, each funding
contribution with its agency, officials, and amount, and a consolidated total. It writes one
self-contained HTML placard per project plus `index.json` to `reports/signs/`. Signs are a
consolidation-summary artifact, not an official notice, and synthetic/test data renders a
visible SYNTHETIC ribbon.

The hub app exposes the same output at **Project Signs** (`/project-signs`): it builds signs
live from the aggregate (`GET /api/project-signs`), previews each placard, and a **Generate
signs** button writes them to `reports/signs/` — so operators can produce signs from the UI
without the CLI.

## Boundary rules

| Rule | Meaning |
|---|---|
| Producers collect and normalize | Domain repos own data acquisition and local validation |
| Hub validates and aggregates | Hub owns federation schemas, registry, package validation, readiness rollup, and aggregate graph generation |
| Hub correlates across producers | Cross-domain joins belong here, not inside individual producer repos |
| Consumers rank and analyze | Analytical systems consume Hub outputs; they do not replace the Hub |

## Status docs

See [docs/FEDERATION_STATUS.md](docs/FEDERATION_STATUS.md) for gap-closure status and [ARCHITECTURE.md](ARCHITECTURE.md) for topology, node roles, and producer registration protocol.

<!-- PROJECT-OPERATING-CONTRACT:START -->
## Current development and certification contract

TheHub is the federation control plane, validation authority, evidence explorer, package ingester, cross-producer correlation layer, and reproducible reporting surface. Producers retain domain authority; TheHub must never replace producer facts with normalization guesses.

**Federation rules:** every package/revision keeps producer ID, exact source revision when verifiable, schema/contract version, record counts, checksums, generated/ingested times, validation state, provenance, and supersession lineage. Correlation is neither canonical identity nor causation. Cross-repo bindings preserve producer IDs and evidence. Readiness is computed from explicit code/runtime/source/data/package/hosted-product gates, not repository presence or package count.

**Current vector:** close persisted materialization, authenticated role E2E where required, final desktop rendered evidence, hosting/publish blockers, producer-consumer receipts, and downstream release freeze. Federation certification requires frozen producer inputs, explicit inclusion/exclusion, validated IDs, closed package and ingest arithmetic, contradiction/supersession preservation, positive/negative regressions, reproducible outputs, and zero material unresolved residue within the declared federation scope.
<!-- PROJECT-OPERATING-CONTRACT:END -->
