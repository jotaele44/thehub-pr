# Federation GUI Standard

The rules every PRII GUI is built to, and the procedure for extending one. The
decision behind them is [ADR 0014](adr/0014-spoke-guis-are-complete-domain-apps.md).
If a GUI change needs a decision this document does not already make, the
document is incomplete: change it here first, then build.

Status of each part:

| Part | State |
|---|---|
| Capability manifest, extension fragments, parity checker | Enforced in `thehub-pr`. Rendered into a producer when it adopts (§12). |
| Tokens (`--fd-*`) | Published in `@pr-federation/react`. Single-source rule applies at adoption. |
| Language (`es-PR` and `en`) | Rule fixed here (§14). Implemented in `@pr-federation/react` (unreleased) and proven by the fixture matrix. Adopted by `thehub-pr`: every page reads in both languages, the switch is in the shell header and on the sign-in pages, and a new visitor starts in English. No producer has adopted it yet. |
| Shared shell | Contract fixed here (§4). Implemented in `@pr-federation/react` 0.6.0-rc.1 and proven in three browsers by the fixture matrix. Adopted by `thehub-pr`, with the token bridge; no producer has adopted it yet, and the package is not yet released. |
| Spatial-first profile | Rule fixed here (§4.1, §4.2); decision in [ADR 0020](adr/0020-spatial-first-layout-profile.md), proposed. Tokens published in `federation-design/`. The overlay panel, its toggle, the layout hook and the inset helpers are in `@pr-federation/react` from release 0.6.0-rc.2 and frozen in 0.6.0 (2026-12-15), and proven in the fixture matrix. `skywatcher-pr` and `ovnis-pr` take them from that release; `spiderweb-pr` keeps its local build (§4.1, "Migrating a local build"). The map host, the map-only mode and the tool registry stay in each repository. |
| FUGA GEN0 scoped owner decision | H-1, H-2, H-4, H-6 and H-7 wording approved 2026-12-25; H-5 release-candidate values only (§4.3). This reviewable reconciliation is not an authorized merge, release, producer adoption or certification. |

## 1. Scope

| Repository | Rules | Code template |
|---|---|---|
| `thehub-pr` | yes | reference implementation |
| `aguayluz-pr`, `centinelas-pr`, `moneysweep-pr`, `ovnis-pr`, `skywatcher-pr` | yes | yes |
| `spiderweb-pr` | yes | no: keeps its TypeScript stack and workbench layout |

"Rules" means the capability manifest, extension fragments, the parity checker
and the `--fd-*` tokens. "Code template" means the shared shell, the shared
lint config and the parity workflow.

The Hub app is the only home for cross-producer views. Each producer GUI is the
complete GUI for its own domain.

**Local domain workspace state (H-2).** A producer may keep layout, saved-view
and share-link state for its own domain. The federation format and cross-producer workspace state remain
with the Hub. Local artifacts must have local, versioned identities, and
their restore/share handlers must validate the registry and respect existing
access, precision, attribution and provenance rules. Unknown or restricted
state is not an authorization; omit secrets and protected records from
links and preferences. Guest/Operator rules remain in force. A saved view
is not an evidence or access receipt.

The pilot's `aguayluz.gis-workspace-preferences/1.0` and `v1.` link are
local forms. Neither is a canonical replacement for FDX-053 (workspace
layouts), FDX-054 (panel detach/fullscreen), FDX-056 (deep linking),
FDX-057 (shareable research state) or FDX-066 (offline/degraded mode). Nor
does this change any Spiderweb-owned FDX-022, FDX-023, FDX-026, FDX-027
or FDX-031 capability, delivery status or ownership. No detach/fullscreen
feature or cross-producer view is authorized by this candidate.

## 2. Stack

The code template targets one stack. A repository on the template does not
choose alternatives to these.

| Concern | Standard |
|---|---|
| Framework | React 19 |
| Build | Vite |
| Language | JavaScript with JSX, `@/` alias to `src/` |
| Routing | `react-router-dom` |
| Server state | `@tanstack/react-query` 5 |
| Styling | Tailwind 4 with native `@theme`, no JavaScript Tailwind config |
| Primitives | shadcn (new-york), Radix, `lucide-react` |
| Design system | `@pr-federation/react`, pinned to a release tarball with a checksum |
| Unit tests | Vitest, Testing Library, `vitest-axe` |
| Browser tests | Playwright |
| Node | 22 or newer |

Known deviations, each fixed in that repository's adoption change and not
before: `skywatcher-pr` is on React 18; `centinelas-pr` is on Tailwind 3;
several repositories still carry a JavaScript Tailwind config.

Adding a dependency that duplicates a row above (a second router, a second
component kit, a second charting or map library where one is already in use in
that repository) needs a change to this table first.

## 3. Tokens

1. `--fd-*` custom properties from `federation-design/` are the only source of
   colour, spacing, radius, elevation, motion and layout dimensions.
2. shadcn variables (`--background`, `--primary`, `--border`, ...) are aliases
   onto `--fd-*`. A repository does not assign them literal values.
3. A repository's brand accent comes from the `data-repo` attribute on the
   document root. It is not set in application CSS.
4. Hard-coded colours are prohibited outside `federation-design/`.
5. A per-repository token layer (the `zip-design` folder in a frontend's `src`,
   `--zip-*`, or any local palette) is deleted in that repository's adoption change.
