import React, { useEffect, useId, useRef } from 'react'
import { FEDERATION_SHELL_BREAKPOINTS } from './nav.js'
import { FederationMobileNav } from './MobileNav.jsx'
import { FederationModuleNav } from './ModuleNav.jsx'
import { FederationSidebarProvider, FederationSidebarToggle, useFederationSidebarState } from './Sidebar.jsx'
import { cx } from './parts.jsx'

// A left swipe of at least this many pixels closes the overlay on touch screens.
const SWIPE_CLOSE_PX = 60

// React 19 knows `inert` as a boolean attribute and drops an empty string;
// React 18 does not know it and drops a boolean. Each gets the form it keeps.
const INERT_ON = Number.parseInt(React.version, 10) >= 19 ? true : ''

/**
 * The federation application shell (FEDERATION_GUI_STANDARD.md, section 4).
 *
 * A repository supplies content and a navigation registry; it does not fork
 * or restyle the shell. Slots: `header`, `navHeader`, `moreHeader` (the More sheet's header; defaults to `navHeader`), `navFooter`,
 * `statusBar`, `inspector`, and `children` for the routed page.
 *
 * The shell knows nothing about routing. `current` is the current path (or
 * the id of the current state-driven view), `renderLink` draws a link with
 * the host's router, and `onSelect` handles items that have no path.
 *
 * The sidebar is a glass panel over the content (section 4.1). A toggle in
 * the header hides and shows it; it starts open on wide screens and closed
 * below `mobileBelow`, where it covers the screen and the bottom bar stays.
 * `navDock` is host content floating at the bottom of the panel (pills: a
 * primary action, search, FederationSidebarSettings). The first
 * `primaryNavCount` entries are drawn large, as the panel's headline entries.
 * `sidebarCollapsible={false}` keeps the panel always shown.
 */
