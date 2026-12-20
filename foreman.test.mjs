import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from './catalog.mjs'
import { configure, rules, waveSize } from './public/config.js'
import { fresh, act as rawAct, step, snapshotState, restoreState, buildingCap, builtBuilds, START } from './public/game.js'
import { relocatePreview, towerTotals } from './public/actions.js'
import { beginWave, onward, depart } from './public/state.js'
import { buildableAt, specialAt, x, y, H } from './public/world.js'
import { towerSelection, reconcileSelection, SELECTION } from './public/selection.js'
import { resolveGroup, storeGroup } from './public/groups.js'
import { start, act, deployAt, heroWorld } from './tests/helpers.mjs'
import { controls } from './tests/input.mjs'

configure(readCatalog())
const root = new URL('.', import.meta.url).pathname

function placeHero(g, h, tile) {
  h.i = h.to = tile
  h.a = x(tile, g.width)
  h.b = y(tile, g.width)
  h.moving = false
  h.destination = null
}

function buildTower(g, tile, type = 0, player = 1) {
  const h = g.party.find(p => p.player === player)
  const stand = [...Array(g.width * H).keys()].find(i =>
    i !== tile && buildableAt(g, i) && !g.towers.some(t => t.i === i) &&
    Math.hypot(x(i, g.width) - x(tile, g.width), y(i, g.width) - y(tile, g.width)) <= rules.wave.buildRange)
  assert.ok(stand != null, 'found a stand tile')
  placeHero(g, h, stand)
  assert.equal(act(g, { kind: 'build', i: tile, type }, player), undefined)
  return g.towers.find(t => t.i === tile)
}

function workerGame(seed = 6) {
  const g = fresh('forest', 1, seed)
  g.gold = 500
  g.countdown = 99999
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  return g
}

test('focus fire directs selected towers first, falls back on obstruction or range loss and preserves marks', () => {
  const g = workerGame()
  start(g)
  g.spawned = waveSize(g)
  const tiles = [10 * 31 + 8, 10 * 31 + 9, 10 * 31 + 10]
  for (const [n, i] of tiles.entries()) {
    g.towers.push({
      id: n + 1, i, type: 0, level: 0, owner: n === 1 ? 2 : 1, hp: 100, max: 100,
      spent: 10, ready: 0, rangeBonus: 0,
    })
  }
  const unit = (id, i, hp = 100, extra = {}) => ({
    id, type: 'raider', i, to: i, p: 0, hp, max: 100, attack: 1, pause: 1e9, slow: 0, vuln: 0, ...extra,
  })
  const a = unit(701, tiles[0])
  const b = unit(702, tiles[1], 100)
  g.units = [a, b]
  const entry = t => ({ id: t.id, i: t.i, type: t.type, level: t.level })
  assert.equal(act(g, { kind: 'focus', towers: [entry(g.towers[0])], target: 701 }), undefined)
  assert.equal(act(g, { kind: 'focus', towers: [entry(g.towers[1])], target: 702 }), undefined)
  assert.equal(g.towers[0].focusId, 701)
  assert.equal(g.towers[1].focusId, 702)
  assert.equal(g.towers[2].focusId, undefined)
  const beforeA = a.hp, beforeB = b.hp
  step(g)
  assert.ok(a.hp < beforeA && b.hp < beforeB, 'two focused groups damage two different enemies')
  assert.equal(g.towers[0].owner, 1)
  assert.equal(g.towers[1].owner, 2)

  // Mark persists through range loss and temporary cover/wards, while the
  // tower immediately uses ordinary targeting for that shot.
  g.towers[0].ready = g.tick + 100
  g.towers[1].ready = g.tick + 100
  g.towers[2].ready = g.tick + 100
  g.units = [unit(701, tiles[0], 100, { warded: true }), unit(702, tiles[1], 100)]
  g.towers[2].focusId = 701
  g.towers[2].ready = 0
  step(g)
  assert.equal(g.towers[2].focusId, 701, 'a warded mark is not discarded')
  assert.ok(g.units[1].hp < 100, 'ordinary targeting fires while the mark is blocked')
  g.units[0].warded = false
  g.units[0].i = g.units[0].to = 5 // out of range
  g.towers[2].ready = 0
  g.units[1].hp = 100
  step(g)
  assert.equal(g.towers[2].focusId, 701, 'range loss keeps the mark')
  assert.equal(g.units[1].hp < 100, true)
  g.units[0].i = g.units[0].to = tiles[0]
  g.units[0].hp = 100
  g.units[1].hp = 100
  g.units[0].pause = 1e9
  g.units[1].pause = 1e9
  g.towers[1].ready = g.tick + 100
  g.towers[2].ready = 0
  step(g)
  assert.ok(g.units[0].hp < g.units[0].max, 'the mark fires again when clear')

  // Stale marks clear on death, even on an idle cooling tower; wave end clears all.
  g.towers[0].ready = g.tick + 100
  g.units[0].hp = 0
  step(g)
  assert.equal(g.towers[2].focusId, undefined)
  g.towers[0].focusId = 702
  g.towers[0].ready = g.tick + 100
  step(g)
  assert.equal(g.towers[0].focusId, 702, 'live marks stay on idle towers')
  // Wave end clears marks, including on idle towers.
  g.towers.forEach((t, n) => { t.focusId = 701 + n })
  g.units[0].hp = 0
  step(g)
  assert.equal(g.towers.every(t => t.focusId == null), true)
})