6. A token a repository needs and the system lacks is added to
   `federation-design/tokens/federation.tokens.json`, released, and then used.
   It is not defined locally "for now".

## 4. Shell

One shell, supplied by `@pr-federation/react`. A repository provides content
and a navigation registry; it does not fork, wrap or restyle the shell.

This shell is the **data-first** profile. A view whose subject is the map
follows the **spatial-first** profile in §4.1 instead.

**Slots.** `header` (the bar at the top), `statusBar` (optional strip under
the header), `inspector` (optional side panel for the selected record) and
`children`, the routed page, which the shell draws in `main`. `navHeader` and
`navFooter` (both optional) put host content above and below the navigation in
the sidebar. The navigation is not a slot: the shell draws it from the `nav`
registry, below. On a small screen the sidebar is hidden, so `navHeader` and
`navFooter` appear at the top and bottom of the "More" sheet, and supplying
either makes "More" appear even when the registry would fit on the bar. This
is the same Toolbar / Workspace / Inspector division as
[`INTELLIGENCE_UI_ARCHITECTURE_V1.md`](INTELLIGENCE_UI_ARCHITECTURE_V1.md).

**Navigation registry.** The one extension point. A repository builds it with
`defineFederationNav`, in the shape the Hub's `server/frontend/src/lib/nav.js`
already follows:

```js
defineFederationNav([{ label, items: [{ label, path, icon, capabilityId }] }])
```

- Every page a person can reach has exactly one registry entry.
- `capabilityId` names the entry's capability in the manifest (§5). It is
  required; the registry refuses to build without it.
- `label` may be a string or a function returning one, for translated labels.
- A routed page has a `path`. An application whose views are not routes gives
  the entry an `id` instead and handles `onSelect`.
- Optional per entry: `end` (match the path exactly), `match` (extra path
  prefixes that also make it current), `accent` (a colour, shown as a dot),
  `description`, and `mobile: 'primary'` (prefer it for the bottom bar).
- The registry file is listed in the manifest under `discovery.navigation_files`.
- Navigation rendered from anywhere other than the registry is not allowed.

**Routing.** The shell does not know the application's router. The application
passes the current path as `current` and draws links through `renderLink`.
Exactly one entry is current: the longest matching path prefix.

**Placement.** A sidebar. There is no top-navigation placement: no repository
uses one, and an option nobody uses is surface to test in three browsers for
nothing. It can be added without breaking anything if a repository needs it.

**Small screens.** Below the shell breakpoint a bottom bar of at most five
entries is added; when there are more, the fifth is "More" and opens the rest.
The sidebar itself becomes a full-screen overlay (see Glass sidebar below and §4.2) rather than disappearing. The breakpoint is 768px by default and may be set to 1280px
(`mobileBelow`); those are the token breakpoints, and no other value is
available. Interactive targets are at least 44 by 44 CSS pixels. No page
scrolls horizontally, down to 320 pixels wide.

**Accessibility the shell provides.** A skip link as the first stop, landmarks,
one labelled primary navigation, exactly one `aria-current="page"`, and a main
region that can take focus after navigation (`focusMainOnNavigate`). A
repository does not re-implement these.

<a id="41-glass-sidebar"></a>

### Glass sidebar (data-first shell)

The sidebar is a translucent, blurred panel over the page, not a column in the
page's grid. Every federation GUI follows the common glass appearance and
interaction specification; the shared shell implements it
(`FederationAppShell`, `styles/shell.css`), and an application that has not yet
adopted the shell implements the same published values. The page-displacement
behavior below describes the data-first shell; the spatial-first profile's
existing no-push rule in §4.2 takes precedence on map-led views.

