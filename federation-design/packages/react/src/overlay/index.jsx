// Overlays for the spatial-first profile (FEDERATION_GUI_STANDARD.md §4.1).
// Named re-exports only, so the public surface is readable here and the API
// snapshot check can see every name. The state helpers in layout.js are
// internal: hosts use the hook.
export { FederationOverlayPanel, federationOverlayPanelId, federationOverlayToggleId } from './OverlayPanel.jsx'
export { FederationOverlayToggle } from './OverlayToggle.jsx'
export { useFederationOverlayLayout } from './useOverlayLayout.js'
export { FEDERATION_NO_INSETS, federationInsetOffset, federationInsetPadding } from './insets.js'
