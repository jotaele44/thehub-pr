// Dates and numbers in the language on screen (FEDERATION_GUI_STANDARD.md §14
// rule 8). Pure, on Intl; `locale` is the value from useFederationLocale().
// A value that is missing or cannot be read comes back as an empty string, so
// a page never shows "Invalid Date" or "NaN".

function toDate(value) {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : null
}

export function formatDate(value, locale, options = { dateStyle: 'medium' }) {
  const date = toDate(value)
  return date ? new Intl.DateTimeFormat(locale, options).format(date) : ''
}

export function formatDateTime(value, locale, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  return formatDate(value, locale, options)
}

export function formatNumber(value, locale, options) {
  const number = toNumber(value)
  return number === null ? '' : new Intl.NumberFormat(locale, options).format(number)
}

export function formatCurrency(value, locale, currency = 'USD', options) {
  return formatNumber(value, locale, { style: 'currency', currency, ...options })
}
