# Independent review packet: RC3 design-system changes and RC4 fixes

This packet is for a reviewer who is **not the author** of the work, or for a
reviewer the user names. The author has not reviewed the work independently and
does not count as a reviewer. Until a filled-in sign-off (bottom of this page)
is recorded in `rc3/RC3_GATE.json` and `rc4/RC4_GATE.json`, the
`independent_review` check in both gates stays `BLOCKED`.

**Status (2026-12-01):** reviewed by fresh Claude review agents designated by the
repository owner; results in `independent_review_20261201.json`. All six items had
already merged before the review, so the findings apply to merged code.

**Item 6 re-review (2026-12-08):** the tab bar fix is in draft
[thehub-pr#495](https://github.com/jotaele44/thehub-pr/pull/495), commit `c0aa8cb`. It answers both
entries of item 6's `required_before_pass`. The author's own check is `rc4/thehub_tabs_fix.json`.
Once merged, re-check item 6 at the merged head: all tabs on `/crossover` and `/ovnis` must be
reachable at 320-768 px, with a cue when tabs are hidden.

**Item 6 re-review (2026-12-09):** at the merged head `57f5429`, the reviewer accepted the tab bar fix
with changes (`independent_review_20261209_item6.json`). Both `required_before_pass` entries are met.
The fix had introduced a page scroll back to the bar after a resize or a label change, and had moved
the tabs of full-width wrapping bars to the left. Both are changed in commit `41300b3` (author's check:
`rc4/thehub_tabs_followup.json`). Once that is merged, re-check those two findings; item 6 stays OPEN
until then.

**Item 6 re-review (2026-12-15):** `41300b3` merged (thehub-pr#503). At `main` `3222359` the reviewer
accepted the tab bar with changes again (`independent_review_20261215_item6b.json`). Both 2026-12-09
findings are fixed and both original `required_before_pass` entries still hold. Two new minor
findings remain: after the person scrolls the bar, a resize or any label change pulls it back to the
focused tab; and the wrapping inline-flex bars on ResearchHub and ResearchAssistant are left-aligned
per row. Once those are changed, re-check them; item 6 stays OPEN until then.

**Item 6 follow-up (2026-12-17):** both changes are in a follow-up pull request (author's check:
`rc4/thehub_tabs_followup2.json`). The bar follows the focused tab on layout changes only until it is
scrolled some other way (wheel, swipe, scrollbar press, or any scroll the bar did not make itself);
five unit tests cover this. The owner decided on 2026-12-16 that the ResearchHub and ResearchAssistant
bars stay left-aligned; the `tabs.jsx` comment is corrected. Once it is merged, re-check: at /crossover,
375 px, scroll the bar to its end by wheel and by setting `scrollLeft`, then resize or change another
tab's label (the bar must not move), and check that the focused tab is still followed when nobody
scrolled. Item 6 stays OPEN until the reviewer accepts.

**Item 6 third re-review (2026-12-17):** thehub-pr#569 merged (`c594bf8`). At `main` `ad2a3c1` the
reviewer accepted the tab bar (`independent_review_20261217_item6c.json`): after a wheel, swipe or
direct scroll, a resize or label change leaves the bar where it is in all three engines (338/275/348,
old build 0), the focused tab is still followed when nobody scrolled, and the Research bars match the
owner's decision. Nothing is required before pass; item 6 passes. Optional nits: tests for the bar's
own reveal scroll and the other surviving mutants, a vertical wheel stopping following in Firefox and
WebKit, and 3 (not 5) of the new tests failing on the old code.

**Items 1-3 follow-up (2026-12-15):** the `required_before_pass` changes are in draft pull requests.
Item 1: `federation-design/packages/react/src/controls` in thehub-pr (author's check
`rc3/design_controls_followup.json`). Item 2: skywatcher-pr#441 (the `Layout.jsx` toggle follow-up is
not yet filed). Item 3: aguayluz-pr#520. Once each merges, re-check it at the merged head.

**Items 1-3 re-review (2026-12-15):** thehub-pr#538, skywatcher-pr#441 and aguayluz-pr#520 merged.
Item 1 at thehub-pr `main` `7a9caaa` was accepted with changes (`independent_review_20261215_item1b.json`):
where buttons do not take focus on click (macOS Firefox and Safari), a press inside the menu moved focus
out of it and the new focusout close shut the menu before the click. The change is in this repository
(`rc3/design_menu_pointer_fix.json`); re-check it with the runtime check
`menu_works_when_press_does_not_focus` and in Firefox with `accessibility.mouse_focuses_formcontrol=0`.
Item 2 at skywatcher-pr `main` `45c4478` was accepted with changes (`independent_review_20261215_item2b.json`):
a box that stops scrolling while focused keeps its role, name and tab stop after blur. The change is in
skywatcher-pr#445; the `Layout.jsx` toggle is tracked in skywatcher-pr#444. Item 3: review-bot findings on
#520 are addressed in aguayluz-pr#521; re-check item 3 once it merges.

**Item 1 accepted (2026-12-15):** thehub-pr#547 merged. At `main` `f490fae` the reviewer accepted item 1
(`independent_review_20261215_item1c.json`); RC3 `independent_review` is PASS. Optional follow-ups: a press
that ends without a click, where presses do not focus buttons, leaves the menu open with focus outside it;
the press flag is not scoped to one pointer; the runtime check does not cover the phone sheet.

**Item 2 re-reviewed (2026-12-15):** skywatcher-pr#445 merged. At `main` `89df3e3` the reviewer accepted
item 2 with changes (`independent_review_20261215_item2c.json`): every earlier required change is met in
Chromium, Firefox and WebKit, but the blur handler drops a focused box's tab stop when the window or tab loses
focus, and Chromium moves focus to `<body>`. The change is in skywatcher-pr#446; re-check it with a real tab
switch in Chromium (CDP `Emulation.setFocusEmulationEnabled(false)`, `Target.activateTarget`).

**Item 2 accepted (2026-12-16):** skywatcher-pr#446 merged. At `main` `abc84c8` the reviewer accepted item 2
(`independent_review_20261216_item2d.json`): a real Chromium tab switch keeps focus, the name and tabindex -1
away and back, Tab and mouse still clear the state in three engines, and nothing is required before pass.
Optional follow-ups: a stale name if focus moves while the window is unfocused; the early return is redundant.

**Item 3 re-reviewed (2026-12-15):** aguayluz-pr#520 and #521 merged. At `main` `b0b5692` the reviewer accepted
item 3 with changes (`independent_review_20261215_item3b.json`): the guard, the radio group and the breadcrumbs
hold in Chromium, Firefox and WebKit, but Recharts tick labels use an inline `#64748b` fill (3.75:1) the class
guard cannot see, opacity on the untracked sector card takes its text to 3.31:1, and the EventDetailPage
breadcrumb has no test. The changes are in aguayluz-pr#523 (merged as `53f1ff6`; browser-level tests in aguayluz-pr#524); re-check `/analytics` tick contrast and the guard's
literal-colour self-tests.

**Item 3 re-reviewed (2026-12-16):** aguayluz-pr#523 merged. At `main` `53f1ff6` the reviewer accepted item 3 with
changes (`independent_review_20261216_item3c.json`): ticks are 6.96:1 and the untracked card is at opacity 1 in
Chromium, Firefox and WebKit, and the breadcrumb test fails on the old page, but the guard does not measure chart
text styles held in variables (`const axis = {...}` passed as `tick={axis}`). The change is in aguayluz-pr#524;
re-check it by setting the `axis` objects in `MonitoringCharts.jsx` and `AquiferSeriesChart.jsx` to `#64748b`.

**Item 3 re-reviewed again (2026-12-16):** aguayluz-pr#524 merged. At `main` `29f6380` the reviewer accepted item 3 with
changes (`independent_review_20261216_item3d.json`): both `axis` objects at `#64748b` now fail the guard at 3.08:1,
and the browser-level tests fail on the pre-#523 pages. But `renderedContrast()` divides `getImageData` channels by
alpha a second time, so `text-slate-400/40` on the untracked card reads 7.81:1 (true 2.10:1). The fix and a reader
self-check are in aguayluz-pr#525; re-check it by restoring the old reader (the self-check must fail) and by setting
the card text to `text-slate-400/40` (the card test must fail near 2.10:1).

**Item 3 fifth review (2026-12-16):** aguayluz-pr#525 merged. At `main` `b1bd30f` the reviewer accepted item 3 with
changes (`independent_review_20261216_item3e.json`) and nothing required before pass: the reader applies alpha once in
Chromium, Firefox and WebKit, the self-check fails the old reader at 8.13:1, and the card test fails
`text-slate-400/40` at 2.10:1. Two minor gaps: readers that skip or flatten a translucent background survive the
self-check (assert the layered value, about 7.56:1), and ancestor opacity is not covered. Re-check both mutants.

**Item 3 sixth review (2026-12-16):** aguayluz-pr#527 merged. At `main` `e7bc0c5` (the spec is identical to `62b99c9`)
the reviewer accepted item 3 (`independent_review_20261216_item3f.json`): the layered background is asserted at 7.56:1
and an element under an `opacity:0.4` ancestor reads 2.16:1; skipping or flattening the background and dropping
ancestor opacity each fail the self-check. Item 3 passes; nothing further is to be reviewed for it. Optional: cover
the measured element's own opacity.

Review each pull request at the head named below; if a
head has moved, review the new head and say which one you reviewed.

## What to review

| # | Pull request | Before → after (evidence commits) | Evidence (sha256 as recorded in the gate) |
|---|---|---|---|
| 1 | thehub-pr#435, `federation-design/` only (RC3) | n/a, package `0.6.0-rc.1`, unreleased | `rc3/runtime_element_detail.json` `9d83a06f…2140`, `rc3/chromium_matrix_receipt.json` `960db722…c749` |
| 2 | [skywatcher-pr#375](https://github.com/jotaele44/skywatcher-pr/pull/375) | `a217699` → `1301570` | `rc4/skywatcher_pilot.json` `567d29b7…b38d` |
| 3 | [aguayluz-pr#420](https://github.com/jotaele44/aguayluz-pr/pull/420) | `6e3a4f6` → `c60587e` | `rc4/aguayluz_pilot.json` `f1042aa0…579d2`, `rc4/aguayluz_water_use_before_after.png` |
| 4 | [moneysweep-pr#719](https://github.com/jotaele44/moneysweep-pr/pull/719) | `956bb49` → `6c9a0fe` | `rc4/moneysweep_pilot.json` `dedf61a7…9c40` |
| 5 | [centinelas-pr#198](https://github.com/jotaele44/centinelas-pr/pull/198) | `893a06f` → `d96863d` | `rc4/centinelas_pilot.json` `fbfd76cb…08f2` |
| 6 | [thehub-pr#435](https://github.com/jotaele44/thehub-pr/pull/435), `server/frontend/` (RC4) | `95c6c99` → `978007b`, then `d2fa3e3` (tab bar) and `766080d` (phone width) | `rc4/thehub_pilot.json` `54f85b71…8ed1`, `rc4/thehub_overflow.json` `0bfa9fed…ac01` |

ovnis-pr#204 and the Múcaro scan are recorded in `RC4_GATE.json` too. They are
outside this request; review them the same way if you have time.

Every count in the evidence files is the author's own Chromium scan, run with
the scripts in `scripts/`. A scan shows that the rules axe-core checks no longer
fire. It does not show that a control works, reads well, or announces correctly.
That judgement is what a reviewer adds.

## What changed, and what to check

### 1. RC3 shared design system (`federation-design/packages/react/src/`)
- **Changed:** the primary button and the default focus outline use
  `--fd-accent-strong`, `--fd-accent-contrast` and `--fd-focus-ring`. New:
  `controls/ScrollRegion.jsx`, `controls/Menu.jsx` (Menu, ItemMenu, ExportMenu),
  `controls/RenameDialog.jsx` (Dialog, TextField, RenameDialog),
  FederationResponsiveLabel, FederationStatusMark, and pinned and recent groups
  in `shell/ModuleNav.jsx`.
- **Check:**
  - Focus return. A dialog or menu that closes gives focus back to its opener only
    when nothing else has taken focus. Look for the four defects listed under
    `defects_found_and_fixed_during_rc3` in `RC3_GATE.json` and confirm each fix
    is sound.
  - A rename dialog selects the whole name on opening, and Enter and Escape behave.
  - A menu closes on Escape and on a click outside it, and not on a page scroll.
  - ScrollRegion is a tab stop only while its content overflows, and has an
    accessible name.
  - The "More (n)" disclosure: the brief named a flyout submenu instead. Judge
    whether the substitute is acceptable.
  - Where to try it: `federation-design/fixture-lab`, page `controls.html`
    (`npm ci && npm run dev`). No application uses Menu or RenameDialog yet.

### 2. skywatcher-pr#375
- **Changed:** the mobile navigation toggle (name follows its state,
  `aria-expanded`, 44px target); `lib/scrollRegion.js` on 32 scroll containers;
  the Sky Target Finder rows (the button holds only the name, and the detail line
  is its description).
- **Check:**
  - The toggle's name reads "Open…" and "Close…" correctly in both states.
  - The helper sets `tabindex`, `role`/`aria-label` only on boxes that actually
    scroll.
  - The rows still work with the seven tests that depend on their names.
  - `link-in-text-block` was deliberately left as it is.

### 3. aguayluz-pr#420
- **Changed:** 312 uses of `text-slate-500/600/700` moved to `text-slate-400` (a
  test blocks their return); opacity removed from the log timestamps; the
  selected range button changed to `sky-700` with `aria-pressed`; six select
  boxes named; the scroll helper on 44 containers.
- **Check:**
  - The visual hierarchy: dim text and muted text are now the same grey. Is
    anything that used to be secondary now confusing?
  - The test's pattern cannot be bypassed trivially.
  - The six select names are meaningful.
  - CI on that head was not fully green: one DNS-failure job, never re-run.
  - **New in this pass (FACT):** `constraints-desktop.txt` at `c60587e` pins
    `pydantic-core==2.48.0` next to `pydantic==2.13.5`, which requires
    `pydantic-core==2.46.5`. A fresh `desktop/setup.py` fails to resolve. See
    `cross-engine/engine_matrix.json`.

### 4. moneysweep-pr#719
- **Changed:** `TypeFilterSelect` takes a label and both callers pass one; the
  scroll helper on 16 containers.
- **Check:** the label text is right for each caller.

### 5. centinelas-pr#198
- **Changed:** phase pills use a passing shade per theme (700 light, 400 dark);
  the brand link is named by its visible text; the language toggle's name starts
  with the language code it shows.
- **Check:**
  - **The light theme was never scanned.** The pill contrast there is reasoned
    from the shades only, so check it by eye or with a contrast tool.
  - The toggle reads well in both languages.
  - The rise in undersized controls on `/handoff` (2732 → 2788) was not traced;
    decide whether it matters.
  - Same pydantic pin conflict as AguaYLuz, at `d96863d` and on current `main`.

### 6. thehub-pr#435 (Hub frontend)
- **Changed:**
  - 13 select boxes named;
  - icon-only buttons named (feed refresh, two send buttons, memory panel close,
    GitHub link, and the tasks view toggle below 640px);
  - three scroll containers on `FederationScrollRegion`, including the shared
    Table wrapper;
  - launcher note colour raised to 7:1;
  - the tab bar (`server/frontend/src/components/ui/tabs.jsx`) scrolls instead
    of widening the page;
  - the GIS view switcher and the crossover date group wrap at phone width;
  - the satellite pass buttons are named "Show track: …" (commit `cce4832`).
- **Check:**
  - **The satellite pass fix is PROVISIONAL.** It is covered by unit tests only,
    because the live satellite data seldom loaded during scans. Check it in a
    browser that can reach CelesTrak.
  - A horizontally scrolling tab bar must still show that more tabs exist, and
    keyboard focus must scroll the hidden tabs into view.

## How to re-run the comparisons

```bash
P=federation-audit/experience-program/scripts
python $P/rc4_pilot_compare.py --before <out-before.json> --after <out-after.json> \
  --before-commit <sha> --after-commit <sha> --out /tmp/<repo>_pilot.json
```

Serving a snapshot and scanning it is described under **Re-running** in
`../README.md`. `GUI_ENGINE=firefox` or `webkit` runs the same pass in those
engines.

## Sign-off (to be filled in by the reviewer, not the author)

```text
Reviewer name / handle:
Relationship to the work (must not be the author):
Date:
Heads reviewed (repo@sha):
Findings (file:line, severity, description):
Verdict per item 1-6: ACCEPT / ACCEPT WITH CHANGES / REJECT
```

When a filled-in sign-off is recorded, `independent_review` in both gates may
move from `BLOCKED` to `PASS` only for the items accepted, with the reviewer
named in the gate. Items with requested changes become `OPEN`.
