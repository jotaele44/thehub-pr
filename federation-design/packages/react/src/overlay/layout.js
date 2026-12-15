// The state behind a group of overlay panels, with no React in it so it can
// be tested directly. The stored form is a JSON array of open panel ids, in
// the order they were opened.

const known = (list, ids) => (Array.isArray(list) ? list.filter((id, index) => ids.includes(id) && list.indexOf(id) === index) : [])

/** Keep at most one panel (the one opened last) when only one fits. */
export function limitOverlays(current, exclusive) {
  return exclusive && current.length > 1 ? current.slice(-1) : current
}

/**
 * The browser's persistent storage, or undefined where there is none.
 *
 * Reading `localStorage` can itself throw (a SecurityError when the browser
 * blocks site data, or in a sandboxed frame), so the lookup is guarded here
 * and a view falls back to its defaults instead of failing to mount.
 */
export function overlayStorage(scope = globalThis) {
  try {
    return scope.localStorage ?? undefined
  } catch {
    return undefined
  }
}

/** The open panels to start with: the stored set if readable, else `defaultOpen`. Unknown ids are dropped. */
export function readOverlayLayout(storage, storageKey, ids, defaultOpen = [], exclusive = false) {
  try {
    const raw = storage?.getItem(storageKey)
    const parsed = raw ? JSON.parse(raw) : null
    if (Array.isArray(parsed)) return limitOverlays(known(parsed, ids), exclusive)
  } catch {
    // Unreadable preference: fall back to the default.
  }
  return limitOverlays(known(defaultOpen, ids), exclusive)
}

export function writeOverlayLayout(storage, storageKey, open) {
  try {
    storage?.setItem(storageKey, JSON.stringify(open))
  } catch {
    // Private mode or a full quota: the layout still works for this visit.
  }
}

export function openOverlay(current, id, exclusive = false) {
  if (current.includes(id)) return current
  return exclusive ? [id] : [...current, id]
}

export function closeOverlay(current, id) {
  return current.includes(id) ? current.filter((entry) => entry !== id) : current
}

export function toggleOverlay(current, id, exclusive = false) {
  return current.includes(id) ? closeOverlay(current, id) : openOverlay(current, id, exclusive)
}
