// The Hub's languages (docs/FEDERATION_GUI_STANDARD.md §14).
import { createFederationTranslator } from '@pr-federation/react'
import en from './messages/en.js'
import esPR from './messages/es-PR.js'

export const messages = { 'es-PR': esPR, en }

export const HUB_REPO = 'thehub-pr'

// Where a new visitor starts: English, by decision. A saved choice wins after
// that (docs/FEDERATION_GUI_STANDARD.md §14 rule 2).
export const HUB_DEFAULT_LOCALE = 'en'

// English lookup for code that runs with no language in hand: the command
// model's defaults, and a navigation label resolved without a context.
export const englishT = createFederationTranslator(messages, 'en')

// A navigation label that follows the language. The shell and the command
// palette pass `{ t }` as the label context.
export const navLabel = (key) => (context) => (context?.t || englishT)(key)

// A stored value from a controlled vocabulary (a status, a source type, a
// sensitivity) shown in the language on screen. The stored value itself never
// changes: it is what the backend holds, what a filter compares and what a
// colour is chosen from. A value with no entry (an id, a tier, a producer's
// own term) is shown as recorded.
export function enumLabel(t, value) {
  if (value === undefined || value === null) return ''
  const key = `value.${value}`
  return Object.hasOwn(en, key) ? t(key) : String(value)
}
