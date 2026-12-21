// Browser text localization. English stays the canonical fallback; German
// entries are bundled beside it and resolved by stable semantic keys.
import en from './locales/en.js'
import de from './locales/de.js'

export const LANGUAGE_STORAGE = 'bramblewatch.language'
export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'de'])
export const DICTIONARIES = Object.freeze({ en, de })
export const LANGUAGE_TAGS = Object.freeze({ en: 'en', de: 'de' })
export const LANGUAGE_NAMES = Object.freeze({ en: 'English', de: 'Deutsch' })

let language = 'en'
let version = 0
let testStorage = undefined
const listeners = new Set()
let missingReporter = (key, lang) => {
  if (typeof console !== 'undefined' && isDevelopment()) {
    console.warn(`[i18n] Missing ${lang} translation for "${key}"`)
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

function storageOrDefault(storage) {
  if (storage !== undefined) return storage
  if (testStorage !== undefined) return testStorage
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

// Tests can supply a storage object or a disabled storage implementation.
export function setLanguageStorageForTests(storage) {
  testStorage = storage
}

export function normalizeLanguage(value) {
  return value === 'en' || value === 'de' ? value : null
}

export function isSupportedLanguage(value) {
  return normalizeLanguage(value) !== null
}

export function readLanguagePreference(storage) {
  const target = storageOrDefault(storage)
  if (!target || typeof target.getItem !== 'function') return null
  try {
    return normalizeLanguage(target.getItem(LANGUAGE_STORAGE))
  } catch {
    return null
  }
}

export function writeLanguagePreference(value, storage) {
  const lang = normalizeLanguage(value)
  if (!lang) return false
  const target = storageOrDefault(storage)
  if (!target || typeof target.setItem !== 'function') return false
  try {
    target.setItem(LANGUAGE_STORAGE, lang)
    return true
  } catch {
    return false
  }
}

export function getLanguage() {
  return language
}

export function localeVersion() {
  return version
}

export function onLanguageChange(listener) {
  if (typeof listener !== 'function') return () => {}
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function lookup(dict, key) {
  const entry = dict?.[key]
  return entry === undefined || entry === null ? undefined : entry
}

function pickPlural(entry, count, lang) {
  if (!entry || typeof entry !== 'object') return entry
  let category = 'other'
  try {
    category = new Intl.PluralRules(lang).select(Number(count) || 0)
  } catch {}
  return entry[category] ?? entry.other ?? entry.one ?? Object.values(entry)[0]
}

function formatNumber(value, lang) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value)
  try {
    return new Intl.NumberFormat(lang).format(value)
  } catch {
    return String(value)
  }
}

function formatParams(template, params, lang) {
  if (!params || typeof params !== 'object') return template
  return String(template).replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name) => {
    if (!Object.hasOwn(params, name)) return whole
    const value = params[name]
    if (typeof value === 'number') return formatNumber(value, lang)
    return value == null ? '' : String(value)
  })
}

export function formatNumberFor(value, lang = language, options = undefined) {
  try {
    return new Intl.NumberFormat(LANGUAGE_TAGS[lang] ?? 'en', options).format(value)
  } catch {
    return String(value)
  }
}

export function formatQuantity(value, lang = language) {
  return formatNumberFor(value, lang)
}

export function t(key, params = undefined, fallback = undefined) {
  const primary = lookup(DICTIONARIES[language], key)
  const entry = primary !== undefined
    ? primary
    : lookup(DICTIONARIES.en, key)
  if (primary === undefined && language !== 'en' && entry !== undefined) {
    missingReporter(key, language)
  }
  if (entry === undefined) {
    if (fallback !== undefined) return fallback
    missingReporter(key, language)
    return key
  }
  const count = params && typeof params === 'object' && Object.hasOwn(params, 'count')
    ? params.count : undefined
  const chosen = count !== undefined ? pickPlural(entry, count, language) : entry
  if (typeof chosen !== 'string') {
    if (fallback !== undefined) return fallback
    return typeof chosen?.other === 'string' ? chosen.other : key
  }
  return formatParams(chosen, params, language)
}

