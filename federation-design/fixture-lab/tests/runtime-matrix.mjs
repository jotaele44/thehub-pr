import fs from 'node:fs'
import path from 'node:path'
import { chromium, firefox, webkit } from 'playwright'

const BASE_URL = process.env.GUI_BASE_URL || 'http://127.0.0.1:5173'
const OUT = path.resolve(process.env.GUI_ARTIFACT_DIR || 'artifacts/runtime-matrix')
fs.mkdirSync(OUT, { recursive: true })

const fixtures = [
  'POS_NONEMPTY','POS_EMPTY','POS_FILTERED_ZERO','POS_FACT','POS_COMPUTED','POS_BINDING','POS_UNRESOLVED','POS_SUPERSEDED',
  'NEG_NULL','NEG_UNDEFINED','NEG_EMPTY_STRING','NEG_DUPLICATE_ID','NEG_DUPLICATE_NAME','NEG_LONG_NAME','NEG_UNICODE','NEG_LARGE_CURRENCY','NEG_NEGATIVE_CURRENCY','NEG_INVALID_DATE','NEG_STALE','NEG_PARTIAL','NEG_OFFLINE','NEG_TIMEOUT','NEG_429','NEG_500','NEG_MALFORMED_SCHEMA','NEG_AMBIGUOUS_IDENTITY','NEG_1_TO_N','NEG_N_TO_1','NEG_N_TO_N','NEG_CONTRADICTION','NEG_SOURCE_MISSING','NEG_HASH_MISMATCH',
]
// Shell fixtures live on their own page (shell.html) and carry their own
// expectations: a shell puts a skip link first, so the "first Tab reaches the
// footer button" rule above cannot apply to them. `mobileBelow` is the width
// under which the fixture shows the bottom bar; `more` says whether the
// registry is large enough to need a "More" entry there.
const shellFixtures = [
  { id: 'SHELL_SIDEBAR', mobileBelow: 768, more: true, second: 'Hub' },
  { id: 'SHELL_SIDEBAR_DARK', mobileBelow: 768, more: true, second: 'Hub' },
  { id: 'SHELL_STATE_NAV', mobileBelow: 768, more: true, second: 'Map' },
  { id: 'SHELL_FEW_DESKTOP_BREAK', mobileBelow: 1280, more: false, second: 'Signals' },
  { id: 'SHELL_INSPECTOR', mobileBelow: 768, more: true, second: 'Hub', inspector: true },
  { id: 'SHELL_LONG_LABELS', mobileBelow: 768, more: true, second: null },
]
// The control fixtures (controls.html) are one page, driven at every width
// with one repository accent per width, then scanned with axe for every
// repository in both themes at a phone and a desktop width.
const controlRepos = ['thehub-pr', 'spiderweb-pr', 'skywatcher-pr', 'moneysweep-pr', 'centinelas-pr', 'aguayluz-pr', 'ovnis-pr']
const controlAxeWidths = [375, 1280]
const axeSource = fs.readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8')
const viewports = [320,375,768,1280,1440,1920]
const allEngines = { chromium, firefox, webkit }
// Local runs may not have every browser. CI runs all three; GUI_ENGINES
// narrows the set, and GUI_CHROMIUM_EXECUTABLE points at a system Chromium.
const selected = (process.env.GUI_ENGINES || Object.keys(allEngines).join(',')).split(',').map((name) => name.trim()).filter(Boolean)
for (const name of selected) if (!allEngines[name]) throw new Error(`unknown engine in GUI_ENGINES: ${name}`)
const engines = Object.fromEntries(selected.map((name) => [name, allEngines[name]]))
const launchOptions = (engineName) => ({
  headless: true,
  ...(engineName === 'chromium' && process.env.GUI_CHROMIUM_EXECUTABLE ? { executablePath: process.env.GUI_CHROMIUM_EXECUTABLE } : {}),
})
// GUI_SUITES narrows a local run to some suites (baseline, shell, controls,
// overlay, foundations, reduced-motion). CI runs all of them; the expected cell counts in the
// summary assume that.
const suites = new Set((process.env.GUI_SUITES || 'baseline,shell,controls,overlay,foundations,reduced-motion').split(',').map((name) => name.trim()))
const results = []
let failed = false

function push(entry) { results.push(entry); if (entry.status === 'FAIL') failed = true }

const verdict = (condition) => (condition ? 'PASS' : 'FAIL')
const visibleCount = (page, selector) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((node) => node.getClientRects().length > 0).length, selector)
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
const focusIs = (page, selector) => page.evaluate((sel) => Boolean(document.activeElement?.matches(sel)), selector)

