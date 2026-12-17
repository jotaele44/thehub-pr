// Runtime receipt spec. Each test makes one observation in a real browser
// against this repository's backend (started by runtime-receipt.playwright.config.mjs,
// serving the fixture committed in data/aggregate) and records it with check();
// the shared reporter turns the records into .federation/runtime-receipt.json.
// What each dimension must cover is the rule in federation-audit/README.md,
// "Runtime receipts":
//
//   data      every route of an active capability that declares backend
//             endpoints: the page requests the backend paths DATA names for it
//             (the routes of those declared endpoints) and each answers 2xx, no
//             backend request answers 400 or more, the page raises no error,
//             and what it renders agrees with the payload (the ids, rows or
//             counts DATA names);
//   identity  a record's id agrees across the search API, the search result
//             row, the evidence or entity page that row links to and that
//             page's own backend payload; and a monitored source's id agrees
//             across its ledger row, its detail page and
//             GET /api/entities/MonitoredSources/{id};
//   geometry  on every map that draws backend geometry, the features in the
//             map equal the backend payload that feeds it, by id and exact
//             coordinates, at least one is rendered, nothing rendered is
//             missing from the payload, and every rendered point sits where the
//             payload puts it (to the precision of the vector tile it is in);
//   device    every route on desktop and on mobile web renders without errors or
//             horizontal overflow, with backend data where the route has any.
//
// Routes come from .federation/gui-capabilities.json, so a new route is covered,
// or fails, without editing this file: a backend-backed route with no entry in
// DATA fails its data check, and a route with parameters and no entry in
// PARAMETERS fails both checks. Parameters are filled with ids read from the
// backend at run time, never written here.
//
// The run uses no outside network. Every browser request to a host other than
// the frontend and the backend is aborted (map tiles, terrain, imagery); the
// pages the spec opens make no backend request that leaves the machine.
//
// Maps are read through the development-only handle src/gis/testHandle.js
// (globalThis.__thehubMaps, keyed by each map's data-testid). The Digital
// Twin's 3D perspective panel draws the same features with Cesium and is not
// read; its two MapLibre panels are.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { check } from "./support/runtime-receipt.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  fs.readFileSync(path.join(here, "..", "..", "..", ".federation", "gui-capabilities.json"), "utf8"),
);
const active = manifest.capabilities.filter((capability) => (capability.status ?? "active") === "active");
const unique = (items) => [...new Set(items)].sort();
const ROUTES = unique(active.flatMap((capability) => capability.frontend?.routes ?? []));
const BACKED = new Set(
  active
    .filter((capability) => capability.backend?.endpoints?.length)
    .flatMap((capability) => capability.frontend?.routes ?? []),
);

// Where the samples come from: the first search results that have an entity
// composition, the first timeline case the backend holds, and the monitored
// sources.
const SEARCH = "/search?q=water&type=ENTITY";
const SEARCH_API = "/api/search?q=water&type=ENTITY&include_synthetic=false&limit=25";
const TIMELINE_API = "/api/timeline?sort=oldest&findings_only=false&include_synthetic=false&limit=50";
const MONITORS_API = "/api/entities/MonitoredSources?sort=-created_date&limit=500";
// How many records each identity check follows.
const IDENTITY_SAMPLE = 5;

const enc = encodeURIComponent;
const attr = (name, value) => `[${name}=${JSON.stringify(String(value))}]`;

function origins() {
  const { config, project } = test.info();
  return {
    backend: new URL(config.metadata.backendUrl).origin,
    frontend: new URL(project.use.baseURL).origin,
  };
}

function isBackend(target) {
  return target.origin === origins().backend;
}

test.beforeEach(async ({ page }) => {
  const { backend, frontend } = origins();
  const local = (url) =>
    url.protocol === "data:" || url.protocol === "blob:" || url.origin === backend || url.origin === frontend;
  await page.route((url) => !local(url), (route) => route.abort("blockedbyclient"));
});

async function getJson(request, pathAndQuery) {
  const response = await request.get(`${origins().backend}${pathAndQuery}`);
  expect(response.ok(), `GET ${pathAndQuery} answered ${response.status()}`).toBe(true);
  return response.json();
}

