# Changelog

All notable changes to `@pr-federation/react`. Versions follow semantic
versioning; each entry states its impact class, as the governance section of
`docs/FEDERATION_DESIGN_SYSTEM_V1.md` requires. Versions before 0.6 predate
this file; their scope is recorded in `docs/FEDERATION_DESIGN_SYSTEM_v0_4_CANDIDATE.md`.

## Unreleased

Impact: **patch.** No export, prop, class name or custom property changes.
Found by the fixture matrix, where Chromium intermittently failed
`dialog_removed_while_open_returns_focus` and the `locale_switch_*` checks.

### Fixed

- Release verification now rejects incomplete or excess source-hash inventories,
  and checks built CSS, token/schema and harness bytes against canonical sources.
  This is verifier-only; it does not change packaged runtime bytes, exports or tokens.

- `FederationDialog`: focus now goes back to the opener at the moment the
  dialog closes, not when its `close` event arrives. Chromium delivers that
  event with the next frame. If, before it arrived, another dialog had opened
  and been removed (leaving focus on `<body>` on its way back to that dialog's
  opener), focus went to the first dialog's opener instead. The `close` event
  now only tells the host.
- `FederationMobileNav`: closing the "More" sheet returns focus to "More" as
  the sheet closes, and only if nothing else has taken it. The `close` event
  used to move focus to "More" unconditionally, pulling it away from wherever
  it had gone since.

### Tokens 2.1.0: type, density, elevation, focus and charts (not published)

Impact: **minor, additive.** No token, custom property, class, export or prop
is removed or renamed, and no migration is needed. Some values change, so a
consumer's screenshots will: see "Changed".

Added

- `typography.roles`, published as `--fd-type-*` (`page-title`,
  `section-title`, `panel-title`, `body`, `label`, `caption`, `data`,
  `metric`), each a complete `font` shorthand. The scale behind them is
  published too: `--fd-size-*`, `--fd-weight-*`, `--fd-leading-*`,
  `--fd-tracking-*`. The prefix is `size` because `--fd-text` is a colour.
- `--fd-space-*`, and `data-density="comfortable|compact|dense"`, which scales
  `--fd-panel-padding` and `--fd-row-padding`. Type and touch targets do not
  scale.
- `semantic.*.borderSubtle` as `--fd-border-subtle`: divides the content of a
  panel, while `--fd-border` outlines it.
- `charts`: eight categorical colours (`--fd-chart-1` to `-8`), a sequential
  and a diverging set (`--fd-chart-seq-1` to `-5`, `--fd-chart-div-1` to `-5`),
  chosen separately for light and dark. `foundation-tokens.test.mjs` holds the
  categorical order to its colour-blind separation, and `verify` to 3:1 on the
  surface.
- `elevationDark`, and `--fd-focus-halo`, which fills the gap inside the focus
  ring so it stays visible on a map or a tinted surface.

Changed

- `--fd-shadow-1` to `-3` are lighter and slate-tinted in light, and have their
  own values in dark, where each level also lights its top edge.
- `.fd-stat-card` has the level 1 shadow, and its label is in sentence case
  instead of tracked capitals. `.fd-stat-card` and `.fd-panel` follow density.
- `shadcn-bridge.css`: `--chart-1` to `-5` are the first five categorical
  colours. The first one used to be the repository accent, which in the Hub's
  light theme was too dark, and in dark too grey, to work as a series colour.

### Proposed H-5 token-source release candidate (not published)

Impact: **proposed additive**; eight owner-approved layout values only, no
renderer, layout behavior, package version, API snapshot, existing token or
consumer pin changes. No release tag or publication authorized. In any later
qualified consumer, `overlaySheetMaxHeight` (55%) is applied only to computed
free map height after essential chrome, then further limited by the H-4 room
rule. Do not apply this raw percentage to the viewport or an arbitrary
containing block. No consumer uses these declarations in this candidate.

## 0.6.0 (2026-12-15)

Impact: **none at run time.** The source is the same as 0.6.0-rc.2; a consumer
on rc.2 changes only its pin.

### Changed

