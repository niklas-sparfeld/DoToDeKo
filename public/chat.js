const $ = id => document.getElementById(id)

export function createChat(app, profile) {
  const panel = $('chat'), log = $('chatLog'), form = $('chatForm')
  const input = $('chatInput'), button = $('chatOpen'), status = $('chatStatus')
  const hud = panel.parentElement
  const clock = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
  const bottom = () => { log.scrollTop = log.scrollHeight }
  let fade
  function preview() {
    clearTimeout(fade)
    panel.classList.add('recent')
    bottom()
    fade = setTimeout(() => panel.classList.remove('recent'), 10000)
  }
  function append(entry) {
    const row = document.createElement('div')
    row.className = entry.kind
    const time = document.createElement('time')
    time.textContent = clock.format(entry.at)
    time.title = new Date(entry.at).toLocaleString()
    const author = document.createElement('b')
    author.textContent = entry.kind === 'system' ? 'System' : entry.player
    row.append(time, ' ', author, entry.kind === 'chat' ? ': ' : ' · ', entry.text)
    log.append(row)
  }

  const stream = new EventSource('/messages')
  stream.addEventListener('history', event => {
    log.replaceChildren()
    for (const entry of JSON.parse(event.data)) append(entry)
    bottom()
    status.textContent = ''
  })
  stream.onmessage = event => {
    const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 16
    append(JSON.parse(event.data))
    if (log.childElementCount > 200) log.firstChild.remove()
    if (form.hidden) preview()
    else if (follow) bottom()
  }
  stream.onerror = () => { status.textContent = 'Chat reconnecting…' }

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
    } catch {
      if (!input.value) input.value = text
      status.textContent = 'Message failed. Press Enter to retry.'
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
      } else if (event.key === 'Enter') {
        event.preventDefault()
        if (!event.repeat) form.requestSubmit()
      }
      return
    }
    if (event.key !== 'Enter' || event.isComposing || event.target.matches('input,textarea,select,[contenteditable]') ||
        $('profile').open) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) button.click()
  }, true)
}
