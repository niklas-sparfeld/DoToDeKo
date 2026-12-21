import { isButtonLike, isEditableTarget } from './keyboard.js'
import { t, getLanguage, onLanguageChange, content } from './i18n.js'

const $ = id => document.getElementById(id)

export function createChat(app, profile) {
  const panel = $('chat'), log = $('chatLog'), form = $('chatForm')
  const input = $('chatInput'), button = $('chatOpen'), status = $('chatStatus'), closeButton = $('chatClose')
  const hud = panel.parentElement
  let clock = new Intl.DateTimeFormat(getLanguage(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  let entries = []
  const bottom = () => { log.scrollTop = log.scrollHeight }
  let fade
  function preview() {
    clearTimeout(fade)
    panel.classList.add('recent')
    bottom()
    fade = setTimeout(() => panel.classList.remove('recent'), 10000)
  }
  function messageText(entry) {
    if (entry.code) {
      const params = { ...(entry.params ?? {}) }
      if ((entry.code === 'skillReady' || entry.code === 'skillReadyIn') && params.skillId) {
        params.skill = content('skill', params.skillId, 'name', params.skill ?? '')
      }
      return t('chat.' + entry.code, params, entry.text ?? '')
    }
    if (entry.kind === 'presence' && (entry.text === 'joined' || entry.text === 'left'))
      return t(entry.text === 'joined' ? 'chat.joined' : 'chat.left', { player: '' }).trim()
    return entry.text ?? ''
  }
  function renderEntry(entry) {
    const row = document.createElement('div')
    row.className = entry.kind
    const time = document.createElement('time')
    time.textContent = clock.format(entry.at)
    time.title = new Date(entry.at).toLocaleString(getLanguage())
    const author = document.createElement('b')
    author.textContent = entry.kind === 'system' ? t('chat.system') : entry.player
    const text = messageText(entry)
    if (entry.kind === 'presence') row.append(time, ' ', author, ' ', text)
    else row.append(time, ' ', author, entry.kind === 'chat' ? ': ' : ' · ', text)
    return row
  }
  function append(entry, { remember = true } = {}) {
    if (remember) entries.push(entry)
    log.append(renderEntry(entry))
  }
  function rerender() {
    clock = new Intl.DateTimeFormat(getLanguage(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    log.replaceChildren(...entries.map(renderEntry))
    status.textContent = status.dataset.key ? t(status.dataset.key) : ''
    bottom()
  }
  onLanguageChange(rerender)

  let stream, presenceName
  function connect() {
    const name = profile.nickname()
    if (stream && name === presenceName) return
    const previous = stream
    presenceName = name
    previous?.close()
    const query = name ? '?name=' + encodeURIComponent(name) : ''
    const source = new EventSource('/messages' + query)
    stream = source
    source.addEventListener('history', event => {
      if (source !== stream) return
      log.replaceChildren()
      entries = []
      for (const entry of JSON.parse(event.data)) append(entry)
      bottom()
      status.textContent = ''
      delete status.dataset.key
    })
    source.onmessage = event => {
      if (source !== stream) return
      const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 16
      append(JSON.parse(event.data))
      if (entries.length > 200) entries.shift()
      if (log.childElementCount > 200) log.firstChild.remove()
      if (form.hidden) preview()
      else if (follow) bottom()
    }
    source.onerror = () => {
      if (source === stream) {
        status.dataset.key = 'chat.reconnecting'
        status.textContent = t('chat.reconnecting')
      }
    }
  }
  profile.subscribe?.(connect)
  connect()

  function close() {
    form.hidden = true
    button.hidden = false
    input.blur()
    bottom()
  }
  // A native modal makes siblings inert. Give the chat popover its focus
  // scope, but keep the panel in the browser's top layer, outside layout.
  const modals = new Set()
  const observer = new MutationObserver(changes => {
    for (const { target } of changes) {
      modals.delete(target)
      if (target.open) modals.add(target)
    }
    const modal = [...modals].at(-1)
    const host = modal || hud
    if (panel.parentElement === host) return
    if (panel.matches(':popover-open')) panel.hidePopover()
    if (modal) panel.popover = 'manual'
    else panel.removeAttribute('popover')
    host.append(panel)
    if (modal) panel.showPopover()
    if (!form.hidden) input.focus({ preventScroll: true })
    bottom()
  })
  for (const dialog of document.querySelectorAll('dialog:not(#profile)'))
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] })

  closeButton.onclick = () => close()
  button.onclick = () => {
    app.keys.clear()
    app.arrows.clear()
    app.pointer = null
    if (document.pointerLockElement) document.exitPointerLock()
    form.hidden = false
    button.hidden = true
    input.focus()
    bottom()
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const text = input.value.trim()
    input.value = ''
    close()
    if (!text) return
    try {
      const result = await fetch('/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ player: profile.nickname(), text }),
      })
      if (!result.ok) throw new Error()
      status.textContent = ''
      delete status.dataset.key
    } catch {
      if (!input.value) input.value = text
      status.dataset.key = 'chat.failed'
      status.textContent = t('chat.failed')
    }
  }
  window.addEventListener('pointerdown', event => {
    if (!form.hidden && !panel.contains(event.target)) close()
  }, true)
  window.addEventListener('keydown', event => {
    if (panel.contains(event.target) && !form.hidden) {
      event.stopPropagation()
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        input.value = ''
        close()
      } else if (event.key === 'Enter' && !isButtonLike(event.target)) {
        event.preventDefault()
        if (!event.repeat) form.requestSubmit()
      }
      return
    }
    if (event.key !== 'Enter' || event.isComposing || isEditableTarget(event.target) ||
        isButtonLike(event.target) || $('profile').open) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) button.click()
  }, true)
}
