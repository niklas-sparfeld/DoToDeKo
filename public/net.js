// Browser connection to the server: per-run SSE snapshots, seat/token and actions.
import { t } from './i18n.js'
import { reasonText } from './messages.js'

const RUN_KEY = 'bramblewatch.run'
const seatKey = (runId) => 'bramblewatch.seat.' + runId

const WIRE_REPLACE = '__replace'
const WIRE_ARRAY = '__array'
const WIRE_STRING = '__string'
function applyWireValue(current, patch) {
  if (patch === null || typeof patch !== 'object') return patch
  if (Object.hasOwn(patch, WIRE_REPLACE)) return patch[WIRE_REPLACE]
  if (Object.hasOwn(patch, WIRE_STRING)) {
    if (typeof current !== 'string') return ''
    const chars = current.split('')
    const edits = patch[WIRE_STRING]
    for (let i = 0; i < edits.length; i += 2) chars[edits[i]] = edits[i + 1]
    return chars.join('')
  }
  if (Object.hasOwn(patch, WIRE_ARRAY)) {
    const spec = patch[WIRE_ARRAY]
    const items = Array.isArray(current) ? current.slice() : []
    if (Number.isInteger(spec.length)) items.length = spec.length
    for (const [index, change] of Object.entries(spec.changes ?? {}))
      items[Number(index)] = applyWireValue(items[Number(index)], change)
    return items
  }
  const base = current !== null && typeof current === 'object' && !Array.isArray(current) ? current : {}
  const next = { ...base }
  for (const [key, value] of Object.entries(patch)) next[key] = applyWireValue(base[key], value)
  return next
}
export function mergeWirePatch(snapshot, patch) {
  const next = { ...snapshot }
  for (const [key, value] of Object.entries(patch)) next[key] = applyWireValue(snapshot?.[key], value)
  return next
}

