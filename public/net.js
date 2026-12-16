// Browser connection to the server: SSE snapshots, per-tab seat/token and actions.
export function createNet(app, handlers, version) {
  const seatKey = 'bramblewatch.seat'
  let events, token
  function savedSeat() {
    try {
      const n = Number(sessionStorage.getItem(seatKey))
      return Number.isInteger(n) && n > 0 ? n : null
    } catch {
      return null
    }
  }
  function rememberSeat(n) {
    try {
      sessionStorage.setItem(seatKey, String(n))
    } catch {}
  }
  function bind(source) {
    source.addEventListener('reload', () => location.reload())
    source.addEventListener('warning', (e) => handlers.onWarning(e.data))
    source.addEventListener('catalog', (e) => handlers.onCatalog(JSON.parse(e.data)))
    source.addEventListener('seat', (e) => {
      app.seat = Number(e.data)
      rememberSeat(app.seat)
      if (new URL(source.url).searchParams.get('seat') !== String(app.seat)) connect()
    })
    source.addEventListener('session', (e) => {
      token = e.data
      handlers.onSession()
    })
    source.onmessage = (e) => {
      app.online = true
      handlers.onSnapshot(JSON.parse(e.data))
    }
    source.onerror = () => {
      app.online = false
      handlers.onError()
    }
  }
  function connect() {
    events?.close()
    const id = savedSeat()
    const query = new URLSearchParams()
    if (id) query.set('seat', id)
    if (version) query.set('v', version)
    const suffix = query.toString()
    const source = new EventSource('/events' + (suffix ? '?' + suffix : ''))
    events = source
    bind(source)
  }
  async function send(kind, i, data = {}) {
    if (!app.online) return
    if (app.g?.paused && kind !== 'pause') return handlers.toast('Game paused')
    try {
      const r = await fetch('/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, i, token, ...data }),
      })
      if (!r.ok) handlers.toast(await r.text())
    } catch {
      handlers.toast('Connection interrupted')
    }
  }
  return { connect, send }
}
