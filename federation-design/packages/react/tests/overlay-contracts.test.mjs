// Source contracts for the overlay components (FEDERATION_GUI_STANDARD.md
// section 4.1). As with the shell, components are not rendered here (the
// package has no JSX transform); they are rendered and driven in a browser by
// fixture-lab/tests/runtime-matrix.mjs. These tests pin the decisions a
// refactor must not lose.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { BUNDLED_STYLES, designRoot, pkgRoot, publicExports, stylePath } from '../scripts/sources.mjs'

const dir = join(pkgRoot, 'src', 'overlay')
const files = Object.fromEntries(readdirSync(dir).sort().map((name) => [name, readFileSync(join(dir, name), 'utf8')]))
const all = Object.values(files).join('\n')
const css = readFileSync(stylePath('overlay.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const tokens = JSON.parse(readFileSync(join(designRoot, 'tokens', 'federation.tokens.json'), 'utf8'))
const snapshot = JSON.parse(readFileSync(join(pkgRoot, 'api-snapshot.json'), 'utf8'))

const surface = [
  'FederationOverlayPanel', 'FederationOverlayToggle', 'useFederationOverlayLayout',
  'federationOverlayPanelId', 'federationOverlayToggleId',
  'FEDERATION_NO_INSETS', 'federationInsetOffset', 'federationInsetPadding',
]

// Frozen in 0.6.0, once ovnis-pr and skywatcher-pr ran on a release that carried
// them (ADR 0020, decision 5). A frozen name cannot be removed or renamed in 0.x.
test('the overlay exports exactly its documented surface, all of it frozen', () => {
  const exported = publicExports()
  for (const name of surface) {
    assert.ok(exported.has(name), `${name} is not exported`)
    assert.ok(snapshot.exports.includes(name), `${name} is not in the frozen API snapshot`)
    assert.ok(!(snapshot.unfrozenExports || []).includes(name), `${name} is still listed as unfrozen`)
  }
  for (const internal of ['readOverlayLayout', 'writeOverlayLayout', 'openOverlay', 'closeOverlay', 'toggleOverlay', 'limitOverlays', 'cx']) {
    assert.ok(!exported.has(internal), `${internal} leaked into the public API`)
  }
})

test('the overlay depends on React and this package only, and knows no map engine', () => {
  const imports = [...all.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1])
  for (const source of imports) assert.ok(source === 'react' || source.startsWith('./') || source === '../controls/util.js', `unexpected import: ${source}`)
  assert.doesNotMatch(all, /maplibre|leaflet|mapbox|cesium|openlayers/i)
  assert.doesNotMatch(all, /forwardRef|\buse\(|useActionState|useOptimistic/, 'must run on React 18')
  for (const name of ['layout.js', 'insets.js']) assert.doesNotMatch(files[name], /from\s+'react'|<[A-Za-z]/, `${name} must stay free of React and JSX`)
})

test('a panel is a labelled section, never a dialog', () => {
  const panel = files['OverlayPanel.jsx']
  assert.match(panel, /<section\b/)
  assert.match(panel, /aria-labelledby=\{titleId\}/)
  assert.match(panel, /<h2 className="fd-overlay-panel__title" id=\{titleId\}>/)
  assert.doesNotMatch(all, /<dialog|showModal|role="dialog"|aria-modal/)
  assert.match(panel, /requires an id/)
  assert.match(panel, /requires a title/)
})

test('a closed panel stays mounted but is hidden and inert, in React 18 and 19', () => {
  const panel = files['OverlayPanel.jsx']
  assert.match(panel, /hidden=\{!open\}/)
  assert.match(panel, /inert=\{open \? undefined : INERT_ON\}/)
  assert.match(panel, /const INERT_ON = Number\.parseInt\(React\.version, 10\) >= 19 \? true : ''/)
  assert.match(panel, /keepMounted = true/)
  assert.match(panel, /\{open \|\| keepMounted \? children : null\}/)
  assert.match(css, /\.fd-overlay-panel\[hidden\] \{ display: none; \}/)
})

test('host props cannot replace the id, the state or the accessibility wiring', () => {
  // Spread first, so everything the component sets wins.
  assert.match(files['OverlayPanel.jsx'], /<section\s+\{\.\.\.props\}\s+ref=\{panelRef\}\s+id=\{panelId\}/)
  assert.match(files['OverlayToggle.jsx'], /type="button"\s+\{\.\.\.props\}\s+id=\{federationOverlayToggleId\(id\)\}/)
})

test('closing a panel returns focus to its toggle, and the close button is named', () => {
  const panel = files['OverlayPanel.jsx']
  assert.match(panel, /onClose\?\.\(\)\s+document\.getElementById\(federationOverlayToggleId\(id\)\)\?\.focus\(\)/)
  assert.match(panel, /closeLabel = 'Close panel'/)
  assert.match(panel, /aria-label=\{closeLabel\}/)
  assert.match(panel, /<span aria-hidden="true">×<\/span>/)
})

test('a toggle says which panel it controls and whether it is shown', () => {
  const toggle = files['OverlayToggle.jsx']
  assert.match(toggle, /aria-pressed=\{open\}/)
  assert.match(toggle, /aria-controls=\{federationOverlayPanelId\(id\)\}/)
  assert.match(toggle, /requires a label/)
  // Compact hides the label visually only, and only when there is an icon to show instead.
  assert.match(toggle, /data-compact=\{compact && Icon \? 'true' : undefined\}/)
  assert.match(css, /\.fd-overlay-toggle\[data-compact="true"\] > \.fd-overlay-toggle__label \{[^}]*clip-path: inset\(50%\)/)
  assert.doesNotMatch(css, /\.fd-overlay-toggle__label[^{]*\{[^}]*display:\s*none/)
  assert.match(css, /\.fd-overlay-toggle\[aria-pressed="true"\] \{[^}]*box-shadow:/, 'pressed must not rely on colour alone')
})

test('panel and toggle ids are the ones the three applications already use', () => {
  assert.match(files['OverlayPanel.jsx'], /federationOverlayPanelId = \(id\) => `overlay-panel-\$\{id\}`/)
  assert.match(files['OverlayPanel.jsx'], /federationOverlayToggleId = \(id\) => `overlay-toggle-\$\{id\}`/)
})

test('overlay.css ships in the bundle, after the file that defines its tokens', () => {
  assert.ok(BUNDLED_STYLES.indexOf('overlay.css') > BUNDLED_STYLES.indexOf('shell.css'))
  assert.match(readFileSync(stylePath('federation.css'), 'utf8'), /@import "\.\/shell\.css";\n@import "\.\/overlay\.css";/)
})

test('the frame lets the pointer through to the map; only overlays take it', () => {
  assert.match(css, /\.fd-overlay-frame \{[^}]*inset: 0;[^}]*pointer-events: none;/)
  assert.match(css, /\.fd-overlay-frame > \* \{ pointer-events: auto; \}/)
})

test('overlay.css takes its layer and sizes from tokens and scopes every rule', () => {
  assert.equal(tokens.layering.overlay, 30)
  assert.match(css, /\.fd-overlay-panel \{[^}]*z-index: var\(--fd-layer-overlay\)/)
  assert.match(css, /width: min\(var\(--fd-layout-overlay-panel\), calc\(100% - 2 \* var\(--fd-layout-overlay-gap\)\)\)/)
  for (const match of css.matchAll(/z-index:\s*([^;]+);/g)) assert.match(match[1], /^var\(--fd-layer-[a-z-]+\)$/, `raw z-index: ${match[1]}`)
  assert.doesNotMatch(css, /@media/, 'an overlay follows its container, not the viewport')
  assert.doesNotMatch(css, /:root|--fd-[a-z-]+:\s/, 'overlay.css declares no custom property')
  const selectors = css.split('}').map((rule) => rule.split('{')[0].trim()).filter(Boolean)
  for (const selector of selectors) assert.match(selector, /^\.fd-overlay-(frame|panel|toggle)/, `unscoped selector: ${selector}`)
})