test('focus fire validates stable identities, entire selections, land and target visibility server-side', () => {
  const g = workerGame()
  start(g)
  g.spawned = waveSize(g)
  g.units = [{
    id: 900, type: 'raider', i: 10 * 31 + 8, to: 10 * 31 + 9, p: 0,
    hp: 100, max: 100, attack: 1, pause: 1e9, slow: 0, vuln: 0,
  }]
  const a = { id: 1, i: 10 * 31 + 8, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 }
  const b = { id: 2, i: 10 * 31 + 9, type: 0, level: 0, owner: 2, hp: 100, max: 100, spent: 10, ready: 0 }
  g.towers = [a, b]
  const entries = g.towers.map(t => ({ id: t.id, i: t.i, type: t.type, level: t.level }))
  // One invalid tower rejects the whole batch.
  assert.equal(act(g, { kind: 'focus', towers: [{ ...entries[0], type: 1 }, entries[1]], target: 900 }), 'Selection changed')
  assert.equal(g.towers.some(t => t.focusId != null), false)
  // Same tile replacement cannot inherit the order.
  g.towers[0] = { ...a, id: 99 }
  assert.equal(act(g, { kind: 'focus', towers: [entries[0]], target: 900 }), 'Selection changed')
  g.towers[0] = a
  assert.equal(act(g, { kind: 'focus', towers: entries, target: 999 }), 'Target unavailable')
  assert.equal(act(g, { kind: 'focus', towers: entries, target: 900 }), undefined)
  assert.equal(a.focusId, 900)
  assert.equal(b.focusId, 900, 'teammate towers can share the order')
  assert.equal(act(g, { kind: 'focus', towers: entries, target: 900 }), undefined)
  assert.equal(a.focusId, 900, 'reissuing the same valid order is stable')
  assert.equal(act(g, { kind: 'focus', towers: entries, clear: true }), undefined)
  assert.equal(a.focusId, undefined)
  assert.equal(b.focusId, undefined)
  assert.equal(act(g, { kind: 'focus', towers: entries, target: 900 }, 2), 'Deploy first')
  // Engineer cannot issue Foreman-only focus orders.
  const eng = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(eng, { kind: 'deploy', type: -2 }), undefined)
  eng.towers.push({ id: 5, i: 10 * 31 + 8, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 })
  eng.phase = 'play'
  eng.units.push({ id: 6, type: 'raider', i: 10 * 31 + 9, to: 10 * 31 + 9, p: 0, hp: 100, max: 100 })
  assert.equal(act(eng, {
    kind: 'focus', towers: [{ id: 5, i: 10 * 31 + 8, type: 0, level: 0 }], target: 6,
  }), 'Worker required')
})

