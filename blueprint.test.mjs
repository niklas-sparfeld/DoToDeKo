import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readCatalog, validate } from './catalog.mjs'
import { configure, heroSpeed, partyHealthScale, rules } from './public/config.js'
import { fresh, freshThreeWatches, act as rawAct, step, snapshotState, restoreState, buildingCap } from './public/game.js'
import { createHud } from './public/hud.js'
import { evaluateBlueprint, plannedBuilds, clearBlueprintJobs } from './public/actions.js'
import { act1TeamUsage } from './public/act1.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { quoteSale } from './public/planners.js'
import { engineerRobotLimit } from './public/builders.js'
import {
  addPatternHistory, createBlueprintLocalState, cyclePatternHistory, interpolateLine, mirrorPattern,
  lineStrokeCells, patternCellsAt, patternFromCells, patternKey, rotatePattern, stampCellsForHand,
} from './public/blueprint.js'
import { onward } from './public/state.js'
import { availableCharacters, ruinTile } from './public/expedition.js'
import { buildableAt, H, START, x, y } from './public/world.js'
import { blueprintCopyBox, blueprintPreviewFor } from './public/blueprint-ui.js'
import { controls } from './tests/input.mjs'

configure(readCatalog())
const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
const root = fileURLToPath(new URL('.', import.meta.url))
const ROW6 = Array.from({ length: 6 }, (_, n) => 1 * 31 + 4 + n)
const cellsOf = (tiles, type = 0) => tiles.map(i => ({ i, type }))

function blueprintGame(seed = 6) {
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.countdown = 99999
  g.gold = 1000
  return g
}

function fakeHudDom(t) {
  const html = readFileSync(new URL('./public/index.html', import.meta.url), 'utf8')
  const elements = new Map()
  class Element extends EventTarget {
    constructor(tag = 'div') {
      super()
      this.tagName = tag.toUpperCase()
      this.children = []
      this.dataset = {}
      this.style = { setProperty() {} }
      this.attributes = {}
      this.className = ''
      this.textContent = ''
      this.innerHTML = ''
      this.disabled = false
      this.hidden = false
      this.parentElement = { title: '' }
      this.classList = { toggle() {}, add() {}, remove() {}, contains() { return false } }
    }
    setAttribute(name, value) { this.attributes[name] = String(value) }
    getAttribute(name) { return this.attributes[name] ?? null }
    removeAttribute(name) { delete this.attributes[name] }
    append(...nodes) { this.children.push(...nodes) }
    replaceChildren(...nodes) { this.children = [...nodes] }
    querySelector() { return this.children[0] ?? new Element() }
    getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600 } }
  }
  const document = Object.assign(new EventTarget(), {
    getElementById(id) {
      if (!html.includes(`id="${id}"`)) return null
      if (!elements.has(id)) elements.set(id, Object.assign(new Element(), { id }))
      return elements.get(id)
    },
    querySelector: () => null,
    createElement: tag => new Element(tag),
    createTextNode: text => ({ textContent: String(text) }),
    elementFromPoint: () => elements.get('map') ?? null,
  })
  const window = new EventTarget()
  for (const [key, value] of Object.entries({ document, window, Element, HTMLElement: Element })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key])
  }
  return { elements }
}

function blueprintHud(g, openDraft) {
  const app = {
    g, seat: 1, online: true, selection: { kind: 'none', towers: [], worker: null, inspectId: null },
    keys: new Set(), arrows: new Set(),
    bindingLabel: (role, id) => ({
      copy: 'C', paste: 'V', upgradePlanner: 'U', sellPlanner: 'D',
      pick: 'Q', up: 'W', left: 'A', down: 'S', right: 'D',
    })[id] ?? '?',
  }
  const hud = createHud(app, { send() {}, toast() {}, drafting() {}, openDraft })
  hud.refreshCatalog()
  return { app, hud }
}

test('blueprint patterns anchor at the nearest center tile and transform without wrapping', () => {
  const cells = [
    { i: 0 * 10 + 2, type: 0 }, { i: 0 * 10 + 3, type: 1 },
    { i: 1 * 10 + 2, type: 2 }, { i: 1 * 10 + 4, type: 0 },
  ]
  const pattern = patternFromCells(cells, 10)
  assert.deepEqual(pattern.cells, [
    { x: -1, y: 0, type: 0 }, { x: 0, y: 0, type: 1 },
    { x: -1, y: 1, type: 2 }, { x: 1, y: 1, type: 0 },
  ])
  const clockwise = rotatePattern(pattern, 1)
  assert.ok(clockwise.cells.some(c => c.x === 0 && c.y === 0), 'anchor tile stays at the cursor')
  assert.ok(clockwise.cells.some(c => c.x === 0 && c.y === -1 && c.type === 0))
  assert.deepEqual(rotatePattern(pattern, 4).cells, pattern.cells)
  assert.deepEqual(rotatePattern(clockwise, 3).cells, pattern.cells)
  assert.deepEqual(mirrorPattern(mirrorPattern(pattern, 'x'), 'x').cells, pattern.cells)
  assert.deepEqual(mirrorPattern(mirrorPattern(pattern, 'y'), 'y').cells, pattern.cells)
  assert.ok(mirrorPattern(pattern, 'x').cells.some(c => c.x === 1 && c.y === 0 && c.type === 0))
  assert.ok(mirrorPattern(pattern, 'y').cells.some(c => c.x === -1 && c.y === -1 && c.type === 2))
  const wrapped = patternCellsAt(pattern, 9 + 9 * 10, 10, 21)
  assert.equal(wrapped.outOfBounds, true, 'row wrap is rejected, not flattened into the next row')
  assert.ok(wrapped.cells.every(c => c.x >= 0 && c.x < 10 && c.y >= 0 && c.y < 21))
  assert.deepEqual(stampCellsForHand({ kind: 'type', type: 0 }, 10, 10, 21).cells, [{ i: 10, type: 0 }])
  assert.deepEqual(interpolateLine(2, 9, 10, 5), [2, 3, 4, 5, 6, 7, 8, 9])
  const diagonal = interpolateLine(0, 3 * 10 + 3, 10, 6)
  assert.deepEqual(diagonal, [0, 11, 22, 33])
  assert.equal(new Set(diagonal).size, diagonal.length)
})

test('blueprint history keeps the last twenty distinct layouts newest first', () => {
  let history = []
  for (let n = 0; n < 24; n++) {
    const pattern = { cells: [{ x: 0, y: 0, type: n % 4 }, { x: n + 1, y: 0, type: 1 }] }
    history = addPatternHistory(history, pattern)
  }
  assert.equal(history.length, 20)
  assert.equal(history[0].key, patternKey({ cells: [{ x: 0, y: 0, type: 23 % 4 }, { x: 24, y: 0, type: 1 }] }))
  const duplicate = addPatternHistory(history, history[5].pattern)
  assert.equal(duplicate.length, 20)
  assert.equal(duplicate[0].key, history[5].key, 'recopying moves a layout to the front')
  assert.deepEqual(cyclePatternHistory(history, 0, -1).index, 19)
  assert.deepEqual(cyclePatternHistory(history, 19, 1).index, 0)
  assert.deepEqual(createBlueprintLocalState().history, [])
})

