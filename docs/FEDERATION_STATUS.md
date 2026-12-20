# PRII Federation — Gap-Closure Status

_Authoritative status of the Puerto Rico Integrated Intelligence (PRII) federation._
_Last updated: 2026-12-14 (`aguayluz-pr`'s `main` now also requires its core CI checks,
and its data jobs push past them with a deploy key — see Part 18 below). Prior update:
2026-12-08 (`aguayluz-pr`'s `main` now requires `docs-sync`, so all seven repositories
do — Part 17)._

The federation is **artifact-based**: producers emit a discovery manifest
(`federation.json`) plus a canonical export package (`sources/entities/
relationships.jsonl` + `manifest.json`); the Hub (`thehub-pr`) discovers,
validates, and aggregates them. `hub fetch` can populate a workspace straight
from GitHub, so aggregation no longer assumes local checkouts.

## Node status

| Node (program_id) | Role | Discovery | Live exec | Canonical `location` | Notes |
|---|---|:--:|:--:|:--:|---|
| `thehub-pr` | Hub (registry+validator+aggregator) | — | — | — | not a producer |
| `moneysweep-pr` (moneysweep-pr) | public-money | ✅ | ⛔ | n/a (no point coords) | 9/14 required sources live-materialized; blocked on Tranche-B manual exports + cor3 portal (probes confirmed JS/operator-gated) |
| `spiderweb-pr` | spatial/operational producer | ✅ | ✅ | ✅ records project geometry | LIVE: real production package hub-validated; blocker_class=ready; corpus grows with the revived intake lane |
| `aguayluz-pr` | water/grid | ✅ | ✅ | ✅ 273/273 assets | power + PREPS + water/wastewater live; outage granularity remains caveated |
| `ovnis-pr` (OVNIS) | historical case corpus | ✅ | ✅ | n/a | 470 real master cases (0 synthetic); production canonical export live |
| `skywatcher-pr` | airspace | ✅ | ⛔ | ✅ observations | synthetic package only — needs real FR24 capture/export |
| `centinelas-pr` | pre-officialization signal monitor | ✅ | ✅ | n/a | LIVE: 2026-08-25 refresh produced 100 real signals; production export and Hub package validation passed. Classifier used keyword fallback because `ANTHROPIC_API_KEY` was unavailable |

## What is closed

**Parts 1–3** built every producer + the Hub, closed the producer↔Hub↔consumer
communication paths, and wired real data where available (aguayluz power+PREPS,
moneysweep-pr federal publications, skywatcher airport reference, and retained
spatial layers).

**Part 4 — Full Gap Closure:**
- **Z1 — state reconciliation.** Hub registry statuses + spiderweb readiness gate
  reflect the producer-only boundary. Cross-producer correlation is owned by the
  Hub's `hub correlate` path, not by Spiderweb.
- **Z2 — geometry on canonical entities.** `federation_entity.schema.json` carries
  an optional WGS84 `location {lat, lon, municipality?}`. Producers that carry
  coordinates populate it: aguayluz assets, spiderweb retained spatial records,
  and skywatcher observations.
- **Z5 — aguayluz water/wastewater assets.** `scripts/ingest_water.py` loads the
  public PR_Geodata OSM layers (water treatment / wastewater / pumping / reservoir)
  into review-grade utility assets. These rows enrich the spatial layer but retain
  source-tier and review caveats.
- **Z3 — `hub fetch`.** Clone/refresh producers into a workspace and optionally
  run their `export_canonical`. The clone path has been exercised; the `--run`
  path remains dependent on each producer's local dependencies and external inputs.

**Part 5 — README/link/schema gate sweep:**
- Top-level README boundaries were realigned across the connected repos.
- The Hub README producer map now matches `registry/producers.yaml`.
- `skywatcher-pr` owns the airspace / FR24 role; `spiderweb-pr` remains the
  spatial / operational producer.
- Schema-gate drift is being closed so producer identity, sample package manifests,
  and validators use the active federation ids.

