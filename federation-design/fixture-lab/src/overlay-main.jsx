// Overlay fixture: a stand-in for a full-window map with two floating panels
// over it (FEDERATION_GUI_STANDARD.md section 4.1). No map engine: what is
// under test is that the backdrop never changes size, that it stays usable
// beside an open panel, and how the panels and their toggles behave. Driven
// by tests/runtime-matrix.mjs, which is where the expectations live.
// `?repo=` and `?theme=` select the accent and theme.
import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  FEDERATION_NO_INSETS,
  FederationOverlayPanel,
  FederationOverlayToggle,
  federationInsetOffset,
  useFederationOverlayLayout,
} from '@pr-federation/react'
import '../../styles/foundation.css'
import '../../styles/primitives.css'
import '../../styles/states.css'
import '../../styles/controls.css'
import '../../styles/shell.css'
import '../../styles/overlay.css'
import './overlay-styles.css'

const params = new URLSearchParams(window.location.search)
const repo = params.get('repo') || 'skywatcher-pr'
const theme = params.get('theme') || 'light'
document.documentElement.setAttribute('data-repo', repo)
document.documentElement.setAttribute('data-theme', theme)

const Layers = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" /></svg>
)
const PANELS = ['layers', 'cases']

function useNarrow() {
  const query = '(max-width: 767.98px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setNarrow(list.matches)
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [])
  return narrow
}

function Fixture() {
  const narrow = useNarrow()
  // One panel at a time where two do not fit.
  const layout = useFederationOverlayLayout('fd-fixture-overlay', PANELS, { exclusive: narrow })
  const [mapClicks, setMapClicks] = useState(0)
  const [note, setNote] = useState('')
  const insets = layout.isOpen('cases') && !narrow ? { ...FEDERATION_NO_INSETS, right: 332 } : FEDERATION_NO_INSETS
  return (
    <div className="lab-overlay" data-fixture-id="OVERLAY">
      {/* The backdrop: fixed, full window, never resized by anything above it. */}
      <div className="lab-map" id="map" role="region" aria-label="Map">
        <button type="button" id="map-target" className="lab-map__target" onClick={() => setMapClicks((count) => count + 1)}>
          Map clicks: <span id="map-clicks">{mapClicks}</span>
        </button>
        <output id="camera-offset" className="lab-map__offset">{federationInsetOffset(insets).join(',')}</output>
      </div>
      <header className="lab-bar">
        <h1 id="page-title" className="lab-bar__title">Overlay fixture</h1>
        <FederationOverlayToggle id="layers" label="Layers" icon={Layers} compact={narrow} open={layout.isOpen('layers')} onToggle={() => layout.toggle('layers')} />
        <FederationOverlayToggle id="cases" label="Case list" open={layout.isOpen('cases')} onToggle={() => layout.toggle('cases')} />
      </header>
      <div className="fd-overlay-frame lab-frame">
        <FederationOverlayPanel id="layers" title="Layers" side="left" open={layout.isOpen('layers')} onClose={() => layout.close('layers')}>
          <div className="lab-panel-body">
            <label><input type="checkbox" id="layer-heat" /> Heatmap</label>
            <label><input type="checkbox" id="layer-terrain" /> Terrain</label>
          </div>
        </FederationOverlayPanel>
        <FederationOverlayPanel id="cases" title="Case list" side="right" closeLabel="Close case list" open={layout.isOpen('cases')} onClose={() => layout.close('cases')}>
          <div className="lab-panel-body">
            <label htmlFor="case-note">Search cases</label>
            <input id="case-note" type="text" value={note} onChange={(event) => setNote(event.target.value)} />
            <ul>{Array.from({ length: 40 }, (_, index) => <li key={index}>Case {index + 1}</li>)}</ul>
          </div>
        </FederationOverlayPanel>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')).render(<Fixture />)
