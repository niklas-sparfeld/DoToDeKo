import { supportTowerIndices } from './watch-trades.js'
// Blueprint Builder role UI: preview, clipboard, planner, walking, pointer and
// keyboard actions plus the quickbar and tool panel. Input keeps event
// registration and dispatch precedence; this owner keeps the role behavior.
import { H, boardTiles, boardHeight, worldCell } from './world.js'
import { isBlueprintType, isBuilderType } from './builders.js'
import {
  patternCellsAt, interpolateLine, MAX_BLUEPRINT_CELLS, addPatternHistory, createBlueprintLocalState,
  cyclePatternHistory, mirrorPattern, patternFromCells, rotatePattern,
} from './blueprint.js'
import { isHidden } from './explore.js'
import { evaluateBlueprint, plannedBuilds } from './actions.js'
import { ghostRemovalSelection, plannerTowersInBox, quoteUpgrade, quoteSale, MAX_GHOST_CANCEL } from './planners.js'
import { blueprintQuickbarSlots, towerAllowed } from './expedition.js'
import { rules } from './config.js'
import { towerDescription } from './choices.js'
import { towerIcons, towerIconKey } from './icons.js'
import { t } from './i18n.js'

// Only the two corner hits depend on the camera. Include both boundary tiles.
export function blueprintCopyBox(g, start, end) {
  const width = g.width
  if (![start, end].every(i => Number.isInteger(i) && i >= 0 && i < width * boardHeight(g))) return null
  const left = Math.min(start % width, end % width), right = Math.max(start % width, end % width)
  const top = Math.floor(Math.min(start, end) / width), bottom = Math.floor(Math.max(start, end) / width)
  const cells = new Map()
  for (const { i, type, fixed } of [...g.towers, ...plannedBuilds(g)]) {
    const col = i % width, row = Math.floor(i / width)
    if (col < left || col > right || row < top || row > bottom) continue
    if (!fixed && !isHidden(g, i) && !cells.has(i)) cells.set(i, { i, type })
  }
  return { left, right, top, bottom, end, cells }
}

// Sample pointer events as well as camera motion under a stationary cursor.
// Keep one overflow tile so an oversized stroke fails as a whole.
export function extendStroke(drag, tile, width, height = H) {
  if (drag?.kind !== 'blueprint-paint' || !Number.isInteger(tile) || tile >= width * height || drag.last === tile) return
  drag.tiles ??= new Set()
  for (const i of interpolateLine(drag.last ?? tile, tile, width, height)) {
    if (drag.tiles.size > MAX_BLUEPRINT_CELLS) break
    drag.tiles.add(i)
  }
  drag.last = tile
}

export function blueprintCellsFor(g, state, hoverI) {
  if (!g || !state?.hand) return null
  const width = g.width
  if (state.hand.kind === 'type') {
    const drag = state.drag
    if (drag?.tiles?.size)
      return { cells: Array.from(drag.tiles, i => ({ i, type: state.hand.type })) }
    return Number.isInteger(hoverI) ? { cells: [{ i: hoverI, type: state.hand.type }] } : null
  }
  if (state.hand.kind === 'layout') {
    const anchor = hoverI
    if (!Number.isInteger(anchor)) return null
    const result = patternCellsAt(state.hand.pattern, anchor, width, boardHeight(g))
    if (result.outOfBounds) {
      return {
        cells: result.cells.map(cell => ({ ...cell, state: 'blocked' })),
        error: 'Blueprint crosses the map edge',
        outOfBounds: true,
      }
    }
    return { cells: result.cells.map(({ i, type }) => ({ i, type })) }
  }
  return null
}

