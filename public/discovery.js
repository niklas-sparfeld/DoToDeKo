// Journey discovery markers and the short unlock dialog. The marker click
// performs the existing `discover` action; authoritative progress shows one
// practical unlock message and never pauses the simulation.
import { rules } from './config.js'
import { pending, ruinTile, ruinFootprint } from './expedition.js'
import { sectorStart, x, y, elevationAt } from './world.js'
import { t, content } from './i18n.js'

const $ = id => document.getElementById(id)
const focusSoon = element => {
  if (!element || typeof element.focus !== 'function') return
  try { element.focus({ preventScroll: true }) } catch { try { element.focus() } catch {} }
}
const runKey = g => [g?.run?.id ?? '', g?.seed ?? '', g?.mode ?? ''].join(':')

export const discoverySlot = g => {
  if (!pending(g) || !Number.isInteger(g?.frontier)) return null
  return g.frontier >= 1 && g.frontier <= 4 ? g.frontier : null
}

export const discoveryAction = (g, slot = discoverySlot(g)) => {
  if (slot == null || discoverySlot(g) !== slot) return null
  return { slot, i: slot <= 3 ? ruinTile(g, slot) : null }
}

export const discoveryReady = (g, hero = g?.hero) =>
  !!g && g.phase !== 'lost' && !!hero?.active && discoverySlot(g) != null

export function discoveryCopy(slot) {
  const entry = rules.progression?.[slot - 1]
  if (!entry) return null
  return {
    id: entry.id,
    reward: content('progression', entry.id, 'reward', entry.reward ?? ''),
    hint: content('progression', entry.id, 'hint', entry.hint ?? ''),
    site: entry.site ? content('progression', entry.id, 'site', entry.site) : '',
  }
}