test('focus fire clears on land change and credits kills to the tower owner', () => {
  const g = workerGame()
  start(g)
  g.spawned = waveSize(g)
  const tile = 10 * 31 + 8
  g.towers = [{ id: 1, i: tile, type: 0, level: 0, owner: 2, hp: 100, max: 100, spent: 10, ready: 0 }]
  g.units = [{
    id: 901, type: 'raider', i: tile, to: tile, p: 0, hp: 1, max: 100,
    attack: 1, pause: 1e9, slow: 0, vuln: 0,
  }]
  g.gold = 0
  assert.equal(act(g, { kind: 'focus', towers: [{ id: 1, i: tile, type: 0, level: 0 }], target: 901 }), undefined)
  step(g)
  assert.equal(g.units.length, 0)
  const stats = Object.values(g.playerStats).map(byPlayer => byPlayer?.[2]?.towerMinionKills ?? 0)
  assert.ok(stats.some(count => count >= 1), 'tower kill is credited to its owner')
  assert.equal(g.towers[0].owner, 2)
  step(g)
  assert.equal(g.towers[0].focusId, undefined, 'dead target mark expires on the next idle tick')
  const saved = snapshotState(g)
  const restored = fresh('forest', 1, 6)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.towers[0].focusId ?? null, null)
  // Journey onward clears old marks.
  const j = fresh('journey', 1, 6)
  assert.equal(act(j, { kind: 'deploy', type: -1 }), undefined)
  j.towers.push({ id: 3, i: 10 * 31 + 8, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0, focusId: 4 })
  onward(j)
  assert.equal(j.towers.every(t => t.focusId == null), true)
})

test('rush construction halves a site while the worker works, catches odd builds and respects pacing', () => {
  const ordinary = workerGame()
  const plain = buildTower(ordinary, 10 * 31 + 10)
  const assistedGame = workerGame()
  const assisted = buildTower(assistedGame, 10 * 31 + 10)
  const worker = assistedGame.party[0]
  assert.equal(act(assistedGame, { kind: 'rush', id: assisted.id }), undefined)
  assert.equal(worker.rush, assisted.id)
  let ordinaryTicks = 0, assistedTicks = 0
  const ordinaryStart = plain.building, assistedStart = assisted.building
  while (plain.building > 0 && ordinaryTicks < 60) { step(ordinary); ordinaryTicks++ }
  while (assisted.building > 0 && assistedTicks < 60) { step(assistedGame); assistedTicks++ }
  assert.equal(ordinaryStart, 40)
  assert.equal(assistedStart, 40)
  assert.equal(ordinaryTicks, 40)
  assert.equal(assistedTicks, 20)
  assert.equal(plain.building, 0)
  assert.equal(assisted.building, 0)
  assert.equal(worker.rush, undefined)
  assert.deepEqual(worker.orders, [])

  // A buffed odd duration finishes in ceil(ticks / 2) while assisted.
  const buffed = workerGame()
  buffed.exploration.found.push({ site: 'clockwork-test', treasure: 'clockwork' })
  const oddTower = buildTower(buffed, 10 * 31 + 10)
  const oddDuration = oddTower.building
  assert.equal(oddDuration % 2, 1, 'Clockwork yields an odd build duration')
  const oddWorker = buffed.party[0]
  assert.equal(act(buffed, { kind: 'rush', id: oddTower.id }), undefined)
  let oddTicks = 0
  while (oddTower.building > 0 && oddTicks < 40) {
    step(buffed)
    oddTicks++
  }
  assert.equal(oddTower.building, 0)
  assert.equal(oddTicks, Math.ceil(oddDuration / 2))
  assert.equal(oddWorker.rush, undefined)
})