test('Journey Blueprint respects discovery, reserves shared slots and resumes saved work', () => {
  const g = fresh('journey', 1, 7)
  const legacy = snapshotState(g)
  delete legacy.game.blueprint
  if (legacy.checkpoint) delete legacy.checkpoint.blueprint
  assert.ok(restoreState(g, legacy))
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const site = Array.from({ length: g.width * H }, (_, i) => i).find(i => buildableAt(g, i))
  assert.equal(act(g, { kind: 'blueprint', cells: cellsOf([site]) }), 'Unlock this tower first')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
  const cells = []
  for (let i = 0; i < g.width * H && cells.length < 2; i++) {
    const cell = { i, type: 0 }
    const result = evaluateBlueprint(g, g.party[0], [...cells, cell])
    if (!result.error && !result.waiting) cells.push(cell)
  }
  assert.equal(cells.length, 2)
  const gold = g.gold
  assert.equal(act(g, { kind: 'blueprint', cells, land: 1 }), undefined)
  assert.equal(act1TeamUsage(g).queued, 2)
  assert.equal(act(g, { kind: 'build', type: 0, i: cells[0].i, queue: true }, 2), 'Occupied tile')
  assert.ok(restoreState(g, snapshotState(g)))
  assert.equal(g.party[0].type, -2)
  step(g)
  assert.equal(g.gold, gold, 'painting a remote site spends nothing')
  for (let t = 0; t < 300 && g.blueprintJobs.length; t++) step(g)
  assert.equal(g.gold, gold - 2 * rules.towers[0].levels[0].cost)
  assert.equal(act1TeamUsage(g).used, 2)
  assert.equal(act1TeamUsage(g).queued, 0)
  onward(g)
  assert.equal(act(g, { kind: 'blueprint', land: 1, cells }), 'Land changed')
  assert.equal(act(g, { kind: 'blueprint', cells: [g.towers[0]] }), 'Earlier lands keep their towers')
})

test('Journey blueprint batches enforce both seat share and world total atomically', () => {
  const original = rules
  const c = structuredClone(original)
  c.wave.act1Slots = [4, ...Array(9).fill(0)]
  validate(c)
  configure(c)
  try {
    const g = fresh('journey', 1, 7)
    assert.equal(act(g, { kind: 'deploy', type: -2 }, 1), undefined)
    assert.equal(act(g, { kind: 'deploy', type: -2 }, 2), undefined)
    assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
    g.gold = 1000
    assert.deepEqual([1, 2].map(seat => buildingCap(g, seat)), [2, 2])
    const h1 = g.party.find(p => p.player === 1)
    const h2 = g.party.find(p => p.player === 2)
    const collect = (h, count, skip = new Set()) => {
      const cells = []
      for (let i = 0; i < g.width * H && cells.length < count; i++) {
        if (skip.has(i) || !buildableAt(g, i)) continue
        const result = evaluateBlueprint(g, h, [...cells, { i, type: 0 }])
        if (result.error || result.newCells.length !== cells.length + 1) continue
        cells.push({ i, type: 0 })
      }
      return cells
    }
    const first = collect(h1, 2)
    assert.equal(first.length, 2)
    const freeTile = occupied => {
      for (let i = 0; i < g.width * H; i++)
        if (buildableAt(g, i) && !occupied.has(i)) return i
      throw new Error('No free blueprint tile')
    }
    const taken = new Set(first.map(cell => cell.i))
    const three = [...first, { i: freeTile(taken), type: 0 }]
    const blocked = evaluateBlueprint(g, h1, three)
    assert.equal(blocked.error, 'Building limit reached')
    assert.ok(blocked.cells.every(cell => cell.state === 'blocked'))

    assert.equal(act(g, { kind: 'blueprint', cells: first, land: 1 }, 1), undefined)
    assert.equal(act1TeamUsage(g).queued, 2)
    const occupied = new Set(first.map(cell => cell.i))
    const second = collect(h2, 2, occupied)
    assert.equal(act(g, { kind: 'blueprint', cells: second, land: 1 }, 2), undefined)
    assert.equal(act1TeamUsage(g).queued, 4)
    assert.equal(buildingSlotUsage(g).team.free, 0)

    // Removing one seat 1 ghost frees the world slot for seat 1, not seat 2.
    const own = g.blueprintJobs.find(job => job.player === 1)
    assert.equal(act(g, { kind: 'blueprint', action: 'remove', jobId: own.id, i: own.i }, 1), undefined)
    assert.equal(act1TeamUsage(g).queued, 3)
    const allTaken = new Set([...occupied, ...second.map(cell => cell.i)])
    const extra2 = [{ i: freeTile(allTaken), type: 0 }]
    assert.equal(evaluateBlueprint(g, h2, extra2).error, 'Building limit reached')
    const replacement = collect(h1, 1, allTaken)
    assert.equal(act(g, { kind: 'blueprint', cells: replacement, land: 1 }, 1), undefined)
    assert.equal(act1TeamUsage(g).queued, 4)
    const usage = buildingSlotUsage(g)
    assert.deepEqual(usage.rows.map(row => [row.seat, row.used, row.cap]), [[1, 2, 2], [2, 2, 2]])
    assert.deepEqual([usage.team.used, usage.team.cap], [4, 4])

    // Seat 2 now has only one slot, but both accepted jobs must finish.
    assert.equal(act(g, { kind: 'deploy', type: -1 }, 3), undefined)
    assert.equal(buildingSlotUsage(g).bySeat.get(2).excess, 1)
    // Completion replaces reservations with standing towers once each.
    for (let n = 0; n < 500 && g.blueprintJobs.length; n++) step(g)
    assert.equal(g.blueprintJobs.length, 0)
    assert.equal(g.towers.length, 4)
    const done = buildingSlotUsage(g)
    assert.deepEqual(done.rows.map(row => [row.seat, row.built, row.reserved, row.used]), [
      [1, 2, 0, 2], [2, 2, 0, 2], [3, 0, 0, 0],
    ])
    assert.equal(done.team.reserved, 0)
  } finally {
    configure(original)
  }
})

test('Journey Blueprint can leave for combat objectives without switching builder styles mid-wave', () => {
  const g = fresh('journey', 1, 7)
  act(g, { kind: 'deploy', type: -2 })
  for (let slot = 1; slot <= 3; slot++) {
    assert.equal(act(g, { kind: 'discover', slot, i: ruinTile(g, slot) }), undefined)
    onward(g)
  }
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }), undefined)
  g.phase = 'play'
  assert.equal(act(g, { kind: 'deploy', type: -1 }), 'Builder choice is locked during a wave')
  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  assert.ok(g.party[0].respawn > 0)
  assert.equal(act(g, { kind: 'deploy', type: -2 }), 'Builder choice is locked during a wave')
})

test('blueprint availability follows the world config and cannot switch mid-wave', () => {
  const practice = fresh('forest', 1, 6)
  assert.deepEqual(availableCharacters(practice), [-1, -2])
  assert.equal(act(practice, { kind: 'deploy', type: -2 }), undefined)
  const timberwatch = fresh('endless', 1, 6, 'normal', undefined, 'timberwatch')
  assert.equal(timberwatch.blueprint, undefined)
  assert.deepEqual(availableCharacters(timberwatch), ['ranger'])
  assert.equal(act(timberwatch, { kind: 'deploy', type: -2 }), 'Choose Rifleman')
  assert.equal(act(timberwatch, { kind: 'deploy', type: 'ranger' }), undefined)
  const g = blueprintGame()
  assert.deepEqual(availableCharacters(g), [-1, -2])
  assert.equal(g.party[0].type, -2)
  const workerParty = partyHealthScale(g)
  assert.equal(workerParty, partyHealthScale({ ...g, party: [{ ...g.party[0], type: -1 }] }))
  g.phase = 'play'
  assert.equal(act(g, { kind: 'deploy', type: -1 }), 'Builder choice is locked during a wave')
  assert.equal(act(g, { kind: 'deploy', type: -1 }), 'Builder choice is locked during a wave')
  const plan = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6 })
  assert.equal(act(plan, { kind: 'deploy', type: -2 }), undefined)
  assert.equal(act(plan, { kind: 'deploy', type: -1 }), undefined)
})

