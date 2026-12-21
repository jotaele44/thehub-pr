// The Hub's navigation registry (docs/FEDERATION_GUI_STANDARD.md §4): the one
// place a page is added to the navigation. The shared shell renders it as the
// sidebar and, on small screens, the bottom bar; lib/commands.js feeds the
// command palette from it.
//
// Labels are looked up by key so they follow the language (standard §14). A
// producer's name is a proper name and is shown as written.
import { defineFederationNav } from "@pr-federation/react/nav";
import {
  Activity, Hexagon, GitCompareArrows, Layers, Share2, Github, Boxes,
  FolderKanban, FileStack, BookOpen, ListChecks, ShieldCheck, Download,
  BookA, Sparkles, Plug, Network, Radar, Droplets, Banknote, Plane, Signpost, AppWindow, TerminalSquare, Settings,
  Search, History, Orbit, Gauge,
} from "lucide-react";
import { MODULES } from "@/lib/federation";
import { navLabel } from "@/i18n";

const MODULE_ICONS = {
  "Spiderweb-PR": Network,
  "Ovnis-PR": Radar,
  "AguaYLuz-PR": Droplets,
  "MoneySweep-PR": Banknote,
  "Skywatcher-PR": Plane,
  "Centinelas-PR": Radar,
};

// capabilityId names the entry's capability in .federation/gui-capabilities.json.
// Only entries whose page is a declared capability carry one. Most Hub pages
// predate the manifest and have none yet; that debt is listed in the standard
// (§5, "Hub navigation without a capability"), and is why the registry below is
// built with the migration waiver instead of pretending the ids exist.
const PRODUCER_CAPABILITIES = {
  // /moneysweep hosts two leaderboards; the debt leaderboard is the page's lead view.
  "/moneysweep": "moneysweep-certified-debt-leaderboard",
  "/aguayluz": "aguayluz-outdoor-conditions",
  "/skywatcher": "sky-workspace",
};

// Each producer is marked with its own federation accent token. An accent
// replaces the icon, as the dots did before.
const producerItems = MODULES.map((m) => ({
  label: m.name,
  path: m.path,
  icon: MODULE_ICONS[m.name],
  accent: `var(--fd-repo-accent-${m.repo_name})`,
  ...(PRODUCER_CAPABILITIES[m.path] ? { capabilityId: PRODUCER_CAPABILITIES[m.path] } : {}),
}));

export const NAV_GROUPS = defineFederationNav([
  {
    label: navLabel("nav.group.overview"),
    items: [
      // The activity feed is also served at /activity.
      { label: navLabel("nav.recent_activity"), path: "/", icon: Activity, match: ["/activity"] },
      { label: navLabel("nav.hub"), path: "/hub", icon: Hexagon, accent: "var(--fd-repo-accent-thehub-pr)" },
      { label: navLabel("nav.search"), path: "/search", icon: Search, capabilityId: "federated-search" },
      { label: navLabel("nav.timeline"), path: "/timeline", icon: History, capabilityId: "ovnis-event-timeline" },
    ],
  },
  { label: navLabel("nav.group.producers"), items: producerItems },
  {
    label: navLabel("nav.group.federation"),
    items: [
      { label: navLabel("nav.constellation"), path: "/constellation", icon: Orbit, capabilityId: "federation-constellation" },
      { label: navLabel("nav.crossover"), path: "/crossover", icon: GitCompareArrows },
      { label: navLabel("nav.anomaly_overlap"), path: "/anomaly-overlap", icon: Layers },
      { label: navLabel("nav.transition_audit"), path: "/transition", icon: Share2 },
      { label: navLabel("nav.module_readiness"), path: "/readiness", icon: Github },
      { label: navLabel("nav.build_observatory"), path: "/build-observatory", icon: Network, capabilityId: "build-observatory-v01" },
      { label: navLabel("nav.control_ledgers"), path: "/control", icon: Boxes },
    ],
  },
  {
    label: navLabel("nav.group.records"),
    items: [
      { label: navLabel("nav.programs"), path: "/programs", icon: FolderKanban },
      { label: navLabel("nav.project_signs"), path: "/project-signs", icon: Signpost },
      { label: navLabel("nav.app_center"), path: "/apps", icon: AppWindow },
      { label: navLabel("nav.operations"), path: "/operations", icon: TerminalSquare },
      { label: navLabel("nav.cases"), path: "/cases", icon: FileStack },
      { label: navLabel("nav.sources"), path: "/sources", icon: BookOpen },
      { label: navLabel("nav.source_monitor"), path: "/source-monitor", icon: Gauge, capabilityId: "source-monitor" },
      { label: navLabel("nav.tasks"), path: "/tasks", icon: ListChecks },
      { label: navLabel("nav.gates"), path: "/gates", icon: ShieldCheck },
      { label: navLabel("nav.exports"), path: "/exports", icon: Download },
      { label: navLabel("nav.dictionary"), path: "/dictionary", icon: BookA },
      { label: navLabel("nav.manifest"), path: "/manifest", icon: Boxes },
    ],
  },
  {
    label: navLabel("nav.group.tools"),
    items: [
      // /gis hosts several map capabilities; the property map is its lead view.
      { label: navLabel("nav.gis_workspace"), path: "/gis", icon: Layers, capabilityId: "property-map-location-intel" },
      { label: navLabel("nav.research"), path: "/research", icon: Sparkles, capabilityId: "ovnis-research-hub" },
      { label: navLabel("nav.integrations"), path: "/integrations", icon: Plug },
      { label: navLabel("nav.operator_settings"), path: "/operator-settings", icon: Settings },
    ],
  },
], { requireCapabilityId: false });