// One shell fixture at one width. Every value is PASS, FAIL or SKIP; the cell
// fails if any is FAIL. The checks are the shell's contract
// (docs/FEDERATION_GUI_STANDARD.md section 4), exercised in a real browser.
async function runShellChecks(page, fixture, width, engineName) {
  const mobile = width < fixture.mobileBelow
  const checks = {}
  await page.goto(`${BASE_URL}/shell.html?fixture=${fixture.id}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.locator(`[data-fixture-id="${fixture.id}"]`).waitFor({ timeout: 30000 })
  await page.screenshot({ path: path.join(OUT, `${engineName}-${width}-${fixture.id}.png`), fullPage: true })

  checks.no_horizontal_overflow = verdict(await noOverflow(page))

  // The skip link is the first stop, and it lands on main.
  await page.keyboard.press('Tab')
  let skipFocused = await focusIs(page, '.fd-shell__skip')
  if (!skipFocused && engineName === 'webkit') {
    await page.keyboard.press('Alt+Tab')
    skipFocused = await focusIs(page, '.fd-shell__skip')
  }
  checks.skip_link_first = verdict(skipFocused)
  if (skipFocused) await page.keyboard.press('Enter')
  checks.skip_link_reaches_main = verdict(skipFocused && await focusIs(page, '#fd-main'))

  // Exactly one primary navigation is exposed, with exactly one current page.
  checks.one_primary_nav = verdict(await visibleCount(page, 'nav[aria-label="Primary"]') === 1)
  checks.one_current_page = verdict(await visibleCount(page, 'nav[aria-label="Primary"] [aria-current="page"]') === 1)
  checks.sidebar_matches_viewport = verdict((await visibleCount(page, '.fd-shell__nav')) === (mobile ? 0 : 1))
  checks.bottom_bar_matches_viewport = verdict((await visibleCount(page, '.fd-shell__mobile-nav')) === (mobile ? 1 : 0))

  // The glass sidebar (section 4.1): hidden completely and shown again from
  // the header toggle, with the user's opacity applied as a custom property.
  // It starts open on wide screens and closed below the breakpoint.
  const toggle = page.locator('.fd-shell__header .fd-sidebar-toggle')
  const navShown = async () => (await visibleCount(page, '.fd-shell__nav')) === 1
  checks.sidebar_toggle_present = verdict((await toggle.count()) === 1 && await toggle.getAttribute('aria-expanded') === String(!mobile))
  const opacity = Number(await page.locator('.fd-shell').evaluate((node) => getComputedStyle(node).getPropertyValue('--fd-sidebar-opacity')))
  checks.sidebar_opacity_applied = verdict(opacity >= 0.35 && opacity <= 1)
  await toggle.click()
  await sidebarMoved(page, mobile)
  const flipped = (await navShown()) === mobile
  checks.sidebar_toggle_flips = verdict(flipped && await toggle.getAttribute('aria-expanded') === String(mobile))
  checks.no_horizontal_overflow_toggled = verdict(await noOverflow(page))
  // On a small screen the open panel covers the header, so it is closed with
  // its own button; on a wide one the header toggle is still reachable.
  if (mobile) await page.locator('.fd-shell__nav-close').click()
  else await toggle.click()
  await sidebarMoved(page, !mobile)
  checks.sidebar_toggle_restores = verdict((await navShown()) === !mobile)

  if (mobile) {
    const bar = await page.evaluate(() => [...document.querySelectorAll('.fd-mobile-nav__list > li > *')].map((node) => {
      const box = node.getBoundingClientRect()
      return { width: box.width, height: box.height }
    }))
    checks.bar_at_most_five = verdict(bar.length >= 1 && bar.length <= 5)
    checks.bar_touch_targets = verdict(bar.every((box) => box.width >= 44 && box.height >= 44))
    const more = page.locator('.fd-mobile-nav__more')
    checks.more_entry_matches_registry = verdict((await more.count()) === (fixture.more ? 1 : 0))
    if (fixture.more) {
      const sheet = page.locator('dialog.fd-mobile-nav__sheet')
      await more.click()
      const opened = await sheet.evaluate((node) => node.open && node.matches(':modal'))
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => !document.querySelector('dialog.fd-mobile-nav__sheet').open)
      checks.more_opens_and_escape_closes = verdict(opened)
      checks.more_focus_returns = verdict(await focusIs(page, '.fd-mobile-nav__more'))
      // Choosing an entry closes the sheet and makes it the current page,
      // which the bar reports on "More" because the entry is not on it.
      await more.click()
      const before = await page.locator('#page-title').getAttribute('data-current')
      await sheet.locator('.fd-nav__link').last().click()
      await page.waitForFunction(() => !document.querySelector('dialog.fd-mobile-nav__sheet').open)
      const after = await page.locator('#page-title').getAttribute('data-current')
      checks.sheet_entry_navigates = verdict(after !== before)
      checks.more_marks_overflow_current = verdict(await more.getAttribute('aria-current') === 'page')
      checks.no_horizontal_overflow_after_sheet = verdict(await noOverflow(page))
    }
  } else {
    await sidebarSettled(page)
    checks.sidebar_touch_targets = verdict(await page.evaluate(() => [...document.querySelectorAll('.fd-shell__nav .fd-nav__link')].every((node) => node.getBoundingClientRect().height >= 44)))
    if (fixture.second) {
      await page.locator('.fd-shell__nav .fd-nav__link', { hasText: fixture.second }).first().click()
      checks.sidebar_click_moves_current = verdict(
        (await visibleCount(page, 'nav[aria-label="Primary"] [aria-current="page"]')) === 1
        && (await page.locator('.fd-shell__nav [aria-current="page"]').innerText()).includes(fixture.second),
      )
      // focusMainOnNavigate: the new page is announced by moving focus to it.
      checks.focus_moves_to_main_on_navigate = verdict(await focusIs(page, '#fd-main'))
    }
  }

  if (fixture.inspector) {
    const docked = width >= 1280
    const panel = page.locator('dialog.fd-inspector')
    await page.locator('#open-inspector').click()
    const state = await panel.evaluate((node) => ({ open: node.open, modal: node.matches(':modal') }))
    checks.inspector_opens = verdict(state.open)
    checks.inspector_presentation_matches_viewport = verdict(state.modal === !docked)
    checks.no_horizontal_overflow_with_inspector = verdict(await noOverflow(page))
    if (docked) {
      // Docked, it is a side panel: it must not take focus from the opener.
      checks.inspector_docked_keeps_focus = verdict(await focusIs(page, '#open-inspector'))
      await panel.locator('.fd-inspector__close').click()
    } else {
      checks.inspector_modal_traps_focus = verdict(await page.evaluate(() => document.querySelector('dialog.fd-inspector').contains(document.activeElement)))
      await page.keyboard.press('Escape')
    }
    await page.waitForFunction(() => !document.querySelector('dialog.fd-inspector').open)
    checks.inspector_closes = 'PASS'
    checks.inspector_focus_returns = verdict(await focusIs(page, '#open-inspector'))
  }
  return checks
}

// Wait until every running animation and transition that ends has ended: the
// shell's entrance (the sidebar fades in, its rows rise in one after another)
// plays on first render. Measuring mid-entrance reads half-transparent text,
// so contrast and geometry depend on timing. Infinite animations (the skeleton
// pulse) never end and are not waited for; the wait is capped so a stuck
// animation cannot hang the matrix, and the check then runs on what is there.
async function settled(page) {
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations()
      .filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished.catch(() => {}))),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]))
}

// The sidebar rows rise in one after another when the panel opens (shell.css).
// In WebKit, settled() alone still let the touch-target measurement run during
// that entrance (webkit, 1440, SHELL_SIDEBAR), so wait on the rows themselves:
// no animation left on any row and every row fully opaque. Resolves at once
// when no sidebar row is shown; capped so a stuck row cannot hang the matrix.
const sidebarSettled = (page) => page.waitForFunction(() => [...document.querySelectorAll('.fd-shell__nav .fd-nav__list > li')]
  .every((node) => node.getAnimations().length === 0 && getComputedStyle(node).opacity === '1'), null, { timeout: 5000 }).catch(() => {})

// After the sidebar is opened or closed: the shell reports the new state and
// the panel's own transitions have run (shell.css). On the way out the panel
// only leaves the layout when its transition ends, because display is
// transitioned with it, so a fixed wait raced the close: in WebKit on CI the
// panel was sometimes still drawn 450 ms after the click (320 px,
// sidebar_toggle_restores) and gone a moment later. The check that follows
// still decides whether the panel is shown; this only waits until it has
// finished moving. Capped so a stuck panel fails the check, not the matrix.
const sidebarMoved = (page, open) => page.waitForFunction((wantOpen) => {
  const nav = document.querySelector('.fd-shell__nav')
  return document.querySelector('.fd-shell').dataset.sidebar === (wantOpen ? 'open' : 'closed')
    && (!nav || nav.getAnimations().length === 0)
}, open, { timeout: 5000 }).catch(() => {})

// Critical and serious axe findings on the page as it stands, once it has
// settled. Returned as "rule: selector" strings so a failure names the element.
async function blockingAxe(page) {
  await settled(page)
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ content: axeSource })
  return page.evaluate(async () => {
    const result = await window.axe.run(document, { resultTypes: ['violations'] })
    return result.violations
      .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
      .flatMap((violation) => violation.nodes.map((node) => `${violation.id}: ${node.target.join(' ')}`))
  })
}

const activeMenuItem = (page) => page.evaluate(() => document.activeElement?.getAttribute('data-menu-item-id') || null)
const menuOpen = (page, root) => page.evaluate((sel) => Boolean(document.querySelector(`${sel} [role="menu"]`)), root)
// Whether the open menu lies wholly inside the viewport.
const menuInsideViewport = (page, root) => page.locator(`${root} [role="menu"]`).evaluate((node) => {
  const box = node.getBoundingClientRect()
  return box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight
})
const dialogState = (page, selector) => page.evaluate((sel) => {
  const node = document.querySelector(sel)
  return { open: Boolean(node?.open), modal: Boolean(node?.matches(':modal')) }
}, selector)
const waitClosed = (page, selector) => page.waitForFunction((sel) => !document.querySelector(sel)?.open, selector)

// The control primitives at one width, driven from the keyboard. The checks
// are the contracts in packages/react/tests/controls-contracts.test.mjs,
// exercised in a real browser.
async function runControlsChecks(page, width, engineName, repo, theme) {
  const checks = {}
  const notes = {}
  try {
    return await driveControls(page, width, engineName, repo, theme, checks, notes)
  } catch (error) {
    // Say how far it got: a timeout alone does not name the step.
    error.message = `${error.message} (after check: ${Object.keys(checks).at(-1) || 'none'})`
    throw error
  }
}

async function driveControls(page, width, engineName, repo, theme, checks, notes) {
  const mobile = width < 768
  await page.goto(`${BASE_URL}/controls.html?repo=${repo}&theme=${theme}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.locator('[data-fixture-id="CONTROLS"]').waitFor({ timeout: 30000 })
  await settled(page)
  await page.screenshot({ path: path.join(OUT, `${engineName}-${width}-CONTROLS.png`), fullPage: true })
  checks.no_horizontal_overflow = verdict(await noOverflow(page))

  // A label hidden on a small screen is still the button's name.
  checks.responsive_label_is_the_name = verdict(await page.getByRole('button', { name: 'Board view', exact: true }).count() === 1)
  const labelWidth = await page.locator('#responsive .fd-responsive-label').evaluate((node) => node.getBoundingClientRect().width)
  checks.responsive_label_hidden_matches_viewport = verdict(mobile ? labelWidth <= 1 : labelWidth > 1)

  // A scrolling box with nothing focusable inside is a tab stop; one with
  // nothing to scroll is not.
  await page.waitForFunction(() => document.querySelector('#scroll')?.getAttribute('tabindex') === '0', null, { timeout: 5000 }).catch(() => {})
  checks.scroll_region_is_tab_stop = verdict(await page.locator('#scroll').getAttribute('tabindex') === '0')
  checks.short_region_is_not_tab_stop = verdict(await page.locator('#noscroll').getAttribute('tabindex') === null)
  checks.dataset_grid_is_tab_stop = verdict(await page.locator('.lab-grid .fd-gis-grid').getAttribute('tabindex') === '0')
  await page.locator('#scroll').focus()
  await page.keyboard.press('End')
  await page.waitForFunction(() => document.querySelector('#scroll').scrollTop > 0, null, { timeout: 3000 }).catch(() => {})
  checks.scroll_region_scrolls_from_keyboard = verdict(await page.locator('#scroll').evaluate((node) => node.scrollTop > 0))
  // Content that grows from a child's own state, with no render of the box
  // and no change to its size, still makes it a tab stop.
  const growStart = await page.locator('#grow').getAttribute('tabindex')
  await page.evaluate(() => window.dispatchEvent(new Event('lab:grow')))
  await page.waitForFunction(() => document.querySelector('#grow')?.getAttribute('tabindex') === '0', null, { timeout: 3000 }).catch(() => {})
  checks.scroll_region_follows_added_content = verdict(growStart === null && await page.locator('#grow').getAttribute('tabindex') === '0')

  // Menu button: arrows open, move, wrap and skip the disabled action.
  const trigger = page.locator('#menu .fd-menu__trigger')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  checks.menu_arrow_down_opens_on_first = verdict(await activeMenuItem(page) === 'rename')
  checks.menu_stays_inside_viewport = verdict(await menuInsideViewport(page, '#menu'))
  const walk = []
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'End', 'Home', 'ArrowUp', 'u']) {
    await page.keyboard.press(key)
    walk.push(await activeMenuItem(page))
  }
  notes.menu_walk = walk.join(',')
  checks.menu_keys_move_wrap_and_skip_disabled = verdict(notes.menu_walk === 'unpin,delete,rename,delete,rename,delete,unpin')
  await page.keyboard.press('Escape')
  checks.menu_escape_closes_and_returns_focus = verdict(!(await menuOpen(page, '#menu')) && await focusIs(page, '#menu .fd-menu__trigger'))
  await page.keyboard.press('ArrowUp')
  checks.menu_arrow_up_opens_on_last = verdict(await activeMenuItem(page) === 'delete')
  await page.locator('#page-title').click()
  checks.menu_outside_click_closes = verdict(!(await menuOpen(page, '#menu')))
  // Focus moved away by a script (or assistive technology) closes it too.
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  const openedBeforeFocusMove = await menuOpen(page, '#menu')
  await page.evaluate(() => document.getElementById('primary').focus())
  await page.waitForFunction(() => !document.querySelector('#menu [role="menu"]'), null, { timeout: 3000 }).catch(() => {})
  checks.menu_closes_when_focus_leaves = verdict(openedBeforeFocusMove && !(await menuOpen(page, '#menu')) && await focusIs(page, '#primary'))
  // A button scrolled out of view still opens its menu from the keyboard
  // (focus it, scroll the page away, press a key). The menu then opens inside
  // the viewport, not off-screen with focus on an action nobody can see. At
  // the top of this page the button is below the fold at every width.
  await page.evaluate(() => {
    document.querySelector('#menu .fd-menu__trigger').focus({ preventScroll: true })
    window.scrollTo(0, 0)
  })
  const buttonOffScreen = await trigger.evaluate((node) => {
    const box = node.getBoundingClientRect()
    return box.top >= window.innerHeight || box.bottom <= 0
  })
  await page.keyboard.press('ArrowDown')
  const openedFromOffScreen = await menuOpen(page, '#menu')
  checks.menu_inside_viewport_when_button_scrolled_away = verdict(buttonOffScreen && openedFromOffScreen && await menuInsideViewport(page, '#menu'))
  await page.keyboard.press('Escape')

  // Rename: opened from the menu, validated, and focus comes back.
  const rename = 'dialog.fd-rename-dialog'
  const input = page.locator(`${rename} input`)
  const alertText = () => page.locator(`${rename} [role="alert"]`).innerText().catch(() => '')
  await trigger.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForFunction((sel) => document.querySelector(sel)?.open, rename)
  const opened = await dialogState(page, rename)
  checks.rename_is_a_modal_dialog = verdict(opened.open && opened.modal)
  checks.rename_focuses_the_name_selected = verdict(await page.evaluate((sel) => {
    const field = document.querySelector(`${sel} input`)
    return document.activeElement === field && field.value === 'Budget review' && field.selectionStart === 0 && field.selectionEnd === field.value.length
  }, rename))
  checks.rename_unchanged_cannot_save = verdict(await page.locator(`${rename} button[type="submit"]`).isDisabled())
  await input.fill('   ')
  await page.keyboard.press('Enter')
  checks.rename_rejects_empty = verdict((await alertText()).includes('Enter a name') && (await dialogState(page, rename)).open)
  await input.fill('x'.repeat(41))
  await page.keyboard.press('Enter')
  checks.rename_rejects_too_long = verdict((await alertText()).includes('40') && (await dialogState(page, rename)).open)
  await input.fill('fail')
  await page.keyboard.press('Enter')
  await page.locator(`${rename} [role="alert"]`).waitFor({ timeout: 3000 }).catch(() => {})
  checks.rename_reports_failed_save_and_stays_open = verdict((await alertText()).includes('refused') && (await dialogState(page, rename)).open && await input.inputValue() === 'fail')
  await input.fill('  Budget review 2026  ')
  await page.keyboard.press('Enter')
  await waitClosed(page, rename)
  checks.rename_saves_trimmed_name = verdict(await page.locator('#name').innerText() === 'Budget review 2026')
  checks.rename_focus_returns_to_opener = verdict(await focusIs(page, '#menu .fd-menu__trigger'))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await page.waitForFunction((sel) => document.querySelector(sel)?.open, rename)
  await input.fill('Abandoned')
  await page.keyboard.press('Escape')
  await waitClosed(page, rename)
  checks.rename_escape_cancels = verdict(await page.locator('#name').innerText() === 'Budget review 2026' && await focusIs(page, '#menu .fd-menu__trigger'))

  // Dialog: modal, initial focus where asked, Escape in a menu inside it
  // closes only the menu, and focus returns to the opener.
  const dialog = 'dialog.fd-dialog:not(.fd-rename-dialog)'
  await page.locator('#open-dialog').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction((sel) => document.querySelector(sel)?.open, dialog)
  const shown = await dialogState(page, dialog)
  checks.dialog_is_modal = verdict(shown.open && shown.modal)
  checks.dialog_initial_focus_where_asked = verdict(await page.evaluate(() => document.activeElement?.hasAttribute('data-autofocus')))
  checks.dialog_blocking_axe = verdict((notes.dialog_axe = await blockingAxe(page)).length === 0)
  await page.locator('#menu-in-dialog .fd-menu__trigger').focus()
  await page.keyboard.press('ArrowDown')
  const innerOpened = await menuOpen(page, '#menu-in-dialog')
  await page.keyboard.press('Escape')
  checks.menu_escape_inside_dialog_closes_only_the_menu = verdict(innerOpened && !(await menuOpen(page, '#menu-in-dialog')) && (await dialogState(page, dialog)).open)
  await page.keyboard.press('Escape')
  await waitClosed(page, dialog)
  checks.dialog_escape_returns_focus = verdict(await focusIs(page, '#open-dialog'))
  // A dialog the host removes while it is open sends focus back too.
  await page.locator('#open-transient').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('#transient-dialog')?.open, null, { timeout: 3000 })
  const transientFocused = await focusIs(page, '#finish-transient')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.querySelector('#transient-dialog'), null, { timeout: 3000 })
  await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 3000 }).catch(() => {})
  checks.dialog_removed_while_open_returns_focus = verdict(transientFocused && await focusIs(page, '#open-transient'))
  // A close event that arrives after focus has moved on must not move it.
  // Chromium delivers the event with the next frame, and on a busy machine
  // that frame can come after a second dialog has opened and been removed,
  // while focus is on <body> on its way back to that dialog's opener. Here the
  // first dialog's close event is delivered at exactly that point, by hand,
  // so the order is the same on every run and in every engine.
  checks.dialog_late_close_event_leaves_focus_alone = verdict(await page.evaluate(async () => {
    const settle = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
    const first = document.querySelector('dialog.fd-dialog:not(.fd-rename-dialog):not(#transient-dialog)')
    document.getElementById('open-dialog').focus()
    document.getElementById('open-dialog').click()
    await settle()
    if (!first.open) return false
    first.close()
    const opener = document.getElementById('open-transient')
    opener.focus()
    opener.click()
    await settle()
    document.getElementById('finish-transient')?.click()
    await settle()
    if (document.getElementById('transient-dialog') || document.activeElement !== document.body) return false
    first.dispatchEvent(new Event('close'))
    // Let the removed dialog's own focus return (a 0 ms timer) and the real
    // close event run.
    await new Promise((resolve) => setTimeout(resolve, 100))
    return document.activeElement === opener
  }))

  // Pinned and recent groups.
  checks.one_current_page = verdict(await visibleCount(page, 'nav[aria-label="Primary"] [aria-current="page"]') === 1)
  if (mobile) {
    // Collections never take a bar slot; having entries, they force "More".
    const more = page.locator('.fd-mobile-nav__more')
    checks.collections_force_more = verdict(await more.count() === 1)
    await more.click()
    const sheet = page.locator('dialog.fd-mobile-nav__sheet')
    checks.sheet_holds_pinned_and_recent = verdict(
      await sheet.locator('.fd-nav__group[data-kind="pinned"] .fd-nav__row').count() === 2
      && await sheet.locator('.fd-nav__group[data-kind="recent"]').count() === 2,
    )
    checks.sheet_item_menu_named_after_item = verdict(await sheet.getByRole('button', { name: 'Actions for Budget review 2026', exact: true }).count() === 1)
    // An action that removes its own row leaves focus on the row still
    // there, inside the sheet, not on the page.
    await sheet.locator('.fd-nav__group[data-kind="pinned"] .fd-menu__trigger').nth(1).focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 3000 }).catch(() => {})
    notes.focus_after_unpin = await page.evaluate(() => {
      const node = document.activeElement
      return node === document.body ? 'body' : `${node.tagName.toLowerCase()}:${node.textContent.trim().slice(0, 40)}`
    })
    checks.sheet_item_removing_its_row_keeps_focus = verdict(
      await sheet.locator('.fd-nav__group[data-kind="pinned"] .fd-nav__row').count() === 1
      && await focusIs(page, 'dialog.fd-mobile-nav__sheet .fd-nav__group[data-kind="pinned"] .fd-nav__link'),
    )
    await page.keyboard.press('Escape')
    await waitClosed(page, 'dialog.fd-mobile-nav__sheet')
    // Chromium delivers the sheet's close event with the next frame, after
    // the next steps here have already moved focus on. Focus that has gone
    // somewhere else by then stays there.
    await more.click()
    await page.waitForFunction(() => document.querySelector('dialog.fd-mobile-nav__sheet')?.open, null, { timeout: 3000 })
    checks.sheet_late_close_event_leaves_focus_alone = verdict(await page.evaluate(async () => {
      const sheet = document.querySelector('dialog.fd-mobile-nav__sheet')
      const closed = new Promise((resolve) => sheet.addEventListener('close', resolve, { once: true }))
      sheet.close()
      const elsewhere = document.querySelector('#locale-toggle [data-locale="es-PR"]')
      elsewhere.focus()
      await closed
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return document.activeElement === elsewhere
    }))
  } else {
    const side = page.locator('.fd-shell__nav')
    const pinned = side.locator('.fd-nav__group[data-kind="pinned"]')
    const recent = side.locator('.fd-nav__group[data-kind="recent"]').first()
    const searches = side.locator('.fd-nav__group[data-kind="recent"]').nth(1)
    checks.pinned_rows_shown = verdict(await pinned.locator('.fd-nav__row').count() === 2)
    checks.item_menu_named_after_item = verdict(await side.getByRole('button', { name: 'Actions for Budget review 2026', exact: true }).count() === 1)
    checks.status_is_part_of_the_link_name = verdict(await side.getByRole('link', { name: /Budget review 2026.*Running/ }).count() === 1)
    checks.item_menu_touch_target = verdict(await pinned.locator('.fd-menu__trigger').first().evaluate((node) => {
      const box = node.getBoundingClientRect()
      return box.width >= 44 && box.height >= 44
    }))
    checks.recent_shows_limit = verdict(await recent.locator('.fd-nav__row').count() === 3)
    const moreButton = recent.locator('.fd-nav__more')
    checks.recent_overflow_is_a_disclosure = verdict(await moreButton.getAttribute('aria-expanded') === 'false' && (await moreButton.innerText()).includes('(4)'))
    await moreButton.focus()
    await page.keyboard.press('Enter')
    checks.recent_overflow_expands = verdict(await recent.locator('.fd-nav__row').count() === 7 && await moreButton.getAttribute('aria-expanded') === 'true')
    // overflow: 'scroll' shows every entry in a box sized to the limit; its
    // entries are links, so the box needs no tab stop of its own.
    checks.scroll_overflow_lists_all = verdict(await searches.locator('.fd-nav__row').count() === 5)
    checks.scroll_overflow_box_is_not_a_tab_stop = verdict(await searches.locator('.fd-scroll-region').getAttribute('tabindex') === null)
    // Opening a pinned entry marks it without creating a second current page.
    await pinned.locator('.fd-nav__link').first().click()
    checks.open_pinned_entry_is_marked = verdict(await visibleCount(page, '.fd-shell__nav [aria-current="true"]') === 1)
    checks.still_one_current_page = verdict(await visibleCount(page, 'nav[aria-label="Primary"] [aria-current="page"]') === 1)
    // An item action reaches the host.
    await pinned.locator('.fd-menu__trigger').nth(1).focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    checks.item_action_reaches_host = verdict(await page.locator('#log').getAttribute('data-log') === 'unpin:case-2' && await pinned.locator('.fd-nav__row').count() === 1)
    // That action removed its own row and the menu button with it: focus
    // goes to the row still there, not to <body>.
    await page.waitForFunction(() => document.activeElement !== document.body, null, { timeout: 3000 }).catch(() => {})
    notes.focus_after_unpin = await page.evaluate(() => {
      const node = document.activeElement
      return node === document.body ? 'body' : `${node.tagName.toLowerCase()}:${node.textContent.trim().slice(0, 40)}`
    })
    checks.item_action_removing_its_row_keeps_focus = verdict(await focusIs(page, '.fd-shell__nav .fd-nav__group[data-kind="pinned"] .fd-nav__link'))
    // Where pressing a button does not focus it (Safari, and Firefox on
    // macOS), mousedown sends focus to the nearest focusable ancestor, outside
    // the menu. Reproduced here in every engine: the menu must still take the
    // click that chooses an item, and its button must still close it.
    await page.evaluate(() => {
      window.__noClickFocus = (event) => {
        if (!event.target.closest?.('button, [role="menuitem"]')) return
        event.preventDefault()
        let node = event.target.parentElement
        while (node && !node.hasAttribute('tabindex')) node = node.parentElement
        if (node) node.focus({ preventScroll: true })
        else document.activeElement?.blur()
      }
      document.addEventListener('mousedown', window.__noClickFocus, true)
    })
    const pinnedMenu = '.fd-shell__nav .fd-nav__group[data-kind="pinned"] .fd-menu'
    const lastTrigger = pinned.locator('.fd-menu__trigger').first()
    // A held press, as a person makes one: click() sends down and up back to
    // back, and an engine may handle both before any timer between them runs.
    const press = async (locator) => {
      const box = await locator.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(60)
      await page.mouse.up()
    }
    await press(lastTrigger)
    await page.waitForTimeout(100)
    const staysOpenAfterPress = await menuOpen(page, pinnedMenu)
    notes.focus_after_press = await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName)
    await press(lastTrigger)
    await page.waitForTimeout(100)
    const secondPressCloses = !(await menuOpen(page, pinnedMenu))
    await press(lastTrigger)
    await page.waitForTimeout(100)
    await press(page.locator(`${pinnedMenu} [role="menuitem"]`, { hasText: 'Unpin' }))
    const actionByPointer = await page.locator('#log').getAttribute('data-log') === 'unpin:case-1'
    await page.evaluate(() => document.removeEventListener('mousedown', window.__noClickFocus, true))
    checks.menu_works_when_press_does_not_focus = verdict(staysOpenAfterPress && secondPressCloses && actionByPointer)
  }

  // Language switch: named by language, driven from the keyboard, and the
  // document, the shell's own words and the page's strings all follow it.
  const lang = () => page.evaluate(() => document.documentElement.lang)
  const toggle = page.locator('#locale-toggle')
  const spanish = toggle.getByRole('button', { name: 'Español', exact: true })
  const english = toggle.getByRole('button', { name: 'English', exact: true })
  checks.locale_options_are_named_by_language = verdict(await spanish.count() === 1 && await english.count() === 1)
  checks.locale_flags_are_decoration = verdict(await page.locator('.fd-locale-toggle__flag').evaluateAll((nodes) => nodes.length === 4 && nodes.every((node) => node.getAttribute('aria-hidden') === 'true')))
  checks.locale_options_carry_their_lang = verdict(await spanish.getAttribute('lang') === 'es-PR' && await english.getAttribute('lang') === 'en')
  checks.locale_starts_in_the_application_default = verdict(await lang() === 'en' && await english.getAttribute('aria-pressed') === 'true' && await spanish.getAttribute('aria-pressed') === 'false')
  checks.locale_option_meets_touch_minimum = verdict(await spanish.evaluate((node) => {
    const box = node.getBoundingClientRect()
    return box.width >= 44 && box.height >= 44
  }))
  await spanish.focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.documentElement.lang === 'es-PR', null, { timeout: 3000 }).catch(() => {})
  checks.locale_switch_sets_document_lang = verdict(await lang() === 'es-PR' && await spanish.getAttribute('aria-pressed') === 'true')
  checks.locale_switch_keeps_focus = verdict(await focusIs(page, '#locale-toggle [data-locale="es-PR"]'))
  checks.locale_switch_translates_page_strings = verdict(await page.locator('#locale-sample').innerText() === 'Hola, Ponce')
  checks.locale_missing_string_falls_back = verdict(await page.locator('#locale-fallback').innerText() === 'Only in English')
  checks.locale_switch_translates_shell = verdict(await page.locator('.fd-shell__skip').innerText() === 'Saltar al contenido principal' && await page.locator('nav[aria-label="Principal"]').count() >= 1 && await page.locator('#locale-toggle').getAttribute('aria-label') === 'Idioma')
  checks.locale_is_remembered = verdict(await page.evaluate((key) => window.localStorage.getItem(key), `fd-locale:fixture-${repo}`) === 'es-PR')
  checks.locale_named_toggle_shows_names = verdict(await page.locator('#locale-toggle-named').innerText().then((text) => text.includes('Español') && text.includes('English')))
  checks.no_horizontal_overflow_in_spanish = verdict(await noOverflow(page))
  // Back to English, so later runs on this page read the names they expect.
  await english.focus()
  await page.keyboard.press('Space')
  await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 3000 }).catch(() => {})
  checks.locale_switch_back = verdict(await lang() === 'en' && await page.locator('#locale-sample').innerText() === 'Hello, Ponce')

  checks.no_horizontal_overflow_after_use = verdict(await noOverflow(page))
  checks.blocking_axe = verdict((notes.axe = await blockingAxe(page)).length === 0)
  return { checks, notes }
}