test('blueprint batches reserve atomically, dedupe retries and ignore identical overlaps', () => {
  const g = blueprintGame()
  const cells = cellsOf(ROW6)
  const result = evaluateBlueprint(g, g.party[0], cells)
  assert.equal(result.error, null)
  assert.equal(result.newCells.length, 6)
  assert.equal(result.cost, 60)
  assert.equal(result.slots, 6)
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'batch-1', epoch: g.epoch, land: g.depth, cells,
  }), undefined)
  assert.equal(g.blueprintJobs.length, 6)
  assert.equal(g.gold, 1000, 'ghosts reserve slots without spending immediately')
  assert.equal(act1TeamUsage(g).queued, 6, 'Endless world entries reserve shared building slots')
  assert.equal(plannedBuilds(g).length, 6)
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'batch-1', epoch: g.epoch, land: g.depth, cells,
  }), undefined)
  assert.equal(g.blueprintJobs.length, 6, 'a retried request does not double reserve')

  // The same type over a standing tower or planned ghost is a no-op.
  g.towers.push({ id: 90, i: ROW6[0], type: 0, level: 2, hp: 10, max: 10, spent: 30, owner: 1 })
  g.blueprintJobs = g.blueprintJobs.filter(job => job.i !== ROW6[0])
  const overlap = evaluateBlueprint(g, g.party[0], [{ i: ROW6[0], type: 0 }])
  assert.equal(overlap.error, null)
  assert.equal(overlap.slots, 0)
  assert.equal(overlap.cost, 0)
  assert.equal(overlap.cells[0].state, 'same')
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'same-only', epoch: g.epoch, land: g.depth,
    cells: [{ i: ROW6[0], type: 0 }],
  }), undefined)
  assert.equal(g.blueprintJobs.length, 5)

  // Conflicting overlap, unknown land, wrong epoch, wrong role and oversized gestures reject all.
  assert.match(act(g, {
    kind: 'blueprint', requestId: 'conflict', epoch: g.epoch, land: g.depth,
    cells: [{ i: ROW6[0], type: 1 }, { i: ROW6[1], type: 0 }],
  }), /Occupied tile/)
  assert.equal(g.blueprintJobs.length, 5)
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'stale-land', epoch: g.epoch + 1, land: g.depth, cells: [{ i: ROW6[2], type: 1 }],
  }), 'Land changed')
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'stale-epoch', epoch: g.epoch, land: g.depth + 1, cells: [{ i: ROW6[2], type: 1 }],
  }), 'Land changed')
  assert.equal(act(g, {
    kind: 'blueprint', requestId: 'too-many', epoch: g.epoch, land: g.depth,
    cells: Array.from({ length: 65 }, (_, n) => ({ i: n, type: 0 })),
  }), 'Batch too large (max 64 cells)')
  assert.match(act(g, {
    kind: 'blueprint', requestId: 'locked-type', epoch: g.epoch, land: g.depth,
    cells: [{ i: ROW6[2], type: 4 }],
  }), /No construction here|Unknown tower|Unlock this tower first/)
  const worker = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6 })
  assert.equal(worker.blueprint, true, 'the world config enables Blueprint automatically')
  worker.blueprint = false
  assert.equal(act(worker, { kind: 'deploy', type: -1 }), undefined)
  assert.equal(act(worker, {
    kind: 'blueprint', requestId: 'worker', epoch: worker.epoch, land: worker.depth, cells: [{ i: ROW6[2], type: 0 }],
  }), 'Blueprint builder unavailable')
})

test('stale removal or cancellation never touches a replacement on the same tile', () => {
  const g = blueprintGame()
  const tile = ROW6[0]
  assert.equal(act(g, { kind: 'blueprint', requestId: 'old', epoch: g.epoch, land: g.depth, cells: [{ i: tile, type: 0 }] }), undefined)
  const oldJob = g.blueprintJobs[0]
  assert.equal(act(g, { kind: 'blueprint', action: 'remove', i: tile, jobId: oldJob.id }), undefined)
  assert.equal(g.blueprintJobs.length, 0)
  assert.equal(act(g, { kind: 'blueprint', requestId: 'new', epoch: g.epoch, land: g.depth, cells: [{ i: tile, type: 1 }] }), undefined)
  const replacement = g.blueprintJobs[0]
  assert.notEqual(replacement.id, oldJob.id)
  assert.equal(act(g, { kind: 'blueprint', action: 'remove', i: tile, jobId: oldJob.id }), undefined)
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', ids: [oldJob.id] }), undefined)
  assert.equal(g.blueprintJobs.length, 1, 'old cancellation leaves the replacement intact')
  assert.equal(g.blueprintJobs[0].id, replacement.id)
  assert.equal(act(g, { kind: 'blueprint', action: 'cancel', requestId: 'new' }), undefined)
  assert.equal(g.blueprintJobs.length, 0)
})

function standNearRow(g, h = g.party[0]) {
  h.i = h.to = 3 * g.width + 6
  h.a = x(h.i, g.width)
  h.b = y(h.i, g.width)
}

test('personal robots only start sites within reach of their owner, even beside another builder', () => {
  const g = blueprintGame()
  assert.equal(act(g, { kind: 'deploy', type: -2 }, 2), undefined)
  const [owner, other] = g.party
  standNearRow(g, other)
  const cells = cellsOf(ROW6)
  assert.equal(evaluateBlueprint(g, owner, cells).distant, 6)
  assert.equal(act(g, { kind: 'blueprint', cells }), undefined)
  const start = [owner.a, owner.b]
  step(g)
  assert.notDeepEqual([owner.a, owner.b], start)
  assert.equal(g.towers.length, 0)
  assert.equal(g.gold, 1000)
  for (let t = 0; t < 300 && g.blueprintJobs.length; t++) {
    const count = g.towers.length
    step(g)
    for (const tower of g.towers.slice(count)) {
      assert.equal(tower.owner, owner.player)
      assert.ok(Math.hypot(owner.a - x(tower.i, g.width), owner.b - y(tower.i, g.width)) <= rules.wave.buildRange)
    }
  }
  assert.equal(g.towers.length, 6)
})

test('empty-hand Blueprint repair uses the nearby structure command', t => {
  const { app, calls, click } = controls(t, { blueprint: true })
  app.g.allies = [{ id: 8, i: START + 10, structure: 'Tower', hp: 20, max: 40 }]
  click(200, { button: 2 })
  assert.deepEqual(calls.map(call => call.slice(0, 2)), [['repair', null]])
  assert.equal(calls[0][2].id, 8)
  assert.ok(Number.isInteger(calls[0][2].seq))
})

test('removing a distant ghost stops its automatic approach', () => {
  const g = blueprintGame()
  const h = g.party[0]
  act(g, { kind: 'blueprint', cells: cellsOf([ROW6[0]]) })
  step(g)
  const here = [h.a, h.b]
  assert.equal(act(g, { kind: 'blueprint', action: 'remove', i: ROW6[0] }), undefined)
  step(g)
  assert.deepEqual([h.a, h.b], here)
  assert.equal(h.moving, false)
  assert.equal(g.towers.length, 0)
})

