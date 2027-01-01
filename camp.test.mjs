import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, depart, step, snapshotState, restoreState } from './public/game.js'
import {
  capture, ticketStart, bleedTicks, deathTicket, respawnTicks, flags, flagOwner, contested, controlledFlags, surface,
  rifleRadius, crouchEye, contactMemory, deathMemory,
} from './public/camp-map.js'
import { retreat } from './public/state.js'
import { areaOf, W, sectorEnd, sectorStart, sectorWidth } from './public/world.js'
import { drawCampMinimap, teamColors } from './public/camp-minimap.js'
import { createDraft } from './public/draft.js'
import { act } from './tests/helpers.mjs'

const input = { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false }
function battle(players = 1) {
  const g = fresh('camp', 1, 7)
  for (let player = 1; player <= players; player++)
    assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, player), undefined)
  return g
}
function ticks(g, n) {
  for (let i = 0; i < n; i++) step(g)
}
function armAk(g, player = 1) {
  assert.equal(act(g, { kind: 'buy', item: 'ak' }, player), undefined)
}

test('Timberwatch waits for the first rifleman before the battle starts', () => {
  const g = fresh('camp')
  step(g)
  step(g)
  assert.equal(g.phase, 'plan')
  assert.equal(g.camp.time, 0)
  assert.deepEqual(g.camp.tickets, [ticketStart, ticketStart])
  assert.deepEqual(g.camp.bleed, [0, 0])
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  assert.equal(g.phase, 'play')
  step(g)
  assert.equal(g.camp.time, 1)
})

test('teams stay even as seats join and disconnect, growing AI fillers to 6v6', () => {
  const g = battle(10)
  const c = g.camp
  assert.deepEqual(g.party.map(f => f.team), [0,1,0,1,0,1,0,1,0,1])
  // A late join grows both sides: 6 teal / 5 red humans plus one red AI.
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 11), undefined)
  assert.equal(g.party.at(-1).player, 11)
  assert.equal(g.party.filter(f => f.team === 0).length, 6)
  assert.equal(g.party.filter(f => f.team === 1).length, 5)
  assert.equal(c.bots.filter(f => f.team === 1).length, 1)
  depart(g, 2)
  assert.ok(c.bots.some(f => f.team === 1))
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 12), undefined)
  const report = team => g.party.filter(f => f.type === 'ranger' && f.team === team).length +
    c.bots.filter(f => f.type === 'ranger' && f.team === team).length
  assert.equal(report(0), 6)
  assert.equal(report(1), 6)
  for (const f of [...g.party]) depart(g, f.player)
  step(g)
  assert.equal(c.time, 1)
})

test('deployment buttons stay stable while another player fights in Timberwatch', t => {
  const g = fresh('camp', 1, 7)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 1), undefined)
  step(g)
  const nodes = new Map()
  const element = () => ({
    children: [], dataset: {}, style: { setProperty() {} },
    classList: { toggle() {}, add() {} },
    setAttribute() {}, append(...items) { this.children.push(...items) },
    replaceChildren() { this.children = [] },
  })
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  globalThis.document = {
    createElement: element,
    createTextNode: textContent => ({ textContent }),
    getElementById: id => {
      if (id === 'objective') return null
      if (!nodes.has(id)) nodes.set(id, element())
      return nodes.get(id)
    },
  }
  t.after(() => previous
    ? Object.defineProperty(globalThis, 'document', previous)
    : delete globalThis.document)
  const snapshot = () => ({ ...structuredClone(g), hero: { active: false, respawn: 0, type: 0 } })
  const app = { g: snapshot(), seat: 2, online: true }
  const sent = []
  const { draft, drafting } = createDraft(app, { send: (...args) => sent.push(args) })
  draft.open = true
  drafting()
  const cards = node => {
    if (/\bdeploy-card\b/.test(node.className ?? '')) return [node]
    return (node.children ?? []).flatMap(cards)
  }
  const first = cards(nodes.get('roster')).find(card => card.className.includes('crew'))
  assert.equal(first.disabled, false)
  step(g)
  app.g = snapshot()
  drafting()
  const current = cards(nodes.get('roster')).find(card => card.className.includes('crew'))
  assert.equal(current, first, 'battle ticks do not replace the clickable card')
  current.onclick()
  assert.deepEqual(sent, [['deploy', null, { type: 'ranger' }]])
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }, 2), undefined)
  app.g = snapshot()
  drafting()
  assert.notEqual(cards(nodes.get('roster')).find(card => card.className.includes('crew')), first,
    'deploying another player refreshes the party owners')
})

