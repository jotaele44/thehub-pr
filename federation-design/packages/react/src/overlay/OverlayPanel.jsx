import React from 'react'
import { cx } from '../controls/util.js'

export const federationOverlayPanelId = (id) => `overlay-panel-${id}`
export const federationOverlayToggleId = (id) => `overlay-toggle-${id}`

// React 19 knows `inert` as a boolean attribute and drops an empty string;
// React 18 does not know it and drops a boolean. Each gets the form it keeps.
const INERT_ON = Number.parseInt(React.version, 10) >= 19 ? true : ''

/**
 * A floating panel over the map (FEDERATION_GUI_STANDARD.md section 4.1).
 *
 * Not a dialog: it does not trap focus, dim the page or stop the map outside
 * its box from being used. A closed panel stays mounted, so what a person
 * typed or scrolled to in it survives, but it is `hidden` and `inert`: it
 * takes no focus and is not announced. Closing it returns focus to its
 * FederationOverlayToggle.
 *
 * Controlled: `open` decides whether it is shown and `onClose` is called by
 * its close button. `side` ("left" or "right") places it against that edge of
 * its positioned container; without it the host positions the panel.
 */
export function FederationOverlayPanel({
  id,
  title,
  open = false,
  onClose,
  closeLabel = 'Close panel',
  side,
  keepMounted = true,
  panelRef,
  className,
  bodyClassName,
  children,
  ...props
}) {
  if (!id) throw new Error('FederationOverlayPanel requires an id')
  if (!title) throw new Error('FederationOverlayPanel requires a title')
  const panelId = federationOverlayPanelId(id)
  const titleId = `${panelId}-title`
  const close = () => {
    onClose?.()
    document.getElementById(federationOverlayToggleId(id))?.focus()
  }
  return (
    <section
      {...props}
      ref={panelRef}
      id={panelId}
      className={cx('fd-overlay-panel', className)}
      aria-labelledby={titleId}
      data-side={side}
      hidden={!open}
      inert={open ? undefined : INERT_ON}
    >
      {/* A div, not a header: inside a section it would still read as one more banner-like region to some tools. */}
      <div className="fd-overlay-panel__header">
        <h2 className="fd-overlay-panel__title" id={titleId}>{title}</h2>
        <button type="button" className="fd-overlay-panel__close" onClick={close} aria-label={closeLabel} title={closeLabel}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className={cx('fd-overlay-panel__body', bodyClassName)}>{open || keepMounted ? children : null}</div>
    </section>
  )
}
