import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { cn } from "@/lib/utils"

const Tabs = TabsPrimitive.Root

// Width of the fade drawn on an edge that hides tabs, and the matching scroll
// padding, so a tab scrolled into view stops clear of the fade.
const EDGE_FADE_PX = 24

// Which sides of a horizontally scrolling element hide content. A pixel of
// tolerance absorbs sub-pixel layout.
export function overflowSides(el) {
  if (!el) return { start: false, end: false }
  const max = el.scrollWidth - el.clientWidth
  if (max <= 1) return { start: false, end: false }
  return { start: el.scrollLeft > 1, end: el.scrollLeft < max - 1 }
}

// Scroll the list sideways, and only the list, so that the tab sits clear of
// the edge fades. scrollIntoView would also scroll the page, pulling a reader
// who has scrolled past the bar back up to it.
export function revealInList(list, tab) {
  if (!list || !tab) return
  const box = list.getBoundingClientRect()
  const item = tab.getBoundingClientRect()
  const left = box.left + EDGE_FADE_PX
  const right = box.right - EDGE_FADE_PX
  if (item.left < left) list.scrollLeft -= left - item.left
  else if (item.right > right) list.scrollLeft += item.right - right
}

export function edgeFadeMask({ start, end }) {
  if (!start && !end) return undefined
  const from = start ? `transparent, #000 ${EDGE_FADE_PX}px` : "#000, #000"
  const to = end ? `#000 calc(100% - ${EDGE_FADE_PX}px), transparent` : "#000, #000"
  return `linear-gradient(to right, ${from}, ${to})`
}

function useOverflowSides(ref) {
  const [sides, setSides] = React.useState({ start: false, end: false })

  React.useEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const measure = () => {
      const next = overflowSides(el)
      setSides((prev) => (prev.start === next.start && prev.end === next.end ? prev : next))
    }
    // A tab's width can settle after it took focus (WebKit restyles the newly
    // selected tab a frame later), so after a layout change keep the focused
    // tab in view inside the bar. Not on scroll, so a person scrolling the bar
    // is not pulled back to the focused tab, and never the page itself.
    const relayout = () => {
      measure()
      const focused = document.activeElement
      if (focused && focused !== el && el.contains(focused)) revealInList(el, focused)
    }
    measure()
    el.addEventListener("scroll", measure, { passive: true })
    window.addEventListener("resize", relayout)

    // The list keeps its width while a tab label changes (counts load late),
    // so watch the tabs as well as the list.
    const resize = typeof ResizeObserver === "function" ? new ResizeObserver(relayout) : null
    const observeAll = () => {
      if (!resize) return
      resize.disconnect()
      resize.observe(el)
      Array.from(el.children).forEach((child) => resize.observe(child))
    }
    observeAll()
    const mutation = typeof MutationObserver === "function"
      ? new MutationObserver(() => { observeAll(); relayout() })
      : null
    mutation?.observe(el, { childList: true, subtree: true, characterData: true })

    return () => {
      el.removeEventListener("scroll", measure)
      window.removeEventListener("resize", relayout)
      resize?.disconnect()
      mutation?.disconnect()
    }
  }, [ref])

  return sides
}

// The tab bar never grows wider than its container: when its tabs do not fit
// on one row it scrolls sideways instead of widening the page.
// - Tabs start at the left edge, so when they do not fit no tab sits left of
//   the scroll origin where it could not be reached. The list is inline-flex
//   and shrink-wraps its tabs, so for the default list this looks the same as
//   centring. A caller that makes the list full width (flex) and wraps it
//   never overflows, and can pass justify-center to centre its tabs.
// - min-h-9 rather than h-9: where scrollbars are always shown, the scrollbar
//   adds height instead of covering the tab text.
// - An edge that hides tabs fades out (data-overflow-start/-end mark which),
//   so the bar shows that more tabs exist.
// - Every tab is a button. When one takes focus the bar scrolls sideways to
//   show it clear of the fade; the page scrolls only as focus() itself does.
// Callers that pass flex-wrap still wrap, and then never overflow.
const TabsList = React.forwardRef(({ className, style, onFocus, ...props }, forwardedRef) => {
  const localRef = React.useRef(null)
  const setRefs = React.useCallback((node) => {
    localRef.current = node
    if (typeof forwardedRef === "function") forwardedRef(node)
    else if (forwardedRef) forwardedRef.current = node
  }, [forwardedRef])
  const sides = useOverflowSides(localRef)
  const mask = edgeFadeMask(sides)

  const handleFocus = (event) => {
    onFocus?.(event)
    if (event.target !== event.currentTarget) revealInList(event.currentTarget, event.target)
  }

  return (
    <TabsPrimitive.List
      ref={setRefs}
      data-overflow-start={sides.start ? "" : undefined}
      data-overflow-end={sides.end ? "" : undefined}
      onFocus={handleFocus}
      style={{
        scrollPaddingInline: `${EDGE_FADE_PX}px`,
        ...(mask ? { maskImage: mask, WebkitMaskImage: mask } : null),
        ...style,
      }}
      className={cn(
        "inline-flex min-h-9 max-w-full items-center justify-start overflow-x-auto rounded-lg bg-muted p-1 text-muted-foreground",
        className
      )}
      {...props} />
  )
})
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-all focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm",
      className
    )}
    {...props} />
))
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props} />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
