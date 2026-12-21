// Shared language buttons and the first-run language gate.
import {
  SUPPORTED_LANGUAGES, LANGUAGE_NAMES, LANGUAGE_TAGS, changeLanguage, getLanguage,
  onLanguageChange, preferredBrowserLanguage, readLanguagePreference, activateLanguage,
} from './i18n.js'

export function renderLanguageButtons(container, { onSelect = null } = {}) {
  if (!container) return () => {}
  container.replaceChildren()
  const buttons = []
  for (const code of SUPPORTED_LANGUAGES) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'language-choice'
    button.dataset.language = code
    button.lang = LANGUAGE_TAGS[code]
    button.textContent = LANGUAGE_NAMES[code]
    button.setAttribute('aria-pressed', String(code === getLanguage()))
    button.addEventListener('click', () => {
      changeLanguage(code)
      onSelect?.(code)
    })
    container.append(button)
    buttons.push(button)
  }
  const sync = () => {
    const active = getLanguage()
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.language === active))
    }
  }
  const unsubscribe = onLanguageChange(sync)
  container.__languageCleanup = unsubscribe
  return () => {
    unsubscribe()
    if (container.__languageCleanup === unsubscribe) delete container.__languageCleanup
  }
}

export function setupLanguageGate(dialog, { onReady = () => {} } = {}) {
  if (!dialog) {
    onReady('en')
    return { open() {}, choose() {}, isPending: () => false }
  }
  let pending = false
  let ready = false
  const buttons = [...dialog.querySelectorAll('[data-language]')]
  const choose = (code, { focus = false } = {}) => {
    if (!pending) return false
    if (!SUPPORTED_LANGUAGES.includes(code)) return false
    changeLanguage(code)
    pending = false
    if (dialog.open) dialog.close()
    document.documentElement.classList.remove('language-pending')
    if (focus) dialog.querySelector(`[data-language="${code}"]`)?.focus()
    if (!ready) {
      ready = true
      onReady(code)
    }
    return true
  }
  for (const button of buttons) {
    button.addEventListener('click', () => choose(button.dataset.language))
  }
  dialog.addEventListener('cancel', (event) => {
    if (pending) event.preventDefault()
  })
  function open() {
    pending = true
    document.documentElement.classList.add('language-pending')
    if (!dialog.open) dialog.showModal()
    const preferred = preferredBrowserLanguage()
    const target = buttons.find(button => button.dataset.language === (preferred ?? 'en')) ??
      buttons.find(button => button.dataset.language === 'en') ?? buttons[0]
    try { target?.focus({ preventScroll: true }) } catch {}
  }
  return {
    open,
    choose,
    isPending: () => pending,
    ready: () => ready,
  }
}

// Restore a valid stored preference before revealing the page. Returns true
// when a valid language was found and the gate can be skipped.
export function restoreLanguage(storage = undefined) {
  const saved = readLanguagePreference(storage)
  if (!saved) return false
  activateLanguage(saved, { notify: true })
  document.documentElement.classList.remove('language-pending')
  return true
}
