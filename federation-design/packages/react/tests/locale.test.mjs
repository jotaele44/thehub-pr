import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pkgRoot, publicExports, stylePath } from '../scripts/sources.mjs'
import {
  FEDERATION_DEFAULT_LOCALES,
  FEDERATION_LOCALES,
  FEDERATION_SHELL_MESSAGES,
  createFederationTranslator,
  missingFederationMessages,
  resolveFederationLocale,
} from '../src/locale.js'

const provider = readFileSync(join(pkgRoot, 'src', 'i18n.jsx'), 'utf8')
const pure = readFileSync(join(pkgRoot, 'src', 'locale.js'), 'utf8')
const css = readFileSync(stylePath('controls.css'), 'utf8')

test('every federation GUI ships Puerto Rican Spanish and English', () => {
  assert.deepEqual([...FEDERATION_DEFAULT_LOCALES], ['es-PR', 'en'])
  assert.equal(FEDERATION_LOCALES['es-PR'].lang, 'es-PR')
  assert.equal(FEDERATION_LOCALES['es-PR'].label, 'Español')
  assert.equal(FEDERATION_LOCALES['es-PR'].flag, '🇵🇷')
  assert.equal(FEDERATION_LOCALES.en.lang, 'en')
  assert.equal(FEDERATION_LOCALES.en.label, 'English')
  assert.equal(FEDERATION_LOCALES.en.flag, '🇺🇸')
})

test('a saved language wins over the application default and the browser', () => {
  assert.equal(resolveFederationLocale({ stored: 'en', defaultLocale: 'es-PR', languages: ['es-PR'] }), 'en')
  assert.equal(resolveFederationLocale({ stored: 'es-PR', defaultLocale: 'en', languages: ['en-US'] }), 'es-PR')
})

test('the application default applies to a new visitor, whatever the browser prefers', () => {
  assert.equal(resolveFederationLocale({ defaultLocale: 'es-PR', languages: ['en-US'] }), 'es-PR')
  assert.equal(resolveFederationLocale({ stored: null, defaultLocale: 'en', languages: ['es'] }), 'en')
})

test('with no saved language and no default, the first browser language the application ships decides', () => {
  assert.equal(resolveFederationLocale({ languages: ['en-US', 'es'] }), 'en')
  assert.equal(resolveFederationLocale({ languages: ['es-419'] }), 'es-PR')
  assert.equal(resolveFederationLocale({ languages: ['ES-pr'] }), 'es-PR')
  assert.equal(resolveFederationLocale({ languages: ['fr-FR', 'en-GB'] }), 'en')
})

test('a browser with none of the shipped languages, or none at all, gets the first allowed locale', () => {
  assert.equal(resolveFederationLocale({ languages: ['fr-FR', 'de'] }), 'es-PR')
  assert.equal(resolveFederationLocale({ languages: [] }), 'es-PR')
  assert.equal(resolveFederationLocale({ languages: null }), 'es-PR')
  assert.equal(resolveFederationLocale(), 'es-PR')
  assert.equal(resolveFederationLocale({ allowedLocales: ['en'] }), 'en')
})

test('values outside allowedLocales are ignored at every step', () => {
  assert.equal(resolveFederationLocale({ stored: 'fr', defaultLocale: 'en' }), 'en')
  assert.equal(resolveFederationLocale({ stored: 'es-PR', defaultLocale: 'es-PR', allowedLocales: ['en'] }), 'en')
  assert.equal(resolveFederationLocale({ stored: 42, defaultLocale: undefined, languages: [null, '', 'en'] }), 'en')
})

test('a translator reads the current language, then the fallback, then returns the key', () => {
  const messages = { 'es-PR': { save: 'Guardar' }, en: { save: 'Save', close: 'Close' } }
  const es = createFederationTranslator(messages, 'es-PR')
  assert.equal(es('save'), 'Guardar')
  assert.equal(es('close'), 'Close')
  assert.equal(es('missing.key'), 'missing.key')
  assert.equal(createFederationTranslator(messages, 'en')('save'), 'Save')
})

test('a translator never renders undefined, whatever it is given', () => {
  assert.equal(createFederationTranslator(undefined, 'es-PR')('save'), 'save')
  assert.equal(createFederationTranslator({}, 'fr')('save'), 'save')
  assert.equal(createFederationTranslator({ en: { count: 3 } }, 'en')('count'), 'count')
  // Object.prototype members are not messages.
  assert.equal(createFederationTranslator({ en: {} }, 'en')('toString'), 'toString')
  assert.equal(createFederationTranslator({ en: {} }, 'en')('constructor'), 'constructor')
})

