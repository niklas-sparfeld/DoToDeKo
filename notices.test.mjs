import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, step, snapshotState, restoreState, START, W } from './public/game.js'
import { cell } from './public/world.js'
import { station } from './public/units.js'
import { reach } from './tests/journey.mjs'
import { capture } from './public/camp-map.js'
import { creditKill } from './public/stats.js'
import { pushNotice } from './public/notices.js'
import { noticeView } from './public/notice-feed.js'
import { act, start } from './tests/helpers.mjs'

function target(g, type, a, b, hp = 1) {
  const i = cell(a, b, g.width)
  return {
    id: ++g.serial, type, a, b, i, to: i, p: 0,
    hp, max: Math.max(hp, 42), ready: 1e9, sector: 1,
  }
}

test('hero kills post to the notice feed and nearby duplicates merge', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'learn', slot: 0 }, 1), undefined)
  start(g)
  const h = g.party[0]
  Object.assign(h, {
    a: 10, b: 10, i: cell(10, 10, g.width), to: cell(10, 10, g.width),
    destination: null, target: null, orders: [],
  })
  for (const hp of [1, 1]) {
    h.cool[0] = 0
    const guard = target(g, 'guard', 10.5, 10, hp)
    g.units = [guard]
    assert.equal(act(g, { kind: 'cast', slot: 0, i: guard.i, a: guard.a, b: guard.b }, 1), undefined)
  }
  assert.equal(g.notices.length, 1)
  const notice = g.notices[0]
  assert.deepEqual(
    { kind: notice.kind, source: notice.source, player: notice.player, actor: notice.actor, victim: notice.victim, count: notice.count },
    { kind: 'kill', source: 'hero', player: 1, actor: 'Rowan', victim: 'Guard', count: 2 },
  )
})

test('tower minion kills stay out of the feed while elite kills appear', () => {
  const g = fresh('ruins')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  const pad = START + 22 + 2 * W
  assert.equal(act(g, { kind: 'build', i: pad }, 2), undefined)
  Object.assign(g.towers[0], { building: 0, ready: 0 })
  g.reviveAt = 1e9
  for (const u of g.allies) u.ready = 1e9
  g.units = [target(g, 'guard', 22, 10.5, 1)]
  start(g)
  step(g)
  assert.equal(g.notices.length, 0)
  const rook = target(g, 'champion', 22, 10.5, 1)
  assert.equal(creditKill(g, rook, { player: 2, source: 'tower' }), true)
  assert.equal(g.notices.length, 1)
  assert.deepEqual(
    { source: g.notices[0].source, player: g.notices[0].player, victim: g.notices[0].victim, elite: g.notices[0].elite },
    { source: 'tower', player: 2, victim: 'Rook', elite: true },
  )
})

test('Timberwatch reports rifle kills and flag captures', () => {
  const g = fresh('camp', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, 1), undefined)
  const c = g.camp
  const me = g.party[0]
  const foe = c.bots.find(f => f.team === 1)
  c.bots = [foe]
  Object.assign(me, { a: 20, b: 10 })
  Object.assign(foe, { a: 16, b: 10, hp: 40, plan: null })
  assert.equal(act(g, {
    kind: 'campInput',
    input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: true },
  }, 1), undefined)
  step(g)
  assert.ok(foe.hp <= 0)
  const kill = g.notices.find(n => n.kind === 'kill')
  assert.deepEqual(
    { source: kill.source, player: kill.player, actor: kill.actor, victim: kill.victim },
    { source: 'rifle', player: 1, actor: 'Rifleman', victim: 'Red Rifleman' },
  )
  c.bots = []
  Object.assign(me, { a: c.flags[0].a, b: c.flags[0].b, hp: 100, input: null })
  for (let n = 0; n < capture; n++) step(g)
  const flag = g.notices.find(n => n.kind === 'flag')
  assert.deepEqual({ team: flag.team, flag: flag.flag }, { team: 0, flag: 'A' })
})