test('Nexus Push forces a character pick and highlights Wardens on the first dialog', t => {
  const g = fresh('journey', 1, 7, 'normal', undefined, 'sunken-road')
  g.seats = { humans: [1], bots: [] }
  const nodes = new Map()
  const element = () => {
    const classes = new Set()
    return {
      children: [], dataset: {}, style: { setProperty() {} }, disabled: false, hidden: false,
      classList: {
        toggle(name, on) { if (on) classes.add(name); else classes.delete(name) },
        add(name) { classes.add(name) }, remove(name) { classes.delete(name) },
        contains(name) { return classes.has(name) },
      },
      setAttribute() {}, append(...items) { this.children.push(...items) },
      replaceChildren() { this.children = [] },
    }
  }
  const memory = new Map()
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  globalThis.document = {
    createElement: element,
    createTextNode: textContent => ({ textContent }),
    getElementById: id => {
      if (!nodes.has(id)) nodes.set(id, element())
      return nodes.get(id)
    },
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => memory.get(key) ?? null,
      setItem: (key, value) => memory.set(key, value),
    },
  })
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
    else delete globalThis.document
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage)
    else delete globalThis.localStorage
  })
  const app = {
    g: { ...structuredClone(g), hero: { active: false, respawn: 0, type: 0 } },
    seat: 1, online: true,
  }
  const { draft, drafting } = createDraft(app, { send() {} })
  draft.open = true
  drafting()
  assert.equal(app.draftLocked, true)
  assert.equal(nodes.get('deploy').classList.contains('choose-character'), true)
  assert.equal(nodes.get('deploy').classList.contains('hero-highlight'), true)
  assert.equal(nodes.get('watch').disabled, true)
  const cards = node => {
    if (/\bdeploy-card\b/.test(node.className ?? '')) return [node]
    return (node.children ?? []).flatMap(cards)
  }
  assert.ok(cards(nodes.get('roster')).some(card => card.className.includes('hero-spotlight')))
  assert.equal(memory.get('bramblewatch.deployHeroSpotlight.v1'), '1')

  app.g.party.push({
    player: 1, active: true, type: -1, respawn: 0, level: 1, xp: 0, points: 1, learned: {}, cool: [0, 0, 0, 0],
  })
  app.g.hero = app.g.party[0]
  drafting()
  assert.equal(app.draftLocked, false)
  assert.equal(nodes.get('deploy').classList.contains('hero-highlight'), false)
  assert.equal(nodes.get('watch').disabled, false)
})

test('idle rangers retreat to their team spawn point', () => {
  const g = battle(2)
  const [a, b] = g.party
  const spawnA = [a.a, a.b], spawnB = [b.a, b.b]
  Object.assign(a, { a: 15, b: 10, z: 0.68, grounded: false, vz: -0.2, hp: 5, respawn: 12, cooldown: 8 })
  Object.assign(b, { a: 15, b: 10, hp: 5 })
  assert.equal(retreat(g, 1), true)
  assert.equal(retreat(g, 2), true)
  assert.deepEqual([a.a, a.b], spawnA)
  assert.deepEqual([b.a, b.b], spawnB)
  assert.equal(a.player, 1)
  assert.equal(b.player, 2)
  assert.equal(a.hp, 100)
  assert.equal(a.respawn, 0)
  assert.equal(a.z, surface(g, a.a, a.b, rifleRadius))
  assert.equal(a.grounded, true)
  assert.equal(a.cooldown, 0)
})