function finishBuilds(g) {
  for (let n = 0; n < 400 && (g.blueprintJobs.length || g.towers.some(t => t.building > 0)); n++) step(g)
}

test('nearby robots start funded clear cells in fleet-sized groups, wait and respect pause', () => {
  const g = blueprintGame()
  standNearRow(g)
  const cells = cellsOf(ROW6)
  assert.equal(act(g, { kind: 'blueprint', requestId: 'all', epoch: g.epoch, land: g.depth, cells }), undefined)
  step(g)
  assert.equal(g.towers.length, 2, 'Mosswood Pass gives each Engineer two robots')
  assert.equal(g.blueprintJobs.length, 4)
  assert.equal(g.gold, 1000 - 2 * rules.towers[0].levels[0].cost)
  assert.ok(g.towers.every(tower => tower.robot === true && tower.building > 0 && tower.owner === 1))
  for (let n = 0; n < 39; n++) step(g)
  assert.equal(g.towers.length, 2, 'both robots stay busy until construction ends')
  step(g)
  assert.equal(g.towers.length, 4, 'finishing both frees two robots for the next pair')
  assert.equal(g.blueprintJobs.length, 2)
  finishBuilds(g)
  assert.equal(g.towers.length, 6)
  assert.equal(g.blueprintJobs.length, 0)
  assert.ok(g.towers.every(tower => !tower.building))

  const blocked = blueprintGame()
  standNearRow(blocked)
  blocked.gold = 0
  assert.equal(act(blocked, { kind: 'blueprint', requestId: 'broke', epoch: blocked.epoch, land: blocked.depth, cells }), undefined)
  step(blocked)
  assert.equal(blocked.towers.length, 0)
  assert.equal(blocked.blueprintJobs.length, 6, 'unfunded ghosts wait')
  blocked.gold = 1000
  blocked.paused = true
  step(blocked)
  assert.equal(blocked.towers.length, 0, 'paused runs accept reservations without dispatching')
  blocked.paused = false
  step(blocked)
  assert.equal(blocked.towers.length, 2)
  finishBuilds(blocked)
  assert.equal(blocked.towers.length, 6)

  const occupied = blueprintGame()
  standNearRow(occupied)
  occupied.units.push({
    id: 999, type: 'raider', i: ROW6[2], to: ROW6[2], a: x(ROW6[2], occupied.width), b: y(ROW6[2], occupied.width),
    hp: 100, max: 100, attack: 1, pause: 1e9, task: 'escort',
  })
  assert.equal(evaluateBlueprint(occupied, occupied.party[0], cells).cells[2].state, 'waiting')
  const accepted = act(occupied, { kind: 'blueprint', requestId: 'cross', epoch: occupied.epoch, land: occupied.depth, cells })
  assert.equal(accepted, undefined, 'a moving raider leaves a waiting ghost instead of rejecting the stamp')
  step(occupied)
  assert.equal(occupied.towers.length, 2, 'the clear cells start while one waits')
  assert.equal(occupied.blueprintJobs.length, 4)
  finishBuilds(occupied)
  assert.equal(occupied.towers.length, 5)
  assert.equal(occupied.blueprintJobs.length, 1)
  occupied.units = []
  finishBuilds(occupied)
  assert.equal(occupied.towers.length, 6, 'the waiting gap fills when the crossing clears')
})

test('robot fleets scale with the current world and stay separate between Engineers', () => {
  const limit = g => engineerRobotLimit(g)
  assert.equal(limit(fresh({ mode: 'endless', world: 'ravine' })), 2)
  assert.equal(limit(fresh({ mode: 'endless', world: 'mosswood-pass' })), 2)
  assert.equal(limit(fresh({ mode: 'endless', world: 'old-foundry' })), 3)
  assert.equal(limit(fresh({ mode: 'endless', world: 'rime-cut' })), 4)
  const journey = fresh('journey')
  assert.equal(limit(journey), 2)
  journey.frontier = 3
  assert.equal(limit(journey), 3)
  journey.frontier = 6
  assert.equal(limit(journey), 4)

  const third = fresh({ mode: 'endless', world: 'old-foundry', seed: 6, blueprint: true })
  assert.equal(act(third, { kind: 'deploy', type: -2 }), undefined)
  third.countdown = 99999
  third.gold = 1000
  const row = Array.from({ length: 6 }, (_, n) => 2 * third.width + 7 + n)
  const th = third.party[0]
  th.i = th.to = 1 * third.width + 7
  th.a = x(th.i, third.width)
  th.b = y(th.i, third.width)
  assert.equal(act(third, { kind: 'blueprint', cells: cellsOf(row) }), undefined)
  step(third)
  assert.equal(third.towers.length, 3, 'Old Foundry starts three sites together')
  for (let n = 0; n < 39; n++) step(third)
  assert.equal(third.towers.length, 3)
  step(third)
  assert.equal(third.towers.length, 6, 'three robots finish the row in two groups')

  const two = blueprintGame()
  standNearRow(two)
  assert.equal(act(two, { kind: 'deploy', type: -2 }, 2), undefined)
  const other = two.party.find(p => p.player === 2)
  other.i = other.to = 1 * two.width + 10
  other.a = x(other.i, two.width)
  other.b = y(other.i, two.width)
  const left = cellsOf(ROW6.slice(0, 4))
  const second = [8, 9, 16, 17]
  assert.equal(act(two, { kind: 'blueprint', requestId: 'left', cells: left }, 1), undefined)
  two.gold = 40
  const projected = evaluateBlueprint(two, other, cellsOf(second.slice(0, 2)))
  assert.deepEqual(projected.cells.map(c => c.state), ['new', 'new'],
    'waiting jobs cannot consume the gold available to another fleet')
  assert.equal(act(two, { kind: 'blueprint', requestId: 'right', cells: cellsOf(second) }, 2), undefined)
  step(two)
  assert.equal(two.towers.filter(t => t.owner === 1).length, 2)
  assert.equal(two.towers.filter(t => t.owner === 2).length, 2,
    'one Engineer reaching the cap does not hold back another')
})

test('robot work survives saves, pause and role swaps, frees on sale and awaits rush', () => {
  const g = blueprintGame()
  standNearRow(g)
  const cells = cellsOf(ROW6)
  assert.equal(act(g, { kind: 'blueprint', requestId: 'save', cells }), undefined)
  step(g)
  const saved = snapshotState(g)
  const restored = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.towers.length, 2)
  assert.ok(restored.towers.every(t => t.robot === true && t.building > 0))
  assert.equal(evaluateBlueprint(restored, restored.party[0], cellsOf([8, 9])).robotWaiting, 2)
  step(restored)
  assert.equal(restored.towers.length, 2, 'reloaded robots stay busy')
  const old = snapshotState(restored)
  delete old.game.towers[0].robot
  delete old.checkpoint
  const legacy = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(restoreState(legacy, old), true, 'pre-update builds without robot flags still restore')
  finishBuilds(legacy)
  assert.ok(legacy.towers.every(t => !t.building), 'legacy construction finishes without interruption')
  const sold = restored.towers[0].id
  const quote = quoteSale(restored, [restored.towers[0]])
  assert.equal(act(restored, { kind: 'sell', planner: true, phase: restored.phase,
    towers: quote.entries, amount: quote.sale, loss: quote.loss }), undefined)
  assert.equal(restored.towers.some(t => t.id === sold), false)
  step(restored)
  assert.equal(restored.towers.filter(t => t.robot && t.building > 0).length, 2,
    'selling a busy site frees its robot immediately')
})

