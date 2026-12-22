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

export function normalizeProfile(value) {
  return normalize(value)
}

export function renderSkinOptions(select, selected = select?.value || DEFAULT_SKIN) {
  if (!select) return
  const chosen = normalizeSkin(selected)
  select.replaceChildren()
  for (const skin of SKINS) {
    const option = document.createElement('option')
    option.value = skin.id
    option.textContent = t('profile.skin.' + skin.id, undefined, skin.name) + ' · ' +
      t('profile.skin.' + skin.id + 'Hint', undefined, skin.hint)
    select.append(option)
  }
  select.value = chosen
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
    renderSkinOptions(skinSelect, skinSelect.value || DEFAULT_SKIN)
  }
  renderSkins()

  function refreshLanguage() {
    renderSkins()
    if (dialog.open) title.textContent = t(current() ? 'profile.titleEdit' : 'profile.titleChoose')
  }

  function current() {
    if (sessionProfile) return sessionProfile
    try {
      return normalize(JSON.parse(localStorage.getItem(KEY)))
    } catch {
      return null
    }
  }

  function store(profile) {
    const { nickname, skin } = profile
    try {
      localStorage.setItem(KEY, JSON.stringify({ nickname, skin }))
      sessionProfile = null
    } catch {
      sessionProfile = { nickname, skin }
    }
    for (const listener of listeners) listener()
  }

  function save({ nickname: rawNickname, skin: rawSkin } = {}) {
    const saved = normalize({ nickname: rawNickname, skin: rawSkin })
    if (!saved) return null
    store(saved)
    return saved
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
    store({ nickname, skin })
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
    save,
    refreshLanguage,
    subscribe: listener => listeners.add(listener),
    nickname: () => current()?.nickname ?? '',
    skin: () => current()?.skin ?? DEFAULT_SKIN,
  }
}