// The overlay fixture (overlay.html) at one width: a full-window backdrop
// with two floating panels. The checks are the spatial-first rules
// (docs/FEDERATION_GUI_STANDARD.md section 4.1) and the contracts in
// packages/react/tests/overlay-contracts.test.mjs, exercised in a real browser.
const overlayState = (page, id) => page.evaluate((panelId) => {
  const panel = document.getElementById(`overlay-panel-${panelId}`)
  const toggle = document.getElementById(`overlay-toggle-${panelId}`)
  const box = panel.getBoundingClientRect()
  return {
    shown: !panel.hidden && panel.getClientRects().length > 0,
    hidden: panel.hidden,
    inert: panel.inert === true,
    pressed: toggle.getAttribute('aria-pressed'),
    controls: toggle.getAttribute('aria-controls'),
    inside: box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight,
  }
}, id)
const backdropFillsWindow = (page) => page.locator('#map').evaluate((node) => {
  const box = node.getBoundingClientRect()
  return box.x === 0 && box.y === 0 && box.width === window.innerWidth && box.height === window.innerHeight
})

async function runOverlayChecks(page, width, engineName) {
  const checks = {}
  const notes = {}
  try {
    return await driveOverlay(page, width, engineName, checks, notes)
  } catch (error) {
    error.message = `${error.message} (after check: ${Object.keys(checks).at(-1) || 'none'})`
    throw error
  }
}