test('blueprint jobs save, restore, clean up with death/redeployment and skip permanent errors', () => {
  const g = blueprintGame()
  const cells = cellsOf(ROW6.slice(0, 2))
  assert.equal(act(g, { kind: 'blueprint', requestId: 'save', epoch: g.epoch, land: g.depth, cells }), undefined)
  step(g)
  const saved = snapshotState(g)
  const restored = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.blueprintJobs.length, 2)
  assert.equal(restored.blueprint, true)
  assert.deepEqual(restored.blueprintJobs, g.blueprintJobs)
  for (let t = 0; t < 300 && restored.blueprintJobs.length; t++) step(restored)
  assert.equal(restored.towers.length, 2)
  assert.equal(restored.gold, g.gold - 2 * rules.towers[0].levels[0].cost)
  const resaved = snapshotState(restored)
  const again = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(restoreState(again, resaved), true)
  step(again)
  assert.equal(again.towers.length, 2, 'restoring after starts does not replay them')

  const invalid = blueprintGame()
  assert.equal(act(invalid, { kind: 'blueprint', requestId: 'bad', epoch: invalid.epoch, land: invalid.depth, cells: cellsOf([ROW6[0]]) }), undefined)
  invalid.towers.push({ id: 901, i: ROW6[0], type: 1, level: 0, hp: 10, max: 10, spent: 16, owner: 2 })
  step(invalid)
  assert.equal(invalid.blueprintJobs.length, 0)
  assert.equal(invalid.gold, 1000)
  assert.equal(invalid.party[0].skipped, 1)
  assert.equal(invalid.party[0].reason, 'Occupied tile')

  const dead = blueprintGame()
  assert.equal(act(dead, { kind: 'blueprint', requestId: 'dead', epoch: dead.epoch, land: dead.depth, cells }), undefined)
  dead.party[0].hp = 1
  clearBlueprintJobs(dead, 1)
  assert.equal(dead.blueprintJobs.length, 0, 'death or redeployment clears only that player plans')
  assert.equal(dead.blueprintJobs.length, 0)
  clearBlueprintJobs(dead)
  assert.equal(dead.blueprintJobs.length, 0)
  assert.match(evaluateBlueprint(dead, { ...dead.party[0], respawn: 5 }, cells).error, /Blueprint builder required/)
})

test('blueprint UI exposes the icon bar, tools and live controls without status labels', () => {
  const html = readFileSync(root + 'public/index.html', 'utf8')
  const hud = readFileSync(root + 'public/hud.js', 'utf8')
  const input = readFileSync(root + 'public/input.js', 'utf8')
  const art = readFileSync(root + 'public/art.js', 'utf8')
  const css = readFileSync(root + 'public/styles/commands.css', 'utf8')
  for (const id of ['blueprintBar', 'blueprintQuickbar', 'blueprintTools', 'blueprintCopy', 'blueprintPaste',
    'blueprintUpgradePlanner', 'blueprintDeconstruct'])
    assert.match(html, new RegExp('id="' + id + '"'))
  for (const id of ['blueprintCommands', 'blueprintBuildings', 'blueprintClear',
    'blueprintRemoveGhosts', 'blueprintRobots', 'buildingsMenu', 'buildingsGrid', 'plannerConfirm',
    'blueprintStatus', 'workerStatus'])
    assert.doesNotMatch(html, new RegExp('id="' + id + '"'))
  const healthAt = html.indexOf('id="healthBar"')
  const barAt = html.indexOf('id="blueprintBar"')
  const xpAt = html.indexOf('id="xpTrack"')
  assert.ok(healthAt > 0 && barAt > healthAt && barAt < xpAt, 'blueprint bar sits directly right of the health bar')
  const tools = html.slice(html.indexOf('id="blueprintTools"'), html.indexOf('</div>', html.indexOf('id="blueprintTools"')))
  assert.equal((tools.match(/<button\b/g) ?? []).length, 4, 'copy, paste, upgrade and delete fill a 2x2 grid')
  assert.deepEqual([...tools.matchAll(/id="(blueprint(?:Copy|Paste|UpgradePlanner|Deconstruct))"/g)].map(match => match[1]),
    ['blueprintCopy', 'blueprintPaste', 'blueprintUpgradePlanner', 'blueprintDeconstruct'])
  assert.match(tools, /id="blueprintCopy"[\s\S]*class="blueprint-tool clipboard copy"/)
  assert.match(tools, /id="blueprintPaste"[\s\S]*class="blueprint-tool clipboard paste"/)
  assert.match(tools, /id="blueprintUpgradePlanner"[\s\S]*class="blueprint-tool upgrade"/)
  assert.match(tools, /id="blueprintDeconstruct"[\s\S]*class="blueprint-tool delete"/)
  assert.match(css, /#blueprintQuickbar\s*\{[^}]*repeat\(6,\s*var\(--slot\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*var\(--item-size\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*grid-template-rows:\s*repeat\(2,\s*var\(--item-size\)\)/s)
  assert.match(css, /#blueprintTools\s*\{[^}]*gap:\s*var\(--item-gap\)/s)
  assert.match(css, /#blueprintTools button\.blueprint-tool\s*\{[^}]*background:\s*transparent/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.clipboard\s*\{[^}]*color:\s*#b8c2c7/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.upgrade\s*\{[^}]*color:\s*#8bff7f/s)
  assert.match(css, /#blueprintTools \.blueprint-tool\.delete\s*\{[^}]*color:\s*#ff857d/s)
  assert.doesNotMatch(css, /\.blueprint-tool\.(?:clipboard|upgrade|delete)\s*\{[^}]*linear-gradient/s)
  assert.doesNotMatch(hud, /blueprintWalkHint|copyDragBox|upgradeToolHint|deconstructToolHint/)
  assert.doesNotMatch(hud, /updateBlueprintPreview|updateWorkerPreview|blueprintHandText|blueprintStatus|workerStatus/)
  assert.doesNotMatch(css, /#(?:blueprintStatus|workerStatus)/)
  assert.doesNotMatch(input, /input\.copyLayout|input\.upgradeToolHint|input\.deconstructToolHint|input\.removeGhostsTool/)
  assert.match(art, /blueprint\?\.kind === 'planner'/)
  assert.match(art, /drawCopyBox\(g, view, box, palette\.frame\)/)
  assert.doesNotMatch(html, /id="newRunBlueprint"/)
  for (const id of ['createRun', 'createRunForm', 'newRunWorlds'])
    assert.match(html, new RegExp('id="' + id + '"'))
  assert.match(html, /name="newRunMode"/)
  assert.match(hud, /renderBlueprintQuickbar/)
  assert.doesNotMatch(hud, /renderBlueprintMenu/)
  assert.match(input, /startBlueprintCopy/)
  assert.match(input, /blueprintWheel/)
  assert.match(input, /finishBlueprintPointer/)
  assert.match(art, /blueprint\?\.cells/)
  assert.match(input, /GAME_SURFACE_SELECTOR/)
  const draft = readFileSync(root + 'public/draft.js', 'utf8')
  assert.match(draft, /isBlueprint/)
  assert.match(draft, /BUILDING|Buildings|Blueprint/)
})

test('blueprint quickbar always has six slots and reacts to the Watch trade choice', t => {
  const { elements } = fakeHudDom(t)
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  blueprintHud(g)
  let buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.deepEqual(buttons.slice(0, 4).map(button => button.dataset.index), ['0', '1', '2', '3'])
  assert.deepEqual(buttons.slice(0, 4).map(button => /<kbd>(\d+)<\/kbd>/.exec(button.innerHTML)?.[1]),
    ['1', '2', '3', '4'])
  assert.ok(buttons.slice(4).every(button => button.disabled && button.className === 'empty'))
  assert.deepEqual(buttons.slice(4).map(button => button.children[0]?.textContent), ['5', '6'])

  const tw = freshThreeWatches(11)
  assert.equal(act(tw, { kind: 'deploy', type: -2 }), undefined)
  tw.hero = tw.party[0]
  let opened = 0
  const { hud } = blueprintHud(tw, () => { opened++ })
  buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.equal(buttons[4].className, 'choose-trade')
  assert.equal(buttons[4].dataset.chooseTrade, 'true')
  assert.match(buttons[4].textContent, /Wachberuf wählen/i)
  buttons[4].onclick()
  assert.equal(opened, 1)
  assert.ok(buttons[5].disabled && buttons[5].className === 'empty')
  assert.equal(buttons[5].children[0].textContent, '6')

  assert.equal(act(tw, { kind: 'trade', type: 'rigger' }), undefined)
  hud.refreshCatalog()
  buttons = elements.get('blueprintQuickbar').children
  assert.equal(buttons.length, 6)
  assert.deepEqual(buttons.slice(4).map(button => button.dataset.index), ['4', '5'])
  assert.match(buttons[4].dataset.description, /Dornenranke[\s\S]*\(5\)/)
  assert.match(buttons[5].dataset.description, /Knotenpfosten[\s\S]*\(6\)/)
  assert.deepEqual(buttons.slice(4).map(button => /<kbd>(\d+)<\/kbd>/.exec(button.innerHTML)?.[1]),
    ['5', '6'])
})

test('Blueprint tool hover texts show each modifier once', t => {
  const { elements } = fakeHudDom(t)
  const g = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  const { app, hud } = blueprintHud(g)
  app.blueprint = createBlueprintLocalState()
  hud.update()
  assert.equal(elements.get('blueprintCopy').title, 'Rechteckiges Layout kopieren (Strg+C)')
  assert.equal(elements.get('blueprintPaste').title, 'Zuletzt kopiertes Layout einfügen (Strg+V)')
  assert.equal(elements.get('blueprintUpgradePlanner').title, 'Türme aufwerten · klicken oder Rahmen ziehen (Alt+U)')
  assert.equal(elements.get('blueprintUpgradePlanner').getAttribute('aria-label'), 'Upgrade-Tool (Alt+U)')
  assert.equal(elements.get('blueprintDeconstruct').title, 'Türme löschen · klicken oder Rahmen ziehen (Alt+D)')
  assert.equal(elements.get('blueprintDeconstruct').getAttribute('aria-label'), 'Löschen (Alt+D)')
})

test('Blueprint number keys 1-6 map to fixed slots and 5 opens the trade choice while undecided', t => {
  let opened = 0
  const { app, press } = controls(t, { blueprint: true, openDraft: () => { opened++ } })
  const g = freshThreeWatches(11)
  assert.equal(act(g, { kind: 'deploy', type: -2 }), undefined)
  g.hero = g.party[0]
  app.g = g
  press('5')
  assert.equal(opened, 1)
  assert.equal(app.blueprint.hand, null)
  press('6')
  assert.equal(app.blueprint.hand, null)
  assert.equal(act(g, { kind: 'trade', type: 'rigger' }), undefined)
  press('5')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 4 })
  press('6')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 5 })
  press('4')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 3 })
  press('7')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 3 })
  press('e')
  assert.equal(app.menu, null)
})

