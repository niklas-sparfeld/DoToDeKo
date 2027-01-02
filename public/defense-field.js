import { compactGroups, marchGoal } from './command-groups.js'
import { marchRaiders } from './march.js'
import { tickPings } from './ping.js'
import { fireStandardTower } from './tower-fire.js'
import { tickStatus } from './units.js'

// One pass for all teams. The scenario supplies routes after any layout
// edits and scores outcomes before the removed actors lose their orders.
// The caller evaluates victory and advances the clock after the whole pass.
export function tickDefenseField(g, { prepare, arrive, killed, statsGame }) {
  g.shots = g.shots.filter(shot => --shot.life > 0)
  tickPings(g)
  for (const tower of g.towers) if (tower.building > 0) tower.building--
  const routes = prepare(g)
  marchRaiders(g, routes)

  // Arrivals cannot take damage or draw fire on the same tick.
  g.units = g.units.filter(u => {
    if (!(u.hp > 0) || !u.reachedKeep) return true
    arrive(g, u, marchGoal(g, u))
    return false
  })
  for (const tower of g.towers) {
    if (tower.building > 0 || tower.ready > g.tick) continue
    fireStandardTower(g, tower, {
      side: tower.side, canTarget: (_, u) => !u.reachedKeep,
      statsGame: statsGame ? statsGame(g, tower) : g,
    })
  }
  g.units = g.units.filter(u => {
    if (u.hp > 0) return true
    killed?.(g, u, marchGoal(g, u))
    return false
  })
  compactGroups(g)
  for (const u of g.units) tickStatus(u, g.tick)
}
