import React, { useCallback, useEffect, useId, useRef } from 'react'
import { cx } from './util.js'

/**
 * A modal dialog on the native <dialog> element.
 *
 * The browser traps focus and makes the rest of the page inert; Escape and a
 * click on the backdrop ask to close. Focus goes to the element marked
 * `data-autofocus` (or where the browser puts it) and returns to whatever
 * opened the dialog, however it was closed.
 *
 * Controlled: `open` decides whether it is shown and `onClose` is called
 * when the person asks to close it. `dismissible={false}` keeps Escape and
 * the backdrop from closing it while work is in flight.
 */
export function FederationDialog({
  open = false,
  onClose,
  title,
  description,
  footer,
  closeLabel = 'Close',
  dismissible = true,
  className,
  children,
  ...props
}) {
  if (!title) throw new Error('FederationDialog requires a title')
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef(null)
  const openerRef = useRef(null)
  const openRef = useRef(open)
  openRef.current = open

  // Removed from the page while open, the dialog fires no close event and
  // focus would be left on <body>: put it back on the opener instead, unless
  // something else has taken it by then.
  useEffect(() => () => {
    // Read, not cleared: under StrictMode this cleanup also runs between
    // two mounts of a dialog that stays open, and its close needs the opener.
    const opener = openerRef.current
    if (!opener) return
    setTimeout(() => {
      const active = document.activeElement
      if ((!active || active === document.body) && opener.isConnected) opener.focus?.()
    }, 0)
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      openerRef.current = document.activeElement
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
      const target = dialog.querySelector('[data-autofocus]')
      target?.focus?.()
      target?.select?.()
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
    }
  }, [open])

  // Put focus back the moment the dialog closes, however it was closed, not
  // when its close event arrives. That event comes later (in Chromium, with
  // the next frame), when focus may have gone on to something else: even to
  // another dialog that has opened and been removed since, leaving focus on
  // <body> on its way back to that dialog's opener. Browsers that put focus
  // back themselves leave nothing to do here.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog || typeof MutationObserver !== 'function') return undefined
    const observer = new MutationObserver(() => {
      // Closed and opened again before this ran: the opener is the new one's.
      if (dialog.open) return
      const opener = openerRef.current
      openerRef.current = null
      // Never pull focus away from where something else has put it.
      const active = document.activeElement
      const adrift = !active || active === document.body || dialogRef.current?.contains(active)
      if (adrift && opener?.isConnected) opener.focus?.()
    })
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })
    return () => observer.disconnect()
  }, [])

  // Fires for Escape as well as for close(). If `open` is still true the
  // person closed it and the host has to be told. Focus is not touched here.
  const handleClose = useCallback(() => {
    // The event is delivered after close() returns. If the dialog has been
    // opened again by then, this event belongs to the earlier closing and
    // must not close the new one.
    if (dialogRef.current?.open) return
    if (openRef.current) onClose?.()
  }, [onClose])
  const handleCancel = useCallback((event) => {
    if (!dismissible) event.preventDefault()
  }, [dismissible])

  return (
    <dialog
      ref={dialogRef}
      className={cx('fd-dialog', className)}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={handleClose}
      onCancel={handleCancel}
      onClick={(event) => { if (dismissible && event.target === event.currentTarget) onClose?.() }}
      {...props}
    >
      <div className="fd-dialog__surface">
        <div className="fd-dialog__header">
          <h2 className="fd-dialog__title" id={titleId}>{title}</h2>
          {closeLabel ? <button type="button" className="fd-dialog__close" disabled={!dismissible} onClick={() => onClose?.()}>{closeLabel}</button> : null}
        </div>
        {description ? <p className="fd-dialog__description" id={descriptionId}>{description}</p> : null}
        {children ? <div className="fd-dialog__body">{children}</div> : null}
        {footer ? <div className="fd-dialog__footer">{footer}</div> : null}
      </div>
    </dialog>
  )
}
