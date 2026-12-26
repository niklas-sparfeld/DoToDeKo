// German text shared by dynamic messages, repeated labels and authored content.
import de from './locales/de.js'

export const LANGUAGE = 'de'

let missingReporter = (key) => {
  if (typeof console !== 'undefined' && isDevelopment()) {
    console.warn(`[i18n] Missing German translation for "${key}"`)
  }
}

function isDevelopment() {
  if (globalThis.__BRAMBLEWATCH_DEV__) return true
  try {
    const host = globalThis.location?.hostname
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true
  } catch {}
  return false
}

export function setMissingKeyReporter(reporter) {
  missingReporter = typeof reporter === 'function' ? reporter : () => {}
}

function lookup(key) {
  const entry = de?.[key]
  return entry === undefined || entry === null ? undefined : entry
}

function pickPlural(entry, count) {
  if (!entry || typeof entry !== 'object') return entry
  let category = 'other'
  try {
    category = new Intl.PluralRules(LANGUAGE).select(Number(count) || 0)
  } catch {}
  return entry[category] ?? entry.other ?? entry.one ?? Object.values(entry)[0]
}

function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value)
  try {
    return new Intl.NumberFormat(LANGUAGE).format(value)
  } catch {
    return String(value)
  }
}

function formatParams(template, params) {
  if (!params || typeof params !== 'object') return template
  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name) => {
    if (!Object.hasOwn(params, name)) return whole
    const value = params[name]
    if (typeof value === 'number') return formatNumber(value)
    return value == null ? '' : String(value)
  })
}

export function formatNumberFor(value, options = undefined) {
  try {
    return new Intl.NumberFormat(LANGUAGE, options).format(value)
  } catch {
    return String(value)
  }
}

export function formatQuantity(value) {
  return formatNumberFor(value)
}

export function t(key, params = undefined, fallback = undefined) {
  const entry = lookup(key)
  if (entry === undefined) {
    if (fallback !== undefined) return fallback
    missingReporter(key)
    return key
  }
  const count = params && typeof params === 'object' && Object.hasOwn(params, 'count')
    ? params.count : undefined
  const chosen = count !== undefined ? pickPlural(entry, count) : entry
  if (typeof chosen !== 'string') {
    if (fallback !== undefined) return fallback
    return typeof chosen?.other === 'string' ? chosen.other : key
  }
  return formatParams(chosen, params)
}

export function tn(key, count, params = {}) {
  const values = { count, ...params }
  // An explicit `count` always participates in plural selection and formatting.
  return t(key, values, typeof params.fallback === 'string' ? params.fallback : undefined)
}

export function hasTranslation(key) {
  return lookup(key) !== undefined
}

export function translationEntry(key) {
  return lookup(key)
}

// Authored catalog fields are addressed by stable content ID and field name,
// never by array position or English prose.
export function content(kind, id, field, fallback = '') {
  const key = `content.${kind}.${id}.${field}`
  return t(key, undefined, fallback)
}

export function contentCount(kind, id, field, count, fallback = '') {
  const key = `content.${kind}.${id}.${field}`
  const entry = lookup(key)
  if (entry === undefined) return fallback
  return formatParams(pickPlural(entry, count), { count })
}

export function missingPlaceholders(template) {
  const names = new Set()
  if (typeof template !== 'string') return names
  for (const match of template.matchAll(/\{([A-Za-z0-9_]+)\}/g)) names.add(match[1])
  return names
}

export function collectPlaceholders(entry) {
  const names = new Set()
  if (typeof entry === 'string') {
    for (const name of missingPlaceholders(entry)) names.add(name)
  } else if (entry && typeof entry === 'object') {
    for (const value of Object.values(entry)) {
      for (const name of missingPlaceholders(value)) names.add(name)
    }
  }
  return names
}
