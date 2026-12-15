import React, { useEffect, useRef, useState } from 'react'
import { cx } from './util.js'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Whether `ref`'s element needs to be a tab stop to be scrolled from the
 * keyboard: it has content to scroll and nothing focusable inside it.
 *
 * A container that scrolls and holds nothing focusable cannot be scrolled
 * from the keyboard unless it is itself a tab stop. Making every such
 * container a permanent tab stop adds stops that do nothing, so the stop is
 * present only while it is needed.
 */
export function useScrollable(ref) {
  const [scrollable, setScrollable] = useState(false)
  const measureRef = useRef(() => {})
  // Content that already holds a tab stop (links, buttons) is scrolled by
  // moving focus through it, so the box needs no stop of its own. A hidden
  // control is no such stop, so only controls that are drawn count.
  measureRef.current = () => {
    const node = ref.current
    if (!node) return
    const overflows = node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1
    setScrollable(overflows && ![...node.querySelectorAll(FOCUSABLE)].some((child) => child.getClientRects().length > 0))
  }
  // A render of the box can change what it holds; setState with an unchanged
  // value is a no-op.
  useEffect(() => { measureRef.current() })
  // Content can also change without the box rendering (a child's own state,
  // a script) and without the box changing size, so changes inside it are
  // watched as well as its size and the size of what it holds.
  useEffect(() => {
    const node = ref.current
    if (!node) return undefined
    const measure = () => measureRef.current()
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    const watchChildren = () => {
      if (!resize) return
      resize.disconnect()
      resize.observe(node)
      for (const child of node.children) resize.observe(child)
    }
    watchChildren()
    const mutation = typeof MutationObserver === 'function'
      ? new MutationObserver(() => { watchChildren(); measure() })
      : null
    mutation?.observe(node, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'tabindex', 'href', 'style', 'class'] })
    return () => {
      resize?.disconnect()
      mutation?.disconnect()
    }
  }, [ref])
  return scrollable
}

/**
 * A container that scrolls, reachable and scrollable from the keyboard.
 *
 * It always has an accessible name, because a focusable region without one is
 * announced as nothing. `axis` limits the scroll direction.
 */
export function FederationScrollRegion({
  label,
  'aria-label': ariaLabel,
  'aria-labelledby': labelledBy,
  role = 'region',
  axis = 'both',
  className,
  children,
  ...props
}) {
  const name = ariaLabel || label
  if (!name && !labelledBy) throw new Error('FederationScrollRegion requires label, aria-label or aria-labelledby')
  if (!['both', 'x', 'y'].includes(axis)) throw new Error('FederationScrollRegion axis must be one of: both, x, y')
  const ref = useRef(null)
  const scrollable = useScrollable(ref)
  return (
    <div
      ref={ref}
      role={role}
      aria-label={labelledBy ? undefined : name}
      aria-labelledby={labelledBy}
      tabIndex={scrollable ? 0 : undefined}
      data-axis={axis}
      data-scrollable={scrollable || undefined}
      className={cx('fd-scroll-region', className)}
      {...props}
    >
      {children}
    </div>
  )
}