export function createNet(app, handlers, version, nickname = () => '', skin = () => '') {
  let events, token, currentRun = null, checking = false, latest = null
  function getStorage(name) {
    try {
      return globalThis[name] ?? null
    } catch {
      return null
    }
  }
  function storedSeat(storage, runId) {
    try {
      const n = Number(storage?.getItem(seatKey(runId)))
      return Number.isInteger(n) && n > 0 ? n : null
    } catch {
      return null
    }
  }
  function savedSeat(runId, taken = null) {
    for (const name of ['sessionStorage', 'localStorage']) {
      const seat = storedSeat(getStorage(name), runId)
      if (seat && !taken?.has(seat)) return seat
    }
    return null
  }
  function rememberSeat(runId, n) {
    for (const name of ['sessionStorage', 'localStorage']) {
      const storage = getStorage(name)
      try {
        storage?.setItem(seatKey(runId), String(n))
      } catch {}
    }
  }
  function rememberRun(runId) {
    try {
      if (runId) sessionStorage.setItem(RUN_KEY, runId)
      else sessionStorage.removeItem(RUN_KEY)
    } catch {}
  }
  function bind(source) {
    source.addEventListener('reload', () => location.reload())
    source.addEventListener('warning', (e) => handlers.onWarning(e.data))
    source.addEventListener('catalog', (e) => handlers.onCatalog(JSON.parse(e.data)))
    source.addEventListener('seat', (e) => {
      if (source !== events || !currentRun) return
      app.seat = Number(e.data)
      rememberSeat(currentRun, app.seat)
      const asked = new URL(source.url).searchParams.get('seat')
      if (asked !== String(app.seat)) {
        const runId = currentRun
        connect(runId)
      }
    })
    source.addEventListener('session', (e) => {
      if (source !== events) return
      token = e.data
      handlers.onSession()
    })
    source.addEventListener('deleted', () => {
      if (source !== events) return
      disconnect()
      handlers.onDeleted?.(t('deploy.toast.runDeleted'))
    })
    source.addEventListener('replaced', () => {
      if (source !== events) return
      disconnect({ forget: true })
      handlers.onReplaced?.()
    })
    source.onmessage = (e) => {
      if (source !== events) return
      app.online = true
      const data = JSON.parse(e.data)
      if (data.__patch) {
        if (!latest) return
        latest = mergeWirePatch(latest, data.__patch)
      } else latest = data
      handlers.onSnapshot(latest)
    }
    source.onerror = () => {
      if (source !== events) return
      app.online = false
      handlers.onError()
      if (!app.g && currentRun && !checking) checkRun(source)
    }
  }
  // If a join URL is stale or the run vanished, return to the lobby instead of retrying forever.
  function checkRun(source) {
    checking = true
    const runId = currentRun
    fetch('/runs')
      .then(async (response) => {
        if (response.status === 401) {
          location.reload()
          return
        }
        if (!response.ok) return
        const data = await response.json()
        if (source !== events) return
        if (!data.runs.some((run) => run.id === runId)) {
          disconnect()
          handlers.onDeleted?.(t('deploy.toast.runMissing'))
        }
      })
      .catch(() => {})
      .finally(() => {
        checking = false
      })
  }
  function connect(runId, { takenSeats = [] } = {}) {
    events?.close()
    events = null
    token = null
    latest = null
    currentRun = runId
    rememberRun(runId)
    app.online = false
    const query = new URLSearchParams()
    query.set('run', runId)
    const id = savedSeat(runId, new Set(takenSeats))
    if (id) query.set('seat', id)
    if (version) query.set('v', version)
    const name = nickname()
    if (name) query.set('name', name)
    const playerSkin = skin()
    if (playerSkin) query.set('skin', playerSkin)
    const source = new EventSource('/events?' + query.toString())
    events = source
    bind(source)
  }
  // Reuse the normal connection retry path. Only checkRun can confirm a
  // missing run; a temporary outage during deployment must not forget it.
  function resume() {
    let runId
    try {
      runId = sessionStorage.getItem(RUN_KEY)
    } catch {}
    if (!runId) return false
    connect(runId)
    return true
  }
  function disconnect({ forget = true } = {}) {
    events?.close()
    events = null
    token = null
    latest = null
    currentRun = null
    app.online = false
    if (forget) rememberRun(null)
  }
  async function send(kind, i, data = {}, { continuous = false, result = false } = {}) {
    if (!app.online || !token) return result ? { ok: false, kind, i, data, error: 'Offline' } : undefined
    const session = token
    const report = outcome => {
      if (!continuous && session === token && app.online) handlers.onAction?.(outcome)
    }
    if (app.maulView === 'enemy' && app.g?.mode === 'maul' &&
        ['build', 'upgrade', 'sell', 'relocate', 'relocateTower', 'moveTower', 'rush', 'blueprint', 'move', 'attackMove', 'stop'].includes(kind)) {
      const error = t('maul.enemyViewOnly')
      handlers.toast(error)
      const outcome = { ok: false, kind, i, data, error }
      report(outcome)
      return result ? outcome : undefined
    }
    try {
      const response = await fetch('/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind, i, token,
          ...(app.revision != null && !Object.hasOwn(data, 'revision') ? { revision: app.revision } : {}),
          ...data,
        }),
      })
      if (!response.ok) {
        const body = await response.text()
        let payload = null
        try { payload = JSON.parse(body) } catch {}
        const error = payload?.error ?? body
        const code = payload?.code ?? null
        const params = payload?.params ?? null
        handlers.toast(reasonText(payload && typeof payload === 'object' ? payload : error, error))
        const outcome = {
          ok: false, kind, i, data, error,
          ...(code ? { code, params } : {}),
        }
        report(outcome)
        return result ? outcome : undefined
      }
      if (data.receipt) {
        const receipt = await response.json()
        report({ ok: true, kind, i, data, receipt })
        return receipt
      }
      const outcome = { ok: true, kind, i, data }
      report(outcome)
      return result ? outcome : undefined
    } catch {
      handlers.toast(t('deploy.toast.connectionInterrupted'))
      return result ? { ok: false, kind, i, data, error: 'connection' } : undefined
    }
  }
  return {
    connect,
    resume,
    disconnect,
    send,
    currentRun: () => currentRun,
  }
}
