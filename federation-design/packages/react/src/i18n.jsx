import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import {
  FEDERATION_DEFAULT_LOCALES,
  FEDERATION_LOCALES,
  FEDERATION_SHELL_MESSAGES,
  createFederationTranslator,
  resolveFederationLocale,
} from './locale.js'

const LocaleContext = createContext(null)

function cx(...values) {
  return values.filter(Boolean).join(' ')
}

function readInitialLocale(storageKey, defaultLocale, allowedLocales) {
  let stored
  let languages = []
  if (typeof window !== 'undefined') {
    try { stored = window.localStorage.getItem(storageKey) } catch { /* private mode */ }
    languages = window.navigator?.languages || (window.navigator?.language ? [window.navigator.language] : [])
  }
  return resolveFederationLocale({ stored, defaultLocale, languages, allowedLocales })
}

/**
 * Holds the language and writes it to the document root (`lang`).
 *
 * `repo` names the saved preference, `fd-locale:<repo>`. `defaultLocale` is
 * where a new visitor starts; a saved preference always wins over it.
 * `messages` is `{ 'es-PR': { key: 'texto' }, en: { key: 'text' } }` and is
 * what `t` reads. The provider stores nothing else and loads nothing.
 */
export function FederationLocaleProvider({ repo, defaultLocale, locales = FEDERATION_DEFAULT_LOCALES, messages, children }) {
  const storageKey = `fd-locale:${repo || 'default'}`
  const [locale, setLocaleState] = useState(() => readInitialLocale(storageKey, defaultLocale, locales))

  useEffect(() => {
    document.documentElement.lang = FEDERATION_LOCALES[locale]?.lang || locale
    try { window.localStorage.setItem(storageKey, locale) } catch { /* private mode */ }
  }, [locale, storageKey])

  const setLocale = useCallback((next) => {
    if (locales.includes(next)) setLocaleState(next)
  }, [locales])
  const value = useMemo(() => ({
    locale,
    locales,
    setLocale,
    t: createFederationTranslator(messages, locale),
  }), [locale, locales, setLocale, messages])

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useFederationLocale() {
  const ctx = useContext(LocaleContext)
  if (!ctx) throw new Error('useFederationLocale must be used within a FederationLocaleProvider')
  return ctx
}

/**
 * The same value as useFederationLocale(), or null when no provider is
 * mounted. For a leaf component (a chip, a table, a form field) that is also
 * rendered on its own, in a test or in an application that has not adopted the
 * language layer: it falls back to its own default instead of throwing.
 */
export function useFederationLocaleOptional() {
  return useContext(LocaleContext)
}

/**
 * The shell's own labels in the current language, named as FederationAppShell
 * names its props: `<FederationAppShell {...useFederationShellLabels()} />`.
 */
export function useFederationShellLabels() {
  const { locale } = useFederationLocale()
  return useMemo(() => {
    const t = createFederationTranslator(FEDERATION_SHELL_MESSAGES, locale)
    return { navLabel: t('shell.nav'), moreLabel: t('shell.more'), closeLabel: t('shell.close'), skipLabel: t('shell.skip') }
  }, [locale])
}

/**
 * The language switch: one button per language, the current one pressed.
 *
 * Each button is named by the language's own name ("Español", "English") and
 * carries that language's `lang`, so a screen reader pronounces it correctly
 * and a person can find their language without reading the current one. The
 * flag is decoration: it is hidden from assistive technology, and on systems
 * that draw no flag emoji the name is still there. `showLabels` puts the name
 * on screen beside the flag; without it the name is the accessible name and
 * the tooltip.
 */
export function FederationLocaleToggle({ label, showLabels = false, className, ...props }) {
  const { locale, locales, setLocale } = useFederationLocale()
  const groupLabel = label || createFederationTranslator(FEDERATION_SHELL_MESSAGES, locale)('locale.group')
  return (
    <div role="group" aria-label={groupLabel} className={cx('fd-locale-toggle', className)} {...props}>
      {locales.map((code) => {
        const entry = FEDERATION_LOCALES[code] || { lang: code, label: code, flag: '' }
        return (
          <button
            key={code}
            type="button"
            lang={entry.lang}
            className="fd-locale-toggle__option"
            aria-pressed={code === locale}
            aria-label={showLabels ? undefined : entry.label}
            title={showLabels ? undefined : entry.label}
            data-locale={code}
            onClick={() => setLocale(code)}
          >
            {entry.flag ? <span className="fd-locale-toggle__flag" aria-hidden="true">{entry.flag}</span> : null}
            {showLabels || !entry.flag ? <span className="fd-locale-toggle__name">{entry.label}</span> : null}
          </button>
        )
      })}
    </div>
  )
}