- The overlay exports are frozen: `FederationOverlayPanel`,
  `FederationOverlayToggle`, `useFederationOverlayLayout`,
  `federationOverlayPanelId`, `federationOverlayToggleId`,
  `FEDERATION_NO_INSETS`, `federationInsetPadding` and `federationInsetOffset`
  moved from `unfrozenExports` to `exports` in `api-snapshot.json`. `ovnis-pr`
  and `skywatcher-pr` run on them from the rc.2 release, which is the condition
  ADR 0020 (decision 5) set.
- `api-snapshot.json` reports `stability: "stable"`.

### Still unfrozen

The controls (`FederationDialog`, `FederationRenameDialog`,
`FederationTextField`, `FederationMenu`, `FederationItemMenu`,
`FederationStatusMark`, `FederationScrollRegion`, `FederationResponsiveLabel`),
the language exports, the sidebar settings exports and the dataset and map
workspace exports. `unfrozenExports` in `api-snapshot.json` is the full list;
their API may change in a later 0.x release.

## 0.6.0-rc.2 (2026-12-15)

Impact: **minor, with one visible change.** The sidebar is now a glass overlay
panel that can be hidden (FEDERATION_GUI_STANDARD.md §4.1) instead of an
always-visible column. Tokens stay at 2.0.0; the token file gains `glass`,
`layout.sidebarPanel`, `motion.sidebar` and `motion.sidebarEasing`.

### Added

- `FederationAppShell` props `navDock`, `primaryNavCount`, `defaultSidebarOpen`,
  `sidebarCollapsible`, `sidebarStorageKey`, `openNavLabel`, `closeNavLabel`;
  `FederationModuleNav` prop `primaryCount`.
- `FederationSidebarToggle`, `FederationSidebarSettings`,
  `FederationSidebarOpacityControl`, `FEDERATION_SIDEBAR_OPACITY` and
  `useFederationSidebar` (all unfrozen). The open state and the person's
  opacity are stored under `fd-sidebar:<repo>`.
- CSS custom properties `--fd-glass-blur`, `--fd-glass-saturate`,
  `--fd-sidebar-opacity`, `--fd-motion-sidebar`, `--fd-motion-slow`,
  `--fd-shadow-3`, `--fd-layout-sidebar-panel`; classes `.fd-pill`,
  `.fd-sidebar-toggle`, `.fd-nav__link--primary`, `.fd-shell__nav-dock`.
- Overlay components for the spatial-first profile (ADR 0020, GUI standard
  §4.1), all unfrozen: `FederationOverlayPanel`, `FederationOverlayToggle`,
  `useFederationOverlayLayout`, `federationOverlayPanelId`,
  `federationOverlayToggleId`, `FEDERATION_NO_INSETS`,
  `federationInsetPadding` and `federationInsetOffset`. They are the shared
  form of what `spiderweb-pr`, `skywatcher-pr` and `ovnis-pr` each built
  locally; no application consumes them yet. Additive: nothing existing
  changes.
  `useFederationOverlayLayout` opens on its defaults, without persistence,
  where the browser refuses access to `localStorage`.
- `styles/overlay.css`, included in `styles.css` after `shell.css`: classes
  `.fd-overlay-frame`, `.fd-overlay-panel` and `.fd-overlay-toggle`. Every
  rule is scoped to those classes; it declares no custom property and reads
  an optional `--fd-overlay-opacity` (default: `--fd-sidebar-opacity`).
- Fixture lab page `overlay.html` and an `overlay` suite in the runtime
  matrix.

### Changed

- Below the breakpoint the sidebar is a full-screen overlay (closed by
  default) instead of being removed; the bottom bar is unchanged.
- The sidebar no longer takes a grid column: the shell pads its content by
  the panel's width while it is open.

### Fixed

Focus and overflow fixes asked for by the designated review of 2026-12-01
(`federation-audit/experience-program/qa/independent_review_20261201.json`,
item 1). No API change.

- `FederationMenu` / `FederationItemMenu`: an action that removes the menu's
  own item (Unpin, remove from recent) no longer leaves focus on `<body>`;
  focus moves to the next item of the same list, else the previous one, else
  the nearest tab stop in page order. Focus that something else has taken is
  left alone.