export function engineerPlannerPreview(g, state, startI, endI, hoverI = endI) {
  const kind = state?.planner
  if (!g || !kind) return null
  const drag = state?.drag?.kind === 'blueprint-planner' ? state.drag : null
  let start = Number.isInteger(startI) ? startI : drag?.startI ?? hoverI
  let end = Number.isInteger(endI) ? endI : drag?.endI ?? drag?.startI ?? hoverI
  if (!Number.isInteger(start)) start = hoverI
  if (!Number.isInteger(end)) end = hoverI
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < 0 ||
      start >= g.width * boardHeight(g) || end >= g.width * boardHeight(g)) return null
  if (kind === 'removeGhosts') {
    const picked = ghostRemovalSelection(g, g.hero?.player ?? state?.player, start, end)
    const error = picked.count > MAX_GHOST_CANCEL
      ? 'Choose at most ' + MAX_GHOST_CANCEL + ' ghosts to remove' : ''
    return {
      kind: 'planner', planner: kind, start, end, error,
      ids: picked.ids, jobs: picked.jobs, cells: picked.cells, count: picked.count,
    }
  }
  const towers = plannerTowersInBox(g, kind, start, end)
  const quote = kind === 'upgrade' ? quoteUpgrade(g, towers) : quoteSale(g, towers)
  return {
    kind: 'planner', planner: kind, start, end, error: '',
    ...quote, phase: g.phase,
    cells: towers.map(t => ({ i: t.i, type: t.type, towerId: t.id })),
  }
}

export function blueprintPreviewFor(g, state, hoverI) {
  if (!isBlueprintType(g?.hero?.type)) return null
  if (state?.copyBox) {
    const box = blueprintCopyBox(g, state.drag?.startI, hoverI)
    return box ? { copy: box } : null
  }
  if (state?.planner) {
    const drag = state.drag?.kind === 'blueprint-planner' ? state.drag : null
    return engineerPlannerPreview(g, state, drag?.startI, drag?.endI, hoverI)
  }
  if (!state?.hand) return null
  const built = blueprintCellsFor(g, state, hoverI)
  if (!built) return null
  if (built.error)
    return { error: built.error, cells: built.cells ?? [], newCells: [], cost: 0, slots: 0, waiting: false }
  return evaluateBlueprint(g, g.hero, built.cells)
}

