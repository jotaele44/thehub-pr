import { useCallback, useEffect, useMemo, useState } from 'react'
import { closeOverlay, limitOverlays, openOverlay, overlayStorage, readOverlayLayout, toggleOverlay, writeOverlayLayout } from './layout.js'

/**
 * Open/closed state for a group of overlay panels
 * (FEDERATION_GUI_STANDARD.md section 4.1, rule 6).
 *
 * Panels are closed unless listed in `defaultOpen`, so a view opens on the
 * map. The set of open panels is remembered under `storageKey`. With
 * `exclusive` (phones, and docks that fit one panel) opening a panel closes
 * the others.
 */
export function useFederationOverlayLayout(storageKey, ids, { exclusive = false, defaultOpen = [] } = {}) {
  const idList = ids.join('|')
  const [open, setOpen] = useState(() => readOverlayLayout(overlayStorage(), storageKey, ids, defaultOpen, exclusive))

  useEffect(() => { writeOverlayLayout(overlayStorage(), storageKey, open) }, [storageKey, open])
  // Keep at most one panel when exclusivity is switched on (a rotated phone).
  useEffect(() => { setOpen((current) => limitOverlays(current, exclusive)) }, [exclusive])

  const isOpen = useCallback((id) => open.includes(id), [open])
  const openPanel = useCallback((id) => setOpen((current) => openOverlay(current, id, exclusive)), [exclusive])
  const close = useCallback((id) => setOpen((current) => closeOverlay(current, id)), [])
  const toggle = useCallback((id) => setOpen((current) => toggleOverlay(current, id, exclusive)), [exclusive])
  const closeAll = useCallback(() => setOpen((current) => (current.length ? [] : current)), [])

  return useMemo(() => {
    const listed = idList.split('|')
    return { isOpen, anyOpen: open.some((id) => listed.includes(id)), open: openPanel, close, toggle, closeAll }
  }, [isOpen, open, idList, openPanel, close, toggle, closeAll])
}
