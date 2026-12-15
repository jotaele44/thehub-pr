import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { designRoot, pkgRoot, publicExports, readBundledCss } from './sources.mjs'

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'))
const pkg = readJson(join(pkgRoot, 'package.json'))
const snapshot = readJson(join(pkgRoot, 'api-snapshot.json'))
const tokens = readJson(join(designRoot, 'tokens', 'federation.tokens.json'))
const schema = readJson(join(designRoot, 'tokens', 'federation.tokens.schema.json'))
const harness = readJson(join(designRoot, 'test-harness', 'test-harness.contract.json'))
const indexSource = readFileSync(join(pkgRoot, 'src', 'index.jsx'), 'utf8')
const css = readBundledCss()

function fail(message) { console.error(`[verify] ${message}`); process.exitCode = 1 }
function requireCondition(condition, message) { if (!condition) fail(message) }

requireCondition(pkg.version === snapshot.packageVersion, 'package version and API snapshot version differ')
requireCondition(tokens.version === '2.0.0', 'token version must be 2.0.0')
requireCondition(schema.properties?.version?.const === tokens.version, 'token schema version does not match token source')
requireCondition(Array.isArray(snapshot.exports) && snapshot.exports.length >= 30, 'API snapshot is unexpectedly small')
requireCondition(harness.viewports.length === 6, 'test harness must define six certified viewports')
requireCondition(harness.states.includes('offline') && harness.states.includes('filtered_empty'), 'test harness state matrix is incomplete')

// The snapshot is checked against what the package really exports, in both
// directions: a frozen name that is gone is a break, and a new export has to
// be either frozen or explicitly declared not yet frozen. Before this, only
// index.jsx and semantics.js were searched (as substrings), so everything
// re-exported from a subdirectory was invisible to the API contract.
const actualExports = publicExports()
const frozen = new Set(snapshot.exports)
const unfrozen = new Set(snapshot.unfrozenExports || [])
for (const symbol of frozen) {
  requireCondition(actualExports.has(symbol), `API snapshot symbol is not exported by the package: ${symbol}`)
  requireCondition(!unfrozen.has(symbol), `API snapshot lists ${symbol} as both frozen and unfrozen`)
}
for (const symbol of unfrozen) {
  requireCondition(actualExports.has(symbol), `unfrozenExports names something the package does not export: ${symbol}`)
}
for (const symbol of actualExports) {
  requireCondition(frozen.has(symbol) || unfrozen.has(symbol), `export is missing from api-snapshot.json (add it to exports, or to unfrozenExports): ${symbol}`)
}

for (const fragment of ['role={role}', 'aria-live={live}', 'aria-busy={busy || undefined}', 'requires label or aria-label']) {
  requireCondition(indexSource.includes(fragment), `accessibility contract missing: ${fragment}`)
}
for (const fragment of ['prefers-reduced-motion: reduce', 'animation-duration:.01ms!important', 'transition-duration:.01ms!important', 'scroll-behavior:auto!important']) {
  requireCondition(css.includes(fragment), `reduced-motion contract missing: ${fragment}`)
}
for (const className of ['.fd-button', '.fd-icon-button', '.fd-badge', '.fd-source-badge', '.fd-state', '.fd-stat-card', '.fd-shell', '.fd-nav', '.fd-mobile-nav', '.fd-inspector', '.fd-status-bar', '.fd-overlay-frame', '.fd-overlay-panel', '.fd-overlay-toggle']) {
  requireCondition(css.includes(className), `required CSS primitive missing: ${className}`)
}

function rgb(hex) {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}
function luminance(hex) {
  const channel = rgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2]
}
function contrast(a, b) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

for (const [themeName, surface] of Object.entries({ light: tokens.semantic.light, dark: tokens.semantic.dark })) {
  for (const textKey of ['textPrimary', 'textSecondary']) {
    const ratio = contrast(surface[textKey], surface.background)
    requireCondition(ratio >= 4.5, `${themeName}.${textKey} contrast ${ratio.toFixed(2)} is below 4.5`)
  }
}
for (const [name, token] of Object.entries(tokens.semantic.statusRoles)) {
  const light = contrast(token.foreground, token.background)
  const dark = contrast(token.foregroundDark, token.backgroundDark)
  requireCondition(light >= 4.5, `statusRoles.${name} light contrast ${light.toFixed(2)} is below 4.5`)
  requireCondition(dark >= 4.5, `statusRoles.${name} dark contrast ${dark.toFixed(2)} is below 4.5`)
}
for (const groupName of ['operational', 'workflow', 'evidenceTier', 'confidence', 'provenance', 'freshness', 'asyncState']) {
  for (const [name, mapping] of Object.entries(tokens.semantic[groupName])) {
    requireCondition(Boolean(tokens.semantic.statusRoles[mapping.tone]), `${groupName}.${name} references unknown tone ${mapping.tone}`)
  }
}

const manifestPath = join(pkgRoot, 'dist', 'release-manifest.json')
if (existsSync(manifestPath)) {
  const manifest = readJson(manifestPath)
  const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
  requireCondition(manifest.package === pkg.name, 'release manifest package name differs from package.json')
  requireCondition(manifest.version === pkg.version, 'release manifest version differs from package.json')
  requireCondition(manifest.expectedTag === `federation-design-v${pkg.version}`, 'release manifest expected tag is incorrect')
  requireCondition(manifest.mutableReferencesAllowed === false, 'release manifest must prohibit mutable references')
  requireCondition(manifest.apiSnapshotSha256 === sha256(join(pkgRoot, 'api-snapshot.json')), 'release manifest API snapshot hash differs from source')
  const designRootResolved = resolve(designRoot)
  for (const [relativePath, expected] of Object.entries(manifest.sourceSha256 || {})) {
    const sourcePath = resolve(designRoot, relativePath)
    requireCondition(sourcePath.startsWith(`${designRootResolved}/`), `release manifest source escapes design root: ${relativePath}`)
    if (!sourcePath.startsWith(`${designRootResolved}/`)) continue
    requireCondition(existsSync(sourcePath), `release manifest source is missing: ${relativePath}`)
    if (!existsSync(sourcePath)) continue
    requireCondition(sha256(sourcePath) === expected, `release manifest source hash mismatch: ${relativePath}`)
  }
}

if (!process.exitCode) console.log(`[verify] ${snapshot.exports.length} exports; tokens, a11y, contrast, reduced motion, harness and available release-manifest contracts valid`)