// Ids for the parameterised routes, read from the backend once per worker.
let sampleCache = null;
function samples(request) {
  sampleCache ??= (async () => {
    const search = await getJson(request, SEARCH_API);
    const records = search.results.filter((result) => result.entity_href && result.collection);
    expect(records.length, `${SEARCH_API} returned no record with an entity composition`).toBeGreaterThan(0);
    // The timeline links each event's case to /research/case/:caseId, but the
    // backend answers 404 for a case this Hub does not hold
    // (server/backend/research_api.py), so the sample is the first case it holds.
    const timeline = await getJson(request, TIMELINE_API);
    let caseId = null;
    for (const id of new Set(timeline.events.map((event) => event.case_id).filter(Boolean))) {
      const response = await request.get(`${origins().backend}/api/research/case/${enc(id)}`);
      if (response.ok()) {
        caseId = id;
        break;
      }
      expect(response.status(), `GET /api/research/case/${id} answered ${response.status()}`).toBe(404);
    }
    expect(caseId, `no case of ${TIMELINE_API} is held by the backend`).toBeTruthy();
    const monitors = await getJson(request, MONITORS_API);
    expect(monitors.length, `${MONITORS_API} returned no monitored source`).toBeGreaterThan(0);
    return { records, record: records[0], caseId, monitor: monitors[0] };
  })();
  sampleCache.catch(() => {
    sampleCache = null;
  });
  return sampleCache;
}

const PARAMETERS = {
  "/evidence/:collection/:id": (s) => `/evidence/${enc(s.record.collection)}/${enc(s.record.record_id)}`,
  "/entity/:id": (s) => `/entity/${enc(s.record.record_id)}`,
  "/research/case/:caseId": (s) => `/research/case/${enc(s.caseId)}`,
  "/source-monitor/:monitorId": (s) => `/source-monitor/${enc(s.monitor.id)}`,
};

async function concrete(route, request) {
  if (!route.includes(":")) return route;
  expect(PARAMETERS[route], `no way to fill the parameters of ${route}`).toBeTruthy();
  return PARAMETERS[route](await samples(request));
}

// The first GET response from the backend for this path (compared decoded).
// The promise is marked handled so a check that fails first does not leave an
// unhandled rejection behind; awaiting it still throws.
function backendResponse(page, pathname) {
  const pending = page.waitForResponse((response) => {
    const target = new URL(response.url());
    return (
      isBackend(target) &&
      decodeURIComponent(target.pathname) === pathname &&
      response.request().method() === "GET"
    );
  });
  pending.catch(() => {});
  return pending;
}

async function payload(pending, pathname) {
  const response = await pending;
  expect(response.ok(), `GET ${pathname} answered ${response.status()}`).toBe(true);
  return response.json();
}

function watch(page) {
  const observed = { responses: [], errors: [] };
  page.on("pageerror", (error) => observed.errors.push(error.message));
  page.on("response", (response) => {
    const target = new URL(response.url());
    if (isBackend(target)) {
      observed.responses.push(`${response.request().method()} ${target.pathname} ${response.status()}`);
    }
  });
  page.on("requestfailed", (request) => {
    const target = new URL(request.url());
    const reason = request.failure()?.errorText ?? "failed";
    // A request the app cancels (an effect cleaning up) is not a backend failure.
    if (isBackend(target) && !reason.includes("ERR_ABORTED")) {
      observed.responses.push(`${request.method()} ${target.pathname} ${reason}`);
    }
  });
  return observed;
}

async function open(page, url) {
  const answer = await page.goto(url, { waitUntil: "networkidle" });
  expect(answer?.ok(), `${url} answered ${answer?.status()}`).toBe(true);
  await expect(page.locator("#root")).toBeVisible();
  await expect(page.locator("#root")).not.toBeEmpty();
  for (const heading of ["404", "Page Not Found"]) {
    await expect(page.getByRole("heading", { name: heading, exact: true }), `${url} shows "${heading}"`).toHaveCount(0);
  }
  await expect(page.getByText("Something broke while rendering this view"), `${url} hit the error boundary`).toHaveCount(0);
}

function assertHealthy({ responses, errors }, needsBackend) {
  expect(errors, `page errors: ${errors.join(" | ")}`).toEqual([]);
  const failed = responses.filter((entry) => !/ [23]\d\d$/.test(entry));
  expect(failed, `failed backend responses: ${failed.join(", ")}`).toEqual([]);
  if (needsBackend) {
    expect(responses.some((entry) => / 2\d\d$/.test(entry)), "no backend request returned 2xx").toBe(true);
  }
  return `${responses.length} backend responses, all 2xx/3xx`;
}

const texts = (locator) => locator.evaluateAll((items) => items.map((item) => item.textContent.trim()));
const attrs = (locator, name) => locator.evaluateAll((items, key) => items.map((item) => item.getAttribute(key)), name);

