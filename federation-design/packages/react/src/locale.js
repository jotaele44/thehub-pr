// Language for a federation GUI (FEDERATION_GUI_STANDARD.md, "Language").
// No React and no DOM, so it can be tested directly and called before first
// paint, the same way theme.js is.

// The two languages every federation GUI ships. `lang` is the value written to
// the document root; `label` is the language's own name, which is what a
// person looking for their language can read; `flag` is decoration only and
// is never the accessible name.
export const FEDERATION_LOCALES = Object.freeze({
  'es-PR': Object.freeze({ lang: 'es-PR', label: 'Español', flag: '🇵🇷' }),
  en: Object.freeze({ lang: 'en', label: 'English', flag: '🇺🇸' }),
})

export const FEDERATION_DEFAULT_LOCALES = Object.freeze(['es-PR', 'en'])

// The language messages fall back to when the current one lacks a key.
export const FEDERATION_FALLBACK_LOCALE = 'en'

// A browser language such as "es", "es-419" or "en-US" matched to one of the
// allowed locales: exactly first, then by its primary subtag.
function matchLanguage(language, allowedLocales) {
  if (typeof language !== 'string' || language === '') return undefined
  const wanted = language.toLowerCase()
  const exact = allowedLocales.find((locale) => locale.toLowerCase() === wanted)
  if (exact) return exact
  const primary = wanted.split('-')[0]
  return allowedLocales.find((locale) => locale.toLowerCase().split('-')[0] === primary)
}

// Which language an application starts in.
//
// Order: the preference the person saved, then the application's own default,
// then the first of the browser's languages the application ships, then the
// first allowed locale. A saved preference always wins: `defaultLocale` is
// where a new visitor starts, not a lock.
export function resolveFederationLocale({
  stored,
  defaultLocale,
  languages = [],
  allowedLocales = FEDERATION_DEFAULT_LOCALES,
} = {}) {
  const allowed = (value) => typeof value === 'string' && allowedLocales.includes(value)
  if (allowed(stored)) return stored
  if (allowed(defaultLocale)) return defaultLocale
  for (const language of languages || []) {
    const match = matchLanguage(language, allowedLocales)
    if (match) return match
  }
  return allowedLocales[0] || FEDERATION_FALLBACK_LOCALE
}

// `{name}` placeholders only. A placeholder with no value is left as written,
// so a missing variable is visible in the page instead of silently empty.
function interpolate(template, vars) {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (whole, name) => (Object.hasOwn(vars, name) ? String(vars[name]) : whole))
}

// A lookup function for one language.
//
// `messages` is `{ 'es-PR': { key: 'texto' }, en: { key: 'text' } }`. A key
// missing from the current language is read from the fallback language; a key
// missing from both comes back as the key itself, so an untranslated string
// is obvious and nothing renders as `undefined`.
export function createFederationTranslator(messages, locale, fallbackLocale = FEDERATION_FALLBACK_LOCALE) {
  const current = messages?.[locale] || {}
  const fallback = messages?.[fallbackLocale] || {}
  return function t(key, vars) {
    const template = Object.hasOwn(current, key) ? current[key] : Object.hasOwn(fallback, key) ? fallback[key] : key
    return typeof template === 'string' ? interpolate(template, vars) : String(key)
  }
}

// Keys present in one language and absent from another. An application runs
// this in a test so a string added in one language cannot ship without the other.
export function missingFederationMessages(messages, locales = FEDERATION_DEFAULT_LOCALES) {
  const all = new Set(locales.flatMap((locale) => Object.keys(messages?.[locale] || {})))
  const missing = {}
  for (const locale of locales) {
    const absent = [...all].filter((key) => !Object.hasOwn(messages?.[locale] || {}, key)).sort()
    if (absent.length > 0) missing[locale] = absent
  }
  return missing
}

// The shell's own words. FederationAppShell takes each as a prop with an
// English default; `useFederationShellLabels()` returns them in the current
// language, ready to spread onto the shell.
export const FEDERATION_SHELL_MESSAGES = Object.freeze({
  'es-PR': Object.freeze({
    'shell.nav': 'Principal',
    'shell.more': 'Más',
    'shell.close': 'Cerrar',
    'shell.skip': 'Saltar al contenido principal',
    'locale.group': 'Idioma',
  }),
  en: Object.freeze({
    'shell.nav': 'Primary',
    'shell.more': 'More',
    'shell.close': 'Close',
    'shell.skip': 'Skip to main content',
    'locale.group': 'Language',
  }),
})
