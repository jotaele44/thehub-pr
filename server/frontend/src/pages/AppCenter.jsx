import React, { useEffect, useState } from "react";
import {
  Banknote,
  Boxes,
  ChevronDown,
  ChevronUp,
  Droplets,
  Hexagon,
  LockKeyhole,
  Network,
  Plane,
  Radar,
  Radio,
} from "lucide-react";
import PageHeader from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { withIosReadiness } from "@/lib/ios-readiness";
import { useT } from "@/i18n/useT";

export const APP_CENTER_APPS = [
  { appId: "thehub", name: "TheHub", profile: "Core", lifecycle: "Ready", readiness: {} },
  { appId: "ovnis", name: "OVNIS", profile: "One-click", lifecycle: "Available", readiness: {} },
  { appId: "centinelas", name: "Centinelas", profile: "Guided", lifecycle: "Available", readiness: {} },
  { appId: "skywatcher", name: "Skywatcher", profile: "Guided", lifecycle: "Available", readiness: {} },
  { appId: "aguayluz", name: "AguaYLuz", profile: "Guided", lifecycle: "Available", readiness: {} },
  { appId: "spiderweb", name: "Spiderweb", profile: "One-click Basic", lifecycle: "Available", readiness: {} },
  { appId: "moneysweep", name: "MoneySweep", profile: "Multistage", lifecycle: "Available", readiness: {} },
];

const DIMENSIONS = ["Install", "Configuration", "Data", "Federation", "Production"];
// The dimension names above are the keys a readiness record is read by; these
// are their names on screen.
const DIMENSION_KEY = {
  Install: "appcenter.dim.install",
  Configuration: "appcenter.dim.configuration",
  Data: "appcenter.dim.data",
  Federation: "appcenter.dim.federation",
  Production: "appcenter.dim.production",
};
// Profile, lifecycle and readiness words the catalogue knows. Any other word
// the native manager reports is shown as reported.
const STATE_KEY = {
  Ready: "appcenter.state.ready",
  Available: "appcenter.state.available",
  "Not assessed": "appcenter.state.not_assessed",
  Core: "appcenter.state.core",
  "One-click": "appcenter.state.one_click",
  Guided: "appcenter.state.guided",
  "One-click Basic": "appcenter.state.one_click_basic",
  Multistage: "appcenter.state.multistage",
};
const stateText = (t, text) => (Object.hasOwn(STATE_KEY, text) ? t(STATE_KEY[text]) : text);
const ICONS = {
  thehub: Hexagon,
  ovnis: Radar,
  centinelas: Radio,
  skywatcher: Plane,
  aguayluz: Droplets,
  spiderweb: Network,
  moneysweep: Banknote,
};

export class ManagerUnavailableError extends Error {}