test('Last Light ring captures and lane structure losses post notices', () => {
  const g = reach(8)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  const ranger = g.party[0]
  const site = g.light.sites[0]
  Object.assign(ranger, station(cell(site.a, site.b, g.width), g.width))
  for (let n = 0; n < capture; n++) step(g)
  assert.equal(g.notices.some(n => n.kind === 'flag'), false, 'planning does not capture the ring')
  assert.equal(act(g, { kind: 'start' }, 1), undefined)
  for (const f of g.light.fillers ?? []) { f.hp = 0; f.respawn = 99999 }
  for (let n = 0; n < capture; n++) step(g)
  const teal = g.notices.find(n => n.kind === 'flag')
  assert.deepEqual({ team: teal.team, flag: teal.flag }, { team: 0, flag: 'Ferry' })
  Object.assign(ranger, station(cell(2, 10, g.width), g.width))
  site.progress = -capture + 1
  g.units.push({ ...station(cell(site.a, site.b, g.width), g.width), task: 'bearer', goal: site.name, hp: 10 })
  step(g)
  assert.deepEqual(
    g.notices.filter(n => n.kind === 'flag').map(n => [n.team, n.flag]),
    [[0, 'Ferry'], [1, 'Ferry']],
  )

  const lane = fresh('ruins')
  const tower = lane.units.find(u => u.structure === 'Tower' && !u.locked)
  start(lane)
  tower.hp = 0
  step(lane)
  const loss = lane.notices.find(n => n.kind === 'structure')
  assert.deepEqual({ team: loss.team, structure: loss.structure }, { team: 1, structure: 'Tower' })
})

test('notices persist through snapshots and old saves start with an empty feed', () => {
  const g = fresh('forest', 1, 6)
  pushNotice(g, { kind: 'flag', team: 0, flag: 'A' })
  assert.equal(g.noticeSerial, 1)
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('forest', 1, 7)
  assert.equal(restoreState(restored, { game: saved.game, checkpoint: null }), true)
  assert.deepEqual(restored.notices, g.notices)
  assert.equal(restored.noticeSerial, g.noticeSerial)

  const legacy = structuredClone(saved)
  delete legacy.game.notices
  delete legacy.game.noticeSerial
  delete legacy.checkpoint
  const old = fresh('forest', 1, 8)
  assert.equal(restoreState(old, legacy), true)
  assert.deepEqual(old.notices, [])
  assert.equal(old.noticeSerial, 0)
})

test('notice formatting names players and color-codes teams and weapon types', () => {
  const roster = [
    { seat: 1, name: 'Alice', team: 0 },
    { seat: 2, name: 'Bob', team: 1 },
  ]
  const hero = noticeView({ kind: 'kill', source: 'hero', player: 1, actor: 'Rowan', victim: 'Guard', count: 2 }, { roster, seat: 2 })
  assert.equal(hero.text, 'Alices Archer hat Rüstungs-Creep getötet ×2')
  assert.equal(hero.color, '#ffda83')
  const rifle = noticeView({ kind: 'kill', source: 'rifle', player: 2, actor: 'Rifleman', victim: 'Teal Rifleman', zone: 'head' }, { roster, seat: 2 })
  assert.equal(rifle.text, 'Dein Schütze hat Türkis Schütze getötet · Kopftreffer')
  assert.equal(rifle.color, '#22e7ce')
  const down = noticeView({ kind: 'kill', source: 'rifle', player: 0, actor: 'Red Rifleman', victimPlayer: 2, victim: 'Rifleman' }, { roster, seat: 1 })
  assert.equal(down.text, 'Rot Schütze hat Bobs Schütze getötet')
  assert.equal(down.color, '#ff8475')
  const flag = noticeView({ kind: 'flag', team: 1, flag: 'B' }, { roster, seat: 1 })
  assert.equal(flag.text, 'Rot hat B erobert')
  assert.equal(flag.color, '#ff6f60')
  const breach = noticeView({ kind: 'breach', text: 'Barricades sealed the road' }, { roster, seat: 1 })
  assert.equal(breach.text, 'Barricades sealed the road')
  assert.equal(breach.color, '#ff8475')
})

test('combat notices use gameplay labels for combined towers and creeps', () => {
  const built = noticeView({ kind: 'bonus', code: 'weaponFormed', params: { name: 'Earthshaker' } })
  assert.equal(built.text, 'Stun-Turm fertig')
  const kill = noticeView({ kind: 'kill', actor: 'Vela', victim: 'Shield Bearer' })
  assert.equal(kill.text, 'Mage hat Schild-Creep getötet')
})