test('rush approaches late, appends on Shift, suspends work and stops on interruption, pause or reload', () => {
  const g = workerGame()
  const tower = buildTower(g, 10 * 31 + 10)
  const worker = g.party[0]
  placeHero(g, worker, 10 * 31 + 18)
  const startBuilding = tower.building
  assert.equal(act(g, { kind: 'rush', id: tower.id }), undefined)
  step(g)
  assert.equal(tower.building, startBuilding - 1, 'normal progress while approaching')
  let arrived = false
  for (let n = 0; n < 200; n++) {
    const before = tower.building
    step(g)
    if (before - tower.building === 2) arrived = true
    if (arrived || tower.building === 0) break
  }
  assert.equal(arrived, true, 'work resumes at double speed once in range')
  // Pause freezes progress; reload preserves the active rush.
  const saved = snapshotState(g)
  const restored = fresh('forest', 1, 6)
  assert.equal(restoreState(restored, saved), true)
  const rt = restored.towers.find(t => t.id === tower.id)
  const rw = restored.party[0]
  assert.equal(rw.rush, tower.id)
  const beforePause = rt.building
  restored.paused = true
  step(restored)
  assert.equal(rt.building, beforePause)
  restored.paused = false
  step(restored)
  assert.equal(rt.building, beforePause - 2)
  // Stop interrupts immediately; earned progress remains and normal speed resumes.
  assert.equal(act(restored, { kind: 'stop' }), undefined)
  assert.equal(rw.rush, undefined)
  assert.deepEqual(rw.orders, [])
  const stoppedAt = rt.building
  step(restored)
  assert.equal(rt.building, stoppedAt - 1)
  // A replacement order interrupts.
  assert.equal(act(restored, { kind: 'rush', id: rt.id }), undefined)
  step(restored)
  assert.equal(act(restored, { kind: 'move', i: 10 * 31 + 20 }), undefined)
  assert.equal(rw.rush, undefined)
  assert.ok(rt.building > 0)

  // Shift appends work after the current move.
  const queued = workerGame()
  const qt = buildTower(queued, 10 * 31 + 10)
  const qw = queued.party[0]
  placeHero(queued, qw, 10 * 31 + 20)
  assert.equal(act(queued, { kind: 'move', i: 10 * 31 + 14 }), undefined)
  assert.equal(act(queued, { kind: 'rush', id: qt.id, queue: true }), undefined)
  assert.equal(qw.rush, undefined)
  assert.equal(qw.orders.at(-1).kind, 'rush')
  for (let n = 0; n < 300 && qw.orders.length; n++) step(queued)
  assert.equal(qt.building, 0)
})

