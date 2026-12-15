import React from 'react'
import { cx } from '../controls/util.js'
import { federationOverlayPanelId, federationOverlayToggleId } from './OverlayPanel.jsx'

/**
 * The button that shows and hides one FederationOverlayPanel. It says which
 * panel it controls and whether that panel is shown. `compact` draws the
 * icon alone; the label is still the button's name.
 */
export function FederationOverlayToggle({ id, label, icon: Icon, open = false, onToggle, compact = false, className, ...props }) {
  if (!id) throw new Error('FederationOverlayToggle requires an id')
  if (!label) throw new Error('FederationOverlayToggle requires a label')
  return (
    <button
      type="button"
      {...props}
      id={federationOverlayToggleId(id)}
      className={cx('fd-overlay-toggle', className)}
      aria-pressed={open}
      aria-controls={federationOverlayPanelId(id)}
      title={label}
      data-compact={compact && Icon ? 'true' : undefined}
      onClick={onToggle}
    >
      {Icon ? <span className="fd-overlay-toggle__icon" aria-hidden="true"><Icon /></span> : null}
      <span className="fd-overlay-toggle__label">{label}</span>
    </button>
  )
}
