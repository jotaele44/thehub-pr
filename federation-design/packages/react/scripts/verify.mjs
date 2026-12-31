import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, lstatSync } from 'node:fs'
import { join, relative } from 'node:path'
import { designRoot, pkgRoot, publicExports, readBundledCss, packedBundledCss, releaseCopies, releaseManifestSources, sourceFiles } from './sources.mjs'

const canonicalSources = releaseManifestSources()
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
requireCondition(tokens.version === '2.1.0', 'token version must be 2.1.0')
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
for (const theme of ['light', 'dark']) {
  for (const color of tokens.charts.categorical[theme]) {
    const ratio = contrast(color, tokens.semantic[theme].surface)
    requireCondition(ratio >= 3, `charts.categorical.${theme} ${color} contrast ${ratio.toFixed(2)} is below 3`)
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

const dist = join(pkgRoot, 'dist')
const manifestPath = join(dist, 'release-manifest.json')
const regularDist = new Set()
if (existsSync(dist)) {
  const directory = lstatSync(dist).isDirectory()
  requireCondition(directory, 'built dist is not a regular directory')
  if (directory) {
    // npm packs the entire dist directory. Reject extra or non-regular
    // entries before opening any generated files.
    const expectedDist = new Set(['release-manifest.json', 'federation.css', ...releaseCopies().map(({ name }) => name)])
    for (const entry of readdirSync(dist, { withFileTypes: true })) {
      requireCondition(expectedDist.has(entry.name), `built dist unexpected entry: ${entry.name}`)
      requireCondition(entry.isFile(), `built dist entry is not a regular file: ${entry.name}`)
      if (entry.isFile()) regularDist.add(entry.name)
    }
    requireCondition(regularDist.has('release-manifest.json'), 'built dist is missing release-manifest.json')
  }
}
if (regularDist.has('release-manifest.json')) {
  const manifest = readJson(manifestPath)
  const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')
  requireCondition(manifest.schemaVersion === '1.0.0', 'release manifest schema version differs')
  requireCondition(manifest.package === pkg.name, 'release manifest package name differs from package.json')
  requireCondition(manifest.version === pkg.version, 'release manifest version differs from package.json')
  requireCondition(manifest.expectedTag === `federation-design-v${pkg.version}`, 'release manifest expected tag is incorrect')
  requireCondition(manifest.tokenVersion === tokens.version, 'release manifest token version differs from token source')
  requireCondition(manifest.mutableReferencesAllowed === false, 'release manifest must prohibit mutable references')
  requireCondition(manifest.apiSnapshotSha256 === sha256(join(pkgRoot, 'api-snapshot.json')), 'release manifest API snapshot hash differs from source')

  const expectedSources = new Map(canonicalSources.map((path) => [relative(designRoot, path).replaceAll('\\', '/'), path]))
  const recorded = new Map(Object.entries(manifest.sourceSha256 || {}))
  // Exact source membership is mandatory. Do not trust manifest keys as paths;
  // resolving only known canonical inputs also rejects unsafe extra keys.
  for (const [name, path] of expectedSources) {
    requireCondition(recorded.has(name), `release manifest source missing from inventory: ${name}`)
    if (recorded.has(name)) requireCondition(sha256(path) === recorded.get(name), `release manifest source hash mismatch: ${name}`)
  }
  for (const name of recorded.keys()) requireCondition(expectedSources.has(name), `release manifest unexpected source: ${name}`)

  // Compare the actual npm inclusion set, not an assumed extension policy.
  // Ignore scripts to avoid recursing into prepack; dry run writes no tarball.
  const npm = process.env.npm_execpath
  const command = npm ? process.execPath : 'npm'
  const args = [...(npm ? [npm] : []), 'pack', '--dry-run', '--ignore-scripts', '--json']
  const pack = spawnSync(command, args, { cwd: pkgRoot, encoding: 'utf8', timeout: 30000 })
  requireCondition(pack.status === 0, 'npm dry-run package inventory unavailable')
  if (pack.status === 0) {
    const report = JSON.parse(pack.stdout)
    const packedSources = new Set(report[0].files.map(({ path }) => path).filter((path) => path.startsWith('src/')))
    const expectedPackedSources = new Set(sourceFiles().map((path) => relative(pkgRoot, path).replaceAll('\\', '/')))
    for (const path of packedSources) requireCondition(expectedPackedSources.has(path), `npm pack unexpected source: ${path}`)
    for (const path of expectedPackedSources) requireCondition(packedSources.has(path), `npm pack excludes inventoried source: ${path}`)
  }


  // Source hashes do not prove the packaged bytes match those sources.
  const verifyCopy = (name, expected) => {
    const path = join(dist, name)
    requireCondition(regularDist.has(name), `built dist file missing: ${name}`)
    if (regularDist.has(name)) requireCondition(readFileSync(path).equals(expected), `built dist bytes differ from canonical source: ${name}`)
  }
  verifyCopy('federation.css', Buffer.from(packedBundledCss(), 'utf8'))
  for (const { from, name } of releaseCopies()) verifyCopy(name, readFileSync(from))
}

if (!process.exitCode) console.log(`[verify] ${snapshot.exports.length} exports; tokens, a11y, contrast, reduced motion, harness and available release-manifest contracts valid`)
