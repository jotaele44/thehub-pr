# TheHub PR Frontend

This frontend has been detached from the proprietary app-builder runtime and now targets the PRII federation backend layer.

## Backend target

| Field | Value |
|---|---|
| Program id | `thehub-pr` |
| Canonical backend repo | `jotaele44/thehub-pr` |
| Frontend role | Federation hub control-plane frontend |
| Runtime client | `src/api/federationClient.js` |

## Runtime configuration

```bash
cp .env.example .env.local
VITE_HUB_API_BASE_URL=http://localhost:8000/api
VITE_FEDERATION_PROGRAM_ID=thehub-pr
VITE_FEDERATION_MODE=diagnostic
```

## Backend endpoints

`src/api/federationClient.js` is written against the full federation contract, but
`server/backend/main.py` implements a subset. Verified against a running server:

| Endpoint | Implemented? |
|---|---|
| `GET /api/health`, `GET /health` | yes |
| `GET /api/apps/public-settings` | yes — reports `requires_auth: false`, `mode: diagnostic` |
| `GET /api/auth/me` | yes, but always **401** in diagnostic mode |
| `GET /api/entities/:entity` | yes |
| `GET /api/evidence/:collection/:id` | yes — Evidence Object and lineage; 404 for a record the Hub does not hold |
| `GET /api/search` | yes — federated search (`q`, `type`, `include_synthetic`, `limit`, `cursor`); 422 on a bad parameter |
| `GET /api/entity/:id` | yes — entity composition; 404 for an entity the Hub does not hold |
| `GET /api/timeline` | yes — OVNIS event timeline (`sort`, `category`, `findings_only`, `include_synthetic`, `limit`, `cursor`); 422 on a bad parameter |
| `GET /api/research` | yes — OVNIS research overview (per-kind totals, topic cards) |
| `GET /api/research/records/:kind` | yes — one research kind, paged (`status`, `origin`, `include_synthetic`, `limit`, `cursor`); 422 for an unknown kind |
| `GET /api/research/case/:caseId` | yes — case reconstruction; 404 for a case the Hub does not hold |
| `GET /api/spatial/features` | yes — Property Map and Digital Twin features by declared precision, each with its time at the recorded precision (`time_start`, `time_end`, `time_basis`, `temporal_state`), plus each feature's `declared_epistemic_class` and `declared_data_stage` (the producer's own declaration, or `null`), an account of records not drawn, the collection's `time_extent`, `undated` and `read_at`, and `store` (how the served store was built: `bounded-sample`, `not_recorded` or `unreadable`) (`bbox`, `category`, `producer`, `include_synthetic`, `limit`); 422 on a bad `bbox` |
| `GET /api/spatial/intel` | yes — Location Intel: records within `radius_m` of `lat`,`lon`, nearest first, and records naming `municipality`; 422 on a bad parameter |
| `GET /api/constellation` | yes — Federation Constellation: the stage tour, each app's code components and edges (`registry/constellation.v1.json`) and the content they move (exported totals, stored rows, lineage, sample rows, correlation candidates); `store_status` is `EMPTY` when the store holds no rows |
| `POST /api/entities/:entity/filter` | yes (a read, despite the verb) |
| `POST /api/entities/:entity` | yes — **write-guarded** |
| `PATCH /api/entities/:entity/:id` | yes — **write-guarded** |
| `DELETE /api/entities/:entity/:id` | yes — **write-guarded** |
| `POST /api/entities/:entity/bulk` | yes — **write-guarded** |
| `GET /api/notifications` | yes |
| `POST /api/notifications/ack`, `PUT /api/notifications/preferences` | yes — **write-guarded** |
| `POST /api/functions/:name/invoke` | yes |
| `/api/agents/*`, `/api/integrations/*` | yes — explicit `status: "not_implemented"` diagnostic response; no agent or provider execution |
| `POST /api/files/upload` | yes, returns a diagnostic stub |
| `GET /api/connectors/:name/connection` | yes, hardcoded `not_connected` |
| `POST /api/auth/login` | **no — 404** |
| `POST /api/auth/register` | **no — 404** |
| `POST /api/auth/verify-otp`, `/auth/resend-otp`, `/auth/password/*` | **no — 404** |

### Authentication

