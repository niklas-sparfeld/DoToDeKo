// Project only after the network patch has been applied. The next patch
// still needs the complete arrays, even when this seat sees no actors.
import { isVisible } from './explore.js'
import { targetableUnit } from './invisible.js'
import { observe, modeAt } from './observation.js'
import { FIELD_H, boardTiles, fieldTile, worldCell } from './world.js'

// Projected actors already passed detection on the original board. A second
// test against today's terrain or detector positions would erase sightings.
export function unitVisible(g, unit, tile = unit.i) {
  return !!g.observer || (targetableUnit(g, unit) && isVisible(g, tile))
}

export function visibleUnits(g) {
  return g.observer ? g.units : g.units.filter(u => unitVisible(g, u))
}

function terrainMask(g, view) {
  const count = g.width * (g.height ?? FIELD_H)
  const bits = new Uint8Array(Math.ceil(count / 4))
  const reveal = i => { bits[i >> 2] |= 1 << (i & 3) }
  for (const tile of view.landscape.memory) reveal(tile.i)
  let concealedBoard = false
  for (let i = 0; i < count; i++) {
    if (!fieldTile(g, i)) continue
    if (modeAt(g, view.landscape, i) === 'live') reveal(i)
    else if (i < boardTiles(g) && !(bits[i >> 2] & (1 << (i & 3)))) concealedBoard = true
  }
  return { mask: Array.from(bits, digit => digit.toString(16)).join(''), count, concealedBoard }
}

function visibleShot(g, view, shot) {
  const tile = point => point && worldCell(g, point[0], point[1])
  const source = shot.i ?? tile(shot.from)
  const target = tile(shot.target ?? shot.point)
  const live = (layer, i) => i != null && modeAt(g, layer, i) === 'live'
  return live(shot.i == null ? view.units : view.structures, source) && live(view.units, target)
}

function displayed({ live, frozen }, fixed = false) {
  return live.concat(frozen.map(actor => fixed
    ? { ...actor, remembered: true, fixed: true }
    : { ...actor, remembered: true }))
}

export function observerSnapshot(g, seat) {
  if (!g.observation) return g
  const { views, seats } = g.observation
  const observer = views[seats[seat]]
  if (!observer) return g
  const { units, structures, allies, party } = observe(g, observer)
  // Keep the seat list stable for capacity and role assignment. Inactive
  // entries carry no drawable actor and cannot be picked for follow.
  const visible = new Map(displayed(party).map(p => [p.player, p]))
  const showBuild = job => modeAt(g, observer.structures, job.i) === 'live'
  function member(p) {
    const actor = visible.get(p.player)
    if (!actor) return { ...p, active: false, orders: [] }
    if (!actor.orders?.some(o => o.kind === 'build' && !showBuild(o))) return actor
    return { ...actor, orders: actor.orders.filter(o => o.kind !== 'build' || showBuild(o)) }
  }
  return {
    ...g, observer, observedTerrain: terrainMask(g, observer),
    units: displayed(units),
    towers: displayed(structures, true),
    allies: displayed(allies),
    party: g.party.map(member),
    blueprintJobs: g.blueprintJobs?.filter(showBuild),
    shots: g.shots.filter(shot => visibleShot(g, observer, shot)),
  }
}
