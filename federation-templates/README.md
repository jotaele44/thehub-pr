# federation-templates — canonical shared boilerplate

Single source of truth for the non-Python boilerplate that every PRII repo used
to copy: the `Fix-Gatekeeper.command` and `PRII-<APP>.{command,bat,sh}` launchers
with the shared `desktop/setup.py` behind them,
`requirements-desktop.txt` (desktop producers), the shared
`schemas/federation_export_manifest.schema.json` contract, and the
`schemas/federation_entity.schema.json` and `schemas/federation_alert.schema.json`
stream schemas (only for skywatcher-pr, whose federation consumer validates against
them, and the hub itself). `baseline/` holds the
engineering and governance baseline (CI workflows, pre-commit, contributor docs)
and the docs-sync rule described below.

Placeholders are `{{UPPER_CASE}}` keys taken from each repo's entry in
`producers.vars.yaml` (every key is documented at the top of that file, and the
renderer refuses to write a file with one left unresolved); which template renders
where lives in `targets.yaml`. Two placeholders are derived from `targets.yaml`
instead of read from the vars file: `{{RENDERED_WORKFLOWS}}` lists the
`.github/workflows/` files rendered into the repo (see
[Action pins](#action-pins-dependabot-bumps-the-template-never-a-copy) below), and
`{{RENDERED_PIP_MANIFESTS}}` lists the rendered files Dependabot's pip ecosystem
reads as manifests (see
[Pip manifests](#pip-manifests-the-same-rule-for-requirements-desktoptxt)). A
template writes each as `key: ["{{…}}"]`; where the list is empty for a repo, the
renderer leaves that whole line out, and it refuses the placeholder anywhere else.

A rendered Python file is linted by each repo that receives it, and most producers
use a stricter ruff rule set than the hub (`E, F, I, B, UP, SIM, W`, with `E501`
ignored, where the hub selects only `E4, E7, E9, F`). A producer may not edit the
copy, so a template it cannot lint breaks its CI with no local fix.
`test_python_templates_pass_the_producers_ruff_rules` holds every `*.py` template
to that stricter set.

## The shared launcher

Six repos (all but `moneysweep-pr`) render the same launcher, and it is split
so that almost none of it is shell:

| File | Job |
|---|---|
| `PRII-APP.command`, `PRII-APP.sh`, `PRII-APP.bat` | Find the newest Python that is 3.10 or later and run `desktop/setup.py --launch`, passing options through. Nothing else. |
| `PRII-APP.app/Contents/MacOS/PRII-APP` | The same for a Finder double-click, where there is no window to print to: it starts a set-up app directly and otherwise opens `Contents/Resources/first-run-setup.command` in Terminal. Keeps the App Translocation guard. |
| `desktop/setup.py` | Everything else: setup steps, finding or downloading Node.js, noticing changed requirements, repairing a failed start, options, the preferences file, English and Spanish messages, logs. Standard library only, because it runs before anything is installed. |

Per-app values come from each repo's own `desktop/config.py`, which is not
rendered. `setup.py` reads these, all optional:

| Key | Default | Meaning |
|---|---|---|
| `REQUIREMENT_FILES` | `[requirements-desktop.txt]` | Installed into the private `.venv` |
| `EXTRA_PIP_SPECS` | `[]` | Extra `pip install` arguments (e.g. an editable install) |
| `MIN_PYTHON` | `(3, 10)` | Floor checked before setup |
| `NODE_MAJOR` | `22` | Oldest Node accepted; also the release line downloaded |
| `BUILD_FRONTEND` | `True` | `False` skips Node and the dashboard build |
| `FRONTEND_DIR`, `DIST_DIR` | — | Dashboard source and build output |
| `EXTRA_BUILD_ENV` | `{}` | Environment for the dashboard build |
| `SETUP_VERSION` | `1` | Change it to make every installation set up again |
| `DEFAULT_LANGUAGE` | — | `"en"` or `"es"` when the system language is neither |
| `POST_SETUP`, `BEFORE_LAUNCH` | — | `"module:function"` run with the private Python after setup, and before every start |

To change launcher behaviour, edit `desktop/setup.py` here and its tests in
`tests/test_desktop_setup_template.py`. The `launcher-smoke.yml` workflow runs
the real launchers on macOS, Windows and Linux against the hub's own app.

`moneysweep-pr` renders the previous launchers from `legacy/` and keeps its
own `desktop/setup.py`, which installs from an offline wheelhouse and a
committed prebuilt dashboard. It adopts the shared launcher once those are
supported here; until then do not edit `legacy/` except to fix a defect.

## Edit once, then re-render

1. Edit the template here (e.g. `PRII-APP.sh`, or the shared schema).
2. Re-render every consumer:
   ```
   python tools/render_federation_templates.py --all      # writes into ../<repo> siblings
   ```
   (or `--repo <program_id>` for one). Commit the regenerated files per repo.
3. Each repo's `template-drift.yml` CI runs
   `render_federation_templates.py --repo <id> --check` and **fails** if a repo's
   committed copy diverges from the template — so hand-editing a rendered file is
   caught, and "edit the template once" is enforced.

### Auto-propagation

Propagation needs no token. The hub detects drift; a Claude Code session, or a
person, writes the fix.

**The hub detects.** `.github/workflows/federation-template-sync.yml` runs on a
change to `federation-templates/` or to the sync tools, daily, and on manual
dispatch. It clones each producer anonymously (they are public) and re-renders
it at the triggering TheHub commit with `--template-ref`, so the drift gate's
binding and the rendered payload advance together.
`tools/federation_template_sync_pr.sh` then classifies each producer:

| After the render | Result |
|---|---|
| Nothing changed | In sync. |
| Only the `PRII_TEMPLATE_REF` value in `template-drift.yml` moved | In sync. The rendered files already match, so the producer keeps its current pin until a template change reaches it, and needs no PR. |
| A rendered file changed or was added | Needs a sync PR. The run warns and writes the files that would change, with the re-render command, to its job summary. |

`tools/federation_template_sync_issue.py` keeps one issue in this repository,
**"Federation template sync needed"**, listing the producers that need a sync PR,
with a request ready to paste to Claude and the manual commands. A later run
that finds every producer in sync closes it. A producer the run could not clone
or render fails the run and never closes the issue.

**Claude writes.** The workflow's built-in token cannot write to another
repository, and cannot push workflow files even here, while every sync edits
`.github/workflows/template-drift.yml`. So the workflow never writes to a
producer. When the issue is open, ask a Claude Code session that can reach
thehub-pr and the listed producers:

> Sync the producers listed in thehub-pr's open issue "Federation template sync
> needed". You may push the `federation-template-sync` branch in each of them.

For each producer, Claude re-renders at thehub-pr's current `main` with
`--template-ref` and runs `tools/federation_template_sync_pr.sh` inside it, with
its own GitHub access:

- It first dry-runs a push to the producer, so missing access fails before any
  change, with an error naming the repository and the access needed: Contents,
  Pull requests and Workflows: Read and write.
- It regenerates the standing branch `federation-template-sync` from the
  producer's `main`, force-pushes it, and updates its open PR, or opens one.
  There is never more than one. Don't push to that branch by hand: the next sync
  replaces it. If a session may only push a branch of its own,
  `SYNC_BRANCH=<that branch>` overrides the name.
- When nothing or only the pin changed but a sync PR is still open, it warns
  that the PR is stale; close it.

**By hand.** Clone the producer next to thehub-pr, run
`render_federation_templates.py --repo <id> --repo-root ../<id> --template-ref <hub main sha>`,
then commit and open the PR (each repo's `template-drift.yml` keeps it honest).

This is also the route by which action-pin bumps reach the producers; see the
next section.

### Seeing how far producers lag

A producer's drift gate compares it with the hub commit it pinned, so it stays
green however old that pin is. `tools/federation_pin_report.py` shows the lag:
each producer's `prii-desktop` pin against the one in `requirements-desktop.txt`,
how many hub commits its `PRII_TEMPLATE_REF` is behind `main`, and whether it
declares a Launch Pad. It reads producers' `main` from GitHub, or sibling
checkouts with `--root ..`. `maintenance.yml` runs it weekly and warns about any
desktop producer on an older runtime; `--strict` makes that an exit code.

## Action pins: Dependabot bumps the template, never a copy

The `uses:` pins in a rendered workflow belong to its template. If Dependabot bumps
one in a rendered copy, that repository stops matching the template and its
`template-drift.yml` fails once the bump merges. That happened in spiderweb-pr#410,
and thehub-pr#446 repaired it by hand. Two Dependabot configs keep every action
bump on the template side ([ADR 0015](../docs/adr/0015-action-pins-land-in-templates-first.md)):

| Repository | Config template | Actions ecosystem |
|---|---|---|
| The six producers | `baseline/dependabot.yml` | `directory: "/"` with `exclude-paths: ["{{RENDERED_WORKFLOWS}}"]`. The renderer fills in exactly the `.github/workflows/` files `targets.yaml` renders into that repository, so Dependabot never edits them there. Every other workflow, `template-drift.yml` included, keeps its bumps. |
| `thehub-pr` | `baseline/dependabot.hub.yml` | `directories: ["/", "/federation-templates/baseline", "/federation-templates/gui"]`, so the templates themselves are scanned. One group for version updates and one for security updates, neither limited by `update-types`, so each bump edits a template and the hub's own rendered copy in the same pull request. |

What happens when an action publishes a release:

1. The hub's weekly Dependabot run opens one pull request ("… across 3
   directories") that edits each affected template together with the hub's
   copy. The hub's drift gate stays green. Review and merge it like any other.
2. The merge touches `federation-templates/**`, so `federation-template-sync.yml`
   re-renders every producer at the merged commit and lists each one whose
   rendered files changed in the "Federation template sync needed" issue.
   Producers the bump does not touch need no PR and keep their pin. Claude, or
   someone by hand, then opens a `federation-template-sync` PR on each listed
   producer, which rebinds its `PRII_TEMPLATE_REF` to the merged commit (see
   "Auto-propagation" above).
3. Until a producer merges its sync PR, its drift gate keeps checking against its
   old pin, so it stays green on the old action version.

Keeping it working:

- A workflow template added outside `baseline/` and `gui/` needs its directory
  listed in `dependabot.hub.yml`; `tests/test_render_federation_templates.py`
  fails until it is.
- Dependabot parses every `*.yml` / `*.yaml` directly inside a scanned directory
  as a workflow, and one that does not parse fails the whole actions update. Keep
  each template valid YAML before rendering: write a list placeholder inside
  quotes, as `["{{RENDERED_WORKFLOWS}}"]` does.
- Never put a placeholder in a `uses:` line, so that Dependabot's edit to a
  template and to the hub's copy is the same edit.
- `exclude-paths` applies to version updates only. A Dependabot *security* PR in
  a producer can still edit a rendered workflow, and its drift gate will fail.
  Close it and let the bump come from the hub, whose security group edits the
  template and the hub's copy together.

`ignore` entries were the other option considered. They match a dependency by name
across a repository, not by file, and the same actions also run in workflows that
are not rendered (setup-uv in `ci.yml`, for one), so ignoring them would stop
legitimate bumps.

## Pip manifests: the same rule for requirements-desktop.txt

`requirements-desktop.txt` is rendered into the five desktop producers, and
Dependabot's pip ecosystem reads it there. A `pywebview` floor bumped in that copy
would fail the producer's `template-drift.yml` exactly as an action pin does, so
the pip side follows the same rule ([ADR 0016](../docs/adr/0016-rendered-pip-manifests-land-in-templates-first.md)):

| Repository | Pip ecosystem |
|---|---|
| The six producers | `directory: "/"` with `exclude-paths: ["{{RENDERED_PIP_MANIFESTS}}"]`. The renderer fills in the rendered files the pip ecosystem would read: `.txt` / `.in` files at the root or one directory down, and `pyproject.toml`, `setup.py`, `setup.cfg`, `Pipfile`, `Pipfile.lock`, `poetry.lock`, `pdm.lock` at the root. Today that is `requirements-desktop.txt` in the five desktop producers. spiderweb-pr renders none, so its config has no pip `exclude-paths` at all. |
| `thehub-pr` | `directory: "/"`, no `exclude-paths`. The pip ecosystem reads requirement files one directory below the root too, so it reaches `federation-templates/requirements-desktop.txt` as well as the hub's own `requirements-desktop.txt`, and bumps `pywebview` in both in one pull request (as it did in `f1cfad5`). |

What happens when `pywebview` publishes a release:

1. The hub's weekly Dependabot run opens a pull request that edits the template and
   the hub's `requirements-desktop.txt` together. The hub renders no copy of this
   template, so its drift gate is unaffected. Review and merge it.
2. The merge touches `federation-templates/**`, and the change reaches each desktop
   producer in a template sync PR, as described for action pins above.

Keeping it working:

- Keep pip-manifest templates directly in `federation-templates/`. One directory
  deeper (`baseline/`, say) is out of the hub's pip scan, and nothing would bump the
  template. Do not add a second pip directory for the templates either: the template
  would be scanned twice, and an ungrouped bump would split into two pull requests.
- Never put a placeholder on a registry requirement line. It may trail a direct
  reference (`name @ url`), which Dependabot parses but never bumps, as
  `{{DESKTOP_EXTRA_REQUIREMENTS}}` does.
- The template's `pywebview` line must stay identical to the one in the hub's
  `requirements-desktop.txt`, so the hub tests the floor producers ship.
- No file in a producer may `-r` or `-c` a rendered manifest. Dependabot refuses a
  requirements file that references an excluded one, and that fails the producer's
  whole pip update, not just that file.
- `exclude-paths` applies to version updates only, as on the actions side. Close a
  Dependabot security PR that edits a rendered `requirements-desktop.txt` and bump
  the template instead.
- If the hub's pip run stops opening pull requests (check *Insights → Dependency
  graph → Dependabot*), bump by hand: edit the template and the hub's
  `requirements-desktop.txt` in one commit.

`tests/test_render_federation_templates.py` enforces each of these that a test can
see from the hub.

### Which Python ecosystem: uv where the repo commits uv.lock

The Python entry in both Dependabot templates is
`package-ecosystem: "{{PYTHON_ECOSYSTEM}}"`, filled from `python_ecosystem` in
`producers.vars.yaml` ([ADR 0017](../docs/adr/0017-dependabot-updates-uv-lock-with-its-manifest.md)):

| `python_ecosystem` | Repositories | Lockfile |
|---|---|---|
| `uv` | thehub-pr, spiderweb-pr, skywatcher-pr, aguayluz-pr, centinelas-pr | `uv.lock` (`lock_cmd` is `uv lock --check`) |
| `pip` | moneysweep-pr, ovnis-pr | `requirements.lock`, compiled by `uv pip compile` |

Dependabot's pip updater rewrites `pyproject.toml` and requirement files but never
`uv.lock`, so in a uv-locked repository each of its bumps left the lock stale and
`uv lock --check` red (skywatcher-pr `e562433`). The uv updater reads the same files
the pip one does, through the same fetcher, so everything above still holds: it scans
one directory down, it honours `exclude-paths`, and it bumps plain requirement files.
It also rewrites `uv.lock` together with `pyproject.toml`.

A repository that adopts `uv.lock` changes `lock_cmd` to `uv lock --check` and
`python_ecosystem` to `uv` in the same edit; a test fails if the two disagree.
Switching an existing repository leaves its open `dependabot/pip/*` pull requests
behind. Close them: the uv run reopens each update with `uv.lock` included.

## Npm: held majors

Both Dependabot templates carry the same npm block, and that block `ignore`s the
majors of a few packages whose peers the federation has not migrated. Proposing
them only produces pull requests that fail `npm ci`: skywatcher-pr merged two of
them, and its `main` went red.

| Held major | Why | Lift when |
|---|---|---|
| `eslint` 10 | `eslint-plugin-react` 7 accepts eslint up to 9 | `eslint-plugin-react` declares eslint 10 support |
| `@eslint/js` 10 | it requires eslint 10 | the `eslint` hold is lifted |
| `date-fns` 4 | `react-day-picker` 8 accepts date-fns up to 3 | the last repository using react-day-picker 8 moves to 9 |

Each hold is by semver level (`update-types: ["version-update:semver-major"]`),
never by version range, so a repository already on the newer major keeps its
minor and patch updates. spiderweb-pr runs eslint 10 without
`eslint-plugin-react`, and a `>=10` range would freeze it.

To lift a hold, delete its entry from both `baseline/dependabot.yml` and
`baseline/dependabot.hub.yml`, which must stay identical outside the actions
scope, and re-pin the producers.

## Npm: vite moves with its plugins

The npm block puts `vite`, `@vitejs/*` and `vite-plugin-*` in one `vite` group,
ahead of `npm-minor-patch`. A vite plugin's peer range names the vite majors it
supports, so a vite major proposed on its own fails `npm ci`. aguayluz-pr #446 raised
vite to 8 while `@vitejs/plugin-react` stayed at 4, whose peers stop at vite 7, and
`main` went red.

- **Order:** Dependabot puts a dependency in the first group it matches, so this
  group comes first.
- **Majors:** the group sets no `update-types`, so majors are grouped too: the next
  vite major arrives in one pull request with the plugin releases that support it.

A package that joins vite's peer chain later goes in the group's `patterns` in
both templates.

## Documentation stays true (docs-sync)

`baseline/check_docs_sync.py`, `baseline/docs-sync.yml`, `baseline/claude-settings.json`
and `baseline/CLAUDE.md` are one rule shipped as one unit
([ADR 0010](../docs/adr/0010-change-coupled-documentation-gate.md)): a change that makes a
document untrue must update it. The checker is byte-identical in every repo. What varies is
each repo's `.federation/docs-sync.json` — which docs cover which paths — and that file is
deliberately **not** templated. The pre-commit hook, the CONTRIBUTING section and the
PR-template line ride in the existing baseline files; `moneysweep-pr` and `spiderweb-pr` keep
their own copies of those and carry the same additions by hand.

Adding the rule to a repo: render it, write its manifest, seed couplings by replaying the
repo's recent history (a coupling that fires on routine work is noise — remove it, do not
waive it), then mark `docs-sync` as a required status check for `main`
(`tools/require_docs_sync.py --apply`, run by a repository administrator). Repository settings
are outside what a template can set, so until that last step the gate is `PROVISIONAL`.

## Merge integrity

`baseline/check_merge_integrity.py` fails on what a conflict resolution that keeps both
sides leaves behind: a `.json` file that no longer parses, a key repeated in one object (valid
JSON, but a parser keeps only the last value), a `.jsonl` line with either problem, and a
leftover conflict marker in any tracked text file. Standard library only. A zero-byte file is
skipped, since such a merge only adds lines; the hub keeps a zero-byte capture whose hash is
pinned as evidence. `baseline/merge-integrity.yml` runs it on every branch push as well as on
pull requests, so the damage shows on the branch that made it.

The checker goes to every repository: aguayluz-pr, centinelas-pr, moneysweep-pr, ovnis-pr,
skywatcher-pr, spiderweb-pr and thehub-pr, and each `main` passes it. aguayluz-pr keeps its
own `merge-integrity.yml`, which adds a `javascript` job over its dashboard.

A workflow that pushes with the built-in token starts no workflow run, so it records the
verdict itself as a `merge-integrity` commit status, next to the `docs-sync` one:
`federation-ingest.yml` in the hub, and centinelas-pr's push script for its scheduled data
commits. aguayluz-pr's scheduled jobs push with a deploy key its ruleset lets bypass required
checks, so they need no status. moneysweep-pr's jobs write only to their own branches,
never to `main`, so they need none either.
Like docs-sync, the gate blocks a merge only once `merge-integrity` is a required status check
in the repository's ruleset, which a repository administrator sets.

## GUI rules (gui/)

`gui/` holds the federation GUI rule as rendered files
([ADR 0014](../docs/adr/0014-spoke-guis-are-complete-domain-apps.md),
[`docs/FEDERATION_GUI_STANDARD.md`](../docs/FEDERATION_GUI_STANDARD.md)):

| Template | Renders to | Set |
|---|---|---|
| `gui/check_gui_parity.py` | `scripts/check_gui_parity.py` | `_gui_rules` |
| `gui/test_gui_parity.py` | `tests/test_gui_parity.py` | `_gui_rules` |
| `gui/GUI_CAPABILITY_PARITY.md` | `docs/GUI_CAPABILITY_PARITY.md` | `_gui_rules` |
| `gui/gui-capability-parity.yml` | `.github/workflows/gui-capability-parity.yml` | `_gui_code` |

`gui/core-capabilities.json` is not rendered. It is the hub-owned list of reserved
capability ids, mirrored in the checker and kept in step by
`tests/test_gui_capability_schemas.py`.

Unlike every other target set, `_gui_rules` and `_gui_code` in `targets.yaml` are
**adoption lists**. Each producer already has its own copy of these files, and its
manifest may not yet satisfy the canonical checker, so a repository is added to a
set by the hub change that starts its adoption and not before. A repository that is
not listed is untouched by rendering, by its drift gate and by the sync workflow.

Listed today: `thehub-pr` in `_gui_rules`, and `moneysweep-pr` in both sets. Being
listed does not change a producer by itself: its drift gate renders from the hub
commit it has pinned, so the rendered files reach it only when its own adoption
change moves that pin to a commit that lists it.

The frontend Playwright config and the manifest-driven parity spec are not
templated yet. They differ per repository in ways that need a live backend to
verify (backend module name, seed and teardown scripts, environment, mobile
projects), so they are settled in the first producer's adoption change.

### Runtime receipts

Three more `gui/` templates carry the runtime receipt rule
([`federation-audit/README.md`](../federation-audit/README.md), "Runtime receipts"):

| Template | Renders to | Set |
|---|---|---|
| `gui/runtime-receipt.mjs` | `<producer>/{{FRONTEND_DIR}}/tests/support/runtime-receipt.mjs` | `_runtime_receipt` |
| `gui/check_runtime_receipt.py` | `<producer>/scripts/check_runtime_receipt.py` | `_runtime_receipt` |
| `gui/gui-runtime-receipt.yml` | `<producer>/.github/workflows/gui-runtime-receipt.yml` | `_runtime_receipt` |

These render into producers only; the hub has no copy. `runtime-receipt.mjs`
gives a Playwright spec a `check()` wrapper for each observation and is also the
reporter that writes the receipt, `runtime-receipt.json` in the producer's
`.federation/` directory.
The workflow re-runs the spec against the seeded backend and runs the comparator,
which fails unless the fresh run matches the committed receipt check for check.

`_runtime_receipt` is an adoption list too. A listed repository needs
`gui_node_version` and `gui_backend_requirements` in `producers.vars.yaml`, because
the workflow installs Node and the backend from them. The repository's
own adoption change adds what is not templated: the spec, the
`runtime-receipt.playwright.config.mjs` that names this reporter with its
`boundPaths` (relative to the repository root) and sets `retries: 0`, the committed receipt, and the contract's
`runtime_evidence` pointing at it. Listed today: `centinelas-pr`, `skywatcher-pr`
and `thehub-pr` (whose frontend is `server/frontend`).

Before changing `gui/check_gui_parity.py`, run it read-only against every producer
checkout and compare with that producer's own result:

```
python3 federation-templates/gui/check_gui_parity.py --repo-root ../<repo>
```

A checker change may reduce a producer's gaps. It may not introduce one.

## Scope note

`desktop-build.yml` / `maintenance.yml` are intentionally **not** templated: they
carry per-repo variance (cron, paths, and spiderweb's different desktop model) and
were recently hand-tuned. Low ROI, higher risk — revisit only if they start
drifting in practice.