There is no authentication backend. Because the six `/auth/*` endpoints the client
calls all return 404, the `/login`, `/register`, `/forgot-password` and
`/reset-password` routes are **not rendered** while
`public_settings.requires_auth` is false — `src/App.jsx` redirects them to `/`.
The pages remain in the tree; set `VITE_FEDERATION_REQUIRE_AUTH=true`, or have the
backend report `requires_auth: true`, and they come back. Do not re-enable them
without an authenticating backend, or you are shipping a sign-in form that cannot
succeed.

### Write authorization

Mutating routes are guarded by `require_write_access` in `server/backend/main.py`:

- `PRII_WRITE_TOKEN` **set** → every mutating request needs `Authorization: Bearer <token>`
- `PRII_WRITE_TOKEN` **unset** → every mutating request is refused (`503`,
  fail-closed) — there is no exception for local-network callers

Reads are never affected.

`public_settings` advertises `write_token_required` so the UI can tell "this
server wants a bearer token on writes" from "this server accepts writes from my
network" — the browser cannot read `PRII_WRITE_TOKEN`, and without that flag both
look identical until a write 401s. Only the boolean is exposed, never the token.

### Supplying the token from the browser

Load the app with `?write_token=<PRII_WRITE_TOKEN>`. The value is stripped from
the URL, stored under `federation_write_token` in tab-scoped session storage,
and sent as `Authorization: Bearer` on every request that has no session token.
It is removed when the tab session ends and is not written to persistent local
storage. Scripts running in the app's origin can still access it, so only use
this option on a trusted device.
`?clear_write_token=true` removes it.

It is a **separate slot from the access token, and has to be.** In diagnostic mode
`/api/auth/me` always 401s, and `AuthContext` responds by clearing the access
token so a stale one cannot trap the session in a login redirect
(`src/lib/AuthContext.jsx`). A write token passed as `?access_token=` was
therefore discarded before the first request ever went out — it looked wired and
silently was not.

## Language

The Hub is being made usable in Puerto Rican Spanish (`es-PR`) and English
(`en`), as `docs/FEDERATION_GUI_STANDARD.md` §14 requires. The work is done in
stages, and this section says what is true now.

- Strings live in `src/i18n/messages/en.js` and `es-PR.js`, one flat
  `key: 'text'` map each. `src/i18n/messages.test.js` fails when a key is
  missing from either language, unused, empty, or has different placeholders.
- A component reads them with `const { t, locale } = useT()` from
  `src/i18n/useT.js`. Outside the application (a component rendered alone in a
  test) that is English. Navigation labels use `navLabel('nav.…')` in
  `src/lib/nav.js`. Dates and numbers go through `src/lib/format.js`.
