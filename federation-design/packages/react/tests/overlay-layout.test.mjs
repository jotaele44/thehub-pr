// The overlay state and inset helpers have no React in them, so unlike the
// components they are exercised directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { closeOverlay, limitOverlays, openOverlay, overlayStorage, readOverlayLayout, toggleOverlay, writeOverlayLayout } from '../src/overlay/layout.js'
import { FEDERATION_NO_INSETS, federationInsetOffset, federationInsetPadding } from '../src/overlay/insets.js'

const ids = ['layers', 'filters', 'cases']
const storage = (initial = {}) => {
  const data = new Map(Object.entries(initial))
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, value), data }
}

test('with nothing stored, only the default panels are open', () => {
  assert.deepEqual(readOverlayLayout(storage(), 'k', ids), [])
  assert.deepEqual(readOverlayLayout(storage(), 'k', ids, ['cases']), ['cases'])
  assert.deepEqual(readOverlayLayout(undefined, 'k', ids, ['cases']), ['cases'], 'no storage at all')
})

test('a stored layout wins over the default, including a stored "all closed"', () => {
  assert.deepEqual(readOverlayLayout(storage({ k: '["filters","layers"]' }), 'k', ids, ['cases']), ['filters', 'layers'])
  assert.deepEqual(readOverlayLayout(storage({ k: '[]' }), 'k', ids, ['cases']), [])
})

test('ids the view no longer has, and repeats, are dropped', () => {
  assert.deepEqual(readOverlayLayout(storage({ k: '["gone","layers","layers"]' }), 'k', ids), ['layers'])
  assert.deepEqual(readOverlayLayout(storage(), 'k', ids, ['gone', 'cases']), ['cases'])
})

test('an unreadable preference falls back to the default instead of throwing', () => {
  assert.deepEqual(readOverlayLayout(storage({ k: '{not json' }), 'k', ids, ['cases']), ['cases'])
  assert.deepEqual(readOverlayLayout(storage({ k: '{"open":["layers"]}' }), 'k', ids, ['cases']), ['cases'], 'not an array')
  const throwing = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } }
  assert.deepEqual(readOverlayLayout(throwing, 'k', ids, ['cases']), ['cases'])
  assert.doesNotThrow(() => writeOverlayLayout(throwing, 'k', ['cases']))
  assert.doesNotThrow(() => writeOverlayLayout(undefined, 'k', ['cases']))
})

test('what is written is what is read back', () => {
  const store = storage()
  writeOverlayLayout(store, 'k', ['cases', 'layers'])
  assert.equal(store.data.get('k'), '["cases","layers"]')
  assert.deepEqual(readOverlayLayout(store, 'k', ids), ['cases', 'layers'])
})

test('open, close and toggle keep the order panels were opened in', () => {
  assert.deepEqual(openOverlay(['layers'], 'cases'), ['layers', 'cases'])
  assert.deepEqual(closeOverlay(['layers', 'cases'], 'layers'), ['cases'])
  assert.deepEqual(toggleOverlay(['layers'], 'layers'), [])
  assert.deepEqual(toggleOverlay(['layers'], 'filters'), ['layers', 'filters'])
})

test('a change that changes nothing returns the same array, so React does not re-render', () => {
  const current = ['layers']
  assert.equal(openOverlay(current, 'layers'), current)
  assert.equal(closeOverlay(current, 'cases'), current)
  assert.equal(limitOverlays(current, true), current)
})

test('exclusive mode keeps one panel: the one opened last', () => {
  assert.deepEqual(openOverlay(['layers'], 'cases', true), ['cases'])
  assert.deepEqual(toggleOverlay(['layers'], 'cases', true), ['cases'])
  assert.deepEqual(toggleOverlay(['cases'], 'cases', true), [])
  assert.deepEqual(limitOverlays(['layers', 'filters', 'cases'], true), ['cases'])
  assert.deepEqual(limitOverlays(['layers', 'filters'], false), ['layers', 'filters'])
  assert.deepEqual(readOverlayLayout(storage({ k: '["layers","cases"]' }), 'k', ids, [], true), ['cases'])
})

test('no insets means no offset and no padding, and the constant cannot be changed', () => {
  assert.deepEqual(federationInsetOffset(FEDERATION_NO_INSETS), [0, 0])
  assert.deepEqual(federationInsetPadding(undefined), { top: 0, right: 0, bottom: 0, left: 0 })
  assert.ok(Object.isFrozen(FEDERATION_NO_INSETS))
})

test('the offset moves a target to the centre of the free area', () => {
  // 1440x900 window, 56px header, 464px record on the right: the free area is
  // x 0..976, y 56..900. Its centre is (488, 478); the window's is (720, 450).
  assert.deepEqual(federationInsetOffset({ top: 56, right: 464, bottom: 0, left: 0 }), [488 - 720, 478 - 450])
  assert.deepEqual(federationInsetOffset({ top: 0, right: 0, bottom: 64, left: 300 }), [150, -32])
})

test('missing, negative and non-numeric edges count as zero', () => {
  assert.deepEqual(federationInsetPadding({ top: 56, right: '464', left: -20, bottom: Number.NaN }), { top: 56, right: 464, bottom: 0, left: 0 })
  assert.deepEqual(federationInsetOffset({ left: 100 }), [50, 0])
})

test('storage the browser refuses to hand over reads as no storage', () => {
  const denied = { get localStorage() { throw new Error('SecurityError') } }
  assert.equal(overlayStorage(denied), undefined)
  assert.equal(overlayStorage({}), undefined)
  const kept = storage()
  assert.equal(overlayStorage({ localStorage: kept }), kept)
  // A view then opens on its defaults and keeps working without persistence.
  assert.deepEqual(readOverlayLayout(overlayStorage(denied), 'k', ['cases', 'layers'], ['cases']), ['cases'])
  assert.doesNotThrow(() => writeOverlayLayout(overlayStorage(denied), 'k', ['cases']))
})
