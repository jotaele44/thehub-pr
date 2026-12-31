import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { designRoot, stylePath } from '../scripts/sources.mjs'

// foundation.css publishes the token file as custom properties by hand. These
// tests are what keeps the two from drifting apart.
const tokens = JSON.parse(readFileSync(join(designRoot, 'tokens', 'federation.tokens.json'), 'utf8'))
const css = readFileSync(stylePath('foundation.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const body = (selector) => {
  const start = css.indexOf(selector)
  assert.ok(start >= 0, `missing rule: ${selector}`)
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start))
}
const declared = (selector) => Object.fromEntries([...body(selector).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]))
const themes = { light: declared(':root {'), dark: declared('[data-theme="dark"] {') }
const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)

test('type, spacing and radius tokens are published with their values', () => {
  const groups = { size: tokens.typography.sizes, weight: tokens.typography.weights, leading: tokens.typography.lineHeights, tracking: tokens.typography.tracking, space: tokens.spacing }
  for (const [prefix, values] of Object.entries(groups)) {
    for (const [name, value] of Object.entries(values)) {
      assert.equal(themes.light[`--fd-${prefix}-${name}`], String(value), `--fd-${prefix}-${name}`)
    }
  }
  for (const name of ['sm', 'md', 'lg', 'xl']) {
    assert.equal(Number.parseFloat(themes.light[`--fd-radius-${name}`]), Number.parseFloat(tokens.radius[name]), name)
  }
})

test('each type role is a complete font shorthand built from the scale', () => {
  const { roles, weights, lineHeights, sizes } = tokens.typography
  for (const [name, role] of Object.entries(roles)) {
    assert.ok(role.size in sizes && role.tracking in tokens.typography.tracking, name)
    assert.equal(themes.light[`--fd-type-${kebab(name)}`], `${weights[role.weight]} var(--fd-size-${role.size})/${lineHeights[role.lineHeight]} var(--fd-font-${role.family})`)
  }
})

test('both themes publish their own elevation, inner border and chart colours', () => {
  const elevation = { light: tokens.elevation, dark: tokens.elevationDark }
  for (const theme of ['light', 'dark']) {
    for (const [level, value] of Object.entries(elevation[theme])) assert.equal(themes[theme][`--fd-shadow-${level}`], value)
    assert.equal(themes[theme]['--fd-border-subtle'], tokens.semantic[theme].borderSubtle)
    for (const [set, prefix] of [['categorical', ''], ['sequential', 'seq-'], ['diverging', 'div-']]) {
      tokens.charts[set][theme].forEach((color, index) => assert.equal(themes[theme][`--fd-chart-${prefix}${index + 1}`], color))
    }
  }
  assert.notDeepEqual(tokens.elevation, tokens.elevationDark)
})

test('density scales padding and leaves touch targets alone', () => {
  for (const [name, value] of Object.entries(tokens.density)) {
    assert.equal(Number(declared(`[data-density="${name}"]`)['--fd-density']), Number(value), name)
  }
  const scaled = declared(':root,\n[data-density] {')
  assert.deepEqual(Object.keys(scaled), ['--fd-panel-padding', '--fd-row-padding'])
  assert.doesNotMatch(css, /--fd-touch-min:[^;]*density/)
})

test('the focus halo follows the theme and is dropped where the ring is drawn inside', () => {
  assert.match(css, /:root,\s*\[data-theme\]\s*\{\s*--fd-focus-halo:[^}]*var\(--fd-bg\)/)
  for (const file of ['controls.css', 'shell.css']) {
    const rules = readFileSync(stylePath(file), 'utf8').match(/\{[^}]*outline-offset:\s*calc\(var\(--fd-focus-width\) \* -1\)[^}]*\}/g)
    assert.ok(rules.length > 0)
    for (const rule of rules) assert.match(rule, /box-shadow:\s*none/, `${file}: ${rule}`)
  }
})

// Colour-difference check for the categorical set: OKLab distance x100, under
// normal vision and under protanopia and deuteranopia (Machado et al. 2009,
// severity 1). 15 and 8 are the floors for colours that touch. The first three
// must hold in every pairing, because on a map any two marks can meet.
const CVD = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
}
const linear = (hex) => [1, 3, 5].map((index) => {
  const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
})
const seen = (rgb, matrix) => (matrix ? matrix.map((row) => Math.max(0, Math.min(1, row.reduce((sum, factor, index) => sum + factor * rgb[index], 0)))) : rgb)
const oklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
const distance = (a, b, matrix) => {
  const [first, second] = [a, b].map((hex) => oklab(seen(linear(hex), matrix)))
  return 100 * Math.hypot(...first.map((value, index) => value - second[index]))
}

test('chart colours that touch stay apart for colour-blind and full-colour readers', () => {
  for (const [theme, colors] of Object.entries(tokens.charts.categorical)) {
    const pairs = colors.slice(1).map((color, index) => [colors[index], color])
    pairs.push([colors[0], colors[2]])
    for (const [a, b] of pairs) {
      assert.ok(distance(a, b) >= 15, `${theme} ${a} ${b}: ${distance(a, b).toFixed(1)}`)
      for (const [kind, matrix] of Object.entries(CVD)) assert.ok(distance(a, b, matrix) >= 8, `${theme} ${kind} ${a} ${b}: ${distance(a, b, matrix).toFixed(1)}`)
    }
  }
})