test('camp commands are seat-bound, expire and respect pause, cover and respawns', () => {
  const g = battle(10), [a, b] = g.party
  const send = options => act(g, { kind: 'campInput', input: { ...input, ...options } })
  assert.ok(send({ right: 3 }))
  assert.ok(send({ yaw: NaN }))
  assert.ok(act(g, { kind: 'build', i: 18 }))
  // The crate at 18,7 blocks a level shot between two grounded rangers.
  // Leave body clearance from the tent beginning at 19.5.
  Object.assign(a, { a: 19.25, b: 7 })
  Object.assign(b, { a: 15.5, b: 7 })
  send({ forward: 1, fire: true })
  step(g)
  assert.ok(g.camp.shots[0].to[0] > 18.4 && g.camp.shots[0].to[0] < 19.35)
  ticks(g, 11)
  assert.equal(b.hp, 100)
  assert.ok(a.a < 19.5 && a.a > 18.5)
  const at = a.a
  ticks(g, 12)
  assert.equal(a.a, at)
  // Open ground, three hits at 40 damage each kill, then a two-second respawn.
  Object.assign(a, { a: 20, b: 10 })
  Object.assign(b, { a: 16, b: 10 })
  for (let i = 0; i < 200 && b.hp > 0; i++) {
    if (i % 9 === 0) send({ fire: true })
    step(g)
  }
  assert.equal(b.hp, 0)
  assert.equal(respawnTicks, 40)
  assert.equal(b.respawn, respawnTicks)
  const wait = b.respawn
  act(g, { kind: 'pause' })
  step(g)
  assert.equal(b.respawn, wait)
  act(g, { kind: 'pause' })
  ticks(g, wait)
  assert.equal(b.hp, 100)
  assert.deepEqual([b.a, b.b], [5, 10])
})

test('the wider camp has three flags that capture, contest, flip and drain tickets independently', () => {
  const g = battle(10), c = g.camp, [a, b, teal2, red2] = g.party
  assert.equal(g.width, 2 * W)
  assert.deepEqual(g.blocks, [1, 1])
  assert.equal(sectorWidth(g), 2 * W)
  assert.deepEqual(c.flags.map(f => f.id), ['A', 'B', 'C'])
  assert.ok(c.flags.some(f => f.a < W) && c.flags.some(f => f.a >= W))
  // Teal captures A: each uncontested second drains one red ticket.
  Object.assign(a, { a: flags[0].a, b: flags[0].b })
  ticks(g, capture)
  assert.equal(flagOwner(c.flags[0]), 0)
  assert.equal(c.bleed[1], 1)
  ticks(g, bleedTicks - 1)
  assert.deepEqual(c.tickets, [ticketStart, ticketStart - 1])
  assert.equal(c.bleed[1], 0)
  // A red ranger arriving freezes the drain while the ring is contested.
  Object.assign(b, { a: flags[0].a, b: flags[0].b })
  ticks(g, 30)
  assert.ok(contested(c.flags[0]))
  assert.deepEqual(c.tickets, [ticketStart, ticketStart - 1])
  // Red leaves for C: teal resumes draining on A while red captures C.
  Object.assign(b, { a: flags[2].a, b: flags[2].b })
  ticks(g, 5)
  assert.equal(c.bleed[1], 5)
  ticks(g, capture)
  assert.equal(flagOwner(c.flags[2]), 1)
  assert.ok(c.tickets[1] < ticketStart - 1)
  // A teal-held flag decays through neutral before red takes it.
  Object.assign(teal2, { a: flags[1].a, b: flags[1].b })
  ticks(g, capture)
  assert.equal(flagOwner(c.flags[1]), 0)
  teal2.a = 2
  Object.assign(red2, { a: flags[1].a, b: flags[1].b })
  ticks(g, capture)
  assert.equal(c.flags[1].progress, 0)
  assert.equal(flagOwner(c.flags[1]), null)
  ticks(g, capture)
  assert.equal(flagOwner(c.flags[1]), 1)
  assert.deepEqual(controlledFlags(c), [1, 2])
})

