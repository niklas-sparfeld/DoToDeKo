import { browserStorage } from './browser-storage.js'
// Local browser profile. The server has no accounts; nickname and skin live in localStorage.
import { DEFAULT_SKIN, SKINS, normalizeSkin } from './skins.js'
import { t } from './i18n.js'

const KEY = 'bramblewatch.profile'
const $ = (id) => document.getElementById(id)

function normalize(value) {
  if (!value || typeof value !== 'object') return null
  const nickname = typeof value.nickname === 'string'
    ? value.nickname.trim().replace(/\s+/g, ' ').slice(0, 24)
    : ''
  return nickname ? { nickname, skin: normalizeSkin(value.skin) } : null
}

export function createProfile() {
  const dialog = $('profile')
  const form = $('profileForm')
  const input = $('nickname')
  const skinSelect = $('skin')
  const cancel = $('profileCancel')
  const title = $('profileTitle')
  let sessionProfile = null
  let done = null
  const listeners = new Set()

  function renderSkins() {
    if (!skinSelect) return
    const selected = skinSelect.value || DEFAULT_SKIN
    skinSelect.replaceChildren()
    for (const skin of SKINS) {
      const option = document.createElement('option')
      option.value = skin.id
      option.textContent = t('profile.skin.' + skin.id, undefined, skin.name) + ' · ' +
        t('profile.skin.' + skin.id + 'Hint', undefined, skin.hint)
      skinSelect.append(option)
    }
    skinSelect.value = selected
  }
  renderSkins()

  function refreshLanguage() {
    renderSkins()
    if (dialog.open) title.textContent = t(current() ? 'profile.titleEdit' : 'profile.titleChoose')
  }

  function current() {
    if (sessionProfile) return sessionProfile
    try {
      return normalize(JSON.parse(browserStorage()?.getItem(KEY)))
    } catch {
      return null
    }
  }

  function open({ optional = false, onDone = null } = {}) {
    const saved = current()
    title.textContent = t(saved ? 'profile.titleEdit' : 'profile.titleChoose')
    input.value = saved?.nickname ?? ''
    if (skinSelect) skinSelect.value = saved?.skin ?? DEFAULT_SKIN
    cancel.hidden = !optional
    done = onDone
    if (!dialog.open) dialog.showModal()
    input.focus()
    input.select()
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const nickname = normalize({ nickname: input.value })?.nickname
    if (!nickname) {
      input.focus()
      return
    }
    const skin = normalizeSkin(skinSelect?.value)
    try {
      browserStorage().setItem(KEY, JSON.stringify({ nickname, skin }))
      sessionProfile = null
    } catch {
      sessionProfile = { nickname, skin }
    }
    for (const listener of listeners) listener()
    const callback = done
    done = null
    dialog.close()
    callback?.()
  })
  cancel.addEventListener('click', () => {
    done = null
    dialog.close()
  })
  dialog.addEventListener('cancel', (event) => {
    if (!optionalProfile()) event.preventDefault()
    else done = null
  })
  function optionalProfile() {
    return !cancel.hidden
  }

  return {
    current,
    open,
    refreshLanguage,
    subscribe: listener => listeners.add(listener),
    nickname: () => current()?.nickname ?? '',
    skin: () => current()?.skin ?? DEFAULT_SKIN,
  }
}
