# ADR 0020 — Spatial-first layout profile for map-led GUIs

- **Status:** Proposed — NOT ACCEPTED as a whole. Scoped GEN0 owner decision recorded 2026-12-25; reconciliation awaiting separately authorized merge.
- **Date:** 2026-12-13
- **Deciders:** PRII federation maintainers
- **Scope:** `spiderweb-pr`, `skywatcher-pr`, `ovnis-pr`; rules and tokens in `thehub-pr`. Scoped GEN0 extension: `aguayluz-pr` `/map` only (owner-approved wording; not an adoption or merge authorization).
- **Amends:** [ADR 0014](0014-spoke-guis-are-complete-domain-apps.md) decision 2 ("One shell"), by adding a second layout profile to it

## Context

ADR 0014 gave every federation GUI one shell: a sidebar, a header, an optional inspector column and a padded main region. That shell suits a page whose subject is a table, a chart or a form. It does not suit a page whose subject is the map.

A read-only audit of the three map-led producers on 2026-12-13 found the same four faults in each.

1. **The map is laid out in the page flow.** In `spiderweb-pr` it sits three containers deep in a grid that reserves a track for the rail, the inspector, the timeline and a 280px layer panel. In `ovnis-pr` a fixed 440px pane sits beside it. In `skywatcher-pr` six pages draw it as a fixed-height card with the tools stacked underneath.
2. **Every panel resizes it.** Opening or closing a panel changes the map's box, so the camera shifts and the engine re-lays out. `spiderweb-pr` carries a 320ms timer whose only job is to call `resize()` after each toggle.
3. **Navigation destroys it.** `spiderweb-pr` tears the runtime down on every module change, `ovnis-pr` on every phone view change and at the 860px breakpoint, and `skywatcher-pr` builds and destroys one of about eight separate maps per route. Layer toggles and tool state are lost each time.
4. **Overlays are ad hoc.** None of the three has a floating-panel primitive or uses the token `layering` scale; observed z-index values run from 1 to 1100.

Two of the three also float a "glass" sidebar over the page and still push the page sideways by its width. Both cite a "glass sidebar spec" in the GUI standard that the standard does not contain.

The standard has no rule that reserves map space, and no component in `@pr-federation/react` provides a full-viewport map with overlays. `FederationMapWorkspace` is a fixed table-beside-map split.

## Decision

**The GUI standard gains a second layout profile, "spatial-first", for views whose subject is the map. The map is the backdrop and fills the content viewport; every other element is an overlay drawn on top of it. The existing shell is named "data-first" and is unchanged.**

1. **Two profiles, chosen per view.** A view is spatial-first when the map is what a person is working on, and data-first otherwise. A repository may use both. A view whose records are not drawn on the map stays data-first.
2. **Scope.** `spiderweb-pr`, `skywatcher-pr` and `ovnis-pr` adopt the spatial-first profile for their map views. `moneysweep-pr`, `centinelas-pr` and `thehub-pr` are not required to; their maps illustrate data and stay embedded. **Owner-approved FUGA GEN0 exception (H-1):** permit `aguayluz-pr` to use spatial-first on `/map` only, while its other views remain data-first. This scoped decision is recorded in this reviewable draft; it does not itself authorize activation, merge or producer adoption.
3. **Rules live here; code lives in each repository, for now.** The rules are in [`FEDERATION_GUI_STANDARD.md`](../FEDERATION_GUI_STANDARD.md) §4.1 and §4.2, and the layout and layer tokens they need are in `federation-design/tokens/federation.tokens.json`. Each of the three repositories implements the profile in its own code against those rules. None of them has adopted the shared shell, their React and MapLibre versions differ, and `spiderweb-pr` takes tokens and rules only (ADR 0014 decision 6).
4. **`spiderweb-pr` is the reference implementation.** It has the widest requirements (two engines, the most tools). The other two follow after it has been reviewed.
5. **Promotion to the package comes after proof.** Once the overlay primitive and layout hook have been proven in `spiderweb-pr` and one more repository, they are proposed for `@pr-federation/react` under the governance in `FEDERATION_DESIGN_SYSTEM_V1.md`. This ADR does not add components to the package.
6. **The glass sidebar gets a written rule.** §4.2 of the standard records it, and for a spatial-first view it overlays and never pushes.
7. **Owner-approved FUGA GEN0 boundary (H-2):** a producer may keep its own domain's workspace layouts, saved views and share links under explicitly local, versioned identities and existing access controls. These do not become federation-format records or cross-producer views. The Hub remains authority for the federation workspace format and cross-producer views under ADR 0014; Spiderweb remains the canonical GIS authority and reference implementation. A producer does not acquire a second canonical spatial or workspace capability by implementing a local view.