- **Extracted so far:** the chrome (navigation, header, theme toggle,
  notification center, command palette, the not-found page); the shared record
  components (`FilterBar`, `RecordSheet`, `StatusChip`, `EmptyState`,
  `EntityLedger`, `ModulePageHeader`); the Hub, Sources, Programs, Gates and
  Search pages; Recent Activity; the Command Dashboard with the nine panels in
  `src/components/dashboard/`; and the six producer workspace pages
  (MoneySweep, Centinelas, AguaYLuz, Ovnis, Skywatcher, Spiderweb): their tab
  names, ledger columns, forms, notices and stored vocabulary; the feed and
  leaderboard tabs those pages load (`src/components/feed/`); and the
  monitored-sources table (`SourceMonitorLedger`), on the producers' Monitor
  tabs and on the Source monitor page; the Event Timeline page; the program
  timeline on the Command Dashboard (`ProgramTimeline`), including its phase
  names; the map tab of a producer workspace (`ModuleMapTab`); and the GIS
  Workspace page with its view switch and workbench; and two more of that
  page's views, AOI comparison and Subsurface & interpretive
  (`AoiComparison`, `InterpretiveLayers`); and the last two, the Property Map
  and the Digital Twin (`PropertyMap`, `PropertyMapCanvas`, `DigitalTwin`,
  `DigitalTwinPerspective`), so every view of the GIS Workspace is extracted;
  and the research and evidence group: the Research Hub's record tabs
  (`ResearchHub`, `ResearchRecords`, `ResearchFindingCard`), case
  reconstruction, the Cases page with its brief dialog and validation
  tracker (`BriefTemplateDialog`, `CaseGateTracker`), the evidence state
  strip and provenance inspector (`EvidenceStateStrip`,
  `ProvenanceInspector`), the Evidence Inspector page and the Entity page;
  and the research assistant (`ResearchAssistant`, `ModuleChat`,
  `OperatorChat`, `MessageBubble`, `MemoryPanel`) with the OVNIS Reports and
  Show Log tabs (`OvnisResearchTabs`);
  and the Operations page with its six manager panels (`GateStatusPanel`,
  `OperationForm`, `PrerequisitePanel`, `RepositoryDataHealthPanel`,
  `RunConsole`, `SecretPresencePanel`);
  and Operator settings with the offline receipts panel (`OperatorSettings`,
  `OfflineReceipts`), and the Source monitor page with its detail page
  (`SourceMonitor`, `SourceMonitorDetail`);
  and the Federation Tasks page with its filter bar, warning banner and four
  views (`Tasks`, `src/components/tasks/`), and the Exports page with its
  ledger rows and history (`Exports`, `LedgerExportRow`, `ExportHistory`);
  and the four sign-in pages with their frame (`Login`, `Register`,
  `ForgotPassword`, `ResetPassword`, `src/components/AuthLayout.jsx`);
  and App Center, Project Signs, Module Readiness (`AppCenter`, `ProjectSigns`,
  `ModuleReadiness`, `src/components/github/`) and the Federation Crossover
  Workspace (`FederationCrossoverWorkspace`, `src/components/crossover/`);
  and the Federation Constellation (`FederationConstellation`,
  `src/components/constellation/`);
  and the governance pages: `Dictionary`, `Integrations`, `Manifest`,
  `ControlLedgers`, `TransitionAudit` (`src/components/audit/`),
  `AnomalyOverlap` (`src/components/overlap/`) and `BuildObservatory`
  (`src/features/observatory/DependencyDiagram.jsx`).
  Every page now takes its words from the catalogue; what is still English
  inside a page is listed below.
- The evidence states are named in `src/lib/evidenceState.js`. Each axis,
  value, edge state and contradiction state keeps its English `label` and
  `description` and also carries a catalogue key (`labelKey`, `noteKey`);
  the strip and the inspector show the key's text, so a state reads in the
  language on screen wherever those two components appear. Callers that
  read `label` directly (`IntelligenceWorkspace`, `NodeDetails`) still show
  English.
- In the research and evidence group these stay as stored, in either
  language: a research record's status code, a relationship type, a basis
  sentence a record carries, ids and citations. The PDF a case brief
  produces keeps English headings (they come from
  `src/lib/case-brief-templates.js`).
- In the research assistant, the words around a conversation follow the
  language on screen. These do not: what a model or an operator wrote, a
  distilled memory, a tool call's name and payload, and a reason a service
  gives for being unavailable (the Hub's own fallback sentence is
  translated). The instructions the Hub sends to the model are English in
  either language; the language of the *answer* is the separate "Answer
  language" choice on that page, which defaults to Spanish.
- On the Operations page, the words the page owns follow the language on
  screen, and so do the run, gate and credential states (through
  `enumLabel`). These are shown as the native manager reports them:
  operation ids and categories, a write scope, a risk class, an enablement
  reason, a gate's requirement and reason, a prerequisite's name and
  remediation, log output, receipt fields and credential names. Parameter
  labels on the generated form come from the signed policy's parameter names.
- On Operator settings and the Source monitor pages, the words the page owns
  follow the language on screen. A notice there is either the Hub's own
  sentence (a catalogue key) or the message a service returned, which is shown
  as written. A connection status the catalogue knows (`connected`,
  `not_connected`, `ready`, `available`, `unknown`) is named in the language
  on screen; any other is shown as the service reported it. A service name
  (Federation, GitHub, Google Drive), a notification domain, a producer's
  error, a source family, a last-attempt status, a lineage adapter, registry
  paths and the gate codes of an offline receipt (`PASS`, `OPEN`, `FAIL`,
  `BLOCKED`) stay as recorded. Dates on the Source monitor pages go through
  `src/lib/format.js`.
- On the sign-in pages, an error line is the message the sign-in service
  returned, shown as written, or the page's own sentence (a catalogue key)
  when the service gave none. The example address in a field and the name
  Google are the same in either language. These pages sit outside the app
  shell, so `AuthLayout` shows the language switch itself.
