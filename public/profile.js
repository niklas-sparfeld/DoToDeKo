// Local browser profile. The server has no accounts; nickname lives in localStorage.
const KEY = 'bramblewatch.profile'
const $ = (id) => document.getElementById(id)

function normalize(value) {
  if (!value || typeof value !== 'object') return null
  const nickname = typeof value.nickname === 'string'
    ? value.nickname.trim().replace(/\s+/g, ' ').slice(0, 24)
    : ''
  return nickname ? { nickname } : null
}

export function createProfile() {
  const dialog = $('profile')
  const form = $('profileForm')
  const input = $('nickname')
  const cancel = $('profileCancel')
  const title = $('profileTitle')
  let done = null
  const listeners = new Set()

  function current() {
    try {
      return normalize(JSON.parse(localStorage.getItem(KEY)))
    } catch {
      return null
    }
  }

  function open({ optional = false, onDone = null } = {}) {
    const saved = current()
    title.textContent = saved ? 'Edit profile' : 'Choose your profile'
    input.value = saved?.nickname ?? ''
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
    try {
      localStorage.setItem(KEY, JSON.stringify({ nickname }))
    } catch {}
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
    subscribe: listener => listeners.add(listener),
    nickname: () => current()?.nickname ?? '',
  }
}