function titleCase(value) {
  return String(value || "not_assessed")
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function loadAppInventory({
  fetchImpl = globalThis.fetch,
  storage = globalThis.sessionStorage,
} = {}) {
  const token = storage?.getItem("prii.manager.session");
  if (!token) throw new ManagerUnavailableError("Native manager session is unavailable.");
  const response = await fetchImpl("/api/federation-manager/apps", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new ManagerUnavailableError("Native manager inventory is unavailable.");
  const inventory = await response.json();
  if (!Array.isArray(inventory) || inventory.length !== APP_CENTER_APPS.length) {
    throw new ManagerUnavailableError("Native manager returned an invalid inventory.");
  }
  const expected = new Set(APP_CENTER_APPS.map((app) => app.appId));
  if (new Set(inventory.map((app) => app.appId)).size !== expected.size
      || inventory.some((app) => !expected.has(app.appId))) {
    throw new ManagerUnavailableError("Native manager returned an invalid app identity.");
  }
  return withIosReadiness(inventory.map((app) => ({
    appId: app.appId,
    name: app.displayName,
    profile: titleCase(app.profile),
    lifecycle: titleCase(app.lifecycle),
    readiness: app.readiness,
  })));
}

function AppTile({ app }) {
  const { t } = useT();
  const [expanded, setExpanded] = useState(false);
  const Icon = ICONS[app.appId];
  const iosReadiness = app.iosReadiness;
  const blockers = iosReadiness?.blockers || [];
  const closedEvidence = iosReadiness?.closedEvidence || [];
  const hasBlockers = blockers.length > 0;
  return (
    <Card data-app-id={app.appId} role="article" aria-label={t("appcenter.app_label", { name: app.name })}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="h-10 w-10 rounded-xl border bg-muted flex items-center justify-center font-semibold"
              role="img"
              aria-label={t("appcenter.icon_label", { name: app.name })}
              data-native-icon={app.appId}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <CardTitle className="text-base">{app.name}</CardTitle>
              <p className="text-xs text-muted-foreground mt-1">{t("appcenter.profile", { profile: stateText(t, app.profile) })}</p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className="text-xs rounded-md border px-2 py-1">{stateText(t, app.lifecycle)}</span>
            {iosReadiness && (
              <span
                className="text-xs rounded-md border border-status-caution/40 bg-status-caution/10 px-2 py-1 text-status-caution-fg"
                aria-label={t("appcenter.ios.state_label", { name: app.name, state: titleCase(iosReadiness.iosStartState) })}
              >
                {titleCase(iosReadiness.iosStartState)}
              </span>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          {DIMENSIONS.map((dimension) => (
            <div key={dimension} className="rounded-md bg-muted/60 p-2">
              <dt className="text-muted-foreground">{t(DIMENSION_KEY[dimension])}</dt>
              <dd className="font-medium mt-1">
                {stateText(t, app.readiness[dimension.toLowerCase()]
                  ? titleCase(app.readiness[dimension.toLowerCase()])
                  : app.appId === "thehub" && dimension !== "Production" ? "Ready" : "Not assessed")}
              </dd>
            </div>
          ))}
        </dl>
        {iosReadiness && (
          <div className="mt-4 rounded-md border border-border bg-muted/35 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{t("appcenter.ios.title")}</p>
              <span
                className={`rounded-md border px-2 py-0.5 ${
                  hasBlockers
                    ? "border-status-warning/40 bg-status-warning/10 text-status-warning-fg"
                    : "border-status-success/40 bg-status-success/10 text-status-success-fg"
                }`}
              >
                {iosReadiness.certificationState}
              </span>
            </div>
            {hasBlockers ? (
              <ul className="mt-2 space-y-2" aria-label={t("appcenter.ios.blockers_label", { name: app.name })}>
                {blockers.map((blocker) => (
                  <li key={blocker.sourceId} className="rounded-md border bg-background p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{blocker.label}</span>
                      <span className="rounded-md border border-status-caution/40 bg-status-caution/10 px-2 py-0.5 text-status-caution-fg">
                        {blocker.state}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">{blocker.reason}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-muted-foreground">{t("appcenter.ios.no_blockers")}</p>
            )}
            {closedEvidence.length > 0 && (
              <ul className="mt-2 space-y-2" aria-label={t("appcenter.ios.closed_label", { name: app.name })}>
                {closedEvidence.map((evidence) => (
                  <li key={evidence.sourceId} className="rounded-md border border-status-success/30 bg-status-success/10 p-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{evidence.label}</span>
                      <span className="max-w-full rounded-md border border-status-success/40 bg-status-success/10 px-2 py-0.5 text-status-success-fg [overflow-wrap:anywhere]">
                        {evidence.state}
                      </span>
                    </div>
                    <p className="mt-1 text-muted-foreground">{evidence.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 mt-4">
          <Button disabled aria-disabled="true">
            {app.appId === "thehub" ? t("appcenter.action.open") : t("appcenter.action.install")}
          </Button>
          <Button disabled variant="outline" aria-disabled="true">{t("appcenter.action.validate")}</Button>
          <Button
            variant="ghost"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {t("appcenter.details")}
            {expanded ? <ChevronUp className="h-4 w-4 ml-2" aria-hidden="true" /> : <ChevronDown className="h-4 w-4 ml-2" aria-hidden="true" />}
          </Button>
        </div>
        {expanded && (
          <div className="mt-3 rounded-md border p-3 text-xs" role="region" aria-label={t("appcenter.details_label", { name: app.name })}>
            <p>{t("appcenter.details.app_id")} <code>{app.appId}</code></p>
            <p className="mt-1">{t("appcenter.details.read_only")}</p>
            <p className="mt-1 flex items-center gap-1"><LockKeyhole className="h-3 w-3" aria-hidden="true" /> {t("appcenter.details.secrets")}</p>
            {iosReadiness?.canonicalReceipts?.length > 0 && (
              <div className="mt-3">
                <p className="font-medium">{t("appcenter.details.receipts")}</p>
                <ul className="mt-1 space-y-1">
                  {iosReadiness.canonicalReceipts.map((receiptPath) => (
                    <li key={receiptPath}><code>{receiptPath}</code></li>
                  ))}
                </ul>
              </div>
            )}
            {iosReadiness?.noncanonicalReferences?.length > 0 && (
              <p className="mt-3">
                {t("appcenter.details.zip")} <code>{iosReadiness.noncanonicalReferences.join(", ")}</code>
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function AppCenter({ inventoryLoader = loadAppInventory }) {
  const [apps, setApps] = useState(withIosReadiness(APP_CENTER_APPS));
  const [managerState, setManagerState] = useState("loading");
  const { t } = useT();

  useEffect(() => {
    let active = true;
    inventoryLoader()
      .then((inventory) => {
        if (active) {
          setApps(inventory);
          setManagerState("connected");
        }
      })
      .catch(() => {
        if (active) setManagerState("unavailable");
      });
    return () => {
      active = false;
    };
  }, [inventoryLoader]);

  return (
    <div>
      <PageHeader
        icon={Boxes}
        title={t("appcenter.title")}
        description={t("appcenter.description")}
        actions={<Button disabled aria-disabled="true">{t("appcenter.install_all")}</Button>}
      />
      <p className="mb-4 text-sm text-muted-foreground" role="status">
        {managerState === "connected"
          ? t("appcenter.manager.connected")
          : managerState === "unavailable"
            ? t("appcenter.manager.unavailable")
            : t("appcenter.manager.loading")}
      </p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {apps.map((app) => <AppTile key={app.appId} app={app} />)}
      </div>
    </div>
  );
}
