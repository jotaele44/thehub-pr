// Where a menu opens has no React in it, so unlike the components it is
// exercised directly. The runtime matrix checks the same rule in real browsers
// (menu_stays_inside_viewport, menu_inside_viewport_when_button_scrolled_away).
import test from 'node:test'
import assert from 'node:assert/strict'
import { menuPosition } from '../src/controls/util.js'

const button = (top, left, width = 117, height = 44) => ({ top, bottom: top + height, left, right: left + width })
const desktop = { viewportWidth: 1280, viewportHeight: 900 }
const phone = { viewportWidth: 320, viewportHeight: 844 }

function assertInside({ top, left }, { width, height, viewportWidth, viewportHeight, edge = 8 }) {
  assert.ok(top >= edge, `top ${top} is above the viewport's edge`)
  assert.ok(left >= edge, `left ${left} is left of the viewport's edge`)
  assert.ok(top + height <= viewportHeight - edge, `bottom ${top + height} is below the viewport's edge (${viewportHeight - edge})`)
  assert.ok(left + width <= viewportWidth - edge, `right ${left + width} is right of the viewport's edge (${viewportWidth - edge})`)
}

test('a menu that fits opens just below its button, aligned to its start', () => {
  const at = menuPosition({ anchor: button(100, 16), width: 176, height: 186, ...desktop })
  assert.deepEqual(at, { top: 148, left: 16 })
})

test('a menu with no room below opens above its button', () => {
  // The fixture's menu at 1280 px, as the matrix measures it.
  const at = menuPosition({ anchor: button(780, 316), width: 176, height: 186, ...desktop })
  assert.deepEqual(at, { top: 590, left: 316 })
})

test('align "end" lines the menu up with the end of its button', () => {
  const at = menuPosition({ anchor: button(100, 316), width: 176, height: 186, align: 'end', ...desktop })
  assert.equal(at.left, 316 + 117 - 176)
})

test('a menu is pulled in from the sides, and pinned to the edge when wider than the screen', () => {
  assert.equal(menuPosition({ anchor: button(100, 300), width: 176, height: 186, ...phone }).left, 320 - 176 - 8)
  assert.equal(menuPosition({ anchor: button(100, 300), width: 400, height: 186, ...phone }).left, 8)
  assert.equal(menuPosition({ anchor: button(100, 0, 20), width: 176, height: 186, align: 'end', ...phone }).left, 8)
})

test('a menu as tall as the screen allows starts at the top edge', () => {
  const height = 844 - 16
  assert.equal(menuPosition({ anchor: button(400, 16), width: 176, height, ...phone }).top, 8)
  assertInside(menuPosition({ anchor: button(400, 16), width: 176, height, ...phone }), { width: 176, height, ...phone })
})

test('a menu opened from a button below the viewport stays inside it, at the edge nearest the button', () => {
  // Recorded in WebKit at 320 px: the button at 950-994 in an 844 px viewport
  // that had not scrolled. The menu opened at 760-946, partly off-screen.
  const size = { width: 176, height: 186 }
  const at = menuPosition({ anchor: button(950, 16), ...size, ...phone })
  assertInside(at, { ...size, ...phone })
  assert.equal(at.top, 844 - 186 - 8)
})

test('a menu opened from a button above the viewport stays inside it, at the edge nearest the button', () => {
  const size = { width: 176, height: 186 }
  const at = menuPosition({ anchor: button(-120, 316), ...size, ...desktop })
  assertInside(at, { ...size, ...desktop })
  assert.equal(at.top, 8)
})