**Scoped update, 2026-12-25 18:50:06 AST (22:50:06 UTC).** The federation owner selected “Approve as specified” for H-1, H-2, H-4, H-6 and H-7 rule wording, and H-5's eight values for a separate release-candidate specification only. [GUI standard §4.3](../FEDERATION_GUI_STANDARD.md#43-fuga-gen0-scoped-owner-decision-and-h-5-release-specification) records the decision, source evidence and remaining gates. Rule text is reconciled in §1 and §4.1 of the standard. This draft records the scoped owner decision without blanket acceptance of this ADR or activation of the unmerged standard. H-3, H-15, GIS-16, H-8 through H-14, token publication, adopter qualification, independent pilot evidence and all release/merge gates remain open. No approval of the AguaYLuz implementation or public rollout is implied.

**Update, 2026-12-14 (decision 5).** The overlay panel, its toggle, the layout hook and the inset helpers were added to `@pr-federation/react` as unfrozen exports, at the federation owner's direction. At that date `spiderweb-pr`, `skywatcher-pr` and `ovnis-pr` had each merged a local build of the same contract, which meets the condition in decision 5 ("proven in `spiderweb-pr` and one more repository"). None of them had yet run the shared components, so the exports stay unfrozen until the first repository consumes them from a release. No repository's code changed with the addition; decision 3 still describes what each repository runs. The migration steps are in §4.1 of the standard.

**Update, 2026-12-15 (decision 5).** Release 0.6.0-rc.2 of `@pr-federation/react` carries those exports. `skywatcher-pr` and `ovnis-pr` replaced their local builds with the released components. `spiderweb-pr` keeps its local build at the federation owner's direction, so ADR 0014 decision 6 is unchanged and decision 3 still describes what it runs. The exports stay unfrozen until the owner cuts 0.6.0.

**Update, 2026-12-15 (decision 5, freeze).** With two repositories running the released components, the condition for freezing is met. At the federation owner's direction the eight overlay exports are frozen in `@pr-federation/react` 0.6.0: they moved from `unfrozenExports` to `exports` in the package's `api-snapshot.json`, with no change to their code. The package's other unfrozen exports (controls, language, sidebar settings, dataset and map workspace) are not part of this decision and stay unfrozen.

## Alternatives considered

- **Build the spatial shell into `@pr-federation/react` first.** Rejected for now: it requires a package release, a React 19 upgrade in `skywatcher-pr`, and a package dependency in `spiderweb-pr` that ADR 0014 deliberately excluded, all before any map has moved. The rules are stack-independent and can be met locally.
- **Make every GUI spatial-first.** Rejected: most federation pages are tables and charts. The original reasoning treated `aguayluz-pr` as distribution-only; the scoped GEN0 owner decision distinguishes its dedicated `/map` exploration workspace from its data-first monitoring, status and other views. The rejection of making every GUI spatial-first is unchanged.
- **Leave each repository to redesign its own map page.** Rejected: that is how three diverging glass sidebars and three z-index schemes came to exist.

## Consequences

- The sentence "does not fork, wrap or restyle the shell" in §4 now applies to data-first views. A spatial-first view follows §4.1 instead.
- The v0.6 non-goal "no collapsed icon rail" stands for the data-first shell. A spatial-first view may use an icon rail as its tool launcher; that is an overlay, not the shell's navigation.
- Two token groups grow: `layout.overlayGap`, `layout.overlayPanel`, `layout.overlayRail`, and `layering.mapControl`, `layering.overlay`. The change is additive; the token version stays 2.0.0.
- End-to-end tests and visual baselines in the three repositories assert today's geometry and will change with each adoption.
- Until the package carries the primitives, the three implementations can drift. The rules in §4.1 are written as testable statements so that each repository's own tests hold it to them.

## Verification

1. `npm run verify` in `federation-design/packages/react` passes with the new tokens declared in `styles/shell.css`.
2. In an adopting repository, at 1440×900 and at 390×844: the map canvas box equals the content viewport, and is exactly the same size before and after opening each overlay.
3. In an adopting repository: switching to another view and back does not create a new map instance, and layer toggles are unchanged.
4. In an adopting repository: no z-index in the map view's stylesheets is a literal; each is a `--fd-layer-*` property.
