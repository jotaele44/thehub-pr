# @pr-federation/react

Shared PRII federation design-system foundation: a versioned token schema, separate semantic state axes, evidence and provenance badges, a complete async-state family, an accessibility-first icon button, GIS dataset components, a repository-neutral test-harness contract, and deterministic release metadata.

The rules for building a GUI on this package are in [`docs/FEDERATION_GUI_STANDARD.md`](../../../docs/FEDERATION_GUI_STANDARD.md). What changed in each version is in [`CHANGELOG.md`](CHANGELOG.md).

## Package imports

| Import | Content |
|---|---|
| `@pr-federation/react` | React primitives and semantic resolvers |
| `@pr-federation/react/semantics` | Dependency-free semantic state model |
| `@pr-federation/react/nav` | Dependency-free navigation registry: validation, active matching, flattening |
| `@pr-federation/react/styles.css` | Canonical federation CSS, including the shell |
| `@pr-federation/react/shadcn-bridge.css` | Opt-in: shadcn variables as aliases of the federation tokens (read the note below before importing) |
| `@pr-federation/react/tokens.json` | Token source v2 |
| `@pr-federation/react/tokens.schema.json` | Draft 2020-12 token schema |
| `@pr-federation/react/test-harness.json` | Consumer acceptance contract |
| `@pr-federation/react/api-snapshot.json` | Public API freeze |
| `@pr-federation/react/release-manifest.json` | Deterministic source hashes and expected immutable tag |

## Application shell

`FederationAppShell` is the one shell every federation GUI uses
(FEDERATION_GUI_STANDARD.md §4). A repository supplies a navigation registry
and content for the slots; it does not fork or restyle the shell.

```jsx
import { FederationAppShell, FederationStatusBar, defineFederationNav } from '@pr-federation/react'
import { Link, useLocation } from 'react-router-dom'

const nav = defineFederationNav([
  { label: 'Records', items: [
    { label: 'Cases', path: '/cases', icon: CasesIcon, capabilityId: 'cases' },
    { label: 'Sources', path: '/sources', icon: SourcesIcon, capabilityId: 'sources' },
  ] },
])

function Layout({ children }) {
  const { pathname } = useLocation()
  return (
    <FederationAppShell
      nav={nav}
      current={pathname}
      renderLink={({ item, active, href, ...anchor }) => <Link to={href} {...anchor} />}
      focusMainOnNavigate
      header={<Brand />}
      statusBar={<FederationStatusBar>Backend online</FederationStatusBar>}
    >
      {children}
    </FederationAppShell>
  )
}
```

- The shell knows nothing about routing. `current` is the current path, and
  `renderLink` draws each link with the host's router. An application without a
  router gives items an `id` instead of a `path` and handles `onSelect`.
- Exactly one entry is current: the longest matching path prefix wins. `end`
  makes an item match exactly; `match` adds prefixes.
- Below `mobileBelow` (`'tablet'`, 768px, by default; `'desktop'`, 1280px) a
  bottom bar of at most five entries is added, the fifth being "More".
- The sidebar is a glass panel over the page that the person can hide
  (FEDERATION_GUI_STANDARD.md §4.1). It starts open on wide screens and is a
  full-screen overlay below `mobileBelow`. Props: `navDock` (pills floating at
  the bottom), `primaryNavCount` (headline entries, default 3),
  `defaultSidebarOpen`, `sidebarCollapsible` (default true), `sidebarStorageKey`
  (default `fd-sidebar`; use `fd-sidebar:<repo>`), `openNavLabel`, `closeNavLabel`.
  `FederationSidebarSettings` (the settings pill, with the opacity slider),
  `FederationSidebarOpacityControl`, `FederationSidebarToggle` and
  `useFederationSidebar()` are exported for the dock and for settings pages.
- `FederationInspectorPanel`, in the `inspector` slot, is a column beside main
  at 1280px and above and a modal drawer below.
- `flattenFederationNav(nav)` lists every entry for a command palette.

### Pinned and recent groups

A registry group with `kind: 'pinned'` or `kind: 'recent'` declares no items.
It reserves a place for entries the host supplies at render time:

```jsx
const nav = defineFederationNav([
  { label: 'Records', items: [/* ... */] },
  { kind: 'pinned', label: 'Pinned' },
  { kind: 'recent', label: 'Recent', maxItems: 5, overflow: 'more-submenu' },
])

<FederationAppShell
  nav={nav}
  collections={{
    pinned: [{ id: 'case-12', label: 'Budget review', path: '/cases/12',
      status: { kind: 'spinner', tone: 'info', label: 'Running' },
      actions: [{ id: 'rename', label: 'Rename', onSelect: openRename }] }],
    recent: recentCases,
  }}
/>
```

- The shell stores nothing. The application owns the lists, where they are
  saved, and what each action does.