export function FederationAppShell({
  nav,
  current,
  onSelect,
  renderLink,
  isActive,
  labelContext,
  collections,
  mobileBelow = 'tablet',
  navLabel = 'Primary',
  moreLabel = 'More',
  closeLabel = 'Close',
  skipLabel = 'Skip to main content',
  mainId = 'fd-main',
  focusMainOnNavigate = false,
  sidebarCollapsible = true,
  defaultSidebarOpen = true,
  sidebarStorageKey = 'fd-sidebar',
  primaryNavCount = 3,
  openNavLabel = 'Open navigation',
  closeNavLabel = 'Close navigation',
  header,
  navHeader,
  moreHeader,
  navFooter,
  navDock,
  statusBar,
  inspector,
  className,
  style,
  children,
  ...props
}) {
  if (!Array.isArray(nav)) throw new Error('FederationAppShell requires nav: a registry from defineFederationNav')
  if (!Object.hasOwn(FEDERATION_SHELL_BREAKPOINTS, mobileBelow)) {
    throw new Error(`FederationAppShell mobileBelow must be one of: ${Object.keys(FEDERATION_SHELL_BREAKPOINTS).join(', ')}`)
  }
  const mainRef = useRef(null)
  const navRef = useRef(null)
  const toggleRef = useRef(null)
  const closeRef = useRef(null)
  const touchStart = useRef(null)
  const lastCurrent = useRef(current)
  const navId = useId()
  const sidebar = useFederationSidebarState({
    storageKey: sidebarStorageKey,
    mobileQuery: `(max-width: ${FEDERATION_SHELL_BREAKPOINTS[mobileBelow] - 0.02}px)`,
    defaultOpen: defaultSidebarOpen,
    collapsible: sidebarCollapsible,
  })
  const { open: sidebarOpen, mobile, setOpen: setSidebarOpen, toggle: toggleSidebar } = sidebar
  const overlayOpen = mobile && sidebarOpen
  const wasOverlayOpen = useRef(false)
  const navigatedToMain = useRef(false)

  // Ctrl/Cmd+Backslash shows and hides the panel anywhere; Escape closes the
  // full-screen overlay. Focus moves into the overlay when it opens and back
  // to the toggle when it closes, so a keyboard user is never stranded.
  useEffect(() => {
    if (!sidebarCollapsible) return undefined
    const onKey = (event) => {
      if (event.key === '\\' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        event.preventDefault()
        toggleSidebar()
      } else if (event.key === 'Escape' && overlayOpen && !event.defaultPrevented) {
        setSidebarOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [sidebarCollapsible, toggleSidebar, setSidebarOpen, overlayOpen])

  useEffect(() => {
    if (overlayOpen) {
      navigatedToMain.current = false
      closeRef.current?.focus()
    } else if (wasOverlayOpen.current) {
      // Closing because a destination was chosen hands focus to main (it was
      // inert until now); any other dismissal returns it to the toggle.
      if (navigatedToMain.current) mainRef.current?.focus()
      else toggleRef.current?.focus()
      navigatedToMain.current = false
    }
    wasOverlayOpen.current = overlayOpen
  }, [overlayOpen])

  // After a navigation, a keyboard or screen-reader user is otherwise left
  // on the link they just activated, with nothing announcing the new page.
  // Only a change of `current` is a navigation: not the first render, not an
  // effect React runs twice (StrictMode), not the option being switched on.
  useEffect(() => {
    if (lastCurrent.current === current) return
    lastCurrent.current = current
    // Choosing a destination in the full-screen overlay closes it.
    if (mobile) setSidebarOpen(false)
    if (!focusMainOnNavigate) return
    // Main is inert behind the open overlay: focus it once the overlay closes.
    if (wasOverlayOpen.current) navigatedToMain.current = true
    else mainRef.current?.focus()
  }, [current, focusMainOnNavigate, mobile, setSidebarOpen])

  // While the full-screen overlay is open nothing behind it may take focus.
  const covered = overlayOpen ? INERT_ON : undefined

  const shared = { groups: nav, current, onSelect, renderLink, isActive, labelContext, collections, label: navLabel }

  const onTouchStart = (event) => {
    const touch = event.touches?.[0]
    touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null
  }
  const onTouchEnd = (event) => {
    const start = touchStart.current
    const touch = event.changedTouches?.[0]
    touchStart.current = null
    if (!start || !touch || !mobile) return
    const dx = touch.clientX - start.x
    if (dx <= -SWIPE_CLOSE_PX && Math.abs(touch.clientY - start.y) < Math.abs(dx)) setSidebarOpen(false)
  }

  return (
    <FederationSidebarProvider value={sidebar}>
    <div
      className={cx('fd-shell', className)}
      data-mobile-below={mobileBelow}
      data-sidebar={sidebarOpen ? 'open' : 'closed'}
      {...props}
      style={{ '--fd-sidebar-opacity': sidebar.opacity, ...style }}
    >
      <a
        className="fd-shell__skip"
        href={`#${mainId}`}
        onClick={(event) => {
          event.preventDefault()
          mainRef.current?.focus()
        }}
      >
        {skipLabel}
      </a>
      <div
        className="fd-shell__nav"
        id={navId}
        ref={navRef}
        data-overlay={overlayOpen || undefined}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        {sidebarCollapsible ? (
          <div className="fd-shell__nav-top">
            <button type="button" ref={closeRef} className="fd-sidebar-toggle fd-shell__nav-close" aria-label={closeNavLabel} aria-controls={navId} onClick={() => setSidebarOpen(false)}>
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </div>
        ) : null}
        {navHeader ? <div className="fd-shell__nav-header">{navHeader}</div> : null}
        <FederationModuleNav {...shared} primaryCount={primaryNavCount} />
        {navFooter ? <div className="fd-shell__nav-footer">{navFooter}</div> : null}
        {navDock ? <div className="fd-shell__nav-dock">{navDock}</div> : null}
      </div>
      <header className="fd-shell__header" inert={covered}>
        <FederationSidebarToggle controls={navId} buttonRef={toggleRef} openLabel={openNavLabel} closeLabel={closeNavLabel} />
        {header}
      </header>
      {statusBar ? <div className="fd-shell__status" inert={covered}>{statusBar}</div> : null}
      <main id={mainId} ref={mainRef} tabIndex={-1} className="fd-shell__main" inert={covered}>{children}</main>
      {inspector ? <div className="fd-shell__inspector" inert={covered}>{inspector}</div> : null}
      <FederationMobileNav
        {...shared}
        className="fd-shell__mobile-nav"
        moreLabel={moreLabel}
        closeLabel={closeLabel}
        header={moreHeader ?? navHeader}
        footer={navFooter}
      />
    </div>
    </FederationSidebarProvider>
  )
}