- `FederationMenu` closes when focus leaves the button and the menu by any
  route (a script, assistive technology), not only by Tab or a click outside.
  A press inside the menu does not count: where pressing a button does not
  focus it (Safari, and Firefox on macOS), focus moves outside on mousedown,
  and closing then swallowed the click, so an item chosen with the mouse did
  nothing and the button could not close the menu.
- `FederationDialog` removed from the page while open returns focus to its
  opener, as it already did when closed.
- `FederationScrollRegion` re-checks whether it needs a tab stop when its
  content changes without the box rendering or resizing (MutationObserver),
  and a hidden control inside it no longer counts as a tab stop.
- Under React 19 the content behind the open full-screen sidebar overlay
  (header, status bar, main and inspector) stayed focusable: the shell set
  `inert=""`, which React 19 treats as false and removes. The shell now passes
  `true` to React 19 and keeps the empty string for React 18, which drops a
  boolean. Both render `inert=""`.

Found by the fixture matrix, where WebKit intermittently failed
`menu_stays_inside_viewport`. No API change.

- `FederationMenu` / `FederationItemMenu`: a menu opened from a button outside
  the viewport (focused, then scrolled away, then opened from the keyboard)
  opened partly or wholly off-screen, with focus on an action that could not
  be seen. The menu is now pulled inside the viewport from above and below,
  as it already was from the sides, at the edge nearest its button.

## 0.6.0-rc.1 (not released; superseded by 0.6.0-rc.2)

Impact: **minor, additive.** No export, class name or custom property is
removed or changed. Tokens stay at 2.0.0. One behaviour is corrected:
`FederationThemeProvider`'s `defaultTheme` (see Fixed).

### Added

- Tokens for the spatial-first layout profile (ADR 0020, GUI standard §4.1):
  `layout.overlayGap`, `layout.overlayPanel`, `layout.overlayRail`,
  `layering.mapControl` (10) and `layering.overlay` (30), with their
  `--fd-layout-overlay-*` and `--fd-layer-*` custom properties in
  `styles/shell.css`. Additive; no component uses them yet.

- Navigation registry: `defineFederationNav`, `flattenFederationNav` and
  `matchFederationNavItem`, also importable without React from
  `@pr-federation/react/nav`.

- Application shell components: `FederationAppShell`, `FederationModuleNav`,
  `FederationMobileNav`, `FederationInspectorPanel` and `FederationStatusBar`.
  The shell is router-agnostic, renders a skip link and landmarks, marks
  exactly one current page, and switches to a bottom bar of at most five
  entries below 768px (or 1280px). No dependency is added; overlays are
  native `<dialog>` elements.
- `styles/shell.css`, included in `styles.css`. It defines custom properties
  that the tokens had but the CSS did not (`--fd-layout-*`, `--fd-layer-*`,
  `--fd-breakpoint-*`), a legible `--fd-accent-strong`, and the shell layout.
  Every rule is scoped to an `.fd-*` class, so existing pages are unaffected.

- `shadcn-bridge.css`, an opt-in export that defines the shadcn variables as
  aliases of the federation tokens. Not included in `styles.css`. Adopting it
  requires consuming those variables as colours instead of wrapping them in
  `hsl()`; see the README.

- Control primitives, exported as unfrozen (their API may still change before
  0.6.0): `FederationDialog`, `FederationRenameDialog`, `FederationTextField`,
  `FederationMenu`, `FederationItemMenu`, `FederationStatusMark`,
  `FederationScrollRegion` and `FederationResponsiveLabel`. Hand-written on
  native elements; no dependency is added. They store nothing and make no
  request: the host passes the data and performs the writes.
- Pinned and recent navigation groups. `defineFederationNav` accepts a group
  with `kind: 'pinned'` or `kind: 'recent'` (`maxItems`, `overflow`) and no
  items; `FederationAppShell`, `FederationModuleNav` and `FederationMobileNav`
  take the entries at render time through `collections`. An entry may carry a
  status mark and a menu of actions.