test('rush can be armed on placement, rejects a second helper, survives Undo and ends with death or sale', () => {
  const g = workerGame()
  const tower = buildTower(g, 10 * 31 + 10)
  const other = { ...g.party[0] }
  g.party.push({ ...other, player: 2 })
  placeHero(g, g.party[1], 10 * 31 + 12)
  assert.equal(act(g, { kind: 'rush', id: tower.id }), undefined)
  assert.match(act(g, { kind: 'rush', id: tower.id }, 2), /already rushing/)
  const before = tower.building
  step(g)
  assert.equal(tower.building, before - 2, 'helpers never stack')
  // Engineer-started sites can be rushed and survive Undo.
  const mixed = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(mixed, { kind: 'deploy', type: -2 }, 1), undefined)
  assert.equal(act(mixed, { kind: 'deploy', type: -1 }, 2), undefined)
  mixed.countdown = 99999
  mixed.gold = 500
  const [eng, wrk] = mixed.party
  const site = 10 * 31 + 8
  placeHero(mixed, eng, 10 * 31 + 7)
  placeHero(mixed, wrk, 10 * 31 + 7)
  assert.equal(act(mixed, { kind: 'blueprint', requestId: 'undo-rush', cells: [{ i: site, type: 0 }] }, 1), undefined)
  step(mixed)
  const started = mixed.towers[0]
  assert.ok(started?.building > 0 && started.robot)
  assert.equal(act(mixed, { kind: 'rush', id: started.id }, 2), undefined)
  const savedUndo = awaitUndo(mixed, 1, 'undo-rush')
  assert.equal(savedUndo, undefined)
  step(mixed)
  assert.equal(mixed.towers[0].id, started.id)
  assert.equal(wrk.rush, started.id)
  const progress = mixed.towers[0].building
  step(mixed)
  assert.equal(mixed.towers[0].building, Math.max(0, progress - 2), 'rushing an Engineer site survives Undo')
  // Armed placement binds to the new tower id.
  const armed = workerGame()
  const ah = armed.party[0]
  const place = [...Array(armed.width * H).keys()].find(i =>
    i !== ah.i && buildableAt(armed, i) && Math.hypot(x(i, armed.width) - ah.a, y(i, armed.width) - ah.b) <= rules.wave.buildRange)
  assert.equal(act(armed, { kind: 'build', i: place, type: 0, rush: true }), undefined)
  const placedTower = armed.towers[0]
  assert.equal(ah.rush, placedTower.id)
  // Sale ends assistance; interruption leaves earned progress.
  const soldGame = workerGame()
  const st = buildTower(soldGame, 10 * 31 + 10)
  const sw = soldGame.party[0]
  assert.equal(act(soldGame, { kind: 'rush', id: st.id }), undefined)
  step(soldGame)
  assert.equal(act(soldGame, { kind: 'sell', i: st.i }), undefined)
  assert.equal(soldGame.party[0].rush ?? null, null)
  step(soldGame)
  assert.deepEqual(sw.orders, [])
})

function awaitUndo(g, player, requestId) {
  const receipt = {}
  const result = rawAct(g, { kind: 'blueprint', action: 'cancel', requestId }, undefined, player, receipt)
  return result
}