- `maxItems` (1 to 50, default 5) entries are shown. `overflow` decides the
  rest: `'more-submenu'` puts them behind a "More (n)" disclosure, `'scroll'`
  shows all of them in a box sized to `maxItems`, `'none'` drops them.
- A collection with no entries is not drawn. Two groups of the same kind need
  an `id` each, which is then the key in `collections`.
- An entry that is open is marked `aria-current="true"`. It is never a second
  current page; only a registry item is `aria-current="page"`.
- On a small screen, collections never take a slot on the bottom bar. They
  appear behind "More".

## Theme

`FederationThemeProvider` holds the theme and writes it to the document root
(`data-theme`, and the `dark` class Tailwind's class-based dark mode reads).
`useFederationTheme()` returns `theme`, `setTheme` and `toggleTheme`.

- `repo`: the repository id. It sets `data-repo` (the brand accent) and names
  the saved preference, `fd-theme:<repo>`.
- `defaultTheme`: where a new visitor starts. A saved preference always wins
  over it; without it, the operating system's preference decides.
- `allowedThemes`: defaults to both. An application ships both themes.

The provider applies the theme after the first render. An application that
must not flash sets `data-theme` in an inline script in its HTML, in the same
order: saved preference, its default, system.

## Language

Two languages, `es-PR` and `en` (`docs/FEDERATION_GUI_STANDARD.md` §14).

```jsx
import {
  FederationAppShell, FederationLocaleProvider, FederationLocaleToggle,
  useFederationLocale, useFederationShellLabels,
} from '@pr-federation/react'

const messages = {
  'es-PR': { 'cases.count': '{count} casos' },
  en: { 'cases.count': '{count} cases' },
}

function Layout() {
  const { t } = useFederationLocale()
  return (
    <FederationAppShell {...useFederationShellLabels()} header={<FederationLocaleToggle />} nav={nav} current={path}>
      <p>{t('cases.count', { count: 12 })}</p>
    </FederationAppShell>
  )
}

<FederationLocaleProvider repo="ovnis-pr" defaultLocale="es-PR" messages={messages}>
  <Layout />
</FederationLocaleProvider>
```

- `FederationLocaleProvider`: `repo` names the saved preference,
  `fd-locale:<repo>`. `defaultLocale` is where a new visitor starts; a saved
  preference always wins over it, and without either the browser's languages
  decide. It sets the document root's `lang`.
- `useFederationLocale()` returns `locale`, `locales`, `setLocale` and `t`.
  `t(key, vars)` reads the current language, then English, then returns the
  key. Placeholders are `{name}`; one with no value is left as written.
- `useFederationLocaleOptional()` returns the same value, or `null` when no
  provider is mounted. Use it in a leaf component that is also rendered on its
  own; `useFederationLocale()` throws there.
- `FederationLocaleToggle`: one button per language, the current one pressed.
  It shows the flag and is named by the language ("Español", "English");
  `showLabels` puts the name on screen as well. On a system that draws no
  flag emoji the two letters it draws instead are still decoration, and the
  name is unchanged.
- `useFederationShellLabels()` returns the shell's own label props in the
  current language.
- `missingFederationMessages(messages)` returns the keys each language lacks.
  Assert it is empty in a test.
- `resolveFederationLocale` and `createFederationTranslator` have no React and
  no DOM, for an inline script that sets `lang` before first paint.

The provider applies the language after the first render, like the theme. Do
not show the switch before the application's own strings are extracted: `lang`
has to match the text on the page.

These exports are unfrozen: their API may change in a later 0.x release.

## Controls

| Component | Use |
|---|---|
| `FederationDialog` | A modal on the native `<dialog>`. Requires `title`. Focus goes to the element marked `data-autofocus` and returns to the opener. |
| `FederationRenameDialog` | Rename something the person named. `onRename(name)` does the write; if it throws, the message is shown and the dialog stays open. |
| `FederationTextField` | A labelled input. `help` and `error` are tied to it. |
| `FederationMenu` | A button that opens a menu of `items`: `[{ id, label, onSelect, disabled, destructive }]`. |
| `FederationItemMenu` | The "…" menu of one list item. Requires `itemLabel`; its name is "Actions for <item>". |
| `FederationStatusMark` | A dot, spinner or alert. Requires `label`, the status in words. |
| `FederationScrollRegion` | A named scrolling box that becomes a tab stop when nothing inside it can take focus. |
| `FederationResponsiveLabel` | A button label that is clipped, not removed, on small screens, so it stays the button's name. |

Rename is for objects whose name the person owns. A record's identity or an
evidence citation is not renamed with it.

These exports are unfrozen: their API may change in a later 0.x release.

## Overlays (spatial-first views)

For a view whose subject is a full-window map (FEDERATION_GUI_STANDARD.md
§4.1). The package supplies the floating panels; the map, and the element it
renders into, are the application's.

```jsx
import {
  FederationOverlayPanel, FederationOverlayToggle,
  federationInsetPadding, useFederationOverlayLayout,
} from '@pr-federation/react'

function MapView({ narrow }) {
  const layout = useFederationOverlayLayout('myapp.panels', ['layers', 'cases'], {
    defaultOpen: ['cases'],
    exclusive: narrow, // one panel at a time where two do not fit
  })
  return (
    <>
      <FederationOverlayToggle id="cases" label="Case list" open={layout.isOpen('cases')} onToggle={() => layout.toggle('cases')} />
      <div className="fd-overlay-frame">
        <FederationOverlayPanel id="cases" title="Case list" side="right" closeLabel="Close case list"
          open={layout.isOpen('cases')} onClose={() => layout.close('cases')}>
          …
        </FederationOverlayPanel>
      </div>
    </>
  )
}
```

| Export | Use |
|---|---|
| `FederationOverlayPanel` | A non-modal panel over the map. Requires `id` and `title`. Closed, it stays mounted (`keepMounted`, default true) but is `hidden` and `inert`. `side` (`"left"`, `"right"`) places it; without it the host does. `panelRef` gives the host the element, to measure what it covers. |
| `FederationOverlayToggle` | The button for one panel: `aria-pressed`, `aria-controls`. `compact` with an `icon` draws the icon alone; the label stays the name. |
| `useFederationOverlayLayout` | `{ isOpen(id), open(id), close(id), toggle(id), closeAll(), anyOpen }`. The open set is a JSON array under `storageKey`. |
| `federationInsetPadding(insets)` | `{ top, right, bottom, left }` in pixels, for a camera move that takes a padding (MapLibre). |
| `federationInsetOffset(insets)` | `[x, y]` in pixels, for one that takes an offset. `FEDERATION_NO_INSETS` is the zero value. |
| `federationOverlayPanelId(id)`, `federationOverlayToggleId(id)` | The element ids: `overlay-panel-<id>` and `overlay-toggle-<id>`. |

- `.fd-overlay-frame` is the box panels are placed in. It is `position:
  absolute; inset: 0` in its container, which the application puts over the
  map. It lets the pointer through, so the map beside a panel stays usable.
- A panel never resizes the map. Measure the open panels, pass the result to
  `federationInsetPadding` or `federationInsetOffset`, and give that to the
  engine's camera moves.
- A panel is not a dialog. Opening it leaves focus on its toggle; its close
  button returns focus there. For a decision that must interrupt, use
  `FederationDialog`.
- The glass follows `--fd-sidebar-opacity`; set `--fd-overlay-opacity` to give
  panels their own.
- The package has no "hide all overlays" for a map-only mode: which chrome is
  essential differs per application. `closeAll()` closes the panels.

These exports are frozen as of 0.6.0: `ovnis-pr` and `skywatcher-pr` consume them
from a release. A frozen export is not removed or renamed in 0.x.

## shadcn bridge

`shadcn-bridge.css` makes the shadcn variables (`--background`, `--primary`,
`--border`, `--sidebar-*`, `--chart-*`, ...) aliases of the federation tokens, so
an application stops defining its own palette.

It is opt-in and has one hazard. shadcn's older convention stores bare HSL
channels and wraps them as `hsl(var(--background))`; the bridge provides
complete colours. **Importing it while the application still wraps the variables
in `hsl()` makes every one of them invalid.** In the same change:

1. Import it after `styles.css`.
2. Consume the variables as colours:
   - Tailwind 4: `@theme inline { --color-background: var(--background); /* ... */ }`
   - JS config: `background: 'var(--background)'`
3. Delete the application's own values for those variables.

Fonts are not bridged.

## Semantic model

Applications pass domain meaning, not colors:

- operational state
- workflow state
- evidence tier T1-T4
- confidence
- provenance
- freshness
- async/data state

The package maps those values to presentation tones. Existing v0.3 status aliases and component exports remain available.

## Verification

```bash
npm test
npm run verify
npm pack
```

`verify` checks the API snapshot against the package's real exports in both directions, token/schema alignment, accessibility source contracts, WCAG AA contrast for light and dark token pairs and for the accent roles of every repository, reduced-motion behavior, and the consumer test matrix. `npm pack` creates a self-contained tarball and deterministic release manifest. If a built `dist/` exists, verification requires the complete canonical source-hash inventory and exact built CSS, token/schema, and harness bytes; missing, extra or altered evidence fails verification. A clean source-only checkout is still supported.

## Pinning and release policy

Producer applications consume an immutable GitHub Release tarball. Never pin `main`, never force-move a tag, and migrate one repository at a time. The expected tag for a version is `federation-design-v<version>` (recorded in the release manifest); no tag or release is created by an implementation PR.

TheHub consumes the package source and canonical CSS directly. Consumer migration is a separate, per-repository change (FEDERATION_GUI_STANDARD.md §12); a package change does not edit application shells, routes, APIs, data contracts, offline exports, or producer repositories.