// The rows of the monitored-source ledger on /source-monitor: the ones whose
// second cell is a source id (the per-producer summary table above it has none).
const ledgerRows = (page) => page.locator("tbody tr").filter({ has: page.locator("td:nth-child(2) .font-mono-id") });
const ledgerKeys = (page) =>
  ledgerRows(page).evaluateAll((rows) =>
    rows.map((row) => `${row.cells[0].textContent.trim()} ${row.cells[1].textContent.trim()}`),
  );

// The Digital Twin opens on the cumulative window of the payload's time extent
// with undated records shown, findings shown and no live-only filter
// (src/gis/digitalTwin.js): a dated record is drawn when it overlaps the extent.
function digitalTwinDefault(body) {
  const start = Date.parse(body.time_extent?.start);
  const end = Date.parse(body.time_extent?.end);
  return body.features.filter((feature) => {
    const { time_start: from, time_end: to } = feature.properties;
    if (!from) return true;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return true;
    return Date.parse(from) <= end && Date.parse(to || from) >= start;
  });
}

// The interpretive view draws the records a producer declared INTERPRETIVE
// (modelled) and the documented-geology categories (src/gis/interpretive.js).
const isModelled = (feature) => feature.properties.declared_epistemic_class === "INTERPRETIVE";
const interpretiveDefault = (body) =>
  body.features.filter((feature) => isModelled(feature) || feature.properties.category === "mineral_occurrence");