test('relocation moves the same upgraded damaged tower, keeps its identity and charges combat allowance once', () => {
  const g = workerGame()
  const tower = buildTower(g, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(g)
  g.gold = 1000
  assert.equal(act(g, { kind: 'upgrade', i: tower.i }), undefined)
  tower.hp = 64
  tower.ready = 55
  const dest = 10 * 31 + 14
  const preview = relocatePreview(g, g.party[0], tower.id, dest)
  assert.equal(preview.error, null, preview.error)
  assert.equal(preview.from, tower.i)
  assert.equal(preview.to, dest)
  assert.equal(typeof preview.routeChanged, 'boolean')
  assert.equal(preview.combatMoveAvailable, true)
  assert.equal(typeof preview.oldBonus, 'number')
  assert.equal(typeof preview.lostBonus, 'number')
  assert.equal(typeof preview.gainedBonus, 'number')
  const gold = g.gold
  const saleValue = towerTotals(g, [tower]).sale
  const slots = builtBuilds(g, 1)
  const cap = buildingCap(g, 1)
  const id = tower.id
  const spent = tower.spent
  assert.equal(act(g, { kind: 'relocate', id, i: dest }), undefined)
  assert.equal(g.towerMove.id, id)
  // Destination reserves against both construction kinds without a second slot or route block.
  assert.match(act(g, { kind: 'build', i: dest, type: 0 }), /Occupied tile/)
  assert.equal(builtBuilds(g, 1), slots)
  assert.equal(buildingCap(g, 1), cap)
  // Worker must walk to the source, pick it up, then walk to the destination.
  let carried = false
  for (let n = 0; n < 300 && g.towerMove; n++) {
    step(g)
    if (g.towerMove?.stage === 'carry') {
      carried = true
      assert.equal(act(g, { kind: 'sell', i: tower.i }), 'Tower is relocating')
      assert.equal(act(g, { kind: 'upgrade', i: tower.i }), 'Tower is relocating')
      assert.match(act(g, { kind: 'rush', id }), /relocating/)
    }
  }
  assert.equal(carried, true)
  assert.equal(tower.id, id)
  assert.equal(tower.i, dest)
  assert.equal(tower.owner, 1)
  assert.equal(tower.level, 1)
  assert.equal(tower.spent, spent)
  assert.equal(tower.hp, 64)
  assert.equal(tower.max, rules.wave.towerHealth)
  assert.equal(tower.ready, 55)
  assert.equal(tower.rangeBonus, specialAt(g, dest)?.range ?? 0)
  assert.equal(tower.building, 40)
  assert.equal(g.gold, gold)
  assert.equal(towerTotals(g, [tower]).sale, saleValue)
  assert.equal(builtBuilds(g, 1), slots)
  assert.equal(g.towerMove, null)
  // Selections and groups follow the stable tower identity to the new tile.
  const sel = reconcileSelection(towerSelection([tower]), g, 1)
  assert.equal(sel.kind, SELECTION.TOWERS)
  assert.equal(sel.towers[0].i, dest)
  const stored = storeGroup({}, 1, towerSelection([{ ...tower, i: tower.i }]), { seat: 1 })
  const resolved = resolveGroup(stored.groups['1'], g, 1)
  assert.equal(resolved.towers[0].id, id)

  // Combat allows one committed move per team, even from another seat.
  const c2game = workerGame()
  assert.equal(act(c2game, { kind: 'deploy', type: -1 }, 2), undefined)
  const t = buildTower(c2game, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(c2game)
  c2game.spawned = waveSize(c2game)
  beginWave(c2game)
  c2game.spawned = waveSize(c2game)
  c2game.units = [{
    id: 950, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100,
    attack: 1, pause: 1e9, slow: 0, vuln: 0,
  }]
  const d1 = 10 * 31 + 14, d2 = 10 * 31 + 16
  assert.equal(act(c2game, { kind: 'relocate', id: t.id, i: d1 }), undefined)
  for (let n = 0; n < 300 && c2game.towerMove; n++) step(c2game)
  assert.equal(t.i, d1)
  assert.equal(c2game.combatMoveUsed, true)
  assert.equal(c2game.phase, 'play')
  assert.equal(act(c2game, { kind: 'relocate', id: t.id, i: d2 }, 2), 'No combat moves left this wave')
  assert.equal(act(c2game, { kind: 'relocate', id: t.id, i: d2 }), 'No combat moves left this wave')
})

test('relocation rejects blocked arrivals without changing the route, cancels safely and persists across saves', () => {
  const g = workerGame()
  const tower = buildTower(g, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(g)
  const dest = 10 * 31 + 14
  assert.equal(act(g, { kind: 'relocate', id: tower.id, i: dest }), undefined)
  let guard = 0
  while (g.towerMove?.stage !== 'carry' && guard++ < 100) { step(g); guard++ }
  assert.equal(g.towerMove.stage, 'carry')
  const route = [...g.next]
  // Stop releases the reservation and reactivates the surviving source.
  assert.equal(act(g, { kind: 'stop' }), undefined)
  assert.equal(g.towerMove, null)
  assert.deepEqual(g.next, route)
  assert.equal(g.towers.includes(tower), true)
  assert.equal(tower.i, 10 * 31 + 10)
  // Role change and departure also release a pending move.
  assert.equal(act(g, { kind: 'relocate', id: tower.id, i: dest }), undefined)
  step(g)
  depart(g, 1)
  assert.equal(g.towerMove, null)
  const role = fresh({ mode: 'endless', world: 'mosswood-pass', seed: 6, blueprint: true })
  assert.equal(act(role, { kind: 'deploy', type: -1 }), undefined)
  role.gold = 500
  role.countdown = 99999
  const rt = buildTower(role, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(role)
  assert.equal(act(role, { kind: 'relocate', id: rt.id, i: 10 * 31 + 14 }), undefined)
  assert.equal(act(role, { kind: 'deploy', type: -2 }), undefined)
  assert.equal(role.towerMove, null)
  // Reload persists carry state and allowance; old saves treat fields as idle.
  const p = workerGame()
  const pt = buildTower(p, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(p)
  assert.equal(act(p, { kind: 'relocate', id: pt.id, i: dest }), undefined)
  for (let n = 0; n < 100 && p.towerMove?.stage !== 'carry'; n++) step(p)
  p.combatMoveUsed = true
  const saved = snapshotState(p)
  const restored = fresh('forest', 1, 6)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.towerMove.stage, 'carry')
  assert.equal(restored.combatMoveUsed, true)
  assert.equal(restored.party[0].orders[0].kind, 'relocate')
  for (let n = 0; n < 200 && restored.towerMove; n++) step(restored)
  assert.equal(restored.towers[0].i, dest)
  const legacy = snapshotState(restored)
  delete legacy.game.towerMove
  delete legacy.game.combatMoveUsed
  delete legacy.checkpoint
  const old = fresh('forest', 1, 6)
  assert.equal(restoreState(old, legacy), true)
  assert.equal(old.towerMove, null)
  assert.equal(old.combatMoveUsed, false)
  // Onward clears pending moves before archiving.
  const j = fresh('journey', 1, 6)
  assert.equal(act(j, { kind: 'deploy', type: -1 }), undefined)
  j.gold = 100
  const jt = { id: 77, i: 10 * 31 + 10, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0 }
  j.towers.push(jt)
  j.towerMove = { id: 77, player: 1, from: jt.i, to: 10 * 31 + 14, stage: 'approach' }
  j.combatMoveUsed = true
  onward(j)
  assert.equal(j.towerMove, null)
  assert.equal(j.combatMoveUsed, false)
})

test('blocked destinations, destruction, travel interruption and planning-to-combat moves are handled safely', () => {
  const g = workerGame()
  const tower = buildTower(g, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(g)
  // Source destruction during carry cancels and never resurrects the tower.
  const dest = 10 * 31 + 14
  assert.equal(act(g, { kind: 'relocate', id: tower.id, i: dest }), undefined)
  for (let n = 0; n < 100 && g.towerMove?.stage !== 'carry'; n++) step(g)
  g.towers = g.towers.filter(t => t !== tower)
  step(g)
  assert.equal(g.towerMove, null)
  assert.equal(g.towers.some(t => t.id === tower.id), false)
  // A planning move crossing wave start commits during combat and counts.
  const cross = workerGame()
  const ct = buildTower(cross, 10 * 31 + 10)
  for (let n = 0; n < 45; n++) step(cross)
  placeHero(cross, cross.party[0], 10 * 31 + 20)
  const cd = 10 * 31 + 14
  assert.equal(act(cross, { kind: 'relocate', id: ct.id, i: cd }), undefined)
  beginWave(cross)
  cross.spawned = waveSize(cross)
  cross.units = [{
    id: 960, type: 'raider', i: START, to: START, p: 0, hp: 100, max: 100,
    attack: 1, pause: 1e9, slow: 0, vuln: 0,
  }]
  for (let n = 0; n < 600 && cross.towerMove; n++) step(cross)
  assert.equal(ct.i, cd)
  assert.equal(cross.phase, 'play')
  assert.equal(cross.combatMoveUsed, true)
  assert.equal(act(cross, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(cross, { kind: 'relocate', id: ct.id, i: 10 * 31 + 16 }, 2), 'No combat moves left this wave')
})

test('Foreman focus, rush and relocate controls send the right actions', t => {
  const { app, calls, click, press } = controls(t)
  const g = app.g
  g.towers = [{
    id: 1, i: START + 10, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0,
  }]
  const enemyTile = START + 11
  g.units = [{
    id: 7, type: 'raider', i: enemyTile, to: enemyTile, p: 0, hp: 100, max: 100, attack: 1, pause: 9999,
  }]
  // Select the tower then right-click a visible enemy to focus without moving the worker.
  app.selection = towerSelection([g.towers[0]])
  const col = enemyTile % g.width, row = Math.floor(enemyTile / g.width)
  const enemyX = 20 * col, enemyY = 20 * row
  click(enemyX, { clientY: enemyY, button: 2 })
  assert.equal(calls.at(-1)[0], 'focus')
  assert.equal(calls.at(-1)[2].target, 7)
  assert.equal(calls.at(-1)[2].towers[0].id, 1)
  assert.equal(app.g.hero.destination, null)
  const second = { ...g.towers[0], id: 2, i: START + 13, type: 1 }
  g.towers.push(second)
  app.selection = towerSelection(g.towers)
  click(enemyX, { clientY: enemyY, button: 2 })
  assert.deepEqual(calls.at(-1)[2].towers.map(t => t.id), [1, 2])
  press('Tab')
  click(enemyX, { clientY: enemyY, button: 2, ctrlKey: true })
  assert.deepEqual(calls.at(-1)[2].towers.map(t => t.id), [2])
  app.focusActions.clear()
  assert.equal(calls.at(-1)[2].towers.length, 2)
  g.towers.pop()
  app.selection = towerSelection(g.towers)
  // Focus targeting button and clear focus action.
  app.focusActions.target()
  assert.equal(app.tool, 'focus')
  click(enemyX, { clientY: enemyY })
  assert.equal(calls.at(-1)[2].target, 7)
  g.towers[0].focusId = 7
  app.selection = towerSelection([g.towers[0]])
  app.focusActions.clear()
  assert.equal(calls.at(-1)[2].clear, true)
  // Relocate with X and preview/confirmation click.
  app.tool = null
  app.selection = towerSelection([g.towers[0]])
  g.hero.i = g.hero.to = START + 6
  g.hero.a = x(START + 6, g.width)
  g.hero.b = y(START + 6, g.width)
  let destTile = null
  for (let i = 0; i < g.width * H; i++) {
    if (!Number.isInteger(i) || i === g.towers[0].i) continue
    const preview = relocatePreview(g, g.party[0], 1, i)
    if (!preview.error) { destTile = i; break }
  }
  assert.ok(destTile != null, 'found a legal destination in the arena')
  press('x')
  assert.equal(app.tool, 'relocate')
  assert.equal(app.relocateTowerId, 1)
  const dcol = destTile % g.width, drow = Math.floor(destTile / g.width)
  click(20 * dcol, { clientY: 20 * drow })
  assert.equal(calls.at(-1)[0], 'relocate')
  assert.deepEqual(calls.at(-1)[2], { id: 1, i: destTile })
  // Touch asks for a second tap before sending.
  press('x')
  const beforeTouch = calls.length
  click(20 * dcol, { clientY: 20 * drow, pointerType: 'touch' })
  assert.equal(calls.length, beforeTouch)
  assert.equal(app.relocatePending, destTile)
  click(20 * dcol, { clientY: 20 * drow, pointerType: 'touch' })
  assert.equal(calls.length, beforeTouch + 1)
  assert.equal(calls.at(-1)[0], 'relocate')
  // Rush arming when placing.
  app.selection = { kind: 'worker', worker: 1, towers: [], inspectId: null }
  app.tool = 'build'
  app.type = 0
  press('t')
  assert.equal(app.rushArmed, true)
  click(320, { clientY: 200 })
  assert.equal(calls.at(-1)[0], 'build')
  assert.equal(calls.at(-1)[2].rush, true)
  assert.equal(app.rushArmed, false)
  // Rush command targeting an unfinished tower.
  g.towers.push({ id: 9, i: START + 12, type: 0, level: 0, owner: 1, hp: 100, max: 100, spent: 10, ready: 0, building: 20 })
  app.selection = { kind: 'worker', worker: 1, towers: [], inspectId: null }
  app.tool = null
  press('t')
  assert.equal(app.tool, 'rush')
  const tcol = (START + 12) % g.width, trow = Math.floor((START + 12) / g.width)
  click(20 * tcol, { clientY: 20 * trow, shiftKey: true })
  assert.equal(calls.at(-1)[2].queue, true)
  assert.equal(calls.at(-1)[0], 'rush')
  assert.equal(calls.at(-1)[2].id, 9)
})