- On App Center, an application's name is the same in either language. A
  profile, lifecycle or readiness word the catalogue knows (`STATE_KEY` in
  `AppCenter.jsx`) is named in the language on screen; any other word the
  native manager reports is shown as reported. The iOS readiness panel shows
  a receipt's own state codes, labels and reasons (`src/lib/ios-readiness.js`)
  as recorded, in English.
- On Project Signs, a sign's project, location, agencies and officials are
  shown as recorded, amounts go through `src/lib/format.js`, and the sign
  itself (the HTML placard the backend writes) is not translated.
- On Module Readiness, a GitHub issue's title, author and labels and an error
  the service returns are shown as written.
- On the Crossover Workspace, a crossover's status, confidence band and
  correlation type are stored values and go through `enumLabel`. A record's
  labels, rationale, matching criteria, origin, contradiction notes, source
  titles, node types and ids are shown as recorded, and module names are the
  same in either language. The CSV export is not translated.
- On the Federation Constellation, the registry
  (`registry/constellation.v1.json`) writes a legend entry's name in English
  and in Spanish (`label`, `label_es`), and the page shows the one for the
  language on screen (`legendLabel` in `src/lib/constellation/model.js`). A
  node's kind keeps its registry id and carries a catalogue key (`KIND_KEY`,
  read with `kindText`); a kind the catalogue does not know is shown as
  written. A stage's two-tone title is English and its subtitle is Spanish in
  either language, as the registry wrote them; a stage's summary, a legend
  entry's meaning, a node's name, path and summary, a seam's note and status,
  an app's name and registry status, a script, a phase and a sample record are
  shown as recorded. Counts go through `src/lib/format.js`. The text the
  canvas draws is node names and paths, so it is the same in both languages.
- On the Dictionary, Integrations and Manifest pages, a category, a status,
  an integration's name and a module role are stored values and go through
  `enumLabel`. A term and its canonical form, a module or program id, a
  blocking reason, a next action, a schema version, a hash and the date an
  integration was last checked are shown as recorded.
- Control Ledgers names each tab with the title of the ledger it opens.
- On the Transition Audit, the Hub's own fallback sentences are translated; a
  program's description, transition status, lead vector and parity, a gate's
  name and requirement, an evidence standard's label and definition, and an
  integration's blocking reason and next action are shown as recorded.
- On Anomaly Overlap, a case's title, code, type, municipality and region are
  shown as recorded, and module names are the same in either language.
- On the Build Observatory, a state code (`PASS`, `OPEN`, `UNKNOWN`), a
  component's name and id, a gate id, an evidence id and a relationship type
  are shown as recorded. The reasons `src/features/observatory/status.js`
  writes stay English in that module and are named by catalogue key in the
  page (`REASON_KEY` in `BuildObservatory.jsx`); a reason the map does not
  know is shown as written. The text the diagram draws is component names and
  state codes.
- On the Tasks page, a status, priority, sensitivity and task type are stored
  values and go through `enumLabel`. The names `src/lib/task-utils.js`
  derives (an urgency bucket, a gap, the kind of linked record, the Hub's own
  two program groups) keep their English name as the identifier a filter
  compares and a colour is chosen from, and carry a catalogue key for the
  screen (`TASK_URGENCY_KEY`, `TASK_GAP_KEY`, `TASK_LINKAGE_KEY`, a group's
  `labelKey`; read with `taskText` and `taskProgramText`). A producer's
  program name, a task's title, summary and assignee, and ids are shown as
  recorded. The task panels on the Command Dashboard use the same names.
- On the Exports page, each ledger in `src/lib/export-config.js` keeps its
  English `label` and carries a `labelKey` for the screen. An export's ledger
  id, module and format are shown as recorded. What an export writes is the
  same in both languages: the CSV and GeoJSON files, and the two records it
  logs (`filters_applied` on the export and the audit log's `summary`, both
  English sentences).
- Inside an extracted page, these are still English because they belong to a
  later group: in the producer workspaces, what each tab loads from another
  component: the Workspace tab (`IntelligenceWorkspace`) and the Sky tab.
