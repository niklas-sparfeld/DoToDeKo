// Explicit Greatwood branch checks. The standard balance matrix stops before
// the Camp patrol, so this runner compares the shipped party shapes on the
// same deterministic seeds.
import { freshGreatwood } from '../public/state.js'
import { act } from '../public/actions.js'
import { step } from '../public/sim.js'
import { rules, waves } from '../public/config.js'
import { greatwoodKeepTile, x, y } from '../public/world.js'
import { createBot } from './bot.mjs'
import { capture } from '../public/camp-map.js'

export const GREATWOOD_SCENARIOS = [
  { id: 'solo-builder-ranger', roles: [-1, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3 } },
  { id: 'mixed-builder-hero-ranger', roles: [-1, 0, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3, hero: 0 } },
  { id: 'full-builder-builder-hero-ranger', roles: [-1, -1, 1, 'ranger'], policy: { towerWeights: [1, 1, 1], diversity: 0.3, hero: 1 } },
  { id: 'all-builder', roles: [-1, -1], policy: { towerWeights: [1, 1, 1], diversity: 0.3 } },
]

const mean = values => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0

function distance(a, b, c, d) { return Math.hypot(a - c, b - d) }
function tileDistance(g, from, to) {
  if (from == null || to == null || from < 0 || to < 0) return 0
  const steps = Math.abs(x(from, g.width) - x(to, g.width)) + Math.abs(y(from, g.width) - y(to, g.width))
  return steps
}

export function runGreatwoodMatch({ scenario, seed = 1, maxTicks = 60000, difficulty = 'normal' }) {
  const g = freshGreatwood(seed, difficulty)
  const roles = scenario.roles
  const bots = roles.map((type, index) => {
    const seat = index + 1
    const error = act(g, { kind: 'deploy', type }, undefined, seat)
    if (error) throw new Error(error)
    return createBot(scenario.policy ?? {}, { seat, role: type })
  })
  const rings = g.greatwood.rings
  const arrival = {}, lossTick = {}
  const initialGold = g.gold
  let spent = 0
  let firstContact = null
  let ticks = 0
  let maxUnits = 0
  let bearerTime = {}
  for (; ticks < maxTicks; ticks++) {
    for (const bot of bots) bot.act(g)
    const beforeRings = rings.map(ring => ring.progress)
    step(g)
    maxUnits = Math.max(maxUnits, g.units.length)
    for (const unit of g.units) {
      if (unit.task === 'bearer' && unit.ring && arrival[unit.ring] == null) {
        const ring = rings.find(r => r.id === unit.ring)
        if (ring && Math.hypot((unit.a ?? 0) - ring.a, (unit.b ?? 0) - ring.b) <= 2.4) arrival[unit.ring] = ticks
      }
    }
    for (const ring of rings) {
      if (ring.progress === -capture && beforeRings[rings.indexOf(ring)] !== -capture)
        lossTick[ring.id] = ticks
    }
    const keep = greatwoodKeepTile(g)
    if (firstContact == null) {
      for (const unit of g.units) {
        if (unit.task || !(unit.hp > 0)) continue
        const [a, b] = [unit.a ?? x(unit.i, g.width), unit.b ?? y(unit.i, g.width)]
        if (distance(a, b, x(keep, g.width), y(keep, g.width)) < 10) { firstContact = ticks; break }
      }
    }
    const invested = g.towers.reduce((sum, t) => sum + (t.spent ?? 0), 0)
    spent = Math.max(spent, invested + (rules.towerCost?.(g) ?? 0))
    if (g.greatwood.secured || g.phase === 'lost') break
  }
  const settled = g.greatwood.secured
  const pathBetween = [0, 1, 2].map(i => {
    const a = rings[i], b = rings[(i + 1) % rings.length]
    const gx = Math.abs(a.a - b.a), gy = Math.abs(a.b - b.b)
    return (gx + gy) / rules.loadouts.heroes[0]?.speed
  })
  return {
    scenario: scenario.id, seed,
    outcome: settled ? 'win' : g.phase === 'lost' ? 'loss' : 'timeout',
    ticks, wavesCleared: g.greatwood.secured ? waves(g).length : g.wave,
    hearts: g.hp, gold: g.gold, towers: g.towers.length,
    firstContact, bearerArrival: arrival, ringLosses: Object.keys(lossTick).length,
    maxUnits, ringWalkSeconds: mean(pathBetween),
  }
}

export function runGreatwoodSuite({ seeds = [1, 2, 3, 4], scenarios = GREATWOOD_SCENARIOS } = {}) {
  const runs = []
  for (const scenario of scenarios)
    for (const seed of seeds) runs.push(runGreatwoodMatch({ scenario, seed }))
  const summary = {}
  for (const scenario of scenarios) {
    const rows = runs.filter(run => run.scenario === scenario.id)
    summary[scenario.id] = {
      runs: rows.length,
      wins: rows.filter(run => run.outcome === 'win').length,
      meanHearts: mean(rows.map(run => run.hearts)),
      meanWavesCleared: mean(rows.map(run => run.wavesCleared)),
      meanFirstContact: mean(rows.filter(run => run.firstContact != null).map(run => run.firstContact)),
      ringLosses: mean(rows.map(run => run.ringLosses)),
      meanTowers: mean(rows.map(run => run.towers)),
    }
  }
  return { runs, summary }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const seedArg = args.indexOf('--seeds')
  const seeds = seedArg >= 0
    ? Array.from({ length: Number(args[seedArg + 1]) || 4 }, (_, i) => i + 1)
    : [1, 2, 3, 4]
  const report = runGreatwoodSuite({ seeds })
  for (const [id, row] of Object.entries(report.summary))
    console.log(id.padEnd(36), `${row.wins}/${row.runs} wins`, `waves ${row.meanWavesCleared.toFixed(1)}`,
      `hearts ${row.meanHearts.toFixed(1)}`, `first contact ${row.meanFirstContact.toFixed(0)}t`,
      `ring losses ${row.ringLosses.toFixed(1)}`, `towers ${row.meanTowers.toFixed(1)}`)
}