- `styles/controls.css`, included in `styles.css`. Every rule is scoped to an
  `.fd-*` class.
- Two custom properties beside `--fd-accent-strong`: `--fd-accent-contrast`
  (text on a solid accent fill) and `--fd-focus-ring`.
- `--fd-repo-accent-<repository>` custom properties, one per repository, equal
  to the `repoAccents` tokens, so an application can show another repository's
  accent without a literal colour.

- Controls an application places in the shell header are held to the 44px
  touch-target minimum by the shell stylesheet.

- Language (`docs/FEDERATION_GUI_STANDARD.md` §14), exported as unfrozen:
  `FederationLocaleProvider`, `useFederationLocale`,
  `useFederationLocaleOptional` (null outside a provider, for leaf components),
  `useFederationShellLabels`
  and `FederationLocaleToggle`, with `resolveFederationLocale`,
  `createFederationTranslator`, `missingFederationMessages` and the constants
  `FEDERATION_LOCALES`, `FEDERATION_DEFAULT_LOCALES`,
  `FEDERATION_FALLBACK_LOCALE` and `FEDERATION_SHELL_MESSAGES`. Two languages,
  `es-PR` and `en`. The provider keeps the choice under `fd-locale:<repo>` and
  sets the document root's `lang`; the switch names each option by its
  language and treats the flag as decoration. No dependency is added, and
  nothing changes for an application that does not mount the provider:
  `FederationAppShell` keeps its English label defaults.

### Fixed

- `.fd-button--primary` and the default focus outline no longer draw with the
  raw repository accent, which was below 4.5:1 behind white text and below 3:1
  as a ring for several repositories. The button is now `--fd-accent-strong`
  with `--fd-accent-contrast` text and the ring is `--fd-focus-ring`. A test
  holds every repository and theme to those ratios. **Visible change:** the
  primary button is darker than the brand accent in the light theme and
  lighter in the dark theme, for every repository.
- `FederationExportMenu` is built on `FederationMenu`. It gains arrow keys,
  Home and End, Escape, close on an outside click and focus return. Its class
  names inside the open menu changed (`fd-menu__list`, `fd-menu__item`).
- `FederationDatasetGrid` becomes a tab stop while it has rows to scroll, so
  it can be scrolled from the keyboard, and its colours follow the theme.
- The sans font stack now leads with `"Inter Variable"`, the family
  `@fontsource-variable/inter` registers. It named only `Inter`, which no
  application loads, so text rendered in a system fallback. The
  `typography.fontFamily` token is corrected to match; the token version stays
  2.0.0 because this corrects a value rather than changing the token set.

- `FederationThemeProvider`: a saved theme preference now wins over
  `defaultTheme`. `defaultTheme` used to override the saved preference on every
  load, so an application that set a default lost the person's choice at each
  reload, and one that set none could not choose its own default. The order is
  now saved preference, then `defaultTheme`, then the operating system's
  preference. No application used the provider before this release.

- `FederationAppShell` with `focusMainOnNavigate`: focus moves to main only
  when `current` changes. Under React StrictMode the effect ran twice on mount
  and the second run focused main on first load, so the skip link was no
  longer the first stop. Production builds were unaffected.

### Known issues

- The raw repository accent (`--fd-accent`) is below 4.5:1 as text for several
  repositories. Nothing in the packaged stylesheet draws with it any more; an
  application that uses it directly for text is still affected.
- A pinned or recent entry removed by one of its own actions leaves focus on
  the page body; the host decides where focus goes next.
- The fixture matrix drives the control primitives from the keyboard. They
  have not been used with a screen reader or on a touch device.
- `gis.css` is not part of the packaged `styles.css`.
- The bridge derives on-accent, destructive and chart colours from existing
  tokens, and does not bridge fonts. These need real roles in tokens 2.1.

### Changed

- The API snapshot is now checked against the package's real exports in both
  directions. Six GIS exports that shipped outside the API contract are
  recorded under a new `unfrozenExports` key in `api-snapshot.json`.
- The release manifest hashes every shipped source file.
