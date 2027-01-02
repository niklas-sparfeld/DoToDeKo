import { takeCasualties } from './casualties.js'
import { compactGroups } from './command-groups.js'
import { marchRaiders } from './march.js'
import { tickPings } from './ping.js'
import { fireStandardTower } from './tower-fire.js'
import { tickStatus } from './units.js'

// The source owns its finite schedule. Advance from the due tick so
// overlapping releases and catch-up preserve the original spacing.
export function releaseDue(group, tick, spawn) {
  while (group.spawned < group.count && tick >= group.nextSpawnTick) {
    spawn()
    group.spawned++
    group.nextSpawnTick += group.unitGapTicks
  }
}

// One pass for all teams. The scenario supplies routes after any layout
// edits and scores outcomes before the removed actors lose their orders.
// The caller evaluates victory and advances the clock after the whole pass.
export function tickDefenseField(g, { prepare, afterMovement, afterCombat, spawnChild, statsGame }) {
  g.shots = g.shots.filter(shot => --shot.life > 0)
  tickPings(g)
  for (const tower of g.towers) if (tower.building > 0) tower.building--
  const routes = prepare(g)
  // Resolve the whole batch before firing. Idle arrivals remain valid targets.
  const completed = marchRaiders(g, routes)
  // A region can be entered partway through a leg.
  const leaving = afterMovement?.(g, completed)
  if (leaving?.size) g.units = g.units.filter(u => !leaving.has(u))
  for (const tower of g.towers) {
    if (tower.building > 0 || tower.ready > g.tick) continue
    fireStandardTower(g, tower, {
      side: tower.side, canTarget: () => true,
      statsGame: statsGame ? statsGame(g, tower) : g,
    })
  }
  const dead = takeCasualties(g, spawnChild)
  if (dead.length) afterCombat?.(g, dead)
  compactGroups(g)
  for (const u of g.units) tickStatus(u, g.tick)
}