test('blueprint pointer controls stamp, paint, copy, paste, transform, undo and walk', async t => {
  const { app, calls, click, press, move, window, map, pointer } = controls(t, { blueprint: true })
  // E is unbound; the fixed quickbar equips directly.
  press('e')
  assert.ok(!app.menu)
  assert.equal(app.blueprint.hand, null)
  app.blueprintActions.equip(0)
  assert.equal(app.menu, null)
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 0 })
  assert.equal(calls.length, 0, 'choosing a building type does not build')

  // Single click on open ground stamps one tile; drag paints a continuous row.
  const y1 = 20 // row 1, col 4 = x 80
  click(80, { clientY: y1 })
  assert.equal(calls.at(-1)[0], 'blueprint')
  assert.equal(calls.at(-1)[2].cells.length, 1)
  const firstBatch = calls.length
  map.onpointerdown(pointer(80, { clientY: y1 }))
  map.onpointermove(pointer(180, { clientY: y1 }))
  map.onpointerup(pointer(180, { clientY: y1 }))
  assert.equal(calls.length, firstBatch + 1)
  assert.equal(calls.at(-1)[2].cells.length, 6, 'dragging interpolates the whole row and one batch')
  assert.equal(app.blueprint.hand.kind, 'type', 'the tool stays equipped')

  // Quickbar number, Q clears, Q over a tower picks its type.
  app.g.towers.push({ id: 777, i: 1 * 31 + 4, type: 1, level: 0, hp: 10, max: 10, spent: 16, owner: 1 })
  press('q')
  assert.equal(app.blueprint.hand, null)
  move(80)
  window.dispatchEvent(Object.assign(new Event('pointermove'), pointer(80, { clientY: y1 })))
  // Pick directly using pointer snapshot.
  app.pointer = { clientX: 80, clientY: y1 }
  press('q')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 })
  press('2')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 })
  press('5')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 1 }, 'empty trade slots do nothing')

  // Copy box captures standing towers and ghost plans, dedupes and holds the layout.
  app.g.towers = [{ id: 1, i: 1 * 31 + 4, type: 0, level: 2, hp: 10, max: 10, spent: 30, owner: 1 },
    { id: 2, i: 1 * 31 + 6, type: 1, level: 0, hp: 10, max: 10, spent: 16, owner: 2 }]
  app.g.blueprintJobs = [{ id: 8, batch: 1, player: 2, i: 1 * 31 + 5, type: 0, kind: 'blueprint', planned: true }]
  press('c', true)
  assert.equal(app.blueprint.copyBox, true)
  map.onpointerdown(pointer(70, { clientY: 10 }))
  map.onpointermove(pointer(140, { clientY: 40 }))
  map.onpointerup(pointer(140, { clientY: 40 }))
  assert.equal(app.blueprint.copyBox, false)
  assert.equal(app.blueprint.hand.kind, 'layout')
  assert.equal(app.blueprint.hand.pattern.cells.length, 3)
  assert.equal(app.blueprint.history.length, 1)
  const copied = JSON.stringify(app.blueprint.hand.pattern)
  press('r')
  assert.notEqual(JSON.stringify(app.blueprint.hand.pattern), copied)
  press('r', false, true)
  assert.equal(JSON.stringify(app.blueprint.hand.pattern), copied, 'Shift+R reverses the quarter turn')
  press('h')
  assert.notEqual(JSON.stringify(app.blueprint.hand.pattern), copied)
  press('v', true)
  assert.equal(JSON.stringify(app.blueprint.hand.pattern), copied, 'Ctrl+V recalls latest layout')
  // Copies never store level/HP/owner metadata.
  assert.equal(/(level|owner|hp|spent)/.test(JSON.stringify(app.blueprint.hand.pattern)), false)

  // Stamp layout once, undo cancels only its unstarted ghosts, redo requests them fresh.
  map.onpointerdown(pointer(220, { clientY: 100 }))
  map.onpointermove(pointer(260, { clientY: 140 }))
  map.onpointerup(pointer(260, { clientY: 140 }))
  const stampCall = calls.at(-1)
  assert.equal(stampCall[0], 'blueprint')
  press('z', true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls.at(-1)[2].action, 'cancel')
  assert.equal(calls.at(-1)[2].requestId, stampCall[2].requestId)
  press('z', true, true)
  assert.equal(calls.at(-1)[2].action, 'place')
  assert.notEqual(calls.at(-1)[2].requestId, stampCall[2].requestId)

  // RMB removes only an own pending ghost.
  app.g.blueprintJobs = [{ id: 12, batch: 3, player: 1, i: 1 * 31 + 8, type: 0, kind: 'blueprint', planned: true }]
  click(160, { clientY: 20, button: 2 })
  assert.deepEqual(calls.at(-1), ['blueprint', null, { action: 'remove', i: 1 * 31 + 8, jobId: 12 }])

})

