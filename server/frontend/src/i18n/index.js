// The Hub's languages (docs/FEDERATION_GUI_STANDARD.md §14).
import { createFederationTranslator } from '@pr-federation/react'
import en from './messages/en.js'
import esPR from './messages/es-PR.js'

export const messages = { 'es-PR': esPR, en }

export const HUB_REPO = 'thehub-pr'

// Where a new visitor starts. English until every page's strings are
// extracted; the last change of that series decides the permanent default.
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

// §14 rule 9: the switch is not shown while pages are still English only,
// because `lang` has to match the text on the page. Reviewers and tests turn
// it on with VITE_LOCALE_SWITCH=1; the last change of the series removes this.
export function localeSwitchEnabled() {
  return import.meta.env.VITE_LOCALE_SWITCH === '1'
}