// Blueprint role behavior: all local state transitions, validation and sends.
// The input dispatcher calls these methods in its existing precedence order.
export function createBlueprintControls(app, api = {}) {
  const {
    view, send, update = () => {}, toast = () => {}, refused = () => {},
    openDraft, overWorld = () => false, elementAt = () => null, map,
    capturePointer = () => {}, repair, stopSteer = () => {},
  } = api
  app.blueprint = app.blueprint ?? createBlueprintLocalState()
  const ended = () => app.g?.phase === 'lost'
  const builderActive = () => !!app.g && isBuilderType(app.g.hero?.type) && app.g.hero.active && !app.g.hero.remembered && !ended()
  const blueprintActive = () => builderActive() && isBlueprintType(app.g.hero?.type)

  function activeLand(g = app.g) {
    if (!g) return null
    return g.mode === 'journey' ? g.frontier : (g.depth ?? 1)
  }

  function blueprintTileAt(clientX, clientY) {
    const g = app.g
    if (!g) return null
    const world = view.world(clientX, clientY)
    const point = view.surfacePoint(...world, g)
    return { i: worldCell(g, ...point), point, world }
  }

  function blueprintHoverTile() {
    const g = app.g
    if (!g || !blueprintActive() || !app.pointer || !overWorld()) return null
    const world = view.world(app.pointer.clientX, app.pointer.clientY)
    const point = view.surfacePoint(...world, g)
    return worldCell(g, ...point)
  }

  function cancelBlueprintDrag() {
    const state = app.blueprint
    if (state?.drag) {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    if (state) state.preview = null
    app.marquee = null
  }

  function clearPlannerTool() {
    const state = app.blueprint
    if (!state) return
    if (state.drag?.kind === 'blueprint-planner') {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    state.planner = null
    state.preview = null
    app.marquee = null
  }

  function resetPlannerSelection() {
    const state = app.blueprint
    if (!state) return
    if (state.drag?.kind === 'blueprint-planner') {
      if (app.drag === state.drag) app.drag = null
      state.drag = null
    }
    state.preview = null
    app.marquee = null
  }

  function toggleBlueprintPlanner(kind) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return
    const state = app.blueprint
    cancelBlueprintDrag()
    if (state.planner === kind) {
      clearPlannerTool()
      update()
      toast(t('input.toolCleared'))
      return
    }
    clearPlannerTool()
    state.planner = kind
    state.hand = null
    state.copyBox = false
    state.previousHand = null
    update()
  }

  function executePlannerSelection(g, kind, startI, endI) {
    const state = app.blueprint
    if (!g || !blueprintActive() || !state?.planner || ended()) return
    if (!app.online) return
    // A snapshot can arrive between the last preview and pointer release.
    // Keep the displayed IDs and quote so replacements never inherit a gesture.
    const shown = state.preview
    const preview = shown?.planner === kind && shown.start === startI && shown.end === endI
      ? shown : engineerPlannerPreview(g, state, startI, endI)
    if (!preview) return
    if (preview.error) {
      toast(preview.error)
      resetPlannerSelection()
      update()
      return
    }
    if (!preview.count) {
      toast(t(kind === 'removeGhosts' ? 'input.noGhostsSelected'
        : kind === 'upgrade' ? 'input.noUpgradableSelected' : 'input.noTowersSelected'))
      resetPlannerSelection()
      update()
      return
    }
    if (kind === 'removeGhosts') {
      send('blueprint', null, { action: 'cancel', ids: preview.ids })
      toast(t('input.removingGhosts', { count: preview.count }))
      resetPlannerSelection()
      update()
      return
    }
    if (preview.phase !== g.phase) {
      resetPlannerSelection()
      update()
      return toast(t('input.waveChanged'))
    }
    if (kind === 'upgrade') {
      if (!preview.affordable) {
        toast(t('error.needMoreGold', { amount: preview.shortfall }))
        resetPlannerSelection()
        update()
        return
      }
      send('upgrade', null, {
        towers: preview.entries, amount: preview.cost, phase: g.phase, planner: true,
      })
      toast(t('input.upgradingTowers', { count: preview.count, cost: preview.cost }))
      resetPlannerSelection()
      update()
      return
    }
    if (kind === 'sell') {
      send('sell', null, {
        towers: preview.entries, amount: preview.sale, loss: preview.loss,
        phase: g.phase, planner: true,
      })
      toast(t('input.sellingTowers', { count: preview.count, sale: preview.sale }))
      clearPlannerTool()
      update()
    }
  }

  // Send changes immediately and refresh held directions. The server expires
  // stale input if a tab disconnects before it can send a release.
  const walkKeys = new Map()
  let walkRefresh = 0, walkSeq = 0
  function sendBlueprintWalk() {
    if (!blueprintActive() || !app.online || app.g.hero.respawn) return
    const held = new Set(walkKeys.values())
    const dx = Number(held.has('right')) - Number(held.has('left'))
    const dy = Number(held.has('down')) - Number(held.has('up'))
    const [u, v] = view.ground(view.a, view.b)
    const [x, y] = view.ground(view.a + dx, view.b + dy)
    send('blueprintMove', null, { a: x - u, b: y - v, seq: ++walkSeq })
    walkRefresh = performance.now() + 120
  }
  function releaseBlueprintWalk() {
    if (!walkKeys.size) return
    walkKeys.clear()
    sendBlueprintWalk()
  }
  function startWalk(bcode, direction) {
    walkKeys.set(bcode, direction)
    sendBlueprintWalk()
  }
  function releaseWalkKey(bcode) {
    if (!walkKeys.delete(bcode)) return
    sendBlueprintWalk()
  }
  function frameWalk(blocked) {
    if (!walkKeys.size) return
    if (blocked || !blueprintActive() || !app.online || app.g.hero.respawn || app.g.paused)
      releaseBlueprintWalk()
    else if (performance.now() >= walkRefresh) sendBlueprintWalk()
  }

  function openTradeChoice() {
    if (typeof openDraft === 'function') openDraft()
    else document.getElementById('blueprintQuickbar')?.querySelector?.('[data-choose-trade]')?.click()
  }

  function equipBlueprintQuickbarSlot(g, slot) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 6) return
    const entry = blueprintQuickbarSlots(g, g.hero?.player ?? app.seat)[slot - 1]
    if (!entry) return
    if (entry.kind === 'chooseTrade') openTradeChoice()
    else if (entry.kind === 'tower') equipBlueprintType(entry.index)
  }

  function equipBlueprintType(index) {
    if (!blueprintActive() || ended()) return
    const g = app.g
    if (!Number.isInteger(index) || index < 0 || !rules.towers[index] || !towerAllowed(g, index, g.hero?.player)) return
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.hand = { kind: 'type', type: index }
    state.copyBox = false
    state.previousHand = null
    app.menu = null
    app.marquee = null
    state.preview = null
    update()
  }

  function clearBlueprintHand() {
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.hand = null
    state.copyBox = false
    state.previousHand = null
    state.preview = null
    app.marquee = null
    update()
  }

  function pickOrClearBlueprint() {
    if (!blueprintActive() || ended() || app.menu === 'buildings') return
    const state = app.blueprint
    if (state.hand || state.copyBox || state.drag || state.planner) {
      clearBlueprintHand()
      toast(t('input.handCleared'))
      return
    }
    const g = app.g
    const tile = blueprintHoverTile()
    if (tile == null || isHidden(g, tile)) return
    const tower = g.towers.find(t => t.i === tile && !t.fixed)
    const plan = plannedBuilds(g).find(p => p.i === tile)
    const type = tower?.type ?? plan?.type
    if (!Number.isInteger(type) || type < 0 || !rules.towers[type] || !towerAllowed(g, type, g.hero?.player)) return
    state.hand = { kind: 'type', type }
    state.copyBox = false
    state.preview = null
    update()
  }

  function startBlueprintCopy() {
    if (!blueprintActive() || ended() || app.menu === 'buildings') return
    cancelBlueprintDrag()
    clearPlannerTool()
    const state = app.blueprint
    state.copyBox = true
    state.preview = null
    app.marquee = null
    update()
  }

  function pasteBlueprintLatest() {
    if (!blueprintActive() || ended()) return
    const state = app.blueprint
    if (!state.history.length) return toast(t('input.noCopiedLayout'))
    if (app.menu === 'buildings') { app.menu = null; state.previousHand = null }
    cancelBlueprintDrag()
    clearPlannerTool()
    state.hand = { kind: 'layout', pattern: state.history[0].pattern }
    state.historyIndex = 0
    state.copyBox = false
    state.preview = null
    update()
    toast(t('input.recalledLayout', { count: state.hand.pattern.cells.length }))
  }

  function browseBlueprintHistory(delta) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return false
    const state = app.blueprint
    if (!state.history.length) return false
    if (state.history.length === 1) {
      if ('historyIndex' in state) state.historyIndex = 0
      cancelBlueprintDrag()
      clearPlannerTool()
      state.hand = { kind: 'layout', pattern: state.history[0].pattern }
      state.copyBox = false
      state.preview = null
      update()
      return true
    }
    cancelBlueprintDrag()
    clearPlannerTool()
    const next = cyclePatternHistory(state.history, state.historyIndex, delta)
    state.historyIndex = next.index
    state.hand = { kind: 'layout', pattern: next.pattern }
    state.copyBox = false
    state.preview = null
    update()
    toast(t('input.layoutHistory', { index: next.index + 1, total: state.history.length }))
    return true
  }

  function transformBlueprintHand(fn) {
    if (!blueprintActive() || ended()) return
    const state = app.blueprint
    if (state.planner) clearPlannerTool()
    if (state.hand?.kind !== 'layout') {
      if (state.hand || state.copyBox) toast(t('input.copyFirst'))
      return
    }
    state.hand = { kind: 'layout', pattern: fn(state.hand.pattern) }
    state.preview = null
    update()
  }

  function rotateBlueprintHand(turns) {
    transformBlueprintHand(pattern => rotatePattern(pattern, turns))
  }

  function mirrorBlueprintHand(axis) {
    transformBlueprintHand(pattern => mirrorPattern(pattern, axis))
  }

  function nextBlueprintRequestId() {
    const state = app.blueprint
    state.requestSerial = (Number.isInteger(state.requestSerial) ? state.requestSerial : 0) + 1
    return [
      app.seat ?? 0, app.g?.seed ?? 0, app.g?.epoch ?? 0, state.requestSerial,
      Math.floor(performance.now()),
    ].join('-')
  }

  function commitBlueprintCells(cells) {
    const g = app.g
    if (!g || !blueprintActive() || ended()) return null
    if (!app.online) return null
    if (!Array.isArray(cells) || !cells.length) return null
    if (cells.length > MAX_BLUEPRINT_CELLS) {
      toast(t('input.layoutTooLarge', { max: MAX_BLUEPRINT_CELLS }))
      return null
    }
    const result = evaluateBlueprint(g, g.hero, cells)
    if (result.error) {
      refused(result.error, { kind: 'blueprint' })
      return null
    }
    if (!result.newCells.length) {
      refused(t('input.nothingNew'), { kind: 'blueprint' })
      return null
    }
    const state = app.blueprint
    const requestId = nextBlueprintRequestId()
    const payload = {
      action: 'place', requestId, epoch: g.epoch, land: activeLand(g),
      cells: cells.map(({ i, type }) => ({ i, type })),
    }
    const previous = state.undo, redo = state.redo
    const record = { requestId }
    state.undo = record
    state.redo = null
    // Requests can resolve out of order. Restore only a confirmed predecessor.
    const sent = send('blueprint', null, { ...payload, receipt: true })
    record.ready = Promise.all([previous?.ready, sent]).then(([prior, reply]) => {
      if (reply?.cells.length) {
        record.cells = reply.cells
        return record
      }
      if (state.undo === record) {
        state.undo = prior ?? null
        state.redo = redo
        update()
      }
      return prior
    })
    state.preview = result
    update()
    return result
  }

  async function undoBlueprint() {
    if (!blueprintActive() || ended() || !app.online) return
    const state = app.blueprint, record = state.undo
    if (!record) return toast(t('input.nothingToUndo'))
    if (record.canceling) return
    record.canceling = true
    await record.ready
    if (state.undo !== record) { record.canceling = false; return }
    const reply = await send('blueprint', null, {
      action: 'cancel', requestId: record.requestId, receipt: true,
    })
    record.canceling = false
    if (!reply || state.undo !== record) return
    // A tick, manual removal or teammate action can intervene before cancellation.
    const canceled = reply.cells
    const started = record.cells.filter(cell => app.g.towers.some(t =>
      t.i === cell.i && t.type === cell.type && t.owner === app.seat)).length
    state.redo = canceled.length ? { cells: canceled } : null
    state.undo = null
    state.preview = null
    update()
    toast(t('input.canceledUnstarted', { canceled: canceled.length, started }))
  }

  function redoBlueprint() {
    if (!blueprintActive() || ended()) return
    const cells = app.blueprint.redo?.cells
    if (!cells?.length) return toast(t('input.nothingToRedo'))
    commitBlueprintCells(cells)
  }

  function copyBlueprintBox(g, start, end) {
    const state = app.blueprint
    const box = blueprintCopyBox(g, start, end)
    if (!box) return
    const cells = [...box.cells.values()]
    state.copyBox = false
    app.marquee = null
    if (!cells.length) {
      state.preview = null
      update()
      toast(t('input.nothingCopied'))
      return
    }
    if (cells.length > MAX_BLUEPRINT_CELLS) {
      state.preview = null
      update()
      toast(t('input.layoutTooLargeCopy', { max: MAX_BLUEPRINT_CELLS }))
      return
    }
    const pattern = patternFromCells(cells, g.width)
    if (!pattern) {
      state.preview = null
      update()
      toast(t('input.nothingCopied'))
      return
    }
    state.history = addPatternHistory(state.history, pattern)
    state.historyIndex = 0
    state.hand = { kind: 'layout', pattern }
    state.preview = null
    update()
    toast(t('input.copiedLayout', { count: pattern.cells.length }))
  }

  function startBlueprintPointer(e, g) {
    if (!blueprintActive() || ended() || app.menu === 'buildings' || app.tool === 'ping') return false
    const state = app.blueprint
    if (state.planner) {
      const tile = blueprintTileAt(e.clientX, e.clientY).i
      capturePointer(map, e.pointerId)
      const drag = {
        id: e.pointerId, startI: tile, endI: tile,
        x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
        point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: 0,
        shift: !!e.shiftKey, kind: 'blueprint-planner',
      }
      if (Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g))
        state.preview = engineerPlannerPreview(g, state, tile, tile)
      app.drag = drag
      state.drag = drag
      app.marquee = null
      update()
      return true
    }
    if (state.copyBox) {
      const startI = blueprintTileAt(e.clientX, e.clientY).i
      if (startI == null || startI >= boardTiles(g)) return true
      capturePointer(map, e.pointerId)
      const drag = { id: e.pointerId, startI, kind: 'blueprint-copy' }
      app.drag = drag
      state.drag = drag
      state.preview = null
      app.marquee = null
      return true
    }
    if (!state.hand) return false
    const tile = blueprintTileAt(e.clientX, e.clientY)
    capturePointer(map, e.pointerId)
    const drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
      point: view.ground(...view.world(e.clientX, e.clientY)), moved: false, button: 0,
      shift: !!e.shiftKey, kind: state.hand.kind === 'type' ? 'blueprint-paint' : 'blueprint-layout',
    }
    extendStroke(drag, tile.i, g.width, boardHeight(g))
    app.drag = drag
    state.drag = drag
    state.preview = null
    update()
    return true
  }

  function handlePointerMove(e, drag) {
    if (drag.kind === 'blueprint-paint' && elementAt(e.clientX, e.clientY) === map)
      extendStroke(drag, blueprintTileAt(e.clientX, e.clientY).i, app.g.width, boardHeight(app.g))
    else if (drag.kind === 'blueprint-planner') {
      const tile = blueprintTileAt(e.clientX, e.clientY).i
      const g = app.g
      if (g && Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g)) {
        drag.endI = tile
        app.blueprint.preview = engineerPlannerPreview(g, app.blueprint, drag.startI, tile)
      }
    }
  }

  function finishBlueprintPointer(e, drag) {
    const { g, blueprint: state } = app
    if (state.drag !== drag) return
    const validRelease = g && blueprintActive() && !ended() && elementAt(e.clientX, e.clientY) === map
    state.drag = null
    if (drag.kind === 'blueprint-planner') {
      app.marquee = null
      if (!validRelease) return update()
      const tile = blueprintTileAt(e.clientX, e.clientY).i
      const endI = Number.isInteger(tile) && tile >= 0 && tile < boardTiles(g) ? tile : drag.endI
      if (!Number.isInteger(drag.startI) || !Number.isInteger(endI)) return update()
      return executePlannerSelection(g, state.planner, drag.startI, endI)
    }
    state.preview = null
    if (!validRelease) return
    const tile = blueprintTileAt(e.clientX, e.clientY).i
    if (tile == null || tile >= boardTiles(g)) return
    if (drag.kind === 'blueprint-copy') return copyBlueprintBox(g, drag.startI, tile)
    extendStroke(drag, tile, g.width, boardHeight(g))
    const result = blueprintCellsFor(g, { hand: state.hand, drag }, tile)
    if (result?.error) return refused(result.error, { kind: 'blueprint' })
    if (result) commitBlueprintCells(result.cells)
  }

  function blueprintWheel(e) {
    if (!blueprintActive() || !e.shiftKey || e.altKey) return false
    if (app.menu === 'buildings') return false
    if (!app.blueprint.history.length) return false
    const delta = e.deltaY < 0 ? -1 : 1
    return browseBlueprintHistory(delta)
  }

  function handleRightClick(e) {
    const g = app.g
    if (!g || ended()) return
    if (app.menu === 'buildings') return
    const state = app.blueprint
    if (state.planner || state.drag?.kind === 'blueprint-planner') {
      cancelBlueprintDrag()
      clearPlannerTool()
      stopSteer()
      update()
      return
    }
    if (state.copyBox || state.drag) {
      cancelBlueprintDrag()
      state.copyBox = false
      update()
      return
    }
    const tile = blueprintTileAt(e.clientX, e.clientY)
    if (tile.i != null && app.online) {
      const own = (g.blueprintJobs ?? []).find(job => job && job.i === tile.i && job.player === app.seat)
      if (own) {
        send('blueprint', null, { action: 'remove', i: tile.i, jobId: own.id })
        return
      }
      if (!state.hand && g.allies.some(u => u.structure && u.i === tile.i && u.hp < u.max))
        return repair?.(g, tile.i)
    }
    stopSteer()
  }

  const actions = {
    equip: equipBlueprintType,
    clear: pickOrClearBlueprint,
    copy: startBlueprintCopy,
    paste: pasteBlueprintLatest,
    chooseTrade: openTradeChoice,
    rotate: () => rotateBlueprintHand(1),
    flipH: () => mirrorBlueprintHand('x'),
    flipV: () => mirrorBlueprintHand('y'),
    undo: undoBlueprint,
    redo: redoBlueprint,
    planner: toggleBlueprintPlanner,
    removeGhosts: () => toggleBlueprintPlanner('removeGhosts'),
    upgradePlanner: () => toggleBlueprintPlanner('upgrade'),
    sellPlanner: () => toggleBlueprintPlanner('sell'),
  }

  return {
    active: blueprintActive,
    cancelBlueprintDrag,
    clearPlannerTool,
    resetPlannerSelection,
    toggleBlueprintPlanner,
    executePlannerSelection,
    sendBlueprintWalk,
    releaseBlueprintWalk,
    startWalk,
    releaseWalkKey,
    frameWalk,
    openTradeChoice,
    equipBlueprintQuickbarSlot,
    equipBlueprintType,
    clearBlueprintHand,
    pickOrClearBlueprint,
    startBlueprintCopy,
    pasteBlueprintLatest,
    browseBlueprintHistory,
    rotateBlueprintHand,
    mirrorBlueprintHand,
    commitBlueprintCells,
    undoBlueprint,
    redoBlueprint,
    copyBlueprintBox,
    startBlueprintPointer,
    handlePointerMove,
    finishBlueprintPointer,
    blueprintWheel,
    handleRightClick,
    actions,
  }
}

