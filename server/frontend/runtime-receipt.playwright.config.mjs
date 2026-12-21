// Runtime receipt run: the spec observes each GUI route against this
// repository's own backend, serving the data committed in this repository, and
// the shared reporter (tests/support/runtime-receipt.mjs, rendered from
// federation-templates/gui/runtime-receipt.mjs) writes
// .federation/runtime-receipt.json. CI re-runs it in gui-runtime-receipt.yml
// and compares. Retries stay at 0: a receipt counts first attempts only.
//
// This is not the visual-regression harness (playwright.config.js), which
// mocks the API. Nothing here is mocked: the backend is the real FastAPI app,
// seeded from the committed fixture (data/aggregate) into a store in the
// system temp directory, so the run writes nothing into the repository.
//
// The run uses no outside network, so CI and a local run observe the same
// thing. The spec blocks every request the browser makes to another host (map
// tiles, terrain, imagery). The backend makes no outside request on any page
// the spec opens: its one outside path, the allowlisted GIS proxy
// (server/backend/gis_proxy.py), runs only when a user starts an online
// acquisition, which the spec never does, and it has no setting that names an
// upstream. As a backstop the backend's proxy variables point at a closed local
// port, so an outside request would be refused at once instead of reaching the
// network.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const frontendRoot = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(frontendRoot, "..", "..");
// The backend's CORS policy admits the Vite dev server on port 5173 only.
const frontendUrl = "http://127.0.0.1:5173";
const backendUrl = "http://127.0.0.1:8000";
// Nothing listens on the discard port, so a request there is refused at once.
const offlineUpstream = "http://127.0.0.1:9";
// The backend reads its store from $THEHUB_DATA_HOME/data/hub.db. The run
// starts from an empty directory and ingests the committed aggregate into it.
const dataHome = path.join(os.tmpdir(), "thehub-runtime-receipt");
const store = path.join(dataHome, "data", "hub.db");

export default defineConfig({
  testDir: "./tests",
  testMatch: "runtime-receipt.spec.mjs",
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 90_000,
  reporter: [
    ["line"],
    [
      "./tests/support/runtime-receipt.mjs",
      {
        outputFile: ".federation/runtime-receipt.json",
        boundPaths: [
          "server/frontend/runtime-receipt.playwright.config.mjs",
          "server/frontend/tests/runtime-receipt.spec.mjs",
          "server/frontend/tests/support/runtime-receipt.mjs",
          "server/frontend/package.json",
          "server/frontend/package-lock.json",
          "server/frontend/vite.config.js",
          "server/frontend/index.html",
          // The shared design package the frontend imports from outside its
          // source root (components and styles), and the municipio outlines
          // the marker map loads.
          "federation-design/packages/react",
          "federation-design/styles",
          "server/frontend/public/geo/pr_municipios.geojson",
          // How the backend is installed (the [server] extra).
          "pyproject.toml",
          // Data outside the contract's discovery roots that the observed
          // payloads come from: the committed aggregate the store is seeded
          // from (with the MoneySweep leaderboard packages), the producer
          // registry and status the backend seeds Programs from, the
          // constellation spec, and the schemas the evidence and entity
          // payloads are validated against.
          "data/aggregate",
          "data/federation_status.json",
          "registry/producers.yaml",
          "registry/constellation.v1.json",
          "schemas",
        ],
      },
    ],
  ],
  use: {
    baseURL: frontendUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  metadata: { backendUrl },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } },
      metadata: { runtimeDevice: "desktop" },
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
      metadata: { runtimeDevice: "mobile_web" },
    },
  ],
  webServer: [
    {
      command: [
        `python3 -c "import shutil, sys; shutil.rmtree(sys.argv[1], ignore_errors=True)" ${JSON.stringify(dataHome)}`,
        `python3 -m hub ingest --in data/aggregate --db ${JSON.stringify(store)}`,
        "python3 -m uvicorn server.backend.main:app --host 127.0.0.1 --port 8000",
      ].join(" && "),
      cwd: repositoryRoot,
      env: {
        ...process.env,
        THEHUB_DATA_HOME: dataHome,
        HTTP_PROXY: offlineUpstream,
        HTTPS_PROXY: offlineUpstream,
        http_proxy: offlineUpstream,
        https_proxy: offlineUpstream,
        NO_PROXY: "127.0.0.1,localhost",
        no_proxy: "127.0.0.1,localhost",
        PYTHONPATH: [path.join(repositoryRoot, "src"), repositoryRoot, process.env.PYTHONPATH]
          .filter(Boolean)
          .join(path.delimiter),
      },
      url: `${backendUrl}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
      cwd: frontendRoot,
      env: {
        ...process.env,
        VITE_HUB_API_BASE_URL: `${backendUrl}/api`,
        VITE_FEDERATION_API_BASE_URL: `${backendUrl}/api`,
      },
      url: frontendUrl,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