test('Blueprint keeps turns, deduplicates backtracking and cancels HUD releases', t => {
  const { app, calls, press, map, pointer, window } = controls(t, { blueprint: true })
  press('1')
  assert.equal(app.menu, null)
  const at = (col, row) => pointer(20 * col, { clientY: 20 * row })
  map.onpointerdown(at(6, 1))
  map.onpointermove(at(8, 1))
  map.onpointermove(at(7, 1))
  map.onpointermove(at(7, 3))
  assert.equal(calls.length, 0)
  map.onpointerup(at(7, 3))
  assert.deepEqual(calls[0][2].cells, cellsOf([37, 38, 39, 69, 100]))
  map.onpointerdown(at(9, 1))
  map.onpointerup(at(90, 1))
  map.onpointerdown(at(9, 1))
  document.elementFromPoint = () => document.getElementById('blueprintCopy')
  map.onpointerup(at(9, 1))
  assert.equal(calls.length, 1)
  window.dispatchEvent(new Event('blur'))
  assert.ok(app.blueprint.undo)
  app.blueprintActions.clear()
  assert.equal(app.blueprint.hand, null)
})

test('Blueprint undo and redo only use ghosts canceled by the server', async t => {
  const { app, calls, press, map, pointer, click } = controls(t, { blueprint: true })
  press('1')
  map.onpointerdown(pointer(80, { clientY: 20 }))
  map.onpointerup(pointer(120, { clientY: 20 }))
  click(80, { clientY: 20, button: 2 })
  app.g.gold = 10
  standNearRow(app.g)
  step(app.g)
  assert.deepEqual(app.g.blueprintJobs.map(job => job.i), [37])
  await app.blueprintActions.undo()
  assert.deepEqual(app.blueprint.redo.cells, cellsOf([37]))
  press('z', true, true)
  assert.deepEqual(calls.at(-1)[2].cells, cellsOf([37]))
  click(120, { clientY: 20, button: 2 })
  await app.blueprintActions.undo()
  assert.equal(app.blueprint.redo, null)
})

test('Blueprint retry IDs are scoped to seats and Worker build cannot bypass batch validation', () => {
  const g = blueprintGame()
  g.party.push({ ...g.party[0], player: 2 })
  for (const seat of [1, 2]) {
    const cells = cellsOf([ROW6[seat]])
    const receipt = {}
    assert.equal(rawAct(g, { kind: 'blueprint', cells, requestId: 'one' }, undefined, seat, receipt), undefined)
    assert.deepEqual(receipt.cells, cells)
  }
  assert.equal(act(g, { kind: 'build', i: ROW6[0], type: 0 }), 'Use the blueprint tool')
})

test('Blueprint preview accounts for earlier jobs without mutating their state', () => {
  const g = blueprintGame()
  g.gold = 10
  act(g, { kind: 'blueprint', requestId: 'earlier', cells: cellsOf([ROW6[3]]) })
  const before = structuredClone(g.blueprintJobs)
  // A distant reservation cannot spend gold until the Engineer approaches.
  assert.equal(evaluateBlueprint(g, g.party[0], cellsOf([ROW6[0]])).distant, 1)
  standNearRow(g)
  const result = evaluateBlueprint(g, g.party[0], cellsOf([ROW6[0]]))
  assert.equal(result.cells[0].state, 'waiting')
  assert.deepEqual(g.blueprintJobs, before)
})

test('copy bounds include corner tiles and exclude neighboring rows, columns and fixed devices', () => {
  const g = blueprintGame()
  g.towers = [0, 1, 2, 31, 32, 33, 62].map(i => ({ i, type: 0, fixed: i === 1 }))
  g.blueprintJobs = [{ kind: 'blueprint', i: 31, type: 0 }, { kind: 'blueprint', i: 32, type: 1 }]
  for (const [a, b] of [[0, 32], [32, 0], [1, 31], [31, 1]]) {
    const { left, top, right, bottom, cells } = blueprintCopyBox(g, a, b)
    assert.deepEqual([left, top, right, bottom], [0, 0, 1, 1])
    assert.deepEqual([...cells.keys()], [0, 31, 32])
  }
  assert.equal(blueprintCopyBox(g, 0, 0).cells.size, 1)
  assert.equal(blueprintCopyBox(g, null, 0), null)
  assert.equal(blueprintCopyBox(g, 0, H * g.width), null)
})

test('camera movement during copy preserves the tile anchor and matches preview', t => {
  const { app, calls, press, map, pointer, view } = controls(t, { blueprint: true })
  const g = app.g
  g.towers = [{ i: 0, type: 0 }, { i: 2, type: 1 }, { i: 3, type: 0 }]
  g.blueprintJobs = [{ kind: 'blueprint', i: 33, type: 0, player: 2 }]
  press('c', true)
  map.onpointerdown(pointer(1, { clientY: 1 }))
  // Rotate the camera axes after the press and move the origin off screen.
  view.surfacePoint = (x, y) => [y / 20, 6 - x / 20]
  const end = pointer(100, { clientY: 40 })
  map.onpointermove(end)
  assert.equal(app.marquee, null)
  const { copy } = blueprintPreviewFor(g, app.blueprint, 33)
  assert.deepEqual([...copy.cells.keys()], [0, 2, 33])
  map.onpointerup(end)
  const pattern = patternFromCells([...copy.cells.values()], g.width)
  assert.deepEqual(app.blueprint.hand.pattern, pattern)
  assert.equal(calls.length, 0)
})

test('Blueprint builder locks the camera follow on its builder automatically', t => {
  const { app, input } = controls(t, { blueprint: true })
  assert.equal(input.followLocked(), false)
  assert.equal(input.focusTarget(1).kind, 'follow')
  assert.deepEqual([input.focusTarget(1).a, input.focusTarget(1).b], [app.g.hero.a, app.g.hero.b])
  app.g.hero.a += 1.5
  assert.equal(input.focusTarget(1).a, app.g.hero.a, 'the locked camera tracks the builder as it walks')
  assert.equal(input.focusTarget(1).kind, 'follow')
})