- **Hide and show.** A toggle in the header ("Open navigation" / "Close
  navigation", `aria-expanded`, `aria-controls`, at least 44 by 44 pixels), and
  Ctrl/Cmd+Backslash. Hidden means gone: `display: none` after the transition, so
  it cannot take focus and is not read. The panel starts open on wide screens
  and closed below the breakpoint; the wide-screen choice is remembered.
- **Overlay.** At and above the breakpoint a floating panel (`--fd-layout-sidebar-panel`,
  a 0.75rem inset, rounded, `--fd-shadow-3`) while the data-first page moves over by its
  width. A spatial-first page does not move (§4.2). Below it the panel covers the screen; Escape, the close button or a
  left swipe closes it, and choosing a destination closes it.
- **Glass.** The surface colour mixed with transparency by `--fd-sidebar-opacity`,
  over `backdrop-filter: blur(var(--fd-glass-blur)) saturate(var(--fd-glass-saturate))`.
  Without `backdrop-filter` support the panel is almost opaque; with forced
  colours it is opaque.
- **Opacity.** The person sets it from 35 % to 100 % (default 72 %) with a slider
  in the sidebar settings (`FederationSidebarOpacityControl`). Both the open state
  and the opacity are stored per application as
  `{ "desktopOpen": boolean, "opacity": number }` under `fd-sidebar:<repo>`.
- **Motion.** 320 ms (`--fd-motion-sidebar`): the panel slides, fades and the rows rise
  in one after another (20 ms apart, at most eight). Under `prefers-reduced-motion`
  the transition is effectively instant.
- **Content.** The first three entries are headline entries (`primaryNavCount`),
  drawn large; group headings follow, then rows of at least 44 pixels. The `navDock`
  slot floats pills at the bottom: an accent pill for the application's primary
  action where it has one, and a pill with search and the sidebar settings.
- **Tokens.** `glass.*`, `layout.sidebarPanel`, `motion.sidebar` and
  `motion.sidebarEasing` in `federation.tokens.json`; an application that cannot yet
  read them uses the same values under the same `--fd-*` names.

**Pinned and recent.** A registry group with `kind: 'pinned'` or
`kind: 'recent'` holds entries the application supplies at render time through
`collections` (what a person pinned, what they opened last). Such a group
declares no items, so its entries need no `capabilityId`; each must lead to a
page or view that a registry entry already covers. The shell stores nothing:
the application owns the lists and the actions on them. An open entry is marked
`aria-current="true"` and is never a second current page. On a small screen
these groups sit behind "More". The package README has the full shape.

**Inspector.** `FederationInspectorPanel` in the `inspector` slot is a column
beside main at 1280px and above and a modal drawer below. A page that needs an
always-visible detail column inside its own layout may keep one; the slot is
for the record a person selected.

**Themes.** Light and dark both work. A repository may choose its default; it
may not ship only one. The theme comes from `FederationThemeProvider`: the
repository's default is its `defaultTheme`, and a preference a person saved
always wins over it.

### 4.1 Spatial-first profile

For a view whose subject is the map. The historically proposed decision is
[ADR 0020](adr/0020-spatial-first-layout-profile.md). Its existing profile
scope names the map views of `spiderweb-pr`, `skywatcher-pr` and `ovnis-pr`.
A view whose records are not drawn on the map stays data-first, in the same
application.

**FUGA GEN0 scoped exception (H-1).** Permit `aguayluz-pr` to use the
spatial-first profile for its dedicated `/map` view. Its other views remain data-first. Selection of the profile
is per view, not per entire application, and does not add a new canonical
GIS engine, data contract, shared shell or authority. Spiderweb remains the
reference implementation and canonical GIS authority. Other repositories'
scope and ADR 0014 decision 6 remain unchanged. See §4.3 for owner
decision and activation boundary.

`@pr-federation/react` supplies the overlay parts of this profile (see "Shared
overlay components" below). The map host, the map-only mode and the registry of
tools and layers are the repository's own code. These rules are what both are
built to. Each is written so that a test can check it.

**The map is the backdrop.**

1. The map fills the content viewport: everything inside the window except a
   classification banner, where one exists. Nothing is laid out beside, above
   or below it.
2. Every other element (navigation, tabs, search, tools, layers, legend,
   inspector, timeline, status) is an overlay drawn on top of the map.
3. Opening, closing, moving or resizing an overlay does not change the size of
   the map's box and does not move the camera. The map is resized only when the
   window is.
4. An overlay that covers part of the map reports its inset to the engine
   (`setPadding` in MapLibre, a camera offset in Cesium) so that "fit" and
   "fly to" land in the uncovered area. Insets are not applied by resizing the
   container.
5. The map outside an overlay's box stays interactive. An overlay does not put
   a backdrop or scrim over the map; the inspector for a selected record is a
   non-modal panel. Only a dialog that asks for a decision may be modal;
   GEN0 has the full-screen mobile navigation exception under the room rule.

**Overlays.**

6. Every overlay that is not essential can be collapsed on its own, and each
   remembers whether it was open.
7. One action hides every overlay that is not essential, and the same action
   restores them. While they are hidden, a single control that restores them
   stays visible, and `Esc` restores them.
8. Tools are grouped behind a compact launcher. A panel is closed until a
   person opens it. Controls meant for tuning a renderer are not shown by
   default.
9. Stacking uses the `--fd-layer-*` properties and no literal z-index:
   `map-control` for the engine's own controls and readouts, `sticky` for the
   bars that are always present, `overlay` for panels, `dropdown` for menus,
   `drawer` for sheets on a small screen, `modal` and above as elsewhere.

   **Blurred and clipping overlays (H-7).** Render a menu, popover or
   tooltip triggered from a blurred/clipping panel in a portal outside that panel, attached to
   the document body, using the standard layer tokens. Measure the trigger
   in viewport coordinates so the overlay is neither displaced by the blur
   containing block nor clipped by panel overflow. Keep semantic trigger/
   overlay associations; interactive menus and popovers return focus to the
   trigger at dismissal, or to the visible fallback in the covered-trigger
   focus exception (H-6) if the trigger no longer exists. A passive tooltip does not take focus. Escape
   dismisses the active popup before closing its owning panel.
10. Spacing and sizes use `--fd-layout-overlay-gap`, `--fd-layout-overlay-panel`
    and `--fd-layout-overlay-rail`. A panel a person may resize starts at the
    token width.
11. Which tools, layers and modes exist is the repository's business. They
    are registered in the same repository-owned registry, not in the shell
    or written into the layout. The map, legend, table and charts use the
    same layer registry, effective filter and class definitions so that
    their displayed/filtered counts agree. The registry is not a second
    federation dataset catalogue (H-4).

**The map persists.**

12. Moving between views of the same application does not destroy the map.
    Layer visibility, tool state and the camera are the same on return.
13. A change of window size, including across a breakpoint, does not destroy
    the map.

**GEN0 spatial-workspace rules (H-4).** These apply to the AguaYLuz pilot
and to later separately qualified adoptions. They do not authorize another
application to adopt, consume unpublished tokens, or bypass existing rules.

- **Mode:** a mode is a registered set of layers, filters and suggested
  panels for a question. A switch neither moves the camera nor creates a
  map; changes made by the person remain associated with that mode.
  Suggested panels do not force-open. A mode cannot override access,
  precision, source, attribution or geometry.
- **Saved view:** store the mode, layers and settings, basemap, camera,
  filters and time. Restoration hides layers absent from the saved view,
  and validates the restored state against the current registry and user's
  authority. A mode switch and a saved-view restoration are distinct;
  restoration may restore the saved camera, a mode switch may not.
- **Docks:** a left, right or bottom dock holds one panel. Resize a dock by
  pointer and keyboard, in 16 CSS pixel keyboard steps, within the
  published size and room limits; remember the chosen size. Side docks
  start at the existing overlay-panel token width (20rem; 320px at a
  16px root size). Below the 768px tablet breakpoint there is one bottom
  sheet at a time, not three docks. No panel detach is introduced.
- **Room:** reserve at least 300 CSS px uncovered map width and 200 CSS px
  uncovered height; when available height is below 400 CSS px reserve at
  least half of it instead. On a phone calculate the sheet cap from free
  height after essential chrome and preserve that room. Evaluate bounds
  before opening an overlay: temporarily close the navigation sidebar
  first, then the opposite/older dock as needed; when opening the
  sidebar explicitly, close competing docks instead. Clamp resize to
  the room limit, and reduce a bottom dock below its ordinary minimum in
  a short viewport rather than obscure the entire map. Temporary
  closures/clamps must not overwrite persistent layout choices.
  The existing full-screen mobile navigation remains an explicit
  navigation exception: it closes the map sheet while shown, preserves
  the map instance and restores focus when closed. No map box resize or
  camera motion is introduced. If a viewport itself cannot satisfy these
  bounds, report degraded space instead of claiming the room gate passed.

**Small screens.** Below 768px the map is still the backdrop. A panel opens as
a sheet from the bottom, one at a time, and the map stays mounted behind it.

**Accessibility.** A closed overlay is `inert` and hidden from assistive
technology. A panel is not a dialog: opening it leaves focus on the control
that opened it unless the H-6 exception below applies, which says that the panel is shown (`aria-pressed`) and which
panel it controls (`aria-controls`). Closing a panel with its own close button
returns focus to that control. Every overlay control is reachable by keyboard.
Movement respects `prefers-reduced-motion`. The map has a labelled landmark,
and the view keeps a heading even when it is not visible.

**Covered-trigger focus exception (H-6).** When an opening
overlay covers its own trigger, hide the covered trigger from visibility,
pointer and keyboard interaction and move focus to the visible close
button, at every viewport width. Closing by the panel control or Escape
returns focus to the now-visible trigger (or a documented visible fallback
if that trigger was removed). When the room rule closes a panel
temporarily, move focus only if it was inside the panel. Preserve the
existing `aria-controls` relationship and use the effective shown state for
the expanded/pressed indicator; the ordinary non-modal focus rule applies
when the trigger is still visible. Full-screen navigation retains its
existing focus containment and return.

**Shared overlay components.** `@pr-federation/react` carries the parts the
three map-led repositories each wrote for themselves. This is the existing
package implementation, not proof that added GEN0 rules or the covered-
trigger focus/portal cases are implemented. Those require separate evidence:

| Export | Rules it implements |
|---|---|
| `FederationOverlayPanel` | 5 (non-modal), 6, 9, 10, and the accessibility paragraph: a labelled `<section>` that stays mounted when closed, `hidden` and `inert`. |
| `FederationOverlayToggle` | 6 and the accessibility paragraph: `aria-pressed`, `aria-controls`; `compact` draws the icon alone and keeps the name. |
| `useFederationOverlayLayout(storageKey, ids, { defaultOpen, exclusive })` | 6 and 8: panels are closed unless listed in `defaultOpen`, the open set is stored, and `exclusive` keeps one panel open on a small screen. |
| `FEDERATION_NO_INSETS`, `federationInsetPadding`, `federationInsetOffset` | 4: what the overlays cover, as the padding or the offset a camera move takes. |
| `.fd-overlay-frame` (CSS) | 5: the box overlays are placed in lets the pointer through to the map. |

They know no map engine. Element ids are `overlay-panel-<id>` and
`overlay-toggle-<id>`, the ids the three local builds already use, and the
stored layout is the same JSON array of open ids, so a repository's tests and a
person's saved layout survive the switch.

**Migrating a local build.** A repository switches by pinning a package
release that contains these exports (the package's pinning policy: an
immutable release tarball, never `main`). The first such release is
0.6.0-rc.2. State on 2026-12-15:

| Repository | State | Replaced by the package | Kept local |
|---|---|---|---|
| `skywatcher-pr` | Migrated; pins 0.6.0-rc.2. | `frontend/src/components/overlay/OverlayPanel.jsx` and `useOverlayLayout.js`; the `.ov-panel*` and `.ov-toggle` rules in `frontend/src/styles/overlay-shell.css`. | `MapViewFrame.jsx`, `ShellContext.jsx`, the shared map host, map-only mode. |
| `ovnis-pr` | Migrated; pins 0.6.0-rc.2. | `dashboard/src/components/overlay/OverlayPanel.jsx` and `useOverlayLayout.js`; `.ovnis-overlay-panel` in `dashboard/src/index.css`; `NO_INSETS` and `insetOffset` in `CaseMap.jsx`. | `.ovnis-chrome-button` layout rules, the map host, map-only mode, the non-modal case record. |
| `spiderweb-pr` | Keeps its local build (owner decision, 2026-12-15). It has no dependency on the package, so ADR 0014 decision 6 stands unchanged. | Nothing. A later switch would replace `OverlayPanel`, `OverlayToggle`, `useOverlayLayout` and `NO_INSETS` under `server/frontend/src/`, add the dependency (an amendment to ADR 0014 decision 6) and a type declaration for the JSX exports. | `SPATIAL_PANELS`, the spatial runtime, both engines, and the overlay build itself. |

A repository that switches takes the overlay rules from the package stylesheet
(`@pr-federation/react/styles.css`), replaces the local class names, passes the
localised `closeLabel`, and runs its own end-to-end tests for rules 1 to 13
unchanged. GEN0 also verifies its additional workspace, focus and portal
rules under §4.3. A local build that is not replaced stays valid: the rules
bind, not the package.

### 4.2 Glass sidebar

A sidebar may be drawn as a translucent panel floating over the page, with an
opacity a person sets between 35% and 100% and that is stored per repository.
A closed sidebar is `inert`. `Ctrl`/`Cmd`+`\` toggles it, and on a small
screen `Esc` closes it.

On a data-first view the page may make room for the open sidebar. On a
spatial-first view it must not: the sidebar is an overlay like any other and
rule 3 of §4.1 applies to it.

Its layer is `--fd-layer-overlay` on a wide screen and `--fd-layer-drawer` when
it covers the screen.

<a id="43-fuga-gen0-candidate-addendum-not-operative"></a>

### 4.3 FUGA GEN0 scoped owner decision and H-5 release specification

**Decision record — 2026-12-25 18:50:06 AST (22:50:06 UTC).** The federation
owner selected “Approve as specified” in response to the six-decision
approval dossier (SHA-256
`d70d145d4ae28c14c7c241d33bbb71d6a365cb9a2380a7e27c56653598a7941a`).
H-1, H-2, H-4, H-6 and H-7 were approved as scoped rule wording. H-5's
eight proposed values were approved **for separate release-candidate
development only**. The reconciled candidate wording is in §1 and §4.1;
H-5 is a specification below. No blanket acceptance of ADR 0020, consumer
adoption, token publication, merge, release or pilot certification was granted.

**Activation boundary.** This is a reviewable draft standards reconciliation.
The currently merged main, existing released tokens, access contracts and
authority are unchanged until an independently authorized adoption/merge.
The owner decision authorizes preparing and qualifying candidates; it is
not a finding that the implementation meets its gates.

Evidence frozen for this proposal on 2026-12-24:

- TheHub `main`: `569c8acdc969179b3d3a133725f820714f44da61`.
- AguaYLuz PR [#541](https://github.com/jotaele44/aguayluz-pr/pull/541), head
  `c7eea157727aa08f8e5f82480b831f33dd8c631f`:
  [upstream packet](https://github.com/jotaele44/aguayluz-pr/blob/c7eea157727aa08f8e5f82480b831f33dd8c631f/docs/fuga-gis/UPSTREAM_PACKETS.md)
  and [workspace specification](https://github.com/jotaele44/aguayluz-pr/blob/c7eea157727aa08f8e5f82480b831f33dd8c631f/docs/fuga-gis/WORKSPACE_SPECIFICATION.md).
- Existing layout candidate `feature/layout-governance-v1` at
  `afaa2c0e27197a74894db68c759d9f5da81ef8e1` declares
  `PROVISIONAL` and `implementationAuthorization: DENY`. Its 256px sidebar
  and 64px desktop header are not the published 18rem and 3.5rem tokens.
  Preserve that branch as historical candidate evidence; do not use its
  conflicting values or close/rebase it without a separate owner decision.

#### H-5 — Owner-approved release-candidate specification (not published)

These names and values are the candidate additions to the canonical
`layout` token group. They are approved for separate release-candidate development, not added
to the live token JSON/CSS by this reconciliation, and have no independent
token version or runtime binding.

| Proposed JSON member | Proposed CSS property | Value |
|---|---|---|
| `layout.overlayDockWidthMin` | `--fd-layout-overlay-dock-width-min` | 260px |
| `layout.overlayDockWidthMax` | `--fd-layout-overlay-dock-width-max` | 560px |
| `layout.overlayBottomDockHeight` | `--fd-layout-overlay-bottom-dock-height` | 260px |
| `layout.overlayBottomDockHeightMin` | `--fd-layout-overlay-bottom-dock-height-min` | 160px |
| `layout.overlayBottomDockHeightMax` | `--fd-layout-overlay-bottom-dock-height-max` | 480px |
| `layout.overlaySheetMaxHeight` | `--fd-layout-overlay-sheet-max-height` | 55% |
| `layout.overlayMapClearWidthMin` | `--fd-layout-overlay-map-clear-width-min` | 300px |
| `layout.overlayMapClearHeightMin` | `--fd-layout-overlay-map-clear-height-min` | 200px |

The seven pixel-valued members are CSS lengths; the sheet value is a
percentage applied to free map height, not viewport height. Side start
size, sidebar, header, rail and gap continue to use the existing published
tokens. The low-height room rule in §4.1 takes precedence over the nominal
bottom-dock minimum and sheet cap.

In a separate release candidate, add the names to the single token source and
matching CSS, verify schema and CSS equality, classify semver impact
(proposed additive change), update changelog and migration evidence, prove
visual and consumer parity, and publish an immutable approved release
before consumers use them (see [design-system governance](FEDERATION_DESIGN_SYSTEM_V1.md#governance)).
At the frozen Hub head the package source version is 0.6.0 and the eight
overlay exports are frozen in the API snapshot; the observed remote tag is
only `federation-design-v0.6.0-rc.2`. This governance reconciliation does
not create or change any tag, package version, token version, API snapshot or dependency
pin. Pending publication, pilot values are provisional local `gw-*`
values, never local definitions of `--fd-*`. This is not an exemption
from §3 for shipped code.

#### Candidate qualification and remaining gates

The six scoped owner decisions are recorded above. Qualification, review,
merge, H-5 published-token release and producer adoption remain distinct
gates. The following evidence is required before operational authority is
claimed; none is waived by approval of wording.

| Packet | Required verification (not executed by this documentation change) |
|---|---|
| H-1 | `/map` only uses spatial-first; other routes preserve their baseline. Canvas dimensions and identity at 1440×900 and 390×844 before and after overlay operations, navigation and resize. |
| H-2 | Operator restores local state; Guest writes remain refused; malformed, unknown or restricted view/link state fails closed; no protected records, scenario results or secrets leak, and no FDX identity or owner changes. |
| H-4 | Mode switch preserves camera and canvas; restore hides omitted layers; same filters/classes agree across map, legend, table and chart; pointer and keyboard resize and room tests including narrow/short viewports. |
| H-5 | Token source/schema/CSS equality, semver and changelog, fixture matrix, real before/after screenshots, pinned release and consumer matrix at the actual candidate head. |
| H-6 | Covered trigger cannot be focused; visible close control receives focus and returns it on close; temporary closing never steals outside focus; keyboard-only desktop and mobile checks. |
| H-7 | Portal is anchored and clickable when opened over blurred/clipping panel; keyboard and focus return, Escape priority and existing menu layering verified. |

H-3 (restricted whole-layer access) and H-15 (one-map versus dual-engine
comparison) remain open for joint adjudication; this reconciliation changes no
classified layer, authentication rule, whole-layer route, canonical schema
or federation manifest. GIS-16 also remains open for any open layer marked
sensitive. The owner decision is not a disposition of H-8 through H-14, release
tag authorization, independent gate evidence, adoption of GEN0 by a second
repo or permission to merge #541. All 48 pilot requirements and all 20
applicable acceptance gates, including exact-head independent evidence,
remain mandatory under the pilot's own rules. No source or runtime code is
changed by the standards reconciliation.

## 5. Capabilities

A capability is one thing a person can do or see. Each is declared in
`.federation/gui-capabilities.json` (or a fragment, §7) and bound in both
directions: backend to GUI, and GUI to backend.

### Classification

Answer the questions in order and stop at the first "yes".

| # | Question | Classification |
|---|---|---|
| 1 | Is it infrastructure no person operates directly (health probe, export writer, contract validator, scheduler, migration)? | `internal` |
| 2 | Does it live entirely in the browser, with no backend call of its own (theme switch, command palette, client-side filter)? | `client_only` |
| 3 | Does it change system state, run a job, manage configuration or credentials, or approve something? | `operator` |
| 4 | Is its main output a computed result a person inspects (a score, a correlation, a model output, a generated report)? | `analysis` |
| 5 | Otherwise: a person browses, searches or reads domain records. | `user` |

Rules that settle the usual doubts:

- `internal` is for code with no human operator, not for code whose GUI has not
  been built yet. Unbuilt GUI for a human-facing capability is `staged` or an
  exception (§10), both of which expire.
- A capability that both changes state and shows a computed result is
  `operator`. The stricter obligation wins.
- An `internal` capability must carry a `rationale` that says what consumes it.
  "Infrastructure" alone is not a rationale.
- A read-only view of an analysis another capability runs is part of that
  capability, not a new one.

### Status

| Status | Meaning | Obligations |
|---|---|---|
| `active` | Shipped and reachable. | Full contract: both sides bound, discoverable, end-to-end test. |
| `staged` | Built but not reachable. | `feature_flag`, `tracking`, `expires_on`. Must be unreachable without the flag. |
| `legacy` | Known one-sided behaviour, recorded. | None, and it maps nothing: the debt stays in the baseline. |

### Contract by classification (active capabilities)

| Classification | Backend or analysis binding | GUI binding | `tests.e2e` and `frontend.e2e_routes` |
|---|---|---|---|
| `user`, `operator`, `analysis` | required | required | required |
| `client_only` | must be absent | required | required |
| `internal` | optional | not required | not required; `rationale` required |

Every active capability sets `requires_terminal: false`. The normal path for a
person never needs a terminal, a script, a direct API call, developer tools or
a URL typed by hand.

### Core capabilities

The Hub owns these ids. A repository declares one only when it ships the
feature, and then with exactly this id and classification.

| Id | Classification | Meaning |
|---|---|---|
| `pr-grid-v2-runtime-contract` | `internal` | The PR_GRID_GEOGRAPHIC_V2 consumer runtime. |
| `service-health` | `internal` | The `GET /health` liveness endpoint. |

The list is `federation-templates/gui/core-capabilities.json`. Adding to it is
a change to this document and to the checker.

### Hub navigation without a capability

The registry requires a `capabilityId` on every entry (§4). The Hub's registry
is built with the migration waiver because most Hub pages predate the manifest:
10 of its 33 entries name a capability, and these 23 do not yet.

`/`, `/hub`, `/spiderweb`, `/ovnis`, `/centinelas`, `/crossover`,
`/anomaly-overlap`, `/transition`, `/readiness`, `/control`, `/programs`,
`/project-signs`, `/apps`, `/operations`, `/cases`, `/sources`, `/tasks`,
`/gates`, `/exports`, `/dictionary`, `/manifest`, `/integrations`,
`/operator-settings`

This is debt, not an exemption. Each page is classified and declared under
this section's rules, with its end-to-end test, and gains its `capabilityId`;
the waiver is removed when the list is empty. A producer adopting the shell
does not use the waiver: its registry is built without it. A test in the Hub
(`server/frontend/src/lib/nav.test.js`) holds every id that is named to a
capability that really declares that route.

## 6. Procedure: add a page or capability

Nothing in this list is optional, and nothing outside it should be needed.

1. **Backend.** Add the endpoint or module. Skip for `client_only`.
2. **Client.** Add the API call in the repository's API client module, not
   inline in the component.
3. **Page.** Add the page component. Use shell slots and `@pr-federation/react`
   components; cover loading, empty, error, stale and offline states with the
   shared async-state components.
4. **Route.** Register the route in the route file.
5. **Navigation.** Add one registry entry with `path` and `capabilityId`.
6. **Capability.** Declare it (classification from §5). In a fragment if the
   work is a self-contained feature (§7); in the base manifest if it is core to
   the repository. Bind `backend`, `frontend.routes`, `frontend.components`,
   `frontend.discoverability` (the registry file), `frontend.e2e_routes` and
   `tests`.
7. **Test.** Add an end-to-end spec, or rely on the manifest-driven parity spec
   if reaching the route is all that needs proving. Name the spec in
   `tests.e2e`.
8. **Check.**
   ```
   python3 scripts/check_gui_parity.py
   npm --prefix <frontend dir> run test:gui-parity
   ```
   A new gap is fixed or mapped. It is never added to the baseline (§9).
9. **Docs.** Update whatever the change made untrue and run
   `python3 tools/check_docs_sync.py --base origin/main`.

## 7. Extension fragments

Repository-specific expansion that should not grow the base manifest goes in
`.federation/gui-capabilities.extensions/<extension_id>.json`.

```json
{
  "extension_id": "financial-leaderboards-v1",
  "capabilities": [],
  "exceptions": []
}
```

- One fragment per feature. The filename stem equals `extension_id`.
- A fragment contains `capabilities`, `exceptions`, or both, and nothing else
  except an optional `schema_version`.
- Fragments append. An id already present in the base manifest, or in another
  fragment, is an error.
- A fragment cannot carry `policy` or `discovery`, cannot exclude paths, and
  has no effect on the baseline.
- The checker merges every fragment by default, in filename order. Tools that
  need the merged view ask the checker for it
  (`--emit-merged <path>`); they do not re-implement the merge.
- A fragment that breaks a rule is reported and contributes nothing. The
  capabilities it would have mapped then surface as gaps.

Shape is defined by `federation-audit/contracts/gui-capabilities.schema.json`
and `federation-audit/contracts/gui-capabilities-fragment.schema.json`.

## 8. End-to-end tests

- Producer parity tests run against the repository's real backend. Mocked
  responses do not prove a capability is wired.
- The Hub's parity spec mocks its API. That is a declared exception: the Hub's
  backend serves aggregates fetched from producers that are not present in CI.
  It is not a precedent.
- A spec named in `tests.e2e` must actually run. When a repository declares its
  Playwright config(s) in `discovery.e2e_config`, the checker fails any
  `tests.e2e` file that no declared config names.
- Repository-specific assertions live in the repository's own spec files. The
  shared parity spec only walks the manifest.

## 9. Baseline

`.federation/gui-parity-baseline.json` is the inventory of debt that existed
when the gate was introduced. It may be rewritten in exactly two cases:

1. A repository adopts the gate for the first time.
2. A change whose effect on the baseline is only to remove candidates.

It is never rewritten to make a failing gate pass. A change that would add a
candidate to the baseline must map the candidate or remove the code instead.

## 10. Exceptions and expiry

An exception records a gap that is accepted for a limited time. It needs `id`,
`reason`, `owner`, `tracking`, `expires_on`, and either `candidate_ids` or
`candidate_files`.

- Expiry is at most 90 days out. The checker warns when it is further.
- The checker warns from 14 days before expiry. After expiry the gate fails for
  every change in the repository, related or not, so an owner acts on the
  warning: deliver the missing side, or renew with a reviewed reason.
- Renewal is a reviewed change that says what moved since the last date. A
  renewal with an unchanged reason is a waiver and is rejected.
- `staged` capabilities follow the same expiry rules.

## 11. Agent and contributor instructions

Each repository's `AGENTS.md` carries this block. It is added by hand at
adoption because `AGENTS.md` is repository-specific and not rendered.

```markdown
## Required change protocol

1. Declare the capability in `.federation/gui-capabilities.json`, or in a
   fragment under `.federation/gui-capabilities.extensions/`, in the same change.
2. Bind backend endpoints/modules and GUI routes/components bidirectionally.
3. Add the page to the navigation registry. Do not render navigation elsewhere.
4. Add or update an end-to-end GUI test and name it in `tests.e2e`.
5. Run `python3 scripts/check_gui_parity.py` and the frontend package's
   `npm run test:gui-parity`.
6. Never regenerate `.federation/gui-parity-baseline.json` to make a gate pass.

The full rules are in `thehub-pr/docs/FEDERATION_GUI_STANDARD.md`.
```

Each repository's `.federation/docs-sync.json` carries this coupling:

```json
{
  "doc": "docs/GUI_CAPABILITY_PARITY.md",
  "covers": [
    ".federation/gui-capabilities.json",
    ".federation/gui-capabilities.extensions/**",
    ".federation/gui-parity-baseline.json"
  ],
  "on": ["add", "delete", "rename"],
  "why": "Names the files that make up the GUI capability contract."
}
```

## 12. Adoption

A repository receives the rendered rule files when it is added to a target set
in `federation-templates/targets.yaml`: `_gui_rules` (checker, its test, the
procedure document) and, for the five JSX producers, `_gui_code` (the parity
workflow). Until then its own copies stand and nothing overwrites them.

One repository at a time, in this order: `moneysweep-pr`, `centinelas-pr`, then
the rest. Per repository:

1. Clear existing template drift at the current pin, in its own change.
2. Add the repository to the target sets in the Hub; bump its
   `PRII_TEMPLATE_REF`; render.
3. Remove any local checker wrapper. CI calls `scripts/check_gui_parity.py`.
4. Make the manifest and fragments valid against the schemas: add
   `extension_id`, `discovery.e2e_config`, and core ids where the feature ships.
5. Run the checker. A new gap is mapped or fixed, never baselined.
6. Move repository-specific end-to-end assertions into owned specs named in
   `tests.e2e`.
7. Pin `@pr-federation/react` 0.6 by tarball and checksum and import its
   stylesheet. Then, in one change: import the shadcn bridge, switch the
   application from `hsl(var(--x))` to `var(--x)` for the bridged variables,
   and delete its own values for them. The bridge supplies complete colours,
   so importing it while the variables are still wrapped in `hsl()` breaks
   every colour.
8. Adopt the shared theme provider and shell; move navigation into a registry
   file.
9. Delete the frontend's `zip-design` folder and its Playwright config.
10. Remove the "Diagnostic-only surface" README banner, add the `AGENTS.md`
    block and the docs-sync coupling from §11, and run
    `python3 tools/check_docs_sync.py --base origin/main`.

Steps 7 to 9 wait for the shell release. Steps 1 to 6 and 10 do not.

`spiderweb-pr` does steps 1 to 5 and 10, creates its first manifest and
baseline (the first-adoption case in §9), and imports the `--fd-*` tokens. It
keeps its runtime-matrix test.

Runtime receipts are adopted separately, through a third set, `_runtime_receipt`
(the recorder `runtime-receipt.mjs`, the comparator `check_runtime_receipt.py`
and the `gui-runtime-receipt.yml` workflow). A repository's
adoption change adds its own receipt spec and Playwright config, commits the
receipt, and points `runtime_evidence` in its GUI backend contract at it. A
runtime dimension of that contract clears only on such a receipt; the rule is
"Runtime receipts" in `federation-audit/README.md`. Order: `centinelas-pr`,
then `skywatcher-pr`, then `thehub-pr`.

## 13. Changing the rules

- The checker is rendered into every repository. Before a checker change
  merges, run it read-only against each producer checkout and record any change
  in gaps per repository in the pull request.
- A checker change may reduce gaps in a producer. It may not introduce one;
  if it would, the change ships together with that producer's fix or not at all.
- Token and component changes follow the governance section of
  [`FEDERATION_DESIGN_SYSTEM_V1.md`](FEDERATION_DESIGN_SYSTEM_V1.md).

## 14. Language

Every federation GUI is usable in Puerto Rican Spanish (`es-PR`) and in English
(`en`). The rule applies to a repository when it adopts the shared shell (§12
step 8); until then its current language stands.

1. Both languages ship. A repository may choose which one a new visitor starts
   in; it may not ship only one.
2. The language comes from `FederationLocaleProvider`. Its order is the same as
   the theme's: the preference a person saved, then the repository's
   `defaultLocale`, then the first of the browser's languages the application
   ships, then `es-PR`. A saved preference always wins.
3. The document root's `lang` is the language on screen. The provider sets it.
   A page whose text is in one language while `lang` names another is a defect:
   a screen reader pronounces it with the wrong voice.
4. A string a person reads is looked up, not written in a component. Each
   repository keeps its messages as `{ 'es-PR': { key: 'texto' }, en: { key:
   'text' } }` and reads them with `t(key, vars)`. Keys are stable identifiers,
   not the text in either language.
5. A repository tests that neither language lacks a key the other has
   (`missingFederationMessages`). A missing string falls back to English and
   then to the key, so it is visible; it is still a failing test.
6. People switch with `FederationLocaleToggle`, in the shell header. It shows
   the 🇵🇷 and 🇺🇸 flags. The flags are decoration: each option is named by the
   language's own name ("Español", "English"), carries that language's `lang`,
   and the current one is `aria-pressed`. A flag is never the only label.
7. The shell's own words (the skip link, the navigation's name, "More",
   "Close") come from `useFederationShellLabels()`. A repository does not
   translate them itself.
8. What is not translated: data. A record's text, an agency's name, a
   municipality, a source document and a citation are shown as recorded.
   Dates and numbers are formatted for the current language with `Intl`.
9. A repository does not show the switch before its own strings are extracted.
   A switch that changes `lang` and the shell while the pages stay in one
   language breaks rule 3.
