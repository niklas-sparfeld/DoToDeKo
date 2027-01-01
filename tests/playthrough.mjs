import assert from 'node:assert/strict'
import { step, sectorEnd } from '../public/game.js'
import { greatwoodEntryTile } from '../public/world.js'
import { GREATWOOD_MIDPOINT } from '../public/greatwood-map.js'
import { createBot } from '../balance/bot.mjs'
import { act } from './helpers.mjs'
import { walkTo } from './journey.mjs'

// A single player, one live run. Only commands and normal 20 Hz ticks change it.
// Bound each objective separately so a missing trigger fails at the relevant site.
export function playUntil(g, objective, limit, done, play) {
  for (let n = 0; !done(); n++) {
    if (n >= limit || g.phase === 'lost' || g.camp?.winner === 1)
      assert.fail(`${objective} after ${n} ticks: ${g.branch ?? g.area} ${g.phase}, wave ${g.wave + 1}, hearts ${g.hp}`)
    play(n)
    step(g)
  }
}

function deploy(g, type) {
  assert.equal(act(g, { kind: 'deploy', type }), undefined)
}

export function playGreatwood(g) {
  const firstTower = g.towers.length
  const builder = () => createBot({ greatwoodStrategy: 'home' }, { role: -1 })
  const opening = builder()
  assert.equal(act(g, { kind: 'move', i: sectorEnd(g) - 2 * g.width }), undefined)
  // Fortify the keep before entering the clearing.
  playUntil(g, 'build home defence', 1500, () => !g.party[0].destination && (g.gold < 20 || g.towers.slice(firstTower).length >= 12),
    n => { if (n % 5 === 0) opening.act(g) })
  deploy(g, 0)
  playUntil(g, 'deploy archer', 500, () => !g.party[0].respawn, () => {})
  const mid = greatwoodEntryTile(g, GREATWOOD_MIDPOINT)
  walkTo(g, mid)
  if (g.phase === 'plan') assert.equal(act(g, { kind: 'start' }), undefined)
  assert.ok(!g.continuation?.approach)
  assert.equal(g.phase, 'play')
  const archer = createBot({}, { role: 0 })
  playUntil(g, 'hold the clearing', 6000, () => g.greatwood.phase === 'reveal', n => {
    if (n % 5) return
    if (g.units.some(u => u.task === 'bearer')) archer.act(g)
    else if (!g.party[0].destination && g.party[0].i !== mid) act(g, { kind: 'move', i: mid })
  })
  assert.ok(g.greatwood.holdBanked)
  deploy(g, -1)
  const field = createBot({ greatwoodStrategy: 'split' }, { role: -1 })
  playUntil(g, 'survive to the siege', 24000, () => g.greatwood.siege.started, n => {
    if (g.wave < 7) {
      if (n % 5 === 0) field.act(g)
    } else if (n % 100 === 0) {
      // Reuse the layout instead of scoring every possible build each payout.
      for (const t of g.towers.slice(firstTower)) if (g.gold > 5) act(g, { kind: 'upgrade', i: t.i })
    }
  })
  assert.ok(g.greatwood.revealDone)
  // Bram can survive the march against the incoming columns. Take down
  // two towers to expose the Nexus while the keep holds on its own.
  deploy(g, 2)
  playUntil(g, 'break the shield and destroy the Nexus', 5000, () => g.greatwood.secured, n => {
    const h = g.party[0]
    if (n % 10 || h.respawn) return
    const siege = g.units.filter(u => u.siege)
    const target = siege.find(u => u.lane === 'centre') ?? siege.find(u => u.lane === 'south') ??
      siege.find(u => u.structure === 'Nexus')
    assert.ok(target)
    if (h.target !== target.id) act(g, { kind: 'attack', id: target.id })
    for (const slot of [1, 3, 2, 0]) if (h.points) act(g, { kind: 'learn', slot })
    if (h.target === target.id)
      for (const slot of [0, 1, 2, 3]) act(g, { kind: 'cast', slot, i: target.i, a: target.a, b: target.b })
  })
  assert.ok(g.greatwood.siege.towersDown >= 2)
}
