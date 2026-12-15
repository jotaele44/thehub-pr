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

## Current limitation

The committed first controlled audit is the deterministic six-case fixture. A live repository GUI run requires a local federation workspace and installed browser binaries. The inventory records unknown authentication and destructive boundaries explicitly rather than guessing them.