- In the Property Map and the Digital Twin, a declared precision is named and
  explained in the language on screen; its code (`OBSERVED_POINT`) is never
  changed. Text that `src/gis/` formats or holds as a fact about a source is
  still English: an area (`formatArea`), a height with its datum
  (`formatElevation`, `formatHeight`), the bounding-box errors, a basemap's
  note, the CUDEM height caveats, the GEOID18 caveats and the reason a geoid
  or terrain is not bound. Location Intel's distance basis is the Hub's own
  sentence. The GeoJSON and USD exports are the same files in both
  languages.
- In the AOI comparison and Subsurface & interpretive views, the sentences
  built in `src/gis/` follow the language on screen: the store-basis sentence
  (`storeBasisText` in `storeBasis.js`), the multiplicity note and the AOI
  refusals (`aoiComparison.js` returns each as English text plus a catalogue
  key and its values: `multiplicityMessage`, `errorMessages`, `error.i18n`).
  The English text is what the receipt carries. The downloaded receipt and the
  profile CSV are the same bytes in both languages: the on-screen banner is
  translated, the `NOT_A_FINDING` constant and the name a typed box carries
  (`Study (bbox)`) are not. A category, stream, municipio, layer or provider
  name, a certification or acquisition status, and the `INTERPRETIVE` class
  are shown as recorded.
- On the GIS workbench, renderer names and states (`2D MapLibre`,
  `3D Cesium`, `PASS`), a source's runtime status and certification, and
  basemap, provider and dataset names read the same in both languages. On the
  Event Timeline, an event's category and era are the producer's own.
- In the feed tabs, a leaderboard's state and measure codes (`PASS`,
  `DEBT_ISSUED_PAR`) and a source's system, fetch kind and last-run status are
  the producer's own codes and read the same in both languages.
- `EntityLedger` takes its words from the page: `addLabel` for the button and
  the new-record sheet, `editLabel` for the edit sheet. A page that passes
  neither gets "New Record" and "Edit Record" in the language on screen.
- The language switch is shown to everyone: in the shell header, and on the
  sign-in pages, which sit outside the shell. A new visitor starts in English
  (`HUB_DEFAULT_LOCALE` in `src/i18n/index.js`, a decision, not a fallback);
  a saved choice wins after that, and `index.html` sets `lang` the same way
  before the first paint. `src/pages/language.routes.test.jsx` fails if a
  page a route opens does not read its words with `useT`, and the
  `language switch` tests in `tests/visual/gui-parity.spec.js` open every
  route in Spanish in a real browser.
- The screen `ErrorBoundary` shows when a page fails to draw is in the
  language on screen; the error's own message is shown as written.
- A producer's name, a record's text and a citation are data and are not
  translated. A stored value from a controlled vocabulary (a status, a source
  type, a sensitivity) is shown through `enumLabel(t, value)`, which reads the
  `value.<stored value>` key: the text follows the language, the stored value
  does not change. English shows exactly the stored value. A value with no
  entry (an id, a tier, a domain) is shown as recorded. So is a producer's own
  code: AguaYLuz's outdoor-condition states and alert modules (`NOT_COVERED`,
  `HYDRO_OPS`) read the same in both languages.
- Not yet covered: the offline status line written by
  `offline/offline-client.js`, which is outside React.

A component test wraps what it renders in `HubLocale` from
`src/test/HubLocale.jsx`.

## Source lists

The Source Catalog (`/sources`) and the Source monitor ledger share two behaviours:

- **A failed list request is shown.** `SourceListState`
  (`src/components/sources/SourceListState.jsx`) replaces the table with an alert
  and a Retry button that refetches, and shows a loading line during the first
  request only. `EntityLedger` takes it through its `ListState` prop; a ledger
  that passes none renders as before.
- **Search and filters last for the browser session.** `useTableFilter` takes an
  optional storage key and keeps `{ search, filters }` under it in tab-scoped
  session storage; `EntityLedger` passes its `filterSessionKey` prop through. The
  Source monitor uses one key for the federation-wide page and one per producer
  tab. Without a key nothing is stored.

`RecordSheet` takes `readOnly`: the fields are shown as text, the footer has
Close only, and nothing can be saved. No page passes it yet.

## Development

```bash
npm install
npm run lint
npm run build
```

## Runtime receipt

