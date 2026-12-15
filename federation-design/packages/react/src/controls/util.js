// Shared by the control components. Kept apart from shell/parts.jsx so the
// shell can import controls without a cycle.
export function cx(...values) {
  return values.filter(Boolean).join(' ')
}

/**
 * Where a fixed menu goes, in viewport pixels, for a button at `anchor` (its
 * bounding rect) and a menu `width` by `height`. The menu opens `gap` below
 * the button, aligned to its start (or its end with `align: 'end'`), and
 * flips above it when it does not fit below. It is then pulled inside the
 * viewport, `edge` from each side, so it stays on screen even when the
 * button does not (a button focused and then scrolled away before the menu
 * opens). A menu larger than the viewport keeps its top or left edge on
 * screen.
 */
export function menuPosition({ anchor, width, height, viewportWidth, viewportHeight, align = 'start', edge = 8, gap = 4 }) {
  let top = anchor.bottom + gap
  if (top + height > viewportHeight - edge) top = anchor.top - gap - height
  const left = align === 'end' ? anchor.right - width : anchor.left
  return {
    top: Math.max(edge, Math.min(top, viewportHeight - height - edge)),
    left: Math.max(edge, Math.min(left, viewportWidth - width - edge)),
  }
}

const TAB_STOP ='a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Whether a person could move focus to `node`: it is a tab stop and is drawn.
export function canTakeFocus(node) {
  return Boolean(node?.isConnected && node.matches(TAB_STOP) && node.getClientRects().length > 0)
}

/**
 * Called as `root` is removed while it may hold focus. If it does, focus is
 * put on the nearest tab stop that is still on the page once the removal is
 * done: the first stop of the next item of the same list, else of the
 * previous one, else the
 * nearest tab stop after the removed one in page order, else the one before.
 * Focus that something else has taken in the meantime is left alone.
 */
export function rescueFocus(root) {
  if (typeof document === 'undefined' || !root?.contains(document.activeElement)) return
  const row = root.closest('li')
  const after = []
  const before = []
  if (row) {
    for (let next = row.nextElementSibling; next; next = next.nextElementSibling) after.push(...next.querySelectorAll(TAB_STOP))
    // Nearest row first; within a row its first stop (usually its link).
    for (let prev = row.previousElementSibling; prev; prev = prev.previousElementSibling) before.push(...prev.querySelectorAll(TAB_STOP))
  }
  const all = [...document.querySelectorAll(TAB_STOP)]
  const at = all.findIndex((node) => root.contains(node) || node.compareDocumentPosition(root) & Node.DOCUMENT_POSITION_PRECEDING)
  const away = (node) => !root.contains(node) && !row?.contains(node)
  const later = at < 0 ? [] : all.slice(at).filter(away)
  const earlier = at < 0 ? all.filter(away).reverse() : all.slice(0, at).filter(away).reverse()
  const candidates = [...after, ...before, ...later, ...earlier]
  setTimeout(() => {
    const active = document.activeElement
    if (active && active !== document.body) return
    candidates.find(canTakeFocus)?.focus()
  }, 0)
}
