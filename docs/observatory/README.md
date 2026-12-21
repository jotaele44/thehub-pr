# Federation Build Observatory — isolated V0.1

## Scope and status
This branch adds a read-only, lazy-loaded route at `/build-observatory`, local reviewed JSON snapshot loading, a declared dependency list, a component illumination grid, state filtering, an evidence inspector, and fail-closed status derivation. This is **not** a certified full architecture graph, and is not connected to live GitHub data. There are no inferred completion percentages.

### Snapshot V0.1 input contract
```json
{
  "sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "components": [
    {
      "id": "example-ui",
      "name": "Example UI",
      "source_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "requirement_ids": ["REQ-001"],
      "gates": [
        {"id": "unit", "required": true, "state": "PASS", "evidence_id": "run-123", "evidence_sha": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}
      ],
      "blocker_ids": []
    }
  ],
  "edges": []
}
```

**Warning:** This format is a prototype UI contract. It checks formal evidence fields but cannot establish that an evidence ID corresponds to an authentic run. Therefore, a locally claimed PASS is rendered PROVISIONAL, never PASS; local JSON cannot illuminate a certified node. Do not treat local supplied data as trusted certification authority. Future certification must verify signed/pinned manifests and authoritative CI provenance server-side.

## Status in the GUI capability map
`build-observatory-v01` was recorded `staged` (with a feature flag, a tracking link and an expiry of 2026-12-31) when this page was added. It is now `active` in `.federation/gui-capabilities.json`: the page is reachable from the Federation navigation, carries its `capabilityId` there, and is tested end to end in a real browser on a desktop and a tablet viewport (`server/frontend/tests/visual/gui-parity.spec.js`, "build observatory"). The staged entry named a feature flag, `observatory_local_snapshot_v01`, that no code read: the page was already reachable, so the staged status described something that was not true.

Active means shipped, reachable and tested. It is **not** a certification. The end-to-end test pins what the page must keep saying: a snapshot that is absent, malformed, over 2 MB, names a component twice or has an edge to nothing is UNKNOWN; a gate a local snapshot claims passed is PROVISIONAL, never PASS; stale evidence is UNKNOWN; a declared edge is NOT CERTIFIED; nothing is sent from the browser. It does not cover a phone-sized viewport, an accessibility scan of this page, or any of the items under "Next phases", which stay open.

## Local verification (repository root)
```sh
cd server/frontend
npm ci
npm run lint
npm run typecheck
npm run test -- --run src/features/observatory/status.test.js
npm run build
```
The browser end-to-end test runs with the rest of the Hub's (`cd server/frontend && npx playwright test -g "build observatory"`). Certification of the observatory remains blocked until evidence provenance has been hardened, production data adapters are integrated, and phone-sized and accessibility gates pass.

## Next phases
1. Audit and freeze complete federation repo inventory. Existing registry membership is not proof of complete GitHub inventory.
2. Implement server-side trusted GitHub and CI ingestion, freeze source and manifest hashes, and preserve identity/contradiction records.
3. Render graph edges and dependency topology with repository-aware component grouping.
4. Integrate historical snapshots, exact-commit verification, role-appropriate access control, and performance limits.
5. Complete positive/negative browser tests, responsive and accessibility checks, deployment/rollback, and reusable skill promotion only after passing gates.

## Constraints
Maintain existing artifact-based producer boundary (see ARCHITECTURE.md). Do not assume folder existence, stub code or stale test records imply completion. Source-code and runtime verification are distinct.

## Topology renderer (successor candidate)
`server/frontend/src/features/observatory/DependencyDiagram.jsx` visualizes declared edges in a bounded SVG. Edges remain unverified; the component cards provide keyboard-accessible selection. This renderer is not proof of producer runtime execution. Larger graphs, trusted attestations, historical revisions and production authorization remain OPEN.