test('a tied ticket race waits for the next flag lead and practice rematch resets the countdown', () => {
  const g = battle(10), c = g.camp, [a, ...rest] = g.party
  for (const f of rest) Object.assign(f, { a: 2, b: 10 })
  for (const flag of c.flags) { flag.progress = 0; flag.inside = [0, 0] }
  Object.assign(a, { a: flags[0].a, b: flags[0].b })
  c.flags[0].progress = capture
  c.flags[2].progress = -capture
  c.tickets = [0, 0]
  step(g)
  assert.equal(c.winner, null)
  // Losing a red flag breaks the tied pools on the next tick.
  c.flags[2].progress = 0
  step(g)
  assert.equal(c.winner, 0)
  act(g, { kind: 'finishCamp' })
  assert.equal(g.camp.winner, null)
  assert.deepEqual(g.camp.tickets, [ticketStart, ticketStart])
  assert.deepEqual(g.camp.bleed, [0, 0])
  assert.ok(g.camp.flags.every(f => f.progress === 0 && f.inside[0] === 0 && f.inside[1] === 0))
  assert.equal(g.party.length, 0)
})

test('each death costs its team a ticket and drains the pool like Battlefield', () => {
  const g = battle(10), c = g.camp, [a, b] = g.party
  Object.assign(a, { a: 20, b: 10 })
  Object.assign(b, { a: 16, b: 10 })
  const send = options => act(g, { kind: 'campInput', input: { ...input, ...options } })
  // A controlled burst of body shots kills the enemy rifleman.
  for (let i = 0; i < 200 && b.hp > 0; i++) {
    if (i % 9 === 0) send({ fire: true })
    step(g)
  }
  assert.equal(b.hp, 0)
  assert.equal(c.tickets[1], ticketStart - deathTicket)
})

test('older single-flag camp saves are rejected without migrating state', () => {
  const before = battle(1)
  const raw = JSON.parse(JSON.stringify(snapshotState(before).game))
  raw.width = W
  delete raw.blocks
  raw.next = new Array(W * 21).fill(-1)
  delete raw.camp.flags
  raw.camp.flag = 0
  raw.camp.inside = [0, 0]
  const restored = fresh()
  assert.equal(restoreState(restored, { game: raw, checkpoint: null }), false)
  assert.equal(restored.area, 'ravine')
  assert.equal(restored.camp, undefined)
})

test('solo battle is deterministic across a saved game and bots can win', () => {
  const g = battle()
  ticks(g, 150)
  const restored = fresh()
  assert.ok(restoreState(restored, JSON.parse(JSON.stringify(snapshotState(g)))))
  ticks(g, 6000)
  ticks(restored, 6000)
  assert.deepEqual(g.camp, restored.camp)
  assert.equal(g.camp.winner, 1)
})

test('bots split over all three flags and retreat from a losing fight', () => {
  const g = battle(1)
  step(g)
  assert.equal(new Set(g.camp.bots.map(f => f.plan?.index)).size, 3)
  for (const f of [...g.party, ...g.camp.bots]) assert.equal(f.z, surface(g, f.a, f.b, rifleRadius))
  const human = g.party[0]
  const bot = g.camp.bots.find(f => f.team === 1 && f.slot === 0)
  g.camp.bots = [bot]
  Object.assign(human, { a: 29, b: 10 })
  Object.assign(bot, { a: 33, b: 10, hp: 30, hurt: 0, plan: null })
  const gap = () => Math.hypot(bot.a - human.a, bot.b - human.b)
  const before = gap()
  ticks(g, 12)
  assert.equal(bot.plan.role, 'withdraw')
  assert.ok(gap() > before + 0.5)
  assert.ok(bot.hp > 0)
})