// What each backend-backed route must show. `path` is the page the check opens
// (one route may need several, one per view), `endpoints` the declared backend
// paths it must request, and `verify` ties what the page renders to the
// payloads, in the order of `endpoints`. Paths may use the samples.
const featuresApi = "/api/spatial/features";
const DATA = {
  "/evidence/:collection/:id": [
    {
      path: (s) => PARAMETERS["/evidence/:collection/:id"](s),
      endpoints: (s) => [`/api/evidence/${s.record.collection}/${s.record.record_id}`],
      verify: async (page, [body]) => {
        await expect(page.locator(attr("data-evidence-id", body.id))).toBeVisible();
        await expect(page.getByRole("heading", { name: body.title, exact: true }).first()).toBeVisible();
        return `evidence ${body.id} rendered`;
      },
    },
  ],
  "/entity/:id": [
    {
      path: (s) => PARAMETERS["/entity/:id"](s),
      endpoints: (s) => [`/api/entity/${s.record.record_id}`],
      verify: async (page, [body], s) => {
        await expect(page.locator(attr("data-entity-id", s.record.record_id))).toBeVisible();
        await expect(page.getByRole("heading", { name: body.anchor.title, exact: true }).first()).toBeVisible();
        return `entity ${body.anchor.id} rendered with ${body.identity.members.length} identity member(s)`;
      },
    },
  ],
  "/search": [
    {
      path: () => SEARCH,
      endpoints: () => ["/api/search"],
      verify: async (page, [body]) => {
        const expected = body.results.map((result) => result.evidence_id);
        expect(expected.length, "the search returned no result").toBeGreaterThan(0);
        await expect.poll(() => attrs(page.locator("[data-search-result]"), "data-search-result")).toEqual(expected);
        return `${expected.length} results listed in payload order`;
      },
    },
  ],
  "/moneysweep": [
    {
      path: () => "/moneysweep?tab=leaderboards",
      endpoints: () => [
        "/api/moneysweep/leaderboards/status",
        "/api/moneysweep/leaderboards/top",
        "/api/moneysweep/asg-leaderboards/status",
        "/api/moneysweep/asg-leaderboards/top",
      ],
      verify: async (page, [debtStatus, debt, asgStatus, asg]) => {
        const board = page.locator("[data-moneysweep-leaderboards]");
        const names = () => texts(board.locator("tbody tr td:nth-child(2) .font-medium"));
        expect(debt.rows.length, "the debt leaderboard is empty").toBeGreaterThan(0);
        await expect.poll(names).toEqual(debt.rows.map((row) => row.entityDisplayName));
        await board.getByRole("tab").nth(1).click();
        expect(asg.rows.length, "the ASG leaderboard is empty").toBeGreaterThan(0);
        await expect.poll(names).toEqual(asg.rows.map((row) => row.entityDisplayName));
        return `debt ${debtStatus.state} ${debt.rows.length} rows, ASG ${asgStatus.state} ${asg.rows.length} rows, in payload order`;
      },
    },
  ],
  "/gis": [
    {
      view: "property-map",
      path: () => "/gis?view=property-map",
      endpoints: () => [featuresApi],
      verify: async (page, [body]) => {
        expect(body.features.length, `${featuresApi} returned no feature`).toBeGreaterThan(0);
        const map = page.getByTestId("property-map-canvas");
        await expect(map).toHaveAttribute("data-feature-count", String(body.features.length));
        // Location Intel at the first record's own coordinates: the backend finds
        // that record there, and the panel lists the nearest rows it returned
        // (src/components/gis/PropertyMap.jsx shows the first 25), in its order.
        const [first] = body.features;
        const [lon, lat] = first.geometry.coordinates;
        const intelResponse = backendResponse(page, "/api/spatial/intel");
        await page.locator("#pm-intel-point").fill(`${lat}, ${lon}`);
        await page.locator("#pm-intel-point").press("Enter");
        const intel = await payload(intelResponse, "/api/spatial/intel");
        const nearby = intel.nearby.map((row) => row.evidence_id);
        expect(nearby, `GET /api/spatial/intel at ${first.id}'s point does not return it`).toContain(first.id);
        await expect(page.locator("[data-intel-total]")).toContainText(String(intel.nearby_total));
        await expect
          .poll(() => attrs(page.locator("[data-intel-row]"), "data-intel-row"))
          .toEqual(nearby.slice(0, 25));
        return `${body.features.length} features on the map; Location Intel lists ${Math.min(nearby.length, 25)} of ${intel.nearby_total} nearby, ${first.id} among them`;
      },
    },
    {
      view: "aoi-comparison",
      path: () => "/gis?view=aoi-comparison",
      endpoints: () => [featuresApi],
      verify: async (page, [body]) => {
        expect(body.features.length, `${featuresApi} returned no feature`).toBeGreaterThan(0);
        await expect(page.getByTestId("aoi-map")).toHaveAttribute("data-feature-count", String(body.features.length));
        return `${body.features.length} features on the map`;
      },
    },
    {
      view: "digital-twin",
      path: () => "/gis?view=digital-twin",
      endpoints: () => [featuresApi],
      verify: async (page, [body]) => {
        const shown = String(digitalTwinDefault(body).length);
        expect(Number(shown), `no feature of ${featuresApi} is in the Digital Twin's default window`).toBeGreaterThan(0);
        await expect(page.getByTestId("digital-twin-ortho")).toHaveAttribute("data-feature-count", shown);
        await expect(page.getByTestId("digital-twin-overhead")).toHaveAttribute("data-feature-count", shown);
        return `${shown} of ${body.features.length} features in the default window, on both map panels`;
      },
    },
    {
      view: "interpretive-layers",
      path: () => "/gis?view=interpretive-layers",
      endpoints: () => [featuresApi],
      verify: async (page, [body]) => {
        const modelled = body.features.filter(isModelled).length;
        await expect(page.locator("[data-modelled-count]")).toHaveText(String(modelled));
        const drawn = String(interpretiveDefault(body).length);
        expect(Number(drawn), `${featuresApi} returned nothing the interpretive view draws`).toBeGreaterThan(0);
        await expect(page.getByTestId("interpretive-map")).toHaveAttribute("data-feature-count", drawn);
        return `${modelled} modelled, ${drawn} drawn`;
      },
    },
  ],
  "/timeline": [
    {
      path: () => "/timeline",
      endpoints: () => ["/api/timeline"],
      verify: async (page, [body]) => {
        const expected = body.events.map((event) => event.observation_id);
        expect(expected.length, "the timeline returned no event").toBeGreaterThan(0);
        await expect.poll(() => attrs(page.locator("[data-timeline-event]"), "data-timeline-event")).toEqual(expected);
        return `${expected.length} events listed in payload order`;
      },
    },
  ],
  "/constellation": [
    {
      path: () => "/constellation",
      endpoints: () => ["/api/constellation"],
      verify: async (page, [body]) => {
        // The canvas lists the apps it drew as hidden [data-repo] spans
        // (src/components/constellation/ConstellationCanvas.jsx).
        const expected = body.apps.map((app) => app.program_id).sort();
        expect(expected.length, "the constellation has no app").toBeGreaterThan(0);
        await expect
          .poll(async () => (await attrs(page.locator("div[hidden] > span[data-repo]"), "data-repo")).sort())
          .toEqual(expected);
        return `${expected.length} apps drawn, store ${body.store_status}`;
      },
    },
  ],
  "/research": [
    {
      path: () => "/research",
      endpoints: () => ["/api/research"],
      verify: async (page, [body]) => {
        // The overview tiles, in the order src/pages/ResearchHub.jsx lists them.
        const kinds = body.kinds;
        const expected = [
          kinds.topics.total, kinds.findings.total, kinds.hypotheses.total, kinds.contradictions.total,
          kinds.adjudications.computed_candidates, kinds.adjudications.curated_decisions,
          kinds.queue.total, kinds.reports.total,
        ].map(String);
        expect(expected.some((value) => value !== "0"), "every research count is 0: nothing to compare").toBe(true);
        await expect.poll(() => texts(page.locator("[data-research-overview] dd"))).toEqual(expected);
        return `overview counts ${expected.join("/")}`;
      },
    },
  ],
  "/research/case/:caseId": [
    {
      path: (s) => PARAMETERS["/research/case/:caseId"](s),
      endpoints: (s) => [`/api/research/case/${s.caseId}`],
      verify: async (page, [body], s) => {
        expect(body.case.case_id).toBe(s.caseId);
        const record = page.locator(attr("data-case-record", s.caseId));
        await expect(record).toBeVisible();
        await expect(record).toContainText(body.case.title);
        return `case ${s.caseId} (${body.case.title}) rendered`;
      },
    },
  ],
  "/source-monitor": [
    {
      path: () => "/source-monitor",
      endpoints: () => ["/api/entities/MonitoredSources"],
      verify: async (page, [rows]) => {
        // Every row the backend returned is in the ledger, once
        // (src/components/sources/SourceMonitorLedger.jsx: producer, then source id).
        const expected = rows.map((row) => `${row.producer} ${row.source_id}`).sort();
        expect(expected.length, "no monitored source").toBeGreaterThan(0);
        await expect.poll(async () => (await ledgerKeys(page)).sort()).toEqual(expected);
        return `${rows.length} monitored sources listed`;
      },
    },
  ],
  "/source-monitor/:monitorId": [
    {
      path: (s) => PARAMETERS["/source-monitor/:monitorId"](s),
      endpoints: (s) => [`/api/entities/MonitoredSources/${s.monitor.id}`],
      verify: async (page, [row]) => {
        await expect(page.getByRole("heading", { name: row.name || row.source_id, exact: true }).first()).toBeVisible();
        await expect(page.locator("dd .font-mono-id", { hasText: row.source_id }).first()).toBeVisible();
        return `${row.id} rendered`;
      },
    },
  ],
  "/aguayluz": [
    {
      path: () => "/aguayluz?tab=outdoor",
      endpoints: () => ["/api/entities/OutdoorConditions"],
      verify: async (page, [rows]) => {
        // The tab lists the rows aguayluz-pr contributed (src/pages/AguaYLuz.jsx).
        const expected = rows
          .filter((row) => (row._producers || []).includes("aguayluz-pr"))
          .map((row) => row.municipality)
          .sort();
        expect(expected.length, "no outdoor-conditions row from aguayluz-pr").toBeGreaterThan(0);
        const cells = page.getByRole("tabpanel").locator("tbody tr td:nth-child(1) .font-medium");
        await expect.poll(async () => (await texts(cells)).sort()).toEqual(expected);
        return `${expected.length} outdoor-conditions rows of ${rows.length}, one per municipio`;
      },
    },
  ],
};