test('placeholders are filled by name, and a missing value stays visible', () => {
  const t = createFederationTranslator({ en: { rows: '{count} rows in {place}', plain: 'No variables' } }, 'en')
  assert.equal(t('rows', { count: 0, place: 'Ponce' }), '0 rows in Ponce')
  assert.equal(t('rows', { count: 12 }), '12 rows in {place}')
  assert.equal(t('rows'), '{count} rows in {place}')
  assert.equal(t('plain', { count: 1 }), 'No variables')
  // A value is inserted as text and is not expanded again.
  assert.equal(t('rows', { count: '{place}', place: 'x' }), '{place} rows in x')
})

test('missingFederationMessages names the keys each language lacks', () => {
  assert.deepEqual(missingFederationMessages({ 'es-PR': { a: 'A', b: 'B' }, en: { a: 'A', c: 'C' } }), { 'es-PR': ['c'], en: ['b'] })
  assert.deepEqual(missingFederationMessages({ 'es-PR': { a: 'A' }, en: { a: 'A' } }), {})
  assert.deepEqual(missingFederationMessages({ en: { a: 'A' } }), { 'es-PR': ['a'] })
  assert.deepEqual(missingFederationMessages(undefined), {})
})

test("the shell's own words exist in both languages", () => {
  assert.deepEqual(missingFederationMessages(FEDERATION_SHELL_MESSAGES), {})
  const es = createFederationTranslator(FEDERATION_SHELL_MESSAGES, 'es-PR')
  assert.equal(es('shell.skip'), 'Saltar al contenido principal')
  assert.equal(createFederationTranslator(FEDERATION_SHELL_MESSAGES, 'en')('shell.skip'), 'Skip to main content')
})

test('the language module has no React, no DOM and no dependency', () => {
  assert.doesNotMatch(pure, /from\s+'|import\s|document\.|window\.|<[A-Za-z]/)
  const imports = [...provider.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1])
  assert.deepEqual(imports.sort(), ['./locale.js', 'react'])
})

test('the provider writes lang to the document root and keeps the choice per repository', () => {
  assert.match(provider, /document\.documentElement\.lang = /)
  assert.match(provider, /`fd-locale:\$\{repo \|\| 'default'\}`/)
  // Storage can throw (private mode, blocked site data); the page must still render.
  assert.equal((provider.match(/try \{ [^}]*localStorage[^}]*\} catch \{/g) || []).length, 2)
  assert.match(provider, /if \(locales\.includes\(next\)\) setLocaleState\(next\)/)
})

test('only the strict hook throws outside a provider', () => {
  const strict = provider.match(/export function useFederationLocale\(\) \{[\s\S]*?\n\}/)?.[0] || ''
  const optional = provider.match(/export function useFederationLocaleOptional\(\) \{[\s\S]*?\n\}/)?.[0] || ''
  assert.match(strict, /throw new Error\('useFederationLocale must be used within a FederationLocaleProvider'\)/)
  assert.match(optional, /return useContext\(LocaleContext\)/)
  assert.doesNotMatch(optional, /throw/)
})

test('the language switch is named by language, not by flag', () => {
  assert.match(provider, /role="group" aria-label=\{groupLabel\}/)
  assert.match(provider, /aria-pressed=\{code === locale\}/)
  assert.match(provider, /lang=\{entry\.lang\}/)
  assert.match(provider, /className="fd-locale-toggle__flag" aria-hidden="true"/)
  assert.match(provider, /aria-label=\{showLabels \? undefined : entry\.label\}/)
  // With no flag to show, the name is always on screen.
  assert.match(provider, /showLabels \|\| !entry\.flag/)
  assert.match(provider, /type="button"/)
})

test('each language option meets the touch minimum and shows keyboard focus', () => {
  const option = css.match(/\.fd-locale-toggle__option \{[^}]*\}/)?.[0] || ''
  assert.match(option, /min-width: var\(--fd-touch-min\)/)
  assert.match(option, /min-height: var\(--fd-touch-min\)/)
  assert.match(css, /\.fd-locale-toggle__option:focus-visible \{\s*outline:/)
  assert.match(css, /forced-colors: active\) \{\s*\.fd-locale-toggle__option\[aria-pressed="true"\]/)
})

test('the language API is exported', () => {
  const exported = publicExports()
  for (const name of [
    'FederationLocaleProvider', 'useFederationLocale', 'useFederationLocaleOptional', 'useFederationShellLabels', 'FederationLocaleToggle',
    'resolveFederationLocale', 'createFederationTranslator', 'missingFederationMessages',
    'FEDERATION_LOCALES', 'FEDERATION_DEFAULT_LOCALES', 'FEDERATION_FALLBACK_LOCALE', 'FEDERATION_SHELL_MESSAGES',
  ]) assert.ok(exported.has(name), `${name} is not exported`)
})