export function tn(key, count, params = {}) {
  const values = { count, ...params }
  // An explicit `count` always participates in plural selection and formatting.
  return t(key, values, typeof params.fallback === 'string' ? params.fallback : undefined)
}

export function hasTranslation(key, lang = language) {
  return lookup(DICTIONARIES[normalizeLanguage(lang) ?? 'en'], key) !== undefined
}

export function translationEntry(key, lang = language) {
  return lookup(DICTIONARIES[normalizeLanguage(lang) ?? 'en'], key)
}

// Authored catalog fields are addressed by stable content ID and field name,
// never by array position or English prose.
export function content(kind, id, field, fallback = '') {
  const key = `content.${kind}.${id}.${field}`
  return t(key, undefined, fallback)
}

export function contentCount(kind, id, field, count, fallback = '') {
  const key = `content.${kind}.${id}.${field}`
  const entry = lookup(DICTIONARIES[language], key) ?? lookup(DICTIONARIES.en, key)
  if (entry === undefined) return fallback
  return formatParams(pickPlural(entry, count, language), { count }, language)
}

function translateAttributes(element) {
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
    const key = element.getAttribute(`data-i18n-${attr}`)
    if (key) element.setAttribute(attr, t(key))
  }
}

export function applyTranslations(root = undefined) {
  let scope = root
  if (!scope) {
    if (typeof document === 'undefined') return
    scope = document
  }
  if (!scope?.querySelectorAll) return
  for (const element of scope.querySelectorAll('[data-i18n]')) {
    const key = element.getAttribute('data-i18n')
    if (!key) continue
    element.textContent = t(key)
  }
  for (const element of scope.querySelectorAll('[data-i18n-text]')) {
    const key = element.getAttribute('data-i18n-text')
    if (!key) continue
    const value = t(key)
    const first = element.firstChild
    if (first && first.nodeType === 3) first.nodeValue = value
    else element.textContent = value
  }
  for (const element of scope.querySelectorAll(
    '[data-i18n-aria-label],[data-i18n-title],[data-i18n-placeholder],[data-i18n-alt]')) {
    translateAttributes(element)
  }
}

function applyDocumentLanguage() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (root) root.lang = LANGUAGE_TAGS[language] ?? 'en'
  if (document.title !== undefined) document.title = t('app.title')
  applyTranslations(document)
}

function emitLanguageChange(previous) {
  version++
  for (const listener of listeners) {
    try {
      listener(language, previous)
    } catch (error) {
      console.warn('[i18n] Language listener failed', error)
    }
  }
}

// Apply a language without asking the browser storage layer. Used while
// restoring a valid preference and by tests that exercise module rendering.
export function activateLanguage(value, { notify = false } = {}) {
  const next = normalizeLanguage(value)
  if (!next) return false
  const previous = language
  language = next
  applyDocumentLanguage()
  if (notify && previous !== next) emitLanguageChange(previous)
  return true
}

// Persist and apply a user choice. Storage failures leave the in-memory
// language usable for this page load.
export function changeLanguage(value, { storage = undefined, notify = true } = {}) {
  const next = normalizeLanguage(value)
  if (!next) return false
  const previous = language
  writeLanguagePreference(next, storage)
  language = next
  applyDocumentLanguage()
  if (notify && previous !== next) emitLanguageChange(previous)
  return true
}

export function setLanguageListenerForTests(listener) {
  listeners.clear()
  if (typeof listener === 'function') listeners.add(listener)
}

export function languageChooserCopy() {
  return {
    title: 'Language / Sprache',
    languages: SUPPORTED_LANGUAGES.map(code => ({
      code,
      name: LANGUAGE_NAMES[code],
      lang: LANGUAGE_TAGS[code],
      pressed: code === language,
    })),
  }
}

export function preferredBrowserLanguage(nav = typeof navigator !== 'undefined' ? navigator : null) {
  const list = []
  if (Array.isArray(nav?.languages)) list.push(...nav.languages)
  if (typeof nav?.language === 'string') list.push(nav.language)
  for (const entry of list) {
    if (typeof entry !== 'string') continue
    const base = entry.toLowerCase().split('-')[0]
    if (base === 'en' || base === 'de') return base
  }
  return null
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
