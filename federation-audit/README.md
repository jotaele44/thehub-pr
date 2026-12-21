# Federation Non-Destructive Executability Auditor

This subproject answers a narrow question: **is an exposed feature actually connected to an executable path?** It inventories GUI controls, handlers, commands, API routes, workflow stages, dependencies, terminal states, and side-effect boundaries without allowing production effects.

## Safety model

The default mode is fail-closed:

- source checkouts are read-only;
- the browser is restricted to an explicit origin allowlist;
- unmocked HTTP, WebSocket, download, shell, database, cloud, email, and message-delivery effects are blocked;
- writable paths are ephemeral;
- no production credentials are accepted;
- every conclusion carries evidence and confidence;
- static evidence never claims a real side effect completed.

## Commands

```bash
python -m pip install -e './federation-audit[dev]'
federation-audit validate-manifest federation-audit/manifests/federation.json
federation-audit inventory-graph --manifest federation-audit/manifests/federation.json --output federation-initial-static-graph.json
federation-audit scan --workspace-root .. --manifest federation-audit/manifests/federation.json --output audit-traces.json
federation-audit fixture-audit --output first-controlled-audit.json
pytest federation-audit/tests
```

The inventory graph is generated directly from the pinned manifest and performs no runtime execution. The workspace root must contain the seven repositories as exact siblings. The scanner is read-only and emits a graph plus a finding ledger. The Playwright harness is under `playwright/`; run it only inside the provided locked-down container or an equivalent disposable environment.

## Classification contract

| Classification | Deterministic meaning |
|---|---|
| `EXECUTABLE_CONFIRMED` | A terminal state was demonstrated in an isolated runtime. |
| `EXECUTABLE_BY_CONTRACT` | The full path reached an intercepted boundary with a matching declared contract. |
| `WIRED_BUT_BLOCKED` | Wiring exists, but an explicit precondition or dependency prevents completion. |
| `PARTIALLY_WIRED` | An interaction enters logic but no complete downstream and terminal path is established. |
| `UI_NO_OP` | An actionable GUI surface has no meaningful event binding or observable intent. |
| `TARGET_MISSING` | A referenced handler, service, route, command, or stage cannot be resolved. |
| `CONTRACT_MISMATCH` | Caller and target disagree on method, path, or declared payload contract. |
| `UNREACHABLE` | Implementation exists but no normal entry path reaches it. |
| `PLACEHOLDER` | The implementation is a stub, TODO, fixed demo response, or mock-only path. |
| `RUNTIME_FAILURE` | The path throws or rejects before its expected boundary or terminal state. |
| `PRECONDITION_UNDECLARED` | Completion depends on hidden configuration, state, or credentials. |
| `UNSAFE_TO_PROBE` | Isolation policy cannot contain the probable side effect. |
| `INDETERMINATE` | Available evidence is insufficient for a stronger classification. |

## Evidence policy

- **T1 Technical:** source locations, AST/DOM bindings, route registries, request traces, schemas.
- **T2 Operational:** reproducible isolated run, browser trace, container logs.
- **T3 Eyewitness:** maintainer/operator statement.
- **T4 Secondary:** documentation, issue, roadmap, or comment.

Only T1/T2 evidence may establish `EXECUTABLE_CONFIRMED` or `EXECUTABLE_BY_CONTRACT`.

## Static resolution rules

- **State claims.** `UNDECLARED_STATE_CLAIM` looks for CERTIFIED, CURRENT, LIVE, CONFIRMED and AUTHORITATIVE only in text a user can see: string literals, template literals (each `${...}` shown as `${…}`) and JSX text, including JSX attribute values. Comments, identifiers such as `ref.current` and attribute names such as `aria-live` are not claims (`jsx_text.py`). A file's suffix sets how `<` is read. In a `.tsx` file, TypeScript type parameters such as `<T,>` or `<T extends object>` do not open JSX, by the same rule TypeScript's parser uses, so `<Badge extends={base}>` is still a tag. A `.ts` file never opens JSX, so `<Type>value` there is read as a type assertion. JavaScript files (`.js`, `.jsx`, `.vue`) use neither rule. Neither is code written as a string: a one-word literal or attribute value that is lowercase or contains `/ @ _ . :` (a key, element id, path, module specifier or enum value such as `'live'`, `'feed.live.stale'` or `"current-password"`), a CSS class list such as `'h-4 w-4 fill-current'`, or a word inside a path that starts with `/`, `@`, `./` or `../`. Capitalised one-word literals such as `'LIVE'`, and all JSX text, still count (`parity.py`, `_reads_as_copy`). A contract's `state_claims[].frontend_pattern` is matched against that text, with whitespace collapsed.
- **Client helpers.** When a handler makes no direct request, the scanner follows its calls into wrapper functions and client objects (an exported object literal, or one returned by a factory and passed in through a destructured hook parameter), substituting each call's arguments, until it reaches a `fetch` (`client_helpers.py`). A path that starts with a base-URL expression such as `${apiBase}` must match the end of exactly one route behind a static mount prefix. A call counts only when its method and path match exactly one route, and this path never reports a method mismatch. A method that cannot be read is not assumed to be GET. GET is assumed only when the options provably set no method: there is no options argument, the argument was omitted by every caller in the chain (so it is `undefined`), or it is an object literal with no `method` key and no spread of unknown contents. Comments inside the options are ignored, so one can neither hide a `method` key or a spread nor split the object. The options can join text from several files, so when what counts as a comment depends on how a `<` is read (as JSX, TypeScript type parameters or a type assertion), the method is unknown. Options passed through as an identifier, a `method` held in a variable, or a spread after a literal `method` leave the call unresolved, because a later property replaces an earlier one.
- **Comments.** A control written inside a comment (a JSDoc example, a commented-out `<button>`) is not a control. Comment detection understands JSX text and strings, so a URL such as `https://example.com` never starts one. It reads TypeScript the same way, so a generic or a type assertion cannot hide the comments after it.
- **Links with click handlers.** `<Link to="/x" onClick={handler}>` resolves to `/x` when `/x` is a declared route and the handler, which must be readable, does not call `preventDefault`.