const desktopOnly = () =>
  test.skip(test.info().project.metadata.runtimeDevice !== "desktop", "observed on desktop");

for (const route of ROUTES) {
  if (BACKED.has(route)) {
    const plans = DATA[route] ?? [{ missing: true }];
    for (const plan of plans) {
      const id = plan.view ? `data:${route}?view=${plan.view}` : `data:${route}`;
      test(id, async ({ page, request }) => {
        desktopOnly();
        await check("data", { id, kind: "route_backend_data", target: route }, async () => {
          expect(plan.missing, `${route} declares backend endpoints and has no data plan here`).toBeFalsy();
          // Only plans whose path or endpoints take the samples read them.
          const s = plan.path.length || plan.endpoints.length ? await samples(request) : null;
          const url = plan.path(s);
          const endpoints = plan.endpoints(s);
          const observed = watch(page);
          const pending = endpoints.map((pathname) => backendResponse(page, pathname));
          await open(page, url);
          const bodies = [];
          for (const [index, pathname] of endpoints.entries()) bodies.push(await payload(pending[index], pathname));
          const shown = await plan.verify(page, bodies, s);
          const health = assertHealthy(observed, true);
          return `${url}: ${endpoints.map((item) => `GET ${item} 2xx`).join(", ")}; ${shown}; ${health}`;
        });
      });
    }
  }

  test(`device ${route}`, async ({ page, request }) => {
    const device = test.info().project.metadata.runtimeDevice;
    await check("device", { id: `device:${device}:${route}`, kind: "device_route", target: route }, async () => {
      const url = await concrete(route, request);
      const observed = watch(page);
      await open(page, url);
      const summary = assertHealthy(observed, BACKED.has(route));
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `horizontal overflow on ${url}`).toBeLessThanOrEqual(0);
      const { width, height } = page.viewportSize();
      return `${url} at ${width}x${height}: ${summary}, no horizontal overflow`;
    });
  });
}

