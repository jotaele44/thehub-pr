import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { cx } from './parts.jsx'

/**
 * The glass sidebar (FEDERATION_GUI_STANDARD.md, section 4.1): a translucent,
 * blurred panel over the content that the user can hide completely and whose
 * opacity the user can set. The shell owns the state; anything rendered in
 * the shell (the dock, a settings page) reads it with useFederationSidebar().
 *
 * Stored per application under `storageKey` as
 * `{ "desktopOpen": boolean, "opacity": number }`. Below the shell's mobile
 * breakpoint the panel always starts closed and that choice is not stored.
 */
export const FEDERATION_SIDEBAR_OPACITY = Object.freeze({ min: 0.35, max: 1, default: 0.72 })

const SidebarContext = createContext(null)

export function clampSidebarOpacity(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return FEDERATION_SIDEBAR_OPACITY.default
  return Math.min(FEDERATION_SIDEBAR_OPACITY.max, Math.max(FEDERATION_SIDEBAR_OPACITY.min, Math.round(number * 100) / 100))
}

function readStored(key) {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(key) || 'null')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeStored(key, value) {
  try {
    globalThis.localStorage?.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode or a full quota: the preference simply is not remembered.
  }
}

function useMediaQuery(query) {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches
  const [matches, setMatches] = useState(get)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener?.('change', update)
    return () => list.removeEventListener?.('change', update)
  }, [query])
  return matches
}

/** The state behind the shell's sidebar. Exported for hosts that test it. */
export function useFederationSidebarState({ storageKey = 'fd-sidebar', mobileQuery, defaultOpen = true, collapsible = true } = {}) {
  const mobile = useMediaQuery(mobileQuery || '(max-width: 767.98px)')
  const [stored] = useState(() => readStored(storageKey))
  const [desktopOpen, setDesktopOpen] = useState(typeof stored.desktopOpen === 'boolean' ? stored.desktopOpen : defaultOpen)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [opacity, setOpacityState] = useState(() => clampSidebarOpacity(stored.opacity ?? FEDERATION_SIDEBAR_OPACITY.default))

  // Crossing the breakpoint never carries an open overlay along with it.
  useEffect(() => { setMobileOpen(false) }, [mobile])
  useEffect(() => { writeStored(storageKey, { desktopOpen, opacity }) }, [storageKey, desktopOpen, opacity])

  const open = !collapsible || (mobile ? mobileOpen : desktopOpen)
  const setOpen = useCallback((next) => {
    if (!collapsible) return
    const apply = (setter) => setter((value) => (typeof next === 'function' ? next(value) : Boolean(next)))
    apply(mobile ? setMobileOpen : setDesktopOpen)
  }, [collapsible, mobile])
  const toggle = useCallback(() => setOpen((value) => !value), [setOpen])
  const setOpacity = useCallback((value) => setOpacityState(clampSidebarOpacity(value)), [])
  const resetOpacity = useCallback(() => setOpacityState(FEDERATION_SIDEBAR_OPACITY.default), [])

  return useMemo(() => ({ open, mobile, collapsible, setOpen, toggle, opacity, setOpacity, resetOpacity }),
    [open, mobile, collapsible, setOpen, toggle, opacity, setOpacity, resetOpacity])
}

export function FederationSidebarProvider({ value, children }) {
  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>
}

/** The shell's sidebar state: open, toggle, opacity. Null outside the shell. */
export function useFederationSidebar() {
  return useContext(SidebarContext)
}

function SidebarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M9 4v16" />
    </svg>
  )
}

function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  )
}

/** The header button that shows and hides the sidebar. */
export function FederationSidebarToggle({ controls, openLabel = 'Open navigation', closeLabel = 'Close navigation', className, buttonRef, ...props }) {
  const sidebar = useFederationSidebar()
  if (!sidebar?.collapsible) return null
  return (
    <button
      type="button"
      ref={buttonRef}
      className={cx('fd-sidebar-toggle', className)}
      aria-label={sidebar.open ? closeLabel : openLabel}
      aria-expanded={sidebar.open}
      aria-controls={controls}
      aria-keyshortcuts="Control+Backslash Meta+Backslash"
      onClick={sidebar.toggle}
      {...props}
    >
      <SidebarIcon />
    </button>
  )
}

/** The opacity slider: 35-100 %, with a reset to the token default. */
export function FederationSidebarOpacityControl({ label = 'Sidebar opacity', resetLabel = 'Reset', className }) {
  const sidebar = useFederationSidebar()
  const id = useId()
  if (!sidebar) return null
  const percent = Math.round(sidebar.opacity * 100)
  return (
    <div className={cx('fd-sidebar-opacity', className)}>
      <div className="fd-sidebar-opacity__row">
        <label htmlFor={id} className="fd-sidebar-opacity__label">{label}</label>
        <output htmlFor={id} className="fd-sidebar-opacity__value">{percent}%</output>
      </div>
      <input
        id={id}
        type="range"
        className="fd-sidebar-opacity__input"
        min={FEDERATION_SIDEBAR_OPACITY.min * 100}
        max={FEDERATION_SIDEBAR_OPACITY.max * 100}
        step={1}
        value={percent}
        aria-valuetext={`${percent}%`}
        onChange={(event) => sidebar.setOpacity(Number(event.target.value) / 100)}
      />
      <button type="button" className="fd-sidebar-opacity__reset" onClick={sidebar.resetOpacity}>{resetLabel}</button>
    </div>
  )
}

/**
 * The settings pill of the sidebar dock: a button that opens a small panel
 * holding the opacity slider and any extra `children` (a theme toggle).
 * Escape or a click outside closes it, and focus returns to the button.
 */
export function FederationSidebarSettings({ label = 'Sidebar settings', children, className }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef(null)
  const buttonRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onKey = (event) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    const onPointer = (event) => { if (!rootRef.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])

  return (
    <div className={cx('fd-sidebar-settings', className)} ref={rootRef}>
      {open ? (
        <div className="fd-sidebar-settings__panel" id={panelId} role="group" aria-label={label}>
          <FederationSidebarOpacityControl />
          {children}
        </div>
      ) : null}
      <button
        type="button"
        ref={buttonRef}
        className="fd-pill__button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <SettingsIcon />
      </button>
    </div>
  )
}