`.federation/runtime-receipt.json` is the hub's GUI runtime receipt: what a real
browser observed on every GUI route, against the hub's own backend serving the
committed fixture. The federation auditor clears the contract's `data`,
`identity`, `geometry` and `device` dimensions
(`.federation/gui_backend_contract.json`) only on this receipt
(`federation-audit/README.md`, "Runtime receipts").
`.github/workflows/gui-runtime-receipt.yml` re-runs the spec on every change, and
`scripts/check_runtime_receipt.py` fails it unless the fresh run matches the
committed receipt check for check.

| File | Role |
|---|---|
| `runtime-receipt.playwright.config.mjs` | Desktop Chromium (1280×900) and Pixel 7 (390×844), no retries, one worker. Starts the backend on a store seeded from `data/aggregate` in the system temp directory, and the Vite dev server pointed at it. |
| `tests/runtime-receipt.spec.mjs` | The observations. Routes come from `.federation/gui-capabilities.json`. |
| `tests/support/runtime-receipt.mjs` | The reporter that writes the receipt. Rendered from `federation-templates/gui/runtime-receipt.mjs`; do not edit it here. |
| `src/gis/testHandle.js` | A development-only registry of the MapLibre maps (`globalThis.__thehubMaps`), read by the geometry checks. The production build drops it. |

What it observes:

- **data**: every backend-backed route. The page requests its endpoints, they
  answer 2xx, no backend request fails, the page raises no error, and the page
  shows what the payload holds: ids, rows in payload order, counts, map
  feature counts and Location Intel results.
- **identity**: search result to evidence page, search result to entity page,
  and source-monitor ledger row to detail page, five records each. The id in
  the API response, on the page and in the URL must agree.
- **geometry**: the five MapLibre maps of `/gis` (Property Map, AOI comparison,
  both Digital Twin map panels, interpretive layers) and the marker map of
  `/aguayluz`. Each must hold exactly the backend's features at their exact
  coordinates, and render them where the payload puts them. The Digital Twin's
  Cesium 3D panel is not read.
- **device**: every route on both viewports, with no error and no horizontal
  overflow.

Data, identity and geometry are observed on desktop. Parameterised routes get
ids the backend returns at run time.

The run uses no outside network. The spec aborts every browser request to
another host (map tiles, terrain, imagery). The backend's proxy variables point
at a closed local port. Its one outside path, the GIS proxy, runs only when a
user starts an online acquisition, which the spec never does.

### Regenerating the receipt

The receipt is bound to the commit it was generated at. A change under the
contract's discovery roots or under the receipt's `bound_paths` makes it stale.
Regenerate it and commit it with the change, or right after it.

A stale receipt does not fail the `contract` job in
`.github/workflows/gui-backend-parity-local.yml`: `RUNTIME_RECEIPT_STALE` is
the one finding it lets through, as long as every check in the stale receipt
passed. The federation audit still reports the four runtime dimensions as
`RUNTIME_RECEIPT_STALE` until the receipt is regenerated. The `GUI Runtime
Receipt` job re-runs the spec on every change and fails unless the fresh run
matches the committed receipt, so a change that breaks a check or adds a route
fails there whether or not you regenerate.

1. Commit your change first. The recorder writes nothing when the tree differs
   from `HEAD` in a watched or bound path.
2. Ports 8000 and 5173 must be free.
3. Install the requirements. At the repository root, run
   `python3 -m pip install -e ".[server]"`. In `server/frontend`, run `npm ci`,
   then `npx playwright install chromium`.
4. Run the spec from `server/frontend`:

```bash
npx playwright test -c runtime-receipt.playwright.config.mjs
```

This writes `.federation/runtime-receipt.json`. Commit it.

To compare a fresh run with the committed receipt without replacing it, do what CI
does:

```bash
RUNTIME_RECEIPT_OUT="$(git rev-parse --show-toplevel)/artifacts/runtime-receipt.json" \
  npx playwright test -c runtime-receipt.playwright.config.mjs
cd "$(git rev-parse --show-toplevel)" && python3 scripts/check_runtime_receipt.py \
  --committed .federation/runtime-receipt.json --fresh artifacts/runtime-receipt.json
```

## Migration status

Removed proprietary runtime packages, generated config folders, app-builder branding, function shims, and direct SDK imports. This app now relies on the backend repository and the Hub federation contract for data, authentication, functions, and review operations.