test('a Ranger must jump onto a crate, can fire down and falls back to the ground', () => {
  const g = battle(10), [f, enemy] = g.party
  armAk(g)
  Object.assign(f, { a: 19.4, b: 7 })
  Object.assign(enemy, { a: 16, b: 7 })
  const walk = jump => act(g, { kind: 'campInput', input: { ...input, forward: 1, jump } })
  walk(false)
  ticks(g, 6)
  assert.ok(f.a > 18.5)
  walk(true)
  ticks(g, 5)
  assert.ok(f.z > 0.68)
  assert.ok(!f.grounded)
  walk(true)
  ticks(g, 16)
  assert.ok(f.grounded)
  assert.equal(f.z, 22 / 32)
  act(g, { kind: 'campInput', input: { ...input, pitch: -0.5, fire: true } })
  step(g)
  assert.equal(enemy.hp, 60)
  walk(false)
  ticks(g, 20)
  assert.equal(f.z, surface(g, f.a, f.b, rifleRadius))
  assert.equal(f.vz, 0)
})

test('crouch and slow shorten the stride, steady moving aim and lower the eye line', () => {
  const walkInput = { yaw: -Math.PI / 2, pitch: 0, forward: 1, right: 0, fire: false }
  const stride = stance => {
    const g = battle(10), f = g.party[0], start = [f.a, f.b]
    for (let i = 0; i < 4; i++) {
      assert.equal(act(g, { kind: 'campInput', input: { ...walkInput, ...stance } }), undefined)
      step(g)
    }
    return [Math.hypot(f.a - start[0], f.b - start[1]), f.crouch, f.slow]
  }
  const [walk] = stride({})
  const [slow, , slowFlag] = stride({ slow: true })
  const [crouch, crouchFlag] = stride({ crouch: true })
  const [both] = stride({ crouch: true, slow: true })
  assert.ok(slow < walk && crouch < walk && both < slow && both < crouch)
  assert.deepEqual([crouchFlag, slowFlag], [true, true])
  const bad = battle(10)
  assert.equal(act(bad, { kind: 'campInput', input: { ...walkInput, crouch: 1 } }), 'Invalid controls')
  assert.equal(act(bad, { kind: 'campInput', input: { ...walkInput, slow: 'yes' } }), 'Invalid controls')
  // Moving sway shrinks when walking slowly and almost vanishes while crouched.
  const drift = stance => {
    const h = battle(10), [a, b] = h.party
    armAk(h)
    Object.assign(a, { a: 34, b: 10 })
    Object.assign(b, { a: 34, b: 2 })
    act(h, { kind: 'campInput', input: { ...walkInput, yaw: 0, fire: true, ...stance } })
    step(h)
    const shot = h.camp.shots.at(-1)
    return Math.abs(shot.to[0] - shot.from[0]) / Math.abs(shot.to[2] - shot.from[2])
  }
  const normalDrift = drift({}), slowDrift = drift({ slow: true }), crouchDrift = drift({ crouch: true })
  assert.ok(normalDrift > slowDrift && slowDrift > crouchDrift && crouchDrift > 0)
  // Crouching lowers the muzzle, but a standing level shot passes over a crouched target.
  const low = battle(10), [shooter, target] = low.party
  armAk(low)
  Object.assign(shooter, { a: 20, b: 10 })
  Object.assign(target, { a: 16, b: 10 })
  act(low, { kind: 'campInput', input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: true, crouch: true } }, 1)
  step(low)
  assert.ok(Math.abs(low.camp.shots.at(-1).from[1] - shooter.z - crouchEye) < 1e-9)
  assert.equal(target.hp, 60)
  const pass = battle(10), [top, hidden] = pass.party
  Object.assign(top, { a: 20, b: 10 })
  Object.assign(hidden, { a: 16, b: 10 })
  act(pass, { kind: 'campInput', input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: false, crouch: true } }, 2)
  step(pass)
  assert.equal(hidden.crouch, true)
  act(pass, { kind: 'campInput', input: { yaw: -Math.PI / 2, pitch: 0, forward: 0, right: 0, fire: true } }, 1)
  step(pass)
  assert.equal(hidden.hp, 100)
  // Letting the input expire drops the stance.
  const idle = battle(10), f = idle.party[0]
  act(idle, { kind: 'campInput', input: { ...walkInput, forward: 0, crouch: true } })
  step(idle)
  assert.equal(f.crouch, true)
  ticks(idle, 5)
  assert.equal(f.crouch, false)
})

