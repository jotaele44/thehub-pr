import { useFederationLocaleOptional } from '@pr-federation/react'
import { englishT } from './index.js'

const ENGLISH = Object.freeze({ t: englishT, locale: 'en' })

// The translator and the language for a Hub component.
//
// Inside the application this is the language on screen. A shared component
// (a chip, a table, a form) is also rendered on its own in tests, with no
// provider; there it is English, the same text it had before the catalogue.
export function useT() {
  return useFederationLocaleOptional() || ENGLISH
}