export function createDiscovery(app, view, send, toast, { onOpen = null, onClose = null } = {}) {
  const dialog = $('discovery'), marker = $('ruin'), deployButton = $('deployUnlockHeroes')
  const title = $('discoveryTitle'), hint = $('discoveryHint'), gotIt = $('discoveryGotIt')
  let request = null
  let queued = null
  let returnFocus = null
  let openSlot = null

  function current(slot, g = app.g) {
    return !!g && request
      ? request.slot === slot && request.seed === g.seed &&
        request.runId === (g.run?.id ?? '') && request.frontier === g.frontier
      : false
  }

  function busy(slot, g = app.g) {
    return current(slot, g) && (request.inFlight || request.ok === true)
  }

  function renderResult(slot) {
    const copy = discoveryCopy(slot)
    if (!copy) return false
    openSlot = slot
    title.textContent = t('discovery.unlocked', { reward: copy.reward })
    hint.textContent = copy.hint
    gotIt.textContent = t('discovery.gotIt')
    dialog.dataset.slot = String(slot)
    return true
  }

  function sync() {
    const g = app.g
    const slot = g ? discoverySlot(g) : null
    const ready = !!g && slot != null && discoveryReady(g)
    const waiting = ready && busy(slot, g)
    if (marker) {
      marker.hidden = !ready
      marker.disabled = waiting
      marker.setAttribute('aria-busy', String(waiting))
    }
    if (deployButton) {
      const show = ready && slot === 4
      deployButton.hidden = !show
      deployButton.disabled = show && waiting
      deployButton.textContent = t(waiting ? 'discovery.unlocking' : 'discovery.unlockHeroes')
      deployButton.setAttribute('aria-busy', String(show && waiting))
    }
    app.site = ready && slot <= 3 ? discoveryAction(g, slot)?.i ?? null : null
    if (marker && ready) {
      if (slot <= 3) {
        const copy = discoveryCopy(slot)
        marker.textContent = t('discovery.marker', { site: copy?.site ?? '' })
      } else marker.textContent = t(waiting ? 'discovery.unlocking' : 'discovery.unlockHeroes')
    }
  }

  function otherNotice(slot) {
    const copy = discoveryCopy(slot)
    if (!copy?.reward) return
    toast(t('discovery.notice', { reward: copy.reward }))
  }

  function showResult(slot) {
    if (!discoveryCopy(slot)) return false
    if (dialog.open) return renderResult(slot)
    if (document.querySelector('dialog[open]')) return false
    renderResult(slot)
    returnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement : null
    onOpen?.()
    app.keys?.clear?.()
    app.arrows?.clear?.()
    app.pointer = null
    dialog.showModal()
    focusSoon(gotIt)
    return true
  }

  function flushQueued() {
    if (!queued || dialog.open || document.querySelector('dialog[open]')) return
    const next = queued
    queued = null
    const g = app.g
    if (!g || g.phase === 'lost' || g.seed !== next.seed ||
        g.frontier !== next.slot || g.discovered < next.slot ||
        (next.runId && (g.run?.id ?? '') !== next.runId)) return
    showResult(next.slot)
  }

  function announce(slot, req) {
    if (!req || req.announced) return
    const g = app.g
    if (!g || g.seed !== req.seed || g.frontier !== req.frontier ||
        g.discovered < req.slot || (g.run?.id ?? '') !== req.runId) return
    req.announced = true
    if (dialog.open) {
      renderResult(req.slot)
      return
    }
    if (req.source === 'deploy') {
      const deploy = $('deploy')
      if (deploy?.open) deploy.close()
    }
    if (document.querySelector('dialog[open]')) {
      queued = { slot: req.slot, seed: req.seed, runId: req.runId }
      return
    }
    showResult(req.slot)
  }

  function requestDiscovery(source = 'marker') {
    const g = app.g
    if (!g || !app.online) return false
    const slot = discoverySlot(g)
    if (!slot || !discoveryReady(g)) return false
    const action = discoveryAction(g, slot)
    if (!action) return false
    if (request && request.seed === g.seed && request.runId === (g.run?.id ?? '') &&
        request.frontier === g.frontier && request.slot === slot &&
        (request.inFlight || request.ok === true)) return false
    const req = {
      slot, seed: g.seed, runId: g.run?.id ?? '', frontier: g.frontier, source,
      inFlight: true, ok: null, announced: false, advanced: false, noticedOther: false,
    }
    request = req
    sync()
    Promise.resolve(send('discover', action.i, { slot }, { result: true })).then(result => {
      if (request !== req) return
      req.inFlight = false
      if (result?.ok) {
        req.ok = true
        const latest = app.g
        if (latest && latest.seed === req.seed && latest.frontier === req.frontier &&
            (latest.run?.id ?? '') === req.runId && latest.discovered >= req.slot) {
          announce(req.slot, req)
        } else sync()
      } else {
        const latest = app.g
        const advanced = req.advanced || (latest && latest.seed === req.seed &&
          latest.frontier === req.frontier && (latest.run?.id ?? '') === req.runId &&
          latest.discovered >= req.slot)
        request = null
        if (advanced && !req.noticedOther) {
          req.noticedOther = true
          otherNotice(req.slot)
        }
        sync()
      }
    })
    return true
  }

  function focusSite() {
    const g = app.g
    if (!g) return
    const offset = ruinFootprint(g, g.frontier).length === 4 ? 0.5 : 0
    const zoom = Math.min(Math.max(1.7, view.z), Math.max(1.7, (view.h - 270) / 130))
    view.guideTo(x(app.site, g.width) - offset, y(app.site, g.width) - offset,
      zoom, (offset ? 38 : 20) * Math.cos(view.tilt))
  }

  function guideRoad() {
    const g = app.g
    let road = sectorStart(g)
    while (x(road, g.width) < 18 && g.next?.[road] >= 0) road = g.next[road]
    view.guideTo(x(road, g.width), y(road, g.width), Math.max(1.7, view.z))
  }

  function clearPending({ close = true } = {}) {
    request = null
    queued = null
    if (close && dialog?.open) dialog.close()
  }

  function update(previous) {
    const g = app.g
    if (!g || g.phase === 'lost') {
      clearPending()
      sync()
      return
    }
    const key = runKey(g)
    const previousKey = previous ? runKey(previous) : null
    const changedRun = !previous || key !== previousKey
    const changedFrontier = !!previous && previous.frontier !== g.frontier
    if (changedRun || changedFrontier) {
      clearPending()
    }
    const advanced = !!previous && !changedRun && !changedFrontier &&
      Number.isInteger(previous.discovered) && Number.isInteger(g.discovered) &&
      g.discovered > previous.discovered
    if (advanced) {
      const slot = g.discovered
      if (slot >= 1 && slot <= 3 && g.hero?.active) guideRoad()
      const matching = slot >= 1 && slot <= 4 && current(slot)
      if (matching) {
        if (request.ok === true) announce(slot, request)
        else if (request.ok === false) {
          const old = request
          request = null
          if (!old.noticedOther) {
            old.noticedOther = true
            otherNotice(slot)
          }
        } else request.advanced = true
      } else otherNotice(slot)
    }
    const slot = discoverySlot(g)
    if (slot && discoveryReady(g)) {
      const entered = !previous || !previous.hero?.active || previous.frontier !== g.frontier ||
        previous.seed !== g.seed || (previous.run?.id ?? '') !== (g.run?.id ?? '')
      if (slot <= 3 && entered) {
        sync()
        focusSite()
        return
      }
    }
    sync()
    flushQueued()
  }

  function position() {
    if (!marker || marker.hidden) return
    let left = view.w / 2, top = view.h / 2
    if (app.site != null) {
      const g = app.g
      const offset = ruinFootprint(g, g.frontier).length === 4 ? 0.5 : 0
      const [a, b] = view.project(x(app.site, g.width) - offset, y(app.site, g.width) - offset,
        elevationAt(g, app.site) + (offset ? 2.85 : 1.5))
      left += (a - view.a) * view.z
      top += (b - view.b) * view.z - 10
    }
    marker.style.left = Math.max(108, Math.min(view.w - 108, left)) + 'px'
    marker.style.top = Math.max(160, Math.min(view.h - 125, top)) + 'px'
  }

  function refreshLanguage() {
    sync()
    if (dialog.open && openSlot) renderResult(openSlot)
  }

  function reset() {
    clearPending()
    openSlot = null
    returnFocus = null
    sync()
  }

  marker?.addEventListener('click', event => {
    event.preventDefault()
    requestDiscovery('marker')
  })
  deployButton?.addEventListener('click', event => {
    event.preventDefault()
    requestDiscovery('deploy')
  })
  gotIt?.addEventListener('click', () => dialog?.close())
  dialog?.addEventListener('cancel', event => {
    event.preventDefault()
    dialog.close()
  })
  dialog?.addEventListener('close', () => {
    openSlot = null
    clearPending({ close: false })
    onClose?.()
    const target = returnFocus
    returnFocus = null
    if (target && target.isConnected && !target.hidden && target.getClientRects?.().length &&
        !document.querySelector('dialog[open]')) focusSoon(target)
    sync()
    flushQueued()
  })
  for (const other of document.querySelectorAll?.('dialog') ?? []) {
    if (other !== dialog) other.addEventListener('close', () => flushQueued())
  }

  return {
    update,
    position,
    refreshLanguage,
    reset,
    requestDiscovery,
    sync,
    isOpen: () => !!dialog?.open,
  }
}