test('minimap intel is shared by teammates, fades to lost contact and marks deaths', () => {
  const g = battle(10), c = g.camp
  const [me, enemy, mate] = g.party
  Object.assign(me, { a: 56, b: 10 })
  Object.assign(mate, { a: 30, b: 10 })
  Object.assign(enemy, { a: 33, b: 10 })
  // A teammate spots the enemy even though the player cannot see that far.
  step(g)
  let entry = c.intel.find(e => e.team === 0 && e.slot === enemy.slot)
  assert.ok(entry)
  assert.equal(entry.time, c.time)
  assert.ok(Math.abs(entry.a - enemy.a) < 0.01 && Math.abs(entry.b - enemy.b) < 0.01)
  // The spotter leaves. The contact becomes a remembered last-known position.
  Object.assign(mate, { a: 56, b: 13 })
  step(g)
  entry = c.intel.find(e => e.team === 0 && e.slot === enemy.slot)
  assert.ok(entry)
  assert.ok(entry.time < c.time)
  assert.ok(Math.abs(entry.a - 33) < 0.01 && Math.abs(entry.b - 10) < 0.01)
  ticks(g, contactMemory)
  assert.equal(c.intel.some(e => e.team === 0 && e.slot === enemy.slot), false)
  // Kill the enemy: intel drops and a cross is recorded at the death spot.
  Object.assign(me, { a: 20, b: 10 })
  Object.assign(enemy, { a: 16, b: 10 })
  Object.assign(mate, { a: 56, b: 13 })
  const send = input => act(g, { kind: 'campInput', input: { ...input, yaw: -Math.PI / 2, pitch: 0, right: 0 } })
  for (let i = 0; i < 200 && enemy.hp > 0; i++) {
    if (i % 9 === 0) send({ fire: true, forward: 0 })
    step(g)
  }
  assert.equal(enemy.hp, 0)
  assert.equal(c.intel.some(e => e.team === 0 && e.slot === enemy.slot), false)
  const death = c.deaths.find(d => d.team === 1 && d.time === c.time)
  assert.ok(death)
  assert.ok(Math.abs(death.a - 16) < 0.01 && Math.abs(death.b - 10) < 0.01)
  ticks(g, deathMemory)
  assert.equal(c.deaths.length, 0)
})

test('camp minimap draws spectator teammates and uses the viewer team enemy colour', () => {
  const canvas = () => {
    const draws = []
    let fillStyle = '', radius = 0
    const ctx = {
      get fillStyle() { return fillStyle },
      set fillStyle(value) { fillStyle = value },
      save() {}, restore() {}, clearRect() {}, fillRect() {},
      createLinearGradient() { return { addColorStop() {} } },
      beginPath() { radius = 0 }, moveTo() {}, lineTo() {}, stroke() {},
      arc(x, y, r) { radius = r }, fill() { draws.push({ fill: fillStyle, r: radius }) },
      fillText() {}, strokeText() {},
    }
    return { canvas: { width: 496, height: 168, getContext: () => ctx }, draws }
  }
  const s = 496 / (2 * W)
  const spectated = battle(1)
  const spectator = canvas()
  drawCampMinimap(spectator.canvas, spectated, spectated.camp, 0, null)
  const teammateDots = spectator.draws.filter(d =>
    d.fill === teamColors[0] && Math.abs(d.r - 0.62 * s) < 1e-6)
  assert.equal(teammateDots.length, 5, 'spectator sees all five teal fighters')

  const matched = battle(2)
  const red = matched.party[1]
  assert.equal(red.team, 1)
  matched.camp.intel = [{ team: 1, slot: 0, a: 20, b: 10, z: 0, time: matched.camp.time }]
  const redView = canvas()
  drawCampMinimap(redView.canvas, matched, matched.camp, 1, red)
  const liveEnemy = redView.draws.filter(d =>
    d.fill === teamColors[0] && Math.abs(d.r - 0.68 * s) < 1e-6)
  assert.equal(liveEnemy.length, 1, 'red viewer sees spotted teal enemies in teal')
  const own = redView.draws.filter(d =>
    Math.abs(d.r - 0.72 * s) < 1e-6)
  assert.equal(own.at(-1).fill, teamColors[1], 'own marker uses the viewer team colour')
})