test('Blueprint WASD steers relative to the camera without clearing the hand or triggering clipboard actions', t => {
  const { app, calls, press, release, view, window } = controls(t, { blueprint: true })
  press('1')
  const hand = app.blueprint.hand
  press('w')
  assert.equal(calls.at(-1)[0], 'blueprintMove')
  assert.ok(calls.at(-1)[2].b < 0)
  press('a')
  assert.ok(calls.at(-1)[2].a < 0 && calls.at(-1)[2].b < 0)
  const direction = () => {
    const { seq, ...data } = calls.at(-1)[2]
    assert.ok(Number.isInteger(seq))
    return data
  }
  release('w')
  assert.equal(calls.at(-1)[2].b, 0)
  release('a')
  assert.deepEqual(direction(), { a: 0, b: 0 })
  view.ground = (x, y) => [y, -x]
  press('s')
  assert.deepEqual(direction(), { a: 1, b: 0 })
  press('d')
  assert.deepEqual(direction(), { a: 1, b: -1 })
  assert.equal(app.blueprint.hand, hand)
  assert.equal(app.blueprint.copyBox, false)
  document.getElementById('softwareCursor').classList = { remove() {} }
  window.onblur()
  assert.deepEqual(direction(), { a: 0, b: 0 })
  press('a')
  const walking = direction()
  press('e')
  assert.deepEqual(direction(), walking, 'E is unbound and does not clear a held walk key')
  assert.equal(app.menu, null)
  release('a')
  assert.deepEqual(direction(), { a: 0, b: 0 })
})

test('Blueprint controls keep modal and editable precedence and cancel held input', t => {
  const { app, calls, press, map, pointer, window } = controls(t, { blueprint: true })
  press('1')
  assert.deepEqual(app.blueprint.hand, { kind: 'type', type: 0 })
  const dialog = document.getElementById('howToPlay')
  dialog.open = true
  press('c', true)
  assert.equal(app.blueprint.copyBox, false, 'an open modal blocks Blueprint shortcuts')
  dialog.open = false
  press('w')
  const walking = calls.length
  assert.ok(calls.at(-1)[2].b < 0)
  // A pointer gesture is canceled on pointercancel and window blur.
  map.onpointerdown(pointer(80, { clientY: 20 }))
  assert.equal(app.blueprint.drag.kind, 'blueprint-paint')
  map.onpointercancel(pointer(80, { clientY: 20 }))
  assert.equal(app.drag, null)
  assert.equal(app.blueprint.drag, null)
  assert.equal(calls.length, walking, 'canceling a paint drag does not send a batch')
  document.getElementById('softwareCursor').classList = { remove() {} }
  window.onblur()
  assert.ok(calls.length > walking)
  assert.equal(calls.at(-1)[2].a, 0)
  assert.equal(calls.at(-1)[2].b, 0)
})

test('Blueprint role behavior and panel stay in blueprint-ui while input dispatches events', () => {
  const input = readFileSync(root + 'public/input.js', 'utf8')
  const hud = readFileSync(root + 'public/hud.js', 'utf8')
  const ui = readFileSync(root + 'public/blueprint-ui.js', 'utf8')
  assert.match(ui, /export function createBlueprintControls\(/)
  assert.match(ui, /export function createBlueprintHud\(/)
  for (const owner of [
    'function commitBlueprintCells(', 'function executePlannerSelection(', 'function sendBlueprintWalk(',
    'function startBlueprintPointer(', 'function finishBlueprintPointer(', 'function handleRightClick(',
  ]) assert.ok(ui.includes(owner), 'owner implementation ' + owner)
  assert.match(input, /import \{ createBlueprintControls \} from '\.\/blueprint-ui\.js'/)
  assert.match(input, /const blueprint = createBlueprintControls\(app/)
  for (const moved of [
    'function commitBlueprintCells(', 'function executePlannerSelection(', 'function sendBlueprintWalk(',
    'function startBlueprintPointer(', 'function finishBlueprintPointer(', 'function cancelBlueprintDrag(',
    'function blueprintTileAt(',
  ]) assert.equal(input.includes(moved), false, 'input no longer owns ' + moved)
  assert.match(hud, /import \{ createBlueprintHud \} from '\.\/blueprint-ui\.js'/)
  assert.match(hud, /const blueprintHud = createBlueprintHud\(/)
  assert.doesNotMatch(hud, /blueprintQuickbarSlots/)
  assert.match(ui, /blueprintQuickbarSlots/)
})

test('Blueprint Copy and Paste are separate buttons', t => {
  const { app, press, map, pointer } = controls(t, { blueprint: true })
  app.g.towers = [{ id: 1, i: 1 * 31 + 4, type: 0, level: 0, hp: 10, max: 10, spent: 10, owner: 1 }]
  app.blueprintActions.copy()
  assert.equal(app.blueprint.copyBox, true)
  map.onpointerdown(pointer(70, { clientY: 10 }))
  map.onpointerup(pointer(90, { clientY: 30 }))
  assert.equal(app.blueprint.hand.kind, 'layout')
  press('q')
  assert.equal(app.blueprint.hand, null)
  app.blueprintActions.paste()
  assert.equal(app.blueprint.hand.kind, 'layout', 'Paste recalls the latest layout')
  assert.equal(app.blueprint.copyBox, false)
  assert.equal(app.blueprintActions.copyOrPaste, undefined)
})

test('Blueprint command panel contains no explanatory status labels', () => {
  const html = readFileSync(root + 'public/index.html', 'utf8')
  const css = readFileSync(root + 'public/styles/commands.css', 'utf8')
  assert.doesNotMatch(html, /id="(?:blueprintStatus|workerStatus|plannerConfirm)"/)
  assert.doesNotMatch(html, /data-i18n="hud\.(?:blueprintLayoutHint|blueprintPaintHint|cell|sell|upgrade|removeGhost|goldNow|costNow|walkTo)/)
  assert.doesNotMatch(css, /#(?:blueprintStatus|workerStatus)|\.planner-confirm/)
})

test('personal movement is speed-limited, expires, and yields back to construction on release', () => {
  const g = blueprintGame()
  const h = g.party[0]
  const move = (a, b) => act(g, { kind: 'blueprintMove', a, b })
  assert.equal(move(NaN, 0), 'Invalid direction')
  const { a, b } = h
  assert.equal(move(-10, -10), undefined)
  step(g)
  assert.ok(Math.abs(Math.hypot(h.a - a, h.b - b) - heroSpeed(h)) < 1e-8)
  const restored = fresh('journey')
  assert.ok(restoreState(restored, snapshotState(g)))
  assert.equal(restored.party[0].blueprintMove, undefined)
  for (let i = 0; i < 8; i++) step(g)
  assert.equal(h.blueprintMove, undefined)
  assert.equal(h.moving, false)
  assert.equal(act(g, { kind: 'blueprint', cells: cellsOf([ROW6[0]]) }), undefined)
  move(1, 0)
  step(g)
  assert.equal(h.blueprintMove.a, 1)
  move(0, 0)
  assert.equal(h.blueprintMove, undefined)
  assert.equal(g.blueprintJobs.length, 1)
  for (let n = 0; n < 300 && g.blueprintJobs.length; n++) step(g)
  assert.equal(g.towers.length, 1)
  const worker = fresh('forest', 1, 6)
  act(worker, { kind: 'deploy', type: -1 })
  assert.equal(act(worker, { kind: 'blueprintMove', a: 1, b: 0 }), 'Blueprint builder required')
})