**Part 6 — operational `alerts` stream:**
- New canonical `alerts` stream (`federation_alert.schema.json`, id `alrt_…`) wired
  into `STREAM_SCHEMA`/`STREAM_ID_FIELD`, the export-manifest enum, and the bridge.
- `aguayluz-pr` emits it from its operational alert system (10 sector modules;
  hydro/power/weather/contamination/dam-safety active). The Hub validates,
  aggregates, and — via `hub correlate` — links an alert's anchor entity to
  co-located cross-producer entities (`alert_affects_entity`, match_basis `location`).

**Part 7 — UI surface consolidation (ADR 0001, Phase 2):**
- The single supported product surface is the Hub app
  (`thehub-pr/server/frontend`): one page per producer plus the cross-domain
  Crossover/Anomaly views only the Hub can host. The Hub UI consolidation —
  grouped navigation, mounted auth routes, Hub-vs-route de-duplication, and
  dead-code/dependency prune — landed here.
- The six producer frontends are **demoted to diagnostic-only** (retained, not
  deleted): each producer frontend carries a "Diagnostic-only surface (ADR 0001,
  Phase 2)" note pointing operators to the Hub as the product surface. This does
  not change any producer runtime, schema, or readiness gate.
- **Superseded in part (ADR 0014, 2026-11-15):** producer frontends are no longer
  diagnostic-only. Each is the complete GUI for its domain, built from the shared
  template and rules in `docs/FEDERATION_GUI_STANDARD.md`; the Hub remains the home
  of cross-producer views. The banner is removed from each producer README when
  that repository adopts the template.

**Part 8 — ANOMALOUS intake lane (Centinelas → OVNIS → Hub):**
- Closed the last producer→producer hop so a sentinel Internet find in the
  `ANOMALOUS` domain reaches the OVNIS case corpus. Centinelas already classified
  anomalous items and mapped them to `ovnis-pr`; it now has the egress workflow
  (`dispatch-signals-ovnis.yml`) that emits a `centinelas-signal`
  `repository_dispatch`, and its ovnis payload now carries resolved
  `municipalities` so OVNIS can set a case `location_name`.
- OVNIS gained the matching consumer: `scripts/ingest_centinelas_dispatch.py`
  adapts the dispatched signal into a candidate feed, and `centinelas-intake.yml`
  runs the existing reviewed `import_candidates.py --apply` pipeline (normalize →
  score → dedupe → route into candidate/aux ledgers, master read-only, human-gated
  PR). Non-PR / location-less signals are quarantined by OVNIS's schema gate.
- **The Hub side required no change.** The federation stays artifact-based
  (ADR 0001): once OVNIS promotes and exports these cases, the Hub's existing
  `aggregate → correlate → ingest` path pulls them (`uap_case` →
  `UnifiedCases`/`PatternObservations`) and correlates them with the rest of the
  Federation exactly as before — this entry records that the upstream lane feeding
  those cases is now wired end to end.

**Part 9 — Federation-wide gap-closure audit (2026-09-06):**
- **Branch-protection verification.** Checked `main`'s `protected` flag via the GitHub
  API across all seven repos (this only confirms branch protection is *on*, not which
  specific status checks are required — that needs an admin-scoped ruleset read this
  audit's tooling didn't have). Result, recorded in `governance/merge_blocking_status.json`:
  `moneysweep-pr` and `spiderweb-pr` have `main` protected; `thehub-pr`, `aguayluz-pr`,
  `ovnis-pr`, `skywatcher-pr`, and `centinelas-pr` do **not**. `merge_blocking_status`
  stays `BLOCKED`, now with hard evidence instead of an unverified claim.