test('Timberwatch keeps its isolated width and victory in place', () => {
  const g = fresh('journey', 1, 42, 'normal', undefined, 'timberwatch')
  assert.equal(g.standalone, 'timberwatch')
  assert.equal(g.area, 'camp')
  assert.equal(g.width, 2 * W)
  assert.deepEqual(g.blocks, [5, 5])
  assert.equal(sectorWidth(g), 2 * W)
  assert.equal(g.camp.flags.length, 3)
  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  step(g)
  g.camp.winner = 0
  g.camp.tickets[1] = 0
  assert.equal(act(g, { kind: 'finishCamp' }), undefined)
  assert.equal(g.width, 2 * W)
  assert.equal(g.area, 'camp')
  assert.equal(g.camp.winner, 0)
  assert.equal(g.party.length, 1)
})

test('holding all three flags drains faster but does not end Timberwatch instantly', () => {
  const g = battle(10)
  const c = g.camp
  for (const f of g.party) if (f.team === 0) Object.assign(f, { a: 2, b: 10 })
  for (const f of c.flags) { f.progress = -capture; f.inside = [0, 0] }
  step(g)
  assert.equal(c.winner, null)
  assert.equal(c.bleed[0], 3)
  ticks(g, 7)
  assert.equal(c.tickets[0], ticketStart - 1)
  assert.equal(c.tickets[1], ticketStart)
  assert.equal(c.winner, null)
  c.tickets = [1, ticketStart]
  c.bleed = [0, 0]
  ticks(g, 7)
  assert.equal(c.winner, 1)
})

test('a Rifleman can jump onto the stepped tent roof but cannot walk through its eaves', () => {
  const g = battle(10), f = g.party[0]
  Object.assign(f, { a: 10, b: 7 })
  const advance = jump => act(g, { kind: 'campInput', input: { ...input, yaw: 0, forward: 1, jump } })
  advance(false)
  ticks(g, 5)
  assert.ok(f.b > 6.5)
  assert.equal(f.z, surface(g, f.a, f.b, rifleRadius))
  advance(true)
  ticks(g, 5)
  advance(false)
  ticks(g, 20)
  assert.ok(f.b < 6.5 && f.b > 5)
  assert.ok(f.grounded)
  assert.ok(f.z > 0.6 && f.z < 1.5)
})

test('Rifleman deaths record their pose', () => {
  const g = battle(10), c = g.camp
  const [me, enemy] = g.party
  Object.assign(me, { a: 20, b: 10 })
  Object.assign(enemy, { a: 16, b: 10 })
  const send = input => act(g, { kind: 'campInput', input: { ...input, yaw: -Math.PI / 2, pitch: 0, right: 0 } })
  for (let i = 0; i < 200 && enemy.hp > 0; i++) {
    if (i % 9 === 0) send({ fire: true, forward: 0 })
    step(g)
  }
  assert.equal(enemy.hp, 0)
  const death = c.deaths.find(d => d.team === 1 && d.time === c.time)
  assert.ok(death)
  assert.equal(death.slot, enemy.slot)
  assert.equal(death.crouch, enemy.crouch)
  assert.ok(Math.abs(death.z - enemy.z) < 1e-9)
  assert.ok(Number.isFinite(death.yaw))
  assert.ok(Number.isFinite(death.a) && Number.isFinite(death.b))
})

test('releasing crouch under a low branch waits for standing clearance', () => {
  const g = battle(10), f = g.party[0]
  Object.assign(f, { a: 4.375, b: 1, z: 1 / 32, crouch: true })
  step(g)
  assert.equal(f.crouch, true)
  assert.equal(f.z, 1 / 32)
  Object.assign(f, { a: 16, b: 7, z: 0 })
  step(g)
  assert.equal(f.crouch, false)
})