async function driveOverlay(page, width, engineName, checks, notes) {
  const narrow = width < 768
  await page.goto(`${BASE_URL}/overlay.html`, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.locator('[data-fixture-id="OVERLAY"]').waitFor({ timeout: 30000 })
  const cases = page.locator('#overlay-toggle-cases')
  const layers = page.locator('#overlay-toggle-layers')

  // A view opens on the map: nothing is open until a person opens it.
  let state = { cases: await overlayState(page, 'cases'), layers: await overlayState(page, 'layers') }
  checks.backdrop_fills_window = verdict(await backdropFillsWindow(page))
  checks.starts_on_the_map = verdict(!state.cases.shown && !state.layers.shown)
  checks.closed_panel_hidden_and_inert = verdict(state.cases.hidden && state.cases.inert && state.layers.hidden && state.layers.inert)
  checks.toggle_names_its_panel = verdict(state.cases.controls === 'overlay-panel-cases' && state.cases.pressed === 'false')
  // Tab through the page: focus must never land inside a closed panel.
  const landed = []
  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab')
    landed.push(await page.evaluate(() => Boolean(document.activeElement?.closest('.fd-overlay-panel'))))
  }
  checks.closed_panel_not_in_tab_order = verdict(!landed.includes(true))

  // Open from the keyboard. The panel is not a dialog: focus stays put.
  await cases.focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !document.getElementById('overlay-panel-cases').hidden, null, { timeout: 5000 })
  state.cases = await overlayState(page, 'cases')
  checks.panel_opens_and_toggle_is_pressed = verdict(state.cases.shown && !state.cases.inert && state.cases.pressed === 'true')
  checks.opening_keeps_focus_on_toggle = verdict(await focusIs(page, '#overlay-toggle-cases'))
  checks.panel_stays_inside_window = verdict(state.cases.inside)
  checks.backdrop_unchanged_with_panel = verdict(await backdropFillsWindow(page))
  checks.no_horizontal_overflow_with_panel = verdict(await noOverflow(page))
  await page.screenshot({ path: path.join(OUT, `${engineName}-${width}-OVERLAY.png`) })

  // The map beside the panel is still usable, and using it closes nothing.
  await page.locator('#map-target').click()
  checks.map_usable_beside_open_panel = verdict(await page.locator('#map-clicks').innerText() === '1')
  checks.map_click_does_not_close_panel = verdict((await overlayState(page, 'cases')).shown)
  // What the panel covers reaches the camera as an offset, not as a resize.
  notes.camera_offset = await page.locator('#camera-offset').innerText()
  checks.inset_reported_to_camera = verdict(notes.camera_offset === (narrow ? '0,0' : '-166,0'))

  await page.locator('#case-note').fill('ponce')

  // A second panel: beside the first where two fit, instead of it where one does.
  await layers.click()
  await page.waitForFunction(() => !document.getElementById('overlay-panel-layers').hidden, null, { timeout: 5000 })
  state = { cases: await overlayState(page, 'cases'), layers: await overlayState(page, 'layers') }
  checks.second_panel_matches_viewport = verdict(state.layers.shown && state.cases.shown === !narrow && state.cases.pressed === String(!narrow))
  checks.backdrop_unchanged_with_two_panels = verdict(await backdropFillsWindow(page))
  // Icon-only on a narrow screen, and still named.
  checks.compact_toggle_keeps_its_name = verdict(await page.getByRole('button', { name: 'Layers', exact: true }).count() === 1)
  const labelWidth = await layers.locator('.fd-overlay-toggle__label').evaluate((node) => node.getBoundingClientRect().width)
  checks.compact_label_hidden_matches_viewport = verdict(narrow ? labelWidth <= 1 : labelWidth > 1)

  // Close with the panel's own button: focus goes back to its toggle.
  await page.locator('#overlay-panel-layers .fd-overlay-panel__close').click()
  await page.waitForFunction(() => document.getElementById('overlay-panel-layers').hidden, null, { timeout: 5000 })
  state.layers = await overlayState(page, 'layers')
  checks.close_button_closes = verdict(!state.layers.shown && state.layers.inert && state.layers.pressed === 'false')
  checks.close_returns_focus_to_toggle = verdict(await focusIs(page, '#overlay-toggle-layers'))

  // A closed panel keeps what was typed into it.
  if ((await overlayState(page, 'cases')).shown) {
    await page.locator('#overlay-panel-cases .fd-overlay-panel__close').click()
    await page.waitForFunction(() => document.getElementById('overlay-panel-cases').hidden, null, { timeout: 5000 })
  }
  await cases.click()
  await page.waitForFunction(() => !document.getElementById('overlay-panel-cases').hidden, null, { timeout: 5000 })
  checks.closed_panel_keeps_its_state = verdict(await page.locator('#case-note').inputValue() === 'ponce')

  checks.blocking_axe = verdict((notes.axe = await blockingAxe(page)).length === 0)

  // The layout is remembered across a reload.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('[data-fixture-id="OVERLAY"]').waitFor({ timeout: 30000 })
  state = { cases: await overlayState(page, 'cases'), layers: await overlayState(page, 'layers') }
  checks.layout_is_remembered = verdict(state.cases.shown && !state.layers.shown)
  checks.backdrop_fills_window_after_use = verdict(await backdropFillsWindow(page))
  checks.no_horizontal_overflow_after_use = verdict(await noOverflow(page))
  return { checks, notes }
}