// Blueprint HUD panel: quickbar, tool wiring and shortcut labels.
export function createBlueprintHud(app, { emptyButton, showTip = () => {}, hideTip = () => {}, openDraft } = {}) {
  const $ = id => typeof document === 'undefined' ? null : document.getElementById(id)
  let blueprintKey = ''
  const wire = (id, action) => {
    const button = $(id)
    if (button) button.onclick = () => app.blueprintActions?.[action]()
  }
  wire('blueprintCopy', 'copy')
  wire('blueprintPaste', 'paste')
  wire('blueprintUpgradePlanner', 'upgradePlanner')
  wire('blueprintDeconstruct', 'sellPlanner')

  function render(g) {
    const host = $('blueprintQuickbar')
    if (!host) return
    const hand = app.blueprint?.hand
    const slots = blueprintQuickbarSlots(g, g.hero?.player ?? app.seat)
    const support = supportTowerIndices(g).map(index => ({ kind: 'tower', index, support: true }))
    const key = JSON.stringify([g.hero?.type, rules.towers, slots, support, hand?.kind, hand?.type])
    if (blueprintKey === key) return
    blueprintKey = key
    host.replaceChildren()
    for (const [slot, entry] of [...slots, ...support].entries()) {
      const keyLabel = entry?.support ? '' : String(slot + 1)
      if (!entry) {
        host.append(emptyButton(keyLabel))
        continue
      }
      if (entry.kind === 'chooseTrade') {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'choose-trade'
        button.dataset.chooseTrade = 'true'
        button.dataset.slot = keyLabel
        button.textContent = t('commands.chooseTrade')
        button.setAttribute('aria-label', t('commands.chooseTrade'))
        button.title = t('commands.chooseTrade')
        button.onclick = () => {
          hideTip()
          openDraft?.()
        }
        host.append(button)
        continue
      }
      const index = entry.index
      const tower = rules.towers[index]
      if (!tower) {
        host.append(emptyButton(keyLabel))
        continue
      }
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.index = String(index)
      button.dataset.slot = keyLabel
      const description = towerDescription(index, g)
      button.dataset.description = entry.support ? t('commands.supportPlan', { plan: description })
        : description + ' (' + keyLabel + ')'
      button.setAttribute('aria-label', button.dataset.description)
      button.setAttribute('aria-pressed', String(hand?.kind === 'type' && hand.type === index))
      button.title = button.dataset.description
      button.style.color = tower.color
      button.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
        (towerIcons[towerIconKey(tower)] ?? '') +
        '</svg><kbd>' + keyLabel + '</kbd><small>' + tower.levels[0].cost + 'g</small>'
      button.onclick = () => {
        hideTip()
        app.blueprintActions?.equip(index)
      }
      button.onpointerenter = () => {
        if (!button.disabled) showTip({ kind: 'tower', index })
      }
      button.onpointerleave = () => hideTip()
      button.onfocus = () => showTip({ kind: 'tower', index })
      button.onblur = () => hideTip()
      host.append(button)
    }
  }

  function sync(g, { noBuild = false, online = false, blueprint = false } = {}) {
    const ended = g?.phase === 'lost'
    for (const button of Array.from($('blueprintQuickbar')?.children ?? [])) {
      if (button.dataset?.chooseTrade) {
        button.disabled = !online || ended
        continue
      }
      if (button.dataset?.index == null) continue
      const index = Number(button.dataset.index)
      const unavailable = noBuild || !towerAllowed(g, index, g.hero?.player) || !rules.towers[index]
      button.classList.toggle('unavailable', unavailable)
      button.disabled = unavailable || ended
      button.setAttribute('aria-label', unavailable ? t('hud.planUnavailable') : button.dataset.description)
      button.setAttribute('aria-pressed', String(app.blueprint?.hand?.kind === 'type' && app.blueprint.hand.type === index))
    }
    if (!blueprint) return
    const { copyBox, planner } = app.blueprint
    const copyButton = $('blueprintCopy')
    if (copyButton) copyButton.setAttribute('aria-pressed', String(!!copyBox))
    const pasteButton = $('blueprintPaste')
    if (pasteButton) pasteButton.setAttribute('aria-pressed', 'false')
    const upgradeTool = $('blueprintUpgradePlanner')
    if (upgradeTool) upgradeTool.setAttribute('aria-pressed', String(planner === 'upgrade'))
    const deconstruct = $('blueprintDeconstruct')
    if (deconstruct) deconstruct.setAttribute('aria-pressed', String(planner === 'sell'))
  }

  function refreshShortcutLabels(label) {
    const setTool = (id, bindingId, fallback, titleKey, ariaKey) => {
      const button = $(id)
      if (!button) return
      const key = label('blueprint', bindingId, fallback)
      button.title = t(titleKey, { key })
      button.setAttribute('aria-label', t(ariaKey, { key }))
    }
    setTool('blueprintCopy', 'copy', 'C', 'commands.copyTitle', 'commands.copyAria')
    setTool('blueprintPaste', 'paste', 'V', 'commands.pasteTitle', 'commands.pasteAria')
    setTool('blueprintUpgradePlanner', 'upgradePlanner', 'U', 'commands.upgradeToolTitle', 'commands.upgradeToolAria')
    setTool('blueprintDeconstruct', 'sellPlanner', 'D', 'commands.deconstructTitle', 'commands.deconstructAria')
  }

  return { render, sync, refreshShortcutLabels }
}