## Runtime receipts

A GUI backend contract (`.federation/gui_backend_contract.json`, schema `contracts/gui-backend-contract.schema.json`) has four runtime dimensions under `runtime_evidence`: `data`, `identity`, `geometry` and `device`. Writing `"state": "PASS"` is a claim, not evidence. The parity audit (`runtime_receipt.py`) clears a dimension only when the contract says PASS **and** one of its `evidence` paths is a runtime receipt that is valid, fresh, covers the dimension and passed. A receipt is a JSON file with `schema_version` `federation.gui-runtime-receipt/1.0` (`contracts/gui-runtime-receipt.schema.json`) written by a Playwright run against the repository's own seeded backend. Any other evidence path, such as a static checker, is ignored for this purpose.

| Finding (P1) | When |
|---|---|
| `RUNTIME_DIMENSION_OPEN` | The contract does not say PASS. |
| `RUNTIME_RECEIPT_MISSING` | It says PASS, but no evidence path is a receipt. |
| `RUNTIME_RECEIPT_INVALID` | A receipt fails the schema, names another repository, has an unreadable `generated_at`, repeats a check id, has a bound path that is absolute or leaves the repository, or its own path leaves the repository. |
| `RUNTIME_RECEIPT_STALE` | The receipt's `subject_commit` is not the audited commit and is not an ancestor of it, or a watched path (the contract's discovery roots) or one of the receipt's own `bound_paths` changed since. Paths are compared in the form `git diff --name-only` prints: `./frontend/` is `frontend`, and `.` is the whole repository (`gitrefs.canonical_path`). |
| `RUNTIME_RECEIPT_FAILED` | The receipt does not cover the dimension, records it as FAIL, has a failing check or a check of a kind that belongs elsewhere, or does not cover what the dimension requires. |

When several receipts are cited and none clears, the finding is the most serious of INVALID, STALE and FAILED, with every reason listed.

What each dimension must cover, taken from the repository's own contract and capability manifest (the `frontend.routes` of active capabilities; staged ones are not required):

| Dimension | Check kind | Required coverage |
|---|---|---|
| `data` | `route_backend_data` | Every route of an active capability that declares backend endpoints: the page renders, at least one request to the repository's backend returns 2xx, none returns 400 or more, and the page raises no error. A client-only page (bundled or locally stored data) has no backend request to observe and needs no data check. |
| `identity` | `identity_round_trip` | At least one check: an identifier from the backend response equals the one shown on the page, and the one in the URL where the route carries one. |
| `geometry` | `geometry_round_trip` or `geometry_absent` | Either drawn features that match the backend payload, or `geometry_absent` on every active route (no map surface observed). The two kinds are not mixed. |
| `device` | `device_route` | Every active route on each browser class the contract's `devices` marks true (`desktop`, `mobile_web`). `native_ios: true` cannot be proven from a browser and fails. |

The recorder, a comparator and the CI job that runs both are federation templates (`federation-templates/gui/runtime-receipt.mjs`, `check_runtime_receipt.py`, `gui-runtime-receipt.yml`). The recorder writes no receipt when a project retries, a check id repeats, no check ran, a bound path or the output path is outside the repository (for the output path, after following symlinks), or the tree differs from HEAD in a watched or bound path. A failure nobody attributed turns every dimension to FAIL: a failed test that recorded no failing check, an error outside any test (global setup or teardown, a file that failed to load), or a run that ends failed with no failing test. The job re-runs the spec on every change and fails unless the fresh run matches the committed receipt check for check.

The hub verifies a receipt's structure, binding and freshness. It cannot prove a browser produced it; the producer's CI re-run is what holds the committed copy to account. This is separate from `runtime-certify`, which boots the topology's probes in a shadow copy of the workspace and records gate results, not GUI observations.

The hub's own receipt is `.federation/runtime-receipt.json`, written by `server/frontend/runtime-receipt.playwright.config.mjs` ("Runtime receipt" in `server/frontend/README.md` says how to regenerate it). Its contract cites that receipt for all four runtime dimensions. Its local contract job (`.github/workflows/gui-backend-parity-local.yml`) fails on every material finding except `RUNTIME_RECEIPT_STALE`. A stale receipt is still read there, and the job fails if any of its dimensions or checks did not pass, because a stale finding hides the receipt's own outcomes. The audit itself still reports the stale finding until the receipt is regenerated; `gui-runtime-receipt.yml` re-runs the spec on every change and fails unless it matches the committed receipt.

## Current limitation

The committed first controlled audit is the deterministic six-case fixture. A live repository GUI run requires a local federation workspace and installed browser binaries. The inventory records unknown authentication and destructive boundaries explicitly rather than guessing them.