// ── Geometry ────────────────────────────────────────────────────────────────

const sameCoordinates = (a, b) =>
  Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]);

// What one registered MapLibre map holds in its feature source and renders in
// its feature layer. Rendered points come back from vector tiles, so they are
// compared to the source with the tile's precision: an extent of 8192 units
// per tile at the zoom of the tiles drawn.
function readFeatureMap(page, name) {
  return page.evaluate(async (key) => {
    const entry = globalThis.__thehubMaps?.[key];
    const map = entry?.map;
    if (!map || !map.getLayer(entry.layer) || !map.getSource(entry.source)) return null;
    const source = map.getSource(entry.source);
    const data = await source.getData();
    const tileZoom = Math.max(0, Math.min(Math.floor(map.getZoom()), source.maxzoom ?? 18));
    return {
      features: data.features.map((feature) => [String(feature.properties.evidence_id), feature.geometry.coordinates]),
      rendered: map
        .queryRenderedFeatures({ layers: [entry.layer] })
        .map((feature) => [String(feature.properties.evidence_id), feature.geometry.coordinates]),
      tolerance: (2 * 360) / 2 ** tileZoom / 8192,
      loaded: map.loaded(),
    };
  }, name);
}

function compareDrawn(drawn, expected, where) {
  expect(drawn.features.length, `${where} holds ${drawn.features.length} features, the payload gives ${expected.size}`).toBe(expected.size);
  const ids = new Set(drawn.features.map(([id]) => id));
  expect(ids.size, `${where} repeats an id`).toBe(drawn.features.length);
  for (const [id, coordinates] of drawn.features) {
    expect(expected.has(id), `${where} draws ${id}, which the payload did not return`).toBe(true);
    expect(sameCoordinates(coordinates, expected.get(id)), `${where} holds ${id} at other coordinates than the payload`).toBe(true);
  }
  let worst = 0;
  for (const [id, coordinates] of drawn.rendered) {
    expect(expected.has(id), `${where} renders ${id}, which the payload did not return`).toBe(true);
    const [lon, lat] = expected.get(id);
    worst = Math.max(worst, Math.abs(coordinates[0] - lon), Math.abs(coordinates[1] - lat));
  }
  expect(worst, `${where} renders a point away from its payload coordinates`).toBeLessThanOrEqual(drawn.tolerance);
  return `${drawn.features.length}/${expected.size} held with equal coordinates, ${unique(drawn.rendered.map(([id]) => id)).length} rendered within ${drawn.tolerance.toExponential(1)} deg`;
}

const GIS_MAPS = {
  "property-map": { maps: ["property-map-canvas"], select: (body) => body.features },
  "aoi-comparison": { maps: ["aoi-map"], select: (body) => body.features },
  "digital-twin": { maps: ["digital-twin-ortho", "digital-twin-overhead"], select: digitalTwinDefault },
  "interpretive-layers": { maps: ["interpretive-map"], select: interpretiveDefault },
};

for (const [view, { maps, select }] of Object.entries(GIS_MAPS)) {
  const url = `/gis?view=${view}`;
  test(`geometry ${url}`, async ({ page }) => {
    desktopOnly();
    await check("geometry", { id: `geometry:${url}`, kind: "geometry_round_trip", target: "/gis" }, async () => {
      const observed = watch(page);
      const pending = backendResponse(page, featuresApi);
      await open(page, url);
      const body = await payload(pending, featuresApi);
      const expected = new Map(select(body).map((feature) => [String(feature.properties.evidence_id), feature.geometry.coordinates]));
      expect(expected.size, `${featuresApi} gives ${view} nothing to draw`).toBeGreaterThan(0);
      const parts = [];
      for (const name of maps) {
        await expect
          .poll(async () => (await readFeatureMap(page, name))?.features.length ?? -1, {
            message: `${name} on ${url} never held the ${expected.size} features of ${featuresApi}`,
            timeout: 30_000,
          })
          .toBe(expected.size);
        await expect
          .poll(async () => {
            const drawn = await readFeatureMap(page, name);
            return drawn?.loaded && drawn.rendered.length > 0;
          }, { message: `${name} on ${url} renders nothing`, timeout: 30_000 })
          .toBe(true);
        parts.push(`${name}: ${compareDrawn(await readFeatureMap(page, name), expected, `${name} on ${url}`)}`);
      }
      assertHealthy(observed, true);
      return `${url}: ${parts.join("; ")}`;
    });
  });
}