- **thehub-pr upgrade-audit Phase 1+2 closure.** `handoff-audit/upgrade-audit/UPGRADE_AUDIT.md`
  was a pre-existing, pre-vetted, HOLD-pending audit of thehub-pr only. Its own
  config/doc phase (DEP-3 documented, DEP-10, SEC-1's loopback-bind half) and small
  correctness-fix phase (BUG-1 connection-safety, BUG-3 body validation, BUG-6 limit
  bounds, BUG-7 manifest error handling, DEP-7 test-client swap) landed, each re-verified
  against current HEAD rather than the audit's now-stale line numbers, with new
  regression tests and a clean `pytest`/`ruff`/`mypy` run. See that document's own
  2026-09-06 status update for exactly what changed, what was found already fixed
  (BUG-2), and what was investigated and deliberately left on HOLD (DEP-2, DEP-4,
  DEP-6/FEAT-2, DEP-1) with reasoning.
- **The other six producer repos were not touched.** Their blockers in the table below
  were re-checked against this document and remain externally gated — skywatcher (real
  FR24 capture), moneysweep-pr (Tranche-B manual exports + API keys), aguayluz
  (per-asset outage granularity) — no code in this pass could close them.

**Part 10 — Branch-protection re-audit and the `docs-sync` required check (2026-10-12):**
- **Re-audit, now with the required-check lists.** Read every active ruleset and the
  classic branch protection on `main` across all seven repos, which the Part 9 audit
  could not do. Nothing protects `main` in `thehub-pr`, `aguayluz-pr`, `ovnis-pr`,
  `skywatcher-pr` or `centinelas-pr`. `moneysweep-pr` and `spiderweb-pr` require only
  their own CI jobs; neither requires `federation-compatibility`, so no federation
  check blocks a merge anywhere. Recorded in `governance/merge_blocking_status.json`;
  `merge_blocking_status` stays `BLOCKED`.
- **`docs-sync` ready to require (ADR 0010, rollout step 3).**
  `tools/require_docs_sync.py --apply` marks it required on `main` per repo: appended to
  `moneysweep-pr`'s ruleset and `spiderweb-pr`'s branch protection, and a new
  `main-required-checks` ruleset in `thehub-pr`, `ovnis-pr` and `skywatcher-pr`. It is a
  repository setting, so a repository administrator runs it; until then the gate stays
  `PROVISIONAL`. `aguayluz-pr` is held because `refresh.yml` pushes its scheduled data
  commits straight to `main`, which a required check would reject. `skywatcher-pr`'s
  `centinelas-handoff.yml` also pushes to `main` but has never been dispatched; it needs
  the same change before it is first used. `centinelas-pr` has not adopted the gate yet.

**Part 11 — `docs-sync` required on `main` in five repos (2026-10-15):**
- **Applied.** A repository administrator ran `tools/require_docs_sync.py --apply`. `main`
  now requires `docs-sync` in `thehub-pr`, `ovnis-pr` and `skywatcher-pr` (a new
  `main-required-checks` ruleset with the repository-admin bypass), in `moneysweep-pr`
  (added to its `main-protection` ruleset) and in `spiderweb-pr` (added to its branch
  protection), so the gate is no longer `PROVISIONAL` there. Re-audit recorded in
  `governance/merge_blocking_status.json`; `merge_blocking_status` stays `BLOCKED`, since
  no federation check is required anywhere and two repos have nothing protecting `main`.
- **Still open.** `aguayluz-pr` stays held because `refresh.yml` pushes to `main`
  (lifted; see Part 16).
  `centinelas-pr` adopted the gate on 2026-10-12 (its PR #166) and is not held: the change
  that held it (#362) was reverted. Its `signal-ledger-refresh.yml`,
  `just-security-monitor.yml` and `el-yunque-access-monitor.yml` push scheduled data
  commits straight to `main`, so the next `--apply` creates a ruleset there and those
  pushes will then be rejected.

**Part 12 — `docs-sync` required on `main` in `centinelas-pr` (2026-10-20):**
- **Applied.** A repository administrator re-ran `tools/require_docs_sync.py --apply`,
  which created a `main-required-checks` ruleset in `centinelas-pr` (repository-admin
  bypass). Six repos now require `docs-sync` on `main`; only `aguayluz-pr` is held
  (lifted; see Part 16). Re-audit recorded in `governance/merge_blocking_status.json`;
  `merge_blocking_status` stays `BLOCKED`, since no federation check is required anywhere and
  `aguayluz-pr` has nothing protecting `main` (now protected; see Part 17).
- **Consequence.** `centinelas-pr`'s `signal-ledger-refresh.yml`,
  `just-security-monitor.yml` and `el-yunque-access-monitor.yml` push scheduled data
  commits straight to `main` with the Actions token; those pushes are now rejected. The
  first two fail visibly. `el-yunque-access-monitor.yml` ends its push with
  `|| echo "nothing to push"`, so its runs stay green while the refresh is lost. All three
  need to open a pull request instead. (Resolved without a pull request; see Part 13.)

**Part 13 — `centinelas-pr` bot pushes record their own `docs-sync` status (2026-10-29):**
- **Change.** `centinelas-pr` #182 added `centinelas-pr/scripts/push_to_main.sh`, now used by
  `handoff-ack.yml`, `signal-ledger-refresh.yml`, `just-security-monitor.yml` and
  `el-yunque-access-monitor.yml` in place of `git push`. It replays the job's data commit
  on the tip of `main`, stages it on a scratch `bot/<name>` branch, runs
  `tools/check_docs_sync.py` on that exact commit, posts the verdict as the `docs-sync`
  commit status with the Actions token (`statuses: write`), and pushes to `main` only if
  the check passed. `el-yunque-access-monitor.yml` no longer hides a failed push.
- **Verified.** GitHub accepts that status for the ruleset's `docs-sync` check:
  `el-yunque` commit `a40464f` and two `handoff-ack` commits reached `main` on 2026-10-29,
  each carrying a `docs-sync` success status from `github-actions[bot]`, with no `GH013`.
  No deploy key or bypass is involved. The same script would also let `aguayluz-pr`'s
  `refresh.yml` keep pushing once `docs-sync` is required there.
- **Hub ingest.** `federation-ingest.yml` (thehub-pr #390) now reuses one
  `fixture-refresh` branch and records `docs-sync` on its PR head the same way. Opening
  that PR still needs the repository setting below.

**Part 14 — Contamination-chain plumbing, Phase 0 (2026-11-03):**
Branch `claude/contamination-monitoring-system-6l67q5` in all five repos. These are the
first fixes toward one chain: flag the announcement, surface the contract, locate it,
identify the entities, assess the impact.
- **Hub ingest triggers.** `federation-ingest.yml` now listens for `spiderweb-export`,
  which `spiderweb-pr`'s `centinelas-handoff.yml` already sent and which was dropped. It
  also runs on a daily schedule, so a producer whose dispatch never arrives still reaches
  the Hub.
  - Correction, 2026-12-20: neither is in the workflow now. Both arrived in a066f2e and
    left in fb2395c. `.github/workflows/federation-ingest.yml` accepts
    `moneysweep-export`, `aguayluz-export` and `centinelas-export`, plus a manual
    `workflow_dispatch`; there is no `spiderweb-export` trigger and no schedule.
- **`centinelas-pr` ledger.** `centinelas-pr/scripts/build_signal_ledger.py` used to call only RSS and
  keep the first 100 items. That dropped every DRNA feed, and it never called the
  OGPe/JP/ASG/EPA NPDES scrapers or the Federal Register. It now polls all three layers
  with a per-source cap. `signal-ledger-refresh.yml` runs it at `--per-source 10 --limit
  300` and sends `centinelas-export`, which no workflow emitted before.
  - Live run: 300 rows from 45 sources, about 230 of them Puerto Rico permit and
    regulatory notices.
- **`aguayluz-pr` handoff receipts.** `.gitignore`'s `data/*` dropped
  `data/centinelas_handoffs/` and `data/access_conditions.jsonl`, and `|| true` hid it.
  Every one of `centinelas-pr`'s 959 acknowledged receipts therefore pointed at a record
  aguayluz never kept. Both paths are now allowlisted, and a push that cannot land fails
  the job. `centinelas-intake.yml` no longer reports a failed push as "nothing to push".
  - aguayluz no longer sends acks at all: its `main` removed every stored token,
    `FEDERATION_DISPATCH_TOKEN` included (aguayluz-pr b60c489). That commit also stopped
    `refresh.yml` from sending `aguayluz-export`, so the daily ingest schedule above is
    now how aguayluz data reaches the Hub.
    - Correction, 2026-12-20: that schedule no longer exists (see the correction under
      "Hub ingest triggers"), so aguayluz data reaches the Hub only when another
      producer's dispatch or a manual run starts the ingest.
- **`moneysweep-pr` / `spiderweb-pr` handoff receipts.** Both `main` branches require
  checks (moneysweep also requires an approved review), so their bot pushes to `main` were
  always rejected. Receipts, and spiderweb's project assertion stream, now go to an
  unprotected `federation-data/centinelas-handoffs` branch via
  `moneysweep-pr/scripts/persist_to_data_branch.sh` (copied into `spiderweb-pr`), and the ack follows that push. The Hub does not
  read that branch yet.

**Part 15 — Hub CI is requirable as one check (2026-11-14):**
- **Why.** `main` in `thehub-pr` requires only `docs-sync`, so the nine Hub CI jobs
  (tests on four Pythons, lint, mypy, frontend, visual regression, audit claims, the two
  package jobs) run on every pull request but none of them can stop a merge. Requiring
  them one by one would mean naming every matrix leg in the ruleset and editing it
  whenever a job is added.
- **What changed.** `.github/workflows/ci.yml` gains a `ci-required` job that depends on
  every other job in the workflow and fails unless each one succeeded. The `frontend` job
  now also runs `npm run typecheck`, which existed but ran nowhere; it passes today
  (`jsconfig.json` keeps `checkJs: false`, so it covers module resolution and config for
  the included files, not full type inference). `ruff` and `mypy` carry upper bounds in
  `pyproject.toml`, because CI installs them with pip rather than from `uv.lock` and a
  newer mypy than the locked one already reported five errors in
  `src/control_plane/_dual_run_equivalence.py` (fixed here).
- **Not done here.** Nothing is newly required: adding `ci-required` to the
  `main-required-checks` ruleset is a repository setting (see the table below), and
  `governance/merge_blocking_status.json` is unchanged until that is observed.

**Part 16 — `aguayluz-pr` bot pushes record their own `docs-sync` status; the hold is lifted (2026-12-05):**
- **Change.** `aguayluz-pr` #422 (merged 2026-11-22) added
  `aguayluz-pr/scripts/push_to_main.sh`, the same script `centinelas-pr` uses (Part 13), and
  `refresh.yml`, `centinelas-handoff.yml` and `centinelas-intake.yml` now call it in place of
  `git push`. `tools/require_docs_sync.py` no longer lists `aguayluz-pr` in `HELD`, so its next
  `--apply` creates a `main-required-checks` ruleset there (repository-admin bypass), as it did
  in the other repos.
- **Verified.** From 2026-11-22 05:17Z to 2026-12-04 12:54Z, all 1115 `refresh` commits and all
  12 `centinelas-handoff` commits that reached `main` carry a `docs-sync` success status from
  `github-actions[bot]`; no bot commit lacks one. 17 of 1147 scheduled `refresh` runs failed
  with `The data commit conflicts with main; not pushed.` (two refreshes rewrote the same files,
  the race that got 6 plain pushes rejected in the 480 runs of the five days before the merge)
  and 1 failed in an unrelated step (`Install dependencies`). The next cycle regenerates the
  data. The commit step takes about 4 seconds longer. `centinelas-intake.yml` has not run since
  the merge, so only its offline tests cover it.
- **Not shown.** `aguayluz-pr` has no rule on `main` yet, so GitHub has not been seen accepting
  those statuses for a required check there; `centinelas-pr`'s identical rule shows it
  (Part 13). (Shown since; see Part 17.)
- **Next.** An administrator merges this change, pulls it, and runs
  `tools/require_docs_sync.py --apply`, which makes `docs-sync` required in all seven repos. If
  a bot push is then rejected (`GH013`), disabling the new ruleset restores the previous
  behaviour. (Done; see Part 17.)

**Part 17 — `docs-sync` required on `main` in `aguayluz-pr`; all seven repos now require it (2026-12-08):**
- **Applied.** A repository administrator created the `main-required-checks` ruleset on
  `aguayluz-pr` (ruleset 29024504, 2026-12-08T14:18:08Z) through the GitHub API. It requires
  `docs-sync` from the GitHub Actions app, not strict, with the repository-admin bypass — the
  rule `tools/require_docs_sync.py --apply` creates — and also blocks deleting and
  force-pushing `main`. Re-audit of all seven repos recorded in
  `governance/merge_blocking_status.json`: `docs-sync` is required on `main` in every
  repository, and the tool's dry run now changes nothing. `merge_blocking_status` stays
  `BLOCKED`, since no repository requires `federation-governance`,
  `federation-governance-certify` or `federation-compatibility`.
- **Verified.** GitHub accepts the statuses `aguayluz-pr/scripts/push_to_main.sh` records:
  by 19:05Z, 18 `refresh` commits had reached `main` under the rule, each with a `docs-sync` success
  status from `github-actions[bot]`, and none was rejected with `GH013`. Of the 20 scheduled
  `refresh` runs in that window, 18 succeeded, 1 hit the script's
  data-commit-conflicts-with-main refusal (the race described in Part 16) and 1 was
  cancelled before it started.
- **Prepared, not applied.** `aguayluz-pr` #475 lets those jobs push with a deploy key
  (`MAIN_PUSH_DEPLOY_KEY`) when that secret exists, so the ruleset can later also require
  the CI checks a data commit never runs, with the deploy key as its bypass; a
  personal-account repository cannot list the Actions token as a bypass actor. Until the
  key is added, the jobs push with the token as before. (Applied; see Part 18.)

**Part 18 — `aguayluz-pr`'s `main` also requires its core CI checks; its data jobs push with a deploy key (2026-12-14):**
- **Applied.** A repository administrator added a write deploy key to `aguayluz-pr` and stored
  its private half as the Actions secret `MAIN_PUSH_DEPLOY_KEY`, which `aguayluz-pr` #475
  (merged 2026-12-08) passes to checkout in `refresh.yml`, `centinelas-handoff.yml` and
  `centinelas-intake.yml`. The administrator then updated ruleset 29024504
  (2026-12-14T20:37:50Z). It now requires 11 checks from the GitHub Actions app, not strict:
  `docs-sync`, `test (3.10)`, `test (3.12)`, `dashboard-build`, `lock`, `geo-import-check`,
  `drift`, `federation-compatibility`, `haf-contract`, `Federation GUI Capability Parity` and
  `gitleaks`. Its bypass list is the repository-admin role and deploy keys. GitHub's deploy-key
  bypass covers every deploy key with write access on the repository, not one named key.
  `GUI Reachability E2E` is left out: two workflows have a job with that name, and it has failed
  on `main` since `aguayluz-pr` #362 (merge `6f9404a`, 2026-11-30).
- **Verified.**
  - The rules read back from the GitHub API with all 11 checks.
  - `refresh` run 49388948561 checked out over SSH with the key and pushed `504451a` to `main` at
    20:54:54Z (attempt 1), with a `docs-sync` success status and no `GH013`. Data commits are
    marked `[skip ci]`, so the other ten checks never run on them; the deploy-key bypass is
    what lets them land.
  - `aguayluz-pr` #507 (a Dependabot jsdom 29 → 31 bump) reads `blocked` because its required
    `dashboard-build` failed, though the other ten required checks passed. Under the 2026-12-08
    rule it would have been mergeable. The green #505, #506 and #508 read `clean`.
- **Federation checks.** `federation-compatibility` is the producer check
  (`required_producer_check` in `governance/merge_blocking_status.json`), run by
  `aguayluz-pr/.github/workflows/federation-compatibility.yml`. `aguayluz-pr` is the first
  repository to require it. No repository requires `federation-governance` or
  `federation-governance-certify`, so `merge_blocking_status` stays `BLOCKED`.
- **Re-audit correction.** The 2026-12-08 re-audit (Part 17) recorded `centinelas-pr`'s ruleset
  as not strict, requiring only `docs-sync`. That ruleset was last changed on
  2026-11-24T13:17:46Z, before the audit: it is strict, and also has `deletion` and
  `code_quality` (severity `errors`) rules. `governance/merge_blocking_status.json` now records
  that. Who changed it is not recorded: the ruleset-history API refused the reading token (403).
- **Tool.** `tools/require_docs_sync.py` leaves the updated ruleset alone: it already requires
  `docs-sync`, so `--apply` changes nothing there.

## Blocked gaps — fully specified, waiting on a named external input

Each item below is **code-ready** unless noted; the missing item is named.

| Gap | Node | Unblock requirement |
|---|---|---|
| Live observations | skywatcher | Real FlightRadar24 capture only — the DB→producer-package builder now automates the rest (see skywatcher docs/FR24_PRODUCTION_PROMOTION_RUNBOOK.md). |
| Live exec | moneysweep-pr | Tranche-B manual source exports (hud_drgr, prasa, oficina_contralor, pr_cabilderos) + cor3 portal export (JS-rendered; manual CSV fallback) + `PROPUBLICA_API_KEY`. Runtime keys (FEC/SAM/HigherGov/LDA/Data.gov-family via `X_API_KEY`) are now supplied and 8/14 required sources are live-materialized. |
| Per-asset outage attribution | aguayluz | A finer outage feed; PREPS is island-wide aggregate and third-party outage snapshots remain review-grade until promoted. |
| ECW photomosaic extents | PRIIS | A GDAL ECW driver/plugin or external ECW→GeoTIFF conversion before remaining mosaics can be ingested. |
| Fixture-refresh PR from `federation-ingest.yml` | thehub | Repository setting only, no secret: Settings → Actions → General → Workflow permissions → "Allow GitHub Actions to create and approve pull requests". Until then a run that finds new data fails at opening its PR, naming that setting, and deletes the branch it pushed. |
| `ci-required` required on `main` | thehub | Repository setting: add the `ci-required` status to the `main-required-checks` ruleset. Fixture-refresh pull requests are opened with the built-in Actions token, so their CI runs wait for a maintainer to approve them; once `ci-required` is required, each refresh PR needs that approval before it can merge. |
| Repo deletion | `jotaele44/Aerospace-Intelligence-Tool` | `gh auth refresh -s delete_repo` then `gh repo delete … --yes`. Content preserved in `skywatcher-pr` archive/provenance notes. |
| Repo deletion | `jorgegonzalez44/Puerto-Rico-Airspace-Intelligence-Tool` | Delete from the **jorgegonzalez44** account after confirming no unsalvaged material remains. |

## Remaining code-closable

- **Cross-repo intake-lane delivery.** moneysweep-pr has the router + raw-intake
  subsystem; the missing piece is delivery into Spiderweb's normalized intake lane
  and PR automation.
- **Federal publications → canonical_v1.** Fold `data/sources/federal_publications.jsonl`
  into moneysweep-pr's canonical_v1 evidence layer when a downstream consumer
  needs the expanded source count.
- **Skywatcher engine port.** Optional terrain / mission / satellite components are
  not the live-execution blocker; real FR24 input is.
- **Carve-out branches.** Keep archive/salvage branches until a per-branch salvage
  review confirms they are safe to delete.

## Reproduce

```bash
# Aggregate from local checkouts. Each producer's exports/federation must exist —
# materialise it first by running that producer's export_canonical command.
PYTHONPATH=src python3 -m hub aggregate --root <parent> --out /tmp/prii_agg

# Clone-only fetch.
PYTHONPATH=src python3 -m hub fetch --root ws

# Clone + run each producer's export, then aggregate.
# Requires each producer's dependencies and external inputs where applicable.
PYTHONPATH=src python3 -m hub fetch --run --root ws && \
PYTHONPATH=src python3 -m hub aggregate --root ws --out /tmp/prii_agg
```

```bash
# Readiness rollup. Under each producer it prints a "mode disagreement" line where the
# live gate, the mode named in export_canonical and the mode stamped in a committed
# package do not agree. Reported, not enforced.
PYTHONPATH=src python3 -m hub validate-federation --root <parent>
```