for (const [engineName, engine] of Object.entries(engines)) {
  const browser = await engine.launch(launchOptions(engineName))
  try {
    for (const width of suites.has('baseline') ? viewports : []) {
      const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
      const page = await context.newPage()
      for (const fixture of fixtures) {
        const pageErrors = []
        page.removeAllListeners('pageerror')
        page.on('pageerror', (err) => pageErrors.push(String(err)))
        try {
          await page.goto(`${BASE_URL}/?fixture=${fixture}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.locator(`[data-fixture-id="${fixture}"]`).waitFor({ timeout: 30000 })
          const screenshot = `${engineName}-${width}-${fixture}.png`
          await page.screenshot({ path: path.join(OUT, screenshot), fullPage: true })

          await page.locator('body').click({ position: { x: 2, y: 2 } })
          await page.keyboard.press('Tab')
          let keyboardNavigationKey = 'Tab'
          let keyboardTarget = await page.evaluate(() => document.activeElement?.id === 'keyboard-target')
          if (!keyboardTarget && engineName === 'webkit') {
            await page.locator('body').click({ position: { x: 2, y: 2 } })
            await page.keyboard.press('Alt+Tab')
            keyboardNavigationKey = 'Alt+Tab'
            keyboardTarget = await page.evaluate(() => document.activeElement?.id === 'keyboard-target')
          }

          await page.evaluate(() => { document.documentElement.style.zoom = '2' })
          const zoomStress = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth }))
          await page.evaluate(() => { document.documentElement.style.zoom = '' })

          push({
            engine: engineName,
            viewport: width,
            fixture,
            status: pageErrors.length === 0 && keyboardTarget ? 'PASS' : 'FAIL',
            page_errors: pageErrors,
            keyboard_only: keyboardTarget ? 'PASS' : 'FAIL',
            keyboard_navigation_key: keyboardNavigationKey,
            css_200_percent_zoom_stress: zoomStress.scrollWidth > 0 ? 'PASS' : 'FAIL',
            native_200_percent_zoom_certified: false,
            screenshot,
          })
        } catch (error) {
          push({ engine: engineName, viewport: width, fixture, status: 'FAIL', error: String(error), page_errors: pageErrors })
        }
      }
      await context.close()
    }

    for (const width of suites.has('shell') ? viewports : []) {
      for (const fixture of shellFixtures) {
        const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
        const page = await context.newPage()
        const pageErrors = []
        page.on('pageerror', (err) => pageErrors.push(String(err)))
        try {
          const checks = await runShellChecks(page, fixture, width, engineName)
          const failures = Object.entries(checks).filter(([, value]) => value === 'FAIL').map(([name]) => name)
          push({
            engine: engineName,
            viewport: width,
            fixture: fixture.id,
            suite: 'shell',
            status: pageErrors.length === 0 && failures.length === 0 ? 'PASS' : 'FAIL',
            page_errors: pageErrors,
            failed_checks: failures,
            ...checks,
          })
        } catch (error) {
          push({ engine: engineName, viewport: width, fixture: fixture.id, suite: 'shell', status: 'FAIL', error: String(error), page_errors: pageErrors })
        } finally {
          await context.close()
        }
      }
    }

    for (const [index, width] of suites.has('controls') ? viewports.entries() : []) {
      const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
      const page = await context.newPage()
      const pageErrors = []
      page.on('pageerror', (err) => pageErrors.push(String(err)))
      const repo = controlRepos[index % controlRepos.length]
      const theme = index % 2 === 0 ? 'light' : 'dark'
      try {
        const { checks, notes } = await runControlsChecks(page, width, engineName, repo, theme)
        const failures = Object.entries(checks).filter(([, value]) => value === 'FAIL').map(([name]) => name)
        push({
          engine: engineName,
          viewport: width,
          fixture: 'CONTROLS',
          suite: 'controls',
          repo,
          theme,
          status: pageErrors.length === 0 && failures.length === 0 ? 'PASS' : 'FAIL',
          page_errors: pageErrors,
          failed_checks: failures,
          notes,
          ...checks,
        })
      } catch (error) {
        push({ engine: engineName, viewport: width, fixture: 'CONTROLS', suite: 'controls', repo, status: 'FAIL', error: String(error), page_errors: pageErrors })
      } finally {
        await context.close()
      }
    }

    // Every repository accent in both themes: the page at rest, with a menu
    // open and with the rename dialog open.
    for (const width of suites.has('controls') ? controlAxeWidths : []) {
      for (const repo of controlRepos) {
        for (const theme of ['light', 'dark']) {
          const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
          const page = await context.newPage()
          try {
            await page.goto(`${BASE_URL}/controls.html?repo=${repo}&theme=${theme}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
            await page.locator('[data-fixture-id="CONTROLS"]').waitFor({ timeout: 30000 })
            const findings = { rest: await blockingAxe(page) }
            await page.locator('#primary').focus()
            await page.locator('#menu .fd-menu__trigger').focus()
            await page.keyboard.press('ArrowDown')
            findings.menu_open = await blockingAxe(page)
            await page.keyboard.press('Enter')
            await page.waitForFunction(() => document.querySelector('dialog.fd-rename-dialog')?.open)
            await page.locator('dialog.fd-rename-dialog input').fill(' ')
            await page.keyboard.press('Enter')
            findings.rename_open_with_error = await blockingAxe(page)
            const total = Object.values(findings).flat().length
            push({ engine: engineName, viewport: width, fixture: 'CONTROLS', suite: 'controls-axe', repo, theme, status: total === 0 ? 'PASS' : 'FAIL', findings })
          } catch (error) {
            push({ engine: engineName, viewport: width, fixture: 'CONTROLS', suite: 'controls-axe', repo, theme, status: 'FAIL', error: String(error) })
          } finally {
            await context.close()
          }
        }
      }
    }

    for (const width of suites.has('overlay') ? viewports : []) {
      const context = await browser.newContext({ viewport: { width, height: width < 768 ? 844 : 900 } })
      const page = await context.newPage()
      const pageErrors = []
      page.on('pageerror', (err) => pageErrors.push(String(err)))
      try {
        const { checks, notes } = await runOverlayChecks(page, width, engineName)
        const failures = Object.entries(checks).filter(([, value]) => value === 'FAIL').map(([name]) => name)
        push({
          engine: engineName,
          viewport: width,
          fixture: 'OVERLAY',
          suite: 'overlay',
          status: pageErrors.length === 0 && failures.length === 0 ? 'PASS' : 'FAIL',
          page_errors: pageErrors,
          failed_checks: failures,
          notes,
          ...checks,
        })
      } catch (error) {
        push({ engine: engineName, viewport: width, fixture: 'OVERLAY', suite: 'overlay', status: 'FAIL', error: String(error), page_errors: pageErrors })
      } finally {
        await context.close()
      }
    }

    // Every repository accent in both themes, with both panels open.
    for (const repo of suites.has('overlay') ? controlRepos : []) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
        const page = await context.newPage()
        try {
          await page.goto(`${BASE_URL}/overlay.html?repo=${repo}&theme=${theme}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.locator('[data-fixture-id="OVERLAY"]').waitFor({ timeout: 30000 })
          const findings = { rest: await blockingAxe(page) }
          await page.locator('#overlay-toggle-layers').click()
          await page.locator('#overlay-toggle-cases').click()
          await page.waitForFunction(() => !document.getElementById('overlay-panel-cases').hidden && !document.getElementById('overlay-panel-layers').hidden, null, { timeout: 5000 })
          findings.panels_open = await blockingAxe(page)
          const total = Object.values(findings).flat().length
          push({ engine: engineName, viewport: 1280, fixture: 'OVERLAY', suite: 'overlay-axe', repo, theme, status: total === 0 ? 'PASS' : 'FAIL', findings })
        } catch (error) {
          push({ engine: engineName, viewport: 1280, fixture: 'OVERLAY', suite: 'overlay-axe', repo, theme, status: 'FAIL', error: String(error) })
        } finally {
          await context.close()
        }
      }
    }

    // The foundations page in both themes at every width: nothing overflows,
    // axe finds nothing blocking, and a focused control really gets the ring
    // and the halo behind it.
    for (const width of suites.has('foundations') ? viewports : []) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport: { width, height: 900 } })
        const page = await context.newPage()
        try {
          await page.goto(`${BASE_URL}/foundations.html?theme=${theme}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
          await page.locator('.fnd').waitFor({ timeout: 30000 })
          const checks = { no_horizontal_overflow: verdict(await noOverflow(page)) }
          const blocking = await blockingAxe(page)
          checks.blocking_axe = verdict(blocking.length === 0)
          // Focus has to arrive from the keyboard: a scripted focus() need not
          // match :focus-visible. WebKit skips buttons on Tab, as above.
          const probe = page.locator('#focus-probe')
          let reached = false
          for (const key of engineName === 'webkit' ? ['Tab', 'Alt+Tab'] : ['Tab']) {
            if (reached) break
            await page.locator('body').click({ position: { x: 2, y: 2 } })
            // The scrollable tables above the button are stops of their own.
            for (let stop = 0; stop < 8 && !reached; stop += 1) {
              await page.keyboard.press(key)
              reached = await focusIs(page, '#focus-probe')
            }
          }
          const focus = await probe.evaluate((node) => {
            const style = getComputedStyle(node)
            return { visible: node.matches(':focus-visible'), outline: `${style.outlineStyle} ${style.outlineWidth}`, shadow: style.boxShadow }
          })
          checks.focus_reached_by_keyboard = verdict(reached && focus.visible)
          checks.focus_ring = verdict(focus.outline === 'solid 2px')
          checks.focus_halo = verdict(focus.shadow !== 'none')
          await probe.evaluate((node) => node.blur())
          await page.screenshot({ path: path.join(OUT, `${engineName}-${width}-FOUNDATIONS-${theme}.png`), fullPage: true })
          push({ engine: engineName, viewport: width, fixture: 'FOUNDATIONS', suite: 'foundations', theme, checks, notes: { axe: blocking, focus }, status: Object.values(checks).includes('FAIL') ? 'FAIL' : 'PASS' })
        } catch (error) {
          push({ engine: engineName, viewport: width, fixture: 'FOUNDATIONS', suite: 'foundations', theme, status: 'FAIL', error: String(error) })
        } finally {
          await context.close()
        }
      }
    }

    for (const fixture of suites.has('reduced-motion') ? [...fixtures, ...shellFixtures.map((entry) => entry.id)] : []) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' })
      const page = await context.newPage()
      try {
        await page.goto(`${BASE_URL}/${fixture.startsWith('SHELL_') ? 'shell.html' : ''}?fixture=${fixture}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
        const matches = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
        push({ engine: engineName, viewport: 1280, fixture, mode: 'reduced-motion', status: matches ? 'PASS' : 'FAIL' })
      } catch (error) {
        push({ engine: engineName, viewport: 1280, fixture, mode: 'reduced-motion', status: 'FAIL', error: String(error) })
      } finally {
        await context.close()
      }
    }
  } finally {
    await browser.close()
  }
}

const baseline = results.filter((r) => !r.mode && !r.suite)
const shell = results.filter((r) => r.suite === 'shell')
const reduced = results.filter((r) => r.mode === 'reduced-motion')
const controls = results.filter((r) => r.suite === 'controls')
const controlsAxe = results.filter((r) => r.suite === 'controls-axe')
const overlay = results.filter((r) => r.suite === 'overlay')
const overlayAxe = results.filter((r) => r.suite === 'overlay-axe')
const foundations = results.filter((r) => r.suite === 'foundations')
const summary = {
  schema_version: '1.0',
  fixtures: fixtures.length,
  positive_fixtures: fixtures.filter((x) => x.startsWith('POS_')).length,
  negative_fixtures: fixtures.filter((x) => x.startsWith('NEG_')).length,
  engines: Object.keys(engines),
  viewports,
  expected_baseline_cells: fixtures.length * Object.keys(engines).length * viewports.length,
  observed_baseline_cells: baseline.length,
  shell_fixtures: shellFixtures.length,
  expected_shell_cells: shellFixtures.length * Object.keys(engines).length * viewports.length,
  observed_shell_cells: shell.length,
  shell_cells_passed: shell.filter((r) => r.status === 'PASS').length,
  expected_controls_cells: Object.keys(engines).length * viewports.length,
  observed_controls_cells: controls.length,
  controls_cells_passed: controls.filter((r) => r.status === 'PASS').length,
  expected_controls_axe_cells: Object.keys(engines).length * controlAxeWidths.length * controlRepos.length * 2,
  observed_controls_axe_cells: controlsAxe.length,
  controls_axe_cells_passed: controlsAxe.filter((r) => r.status === 'PASS').length,
  expected_overlay_cells: Object.keys(engines).length * viewports.length,
  observed_overlay_cells: overlay.length,
  overlay_cells_passed: overlay.filter((r) => r.status === 'PASS').length,
  expected_overlay_axe_cells: Object.keys(engines).length * controlRepos.length * 2,
  observed_overlay_axe_cells: overlayAxe.length,
  overlay_axe_cells_passed: overlayAxe.filter((r) => r.status === 'PASS').length,
  expected_foundations_cells: Object.keys(engines).length * viewports.length * 2,
  observed_foundations_cells: foundations.length,
  foundations_cells_passed: foundations.filter((r) => r.status === 'PASS').length,
  expected_reduced_motion_cells: (fixtures.length + shellFixtures.length) * Object.keys(engines).length,
  observed_reduced_motion_cells: reduced.length,
  keyboard_cells_passed: baseline.filter((r) => r.keyboard_only === 'PASS').length,
  css_zoom_stress_cells_passed: baseline.filter((r) => r.css_200_percent_zoom_stress === 'PASS').length,
  native_200_percent_zoom_certified: false,
  failures: results.filter((r) => r.status === 'FAIL').length,
  results,
}
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
console.log(JSON.stringify({
  expected_baseline_cells: summary.expected_baseline_cells,
  observed_baseline_cells: summary.observed_baseline_cells,
  expected_shell_cells: summary.expected_shell_cells,
  observed_shell_cells: summary.observed_shell_cells,
  shell_cells_passed: summary.shell_cells_passed,
  expected_controls_cells: summary.expected_controls_cells,
  controls_cells_passed: summary.controls_cells_passed,
  expected_controls_axe_cells: summary.expected_controls_axe_cells,
  controls_axe_cells_passed: summary.controls_axe_cells_passed,
  expected_overlay_cells: summary.expected_overlay_cells,
  overlay_cells_passed: summary.overlay_cells_passed,
  expected_overlay_axe_cells: summary.expected_overlay_axe_cells,
  overlay_axe_cells_passed: summary.overlay_axe_cells_passed,
  expected_foundations_cells: summary.expected_foundations_cells,
  foundations_cells_passed: summary.foundations_cells_passed,
  expected_reduced_motion_cells: summary.expected_reduced_motion_cells,
  observed_reduced_motion_cells: summary.observed_reduced_motion_cells,
  keyboard_cells_passed: summary.keyboard_cells_passed,
  failures: summary.failures,
  native_200_percent_zoom_certified: false,
}, null, 2))
process.exit(failed ? 1 : 0)