// /aguayluz draws each infrastructure asset with coordinates as a marker on the
// shared marker map (src/components/shared/MapLibrePointMap.jsx), keyed by
// asset_id as src/lib/intelligenceAdapters.js reads it.
test("geometry /aguayluz", async ({ page }) => {
  desktopOnly();
  const endpoint = "/api/entities/InfrastructureAssets";
  await check("geometry", { id: "geometry:/aguayluz", kind: "geometry_round_trip", target: "/aguayluz" }, async () => {
    const observed = watch(page);
    const pending = backendResponse(page, endpoint);
    await open(page, "/aguayluz");
    const rows = await payload(pending, endpoint);
    const expected = new Map();
    for (const row of rows) {
      const lat = Number(row.latitude);
      const lon = Number(row.longitude);
      if (row.latitude == null || row.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      expected.set(String(row.asset_id ?? row.id), [lon, lat]);
    }
    expect(expected.size, `${endpoint} returned no asset with coordinates`).toBeGreaterThan(0);
    const read = () =>
      page.evaluate(() => {
        const entry = globalThis.__thehubMaps?.["shared-maplibre-map"];
        if (!entry) return null;
        const box = entry.map.getContainer().getBoundingClientRect();
        return entry.markers().map(({ id, lngLat, element }) => {
          const rect = element.getBoundingClientRect();
          const inside =
            element.isConnected && rect.width > 0 && rect.height > 0 &&
            rect.right > box.left && rect.left < box.right && rect.bottom > box.top && rect.top < box.bottom;
          return { id, lngLat, inside };
        });
      });
    await expect
      .poll(async () => (await read())?.length ?? -1, { message: `the /aguayluz map never held ${expected.size} markers` })
      .toBe(expected.size);
    const markers = await read();
    const ids = new Set(markers.map((marker) => marker.id));
    expect(ids.size, "two markers share an asset id").toBe(markers.length);
    for (const marker of markers) {
      expect(expected.has(marker.id), `marker ${marker.id} is not an asset ${endpoint} returned`).toBe(true);
      expect(sameCoordinates(marker.lngLat, expected.get(marker.id)), `marker ${marker.id} is at other coordinates than ${endpoint} gives`).toBe(true);
    }
    const inside = markers.filter((marker) => marker.inside).length;
    expect(inside, "no marker is drawn inside the map").toBeGreaterThan(0);
    assertHealthy(observed, true);
    return `/aguayluz: ${markers.length}/${expected.size} assets of ${endpoint} as markers with equal coordinates, ${inside} drawn inside the map`;
  });
});

// ── Identity ────────────────────────────────────────────────────────────────

async function searchResults(page) {
  const pending = backendResponse(page, "/api/search");
  await open(page, SEARCH);
  const body = await payload(pending, "/api/search");
  const records = body.results.filter((result) => result.entity_href && result.collection).slice(0, IDENTITY_SAMPLE);
  expect(records.length, `${SEARCH} lists no record with an entity composition`).toBeGreaterThan(0);
  return records;
}

async function searchRow(page, record) {
  const row = page.locator(`li${attr("data-search-result", record.evidence_id)}`);
  await expect(row, `${record.evidence_id} is not listed on ${SEARCH}`).toBeVisible();
  await expect(row.locator(".font-mono-id"), `the row of ${record.evidence_id} shows another record id`).toHaveText(record.record_id);
  return row;
}

test("identity search to evidence", async ({ page }) => {
  desktopOnly();
  await check(
    "identity",
    { id: "identity:search>evidence", kind: "identity_round_trip", target: "/evidence/:collection/:id" },
    async () => {
      const observed = watch(page);
      const records = await searchResults(page);
      for (const record of records) {
        const row = await searchRow(page, record);
        const pathname = `/api/evidence/${record.collection}/${record.record_id}`;
        const pending = backendResponse(page, pathname);
        await row.getByRole("heading").getByRole("link").click();
        const body = await payload(pending, pathname);
        await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(`/evidence/${record.collection}/${record.record_id}`);
        expect(body.id, `${pathname} returned another evidence object`).toBe(record.evidence_id);
        expect(body.producer_record_id, `${pathname} returned another record`).toBe(record.record_id);
        expect(body.title).toBe(record.title);
        await expect(page.locator(attr("data-evidence-id", record.evidence_id))).toBeVisible();
        await expect(page.locator("span.font-mono-id", { hasText: record.evidence_id }).first()).toBeVisible();
        await page.goBack();
      }
      assertHealthy(observed, true);
      return (
        `${records.map((record) => record.record_id).join(", ")}: GET /api/search, the result row on ${SEARCH}, ` +
        "the evidence page its title opens (URL and shown id) and GET /api/evidence/{collection}/{id} agree"
      );
    },
  );
});

test("identity search to entity", async ({ page }) => {
  desktopOnly();
  await check(
    "identity",
    { id: "identity:search>entity", kind: "identity_round_trip", target: "/entity/:id" },
    async () => {
      const observed = watch(page);
      const records = await searchResults(page);
      for (const record of records) {
        const row = await searchRow(page, record);
        const pathname = `/api/entity/${record.record_id}`;
        const pending = backendResponse(page, pathname);
        await row.locator(`a[href=${JSON.stringify(record.entity_href)}]`).click();
        const body = await payload(pending, pathname);
        await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(`/entity/${record.record_id}`);
        expect(body.anchor.id, `${pathname} composed another entity`).toBe(record.evidence_id);
        expect(body.anchor.producer_record_id, `${pathname} composed another record`).toBe(record.record_id);
        const members = body.identity.members.map((member) => member.record_id);
        expect(members, `${record.record_id} is not a member of its own composition`).toContain(record.record_id);
        const page_ = page.locator(attr("data-entity-id", record.record_id));
        await expect(page_).toBeVisible();
        await expect(page_.locator(".font-mono-id", { hasText: record.record_id }).first()).toBeVisible();
        await page.goBack();
      }
      assertHealthy(observed, true);
      return (
        `${records.map((record) => record.record_id).join(", ")}: GET /api/search, the result row on ${SEARCH}, ` +
        "the entity page its composition link opens (URL and shown id) and GET /api/entity/{id} (anchor and members) agree"
      );
    },
  );
});

test("identity monitored sources", async ({ page }) => {
  desktopOnly();
  await check(
    "identity",
    { id: "identity:source-monitor", kind: "identity_round_trip", target: "/source-monitor/:monitorId" },
    async () => {
      const observed = watch(page);
      const pending = backendResponse(page, "/api/entities/MonitoredSources");
      await open(page, "/source-monitor");
      const rows = await payload(pending, "/api/entities/MonitoredSources");
      const tableRows = ledgerRows(page);
      await expect(tableRows.first()).toBeVisible();
      const followed = [];
      for (let index = 0; index < IDENTITY_SAMPLE; index += 1) {
        const tableRow = tableRows.nth(index);
        const producer = (await tableRow.locator("td").nth(0).textContent()).trim();
        const sourceId = (await tableRow.locator("td").nth(1).textContent()).trim();
        const candidates = rows.filter((row) => row.producer === producer && row.source_id === sourceId);
        expect(candidates.length, `ledger row ${index} (${producer} ${sourceId}) is not one row of the payload`).toBe(1);
        const [expected] = candidates;
        const pathname = `/api/entities/MonitoredSources/${expected.id}`;
        const detail = backendResponse(page, pathname);
        await tableRow.locator("td").nth(2).click();
        const body = await payload(detail, pathname);
        await expect.poll(() => decodeURIComponent(new URL(page.url()).pathname)).toBe(`/source-monitor/${expected.id}`);
        expect(body.id, `${pathname} returned another source`).toBe(expected.id);
        expect(body.source_id).toBe(sourceId);
        await expect(page.getByRole("heading", { name: body.name || body.source_id, exact: true }).first()).toBeVisible();
        await expect(page.locator("dd .font-mono-id", { hasText: sourceId }).first()).toBeVisible();
        followed.push(expected.id);
        await page.goBack();
        await expect(tableRows.first()).toBeVisible();
      }
      expect(unique(followed).length, "two ledger rows opened the same source").toBe(followed.length);
      assertHealthy(observed, true);
      return (
        `${followed.join(", ")}: the ledger row on /source-monitor (producer and source id), the detail page it ` +
        "opens (URL and shown id), GET /api/entities/MonitoredSources and GET /api/entities/MonitoredSources/{id} agree"
      );
    },
  );
});
