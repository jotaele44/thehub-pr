// How much of each edge of the map is covered by chrome, in CSS pixels.
// Overlays never resize the map (FEDERATION_GUI_STANDARD.md section 4.1,
// rule 3); they report what they cover and the host passes it to camera moves
// (rule 4), so a target lands in the part of the map a person can see.

export const FEDERATION_NO_INSETS = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 })

const px = (value) => {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

/** Insets with every edge present and non-negative: the `padding` map engines take. */
export function federationInsetPadding(insets) {
  return { top: px(insets?.top), right: px(insets?.right), bottom: px(insets?.bottom), left: px(insets?.left) }
}

/**
 * The `[x, y]` pixel offset that puts a camera target at the centre of the
 * free area instead of the centre of the window. For engines whose camera
 * moves take an offset rather than a padding.
 */
export function federationInsetOffset(insets) {
  const { top, right, bottom, left } = federationInsetPadding(insets)
  return [(left - right) / 2, (top - bottom) / 2]
}
