import assert from 'node:assert/strict'
import { step, sectorEnd, snapshotState } from '../../public/game.js'
import { enterThreeWatches, freshThreeWatches } from '../../public/state.js'
import {
  greatwoodEntryTile, THREE_WATCHES_ENTRIES, activeForestTile, buildableAt, mapAt,
} from '../../public/world.js'
import { placeTower } from '../../public/command-construction.js'
import { refreshRaiderRoute } from '../../public/pathing.js'
import { tickThreeWatchesClock } from '../../public/three-watches.js'
import { act, deploy, gladeTiles } from '../../tests/three-watches.mjs'
import { walkTo } from '../../tests/journey.mjs'

export function watches(seed, players, journey) {
  assert.ok(players >= 2, 'World 12 needs two or more players for all three roads')
  const g = journey ?? freshThreeWatches(seed, 'easy')
  if (journey) {
    enterThreeWatches(g, { seed })
    walkTo(g, sectorEnd(g))
    assert.equal(g.continuation.old.frontier, 10)
    assert.equal(g.continuation.forests[0].branch, 'greatwood')
    assert.ok(g.towers.length && g.towers.every(t => !activeForestTile(g, t.i)))
  }
  for (let seat = 1; seat <= players; seat++) {
    if (!g.party.some(p => p.player === seat)) deploy(g, -1, seat)
    assert.equal(act(g, { kind: 'trade', type: 'bowyer' }, seat), undefined)
  }
  assert.equal(act(g, { kind: 'start' }), undefined)
  // Skip to the last multiplayer wave, retaining its original three-road
  // schedule, grants, immunities and spawning intervals.
  const tw = g.threeWatches
  const last = tw.waves.length - 1
  tw.schedule = tw.schedule.filter(p => p.wave === last)
  tw.combatTicks = last * tw.tuning.waveIntervalTicks
  tickThreeWatchesClock(g)
  const map = mapAt(g, 0)
  // Keep the entry paths and diagonal clearances intact while placing
  // completed towers in bulk. Rebuild the route once for the final layout.
  const clear = new Set()
  for (const entry of THREE_WATCHES_ENTRIES) {
    const visited = new Set()
    for (let i = greatwoodEntryTile(g, entry); i !== sectorEnd(g); i = g.next[i]) {
      assert.ok(g.next[i] >= 0 && !visited.has(i), 'broken entry route')
      visited.add(i)
      for (const offset of [0, -1, 1, -g.width, g.width]) clear.add(i + offset)
    }
  }
  let count = 0
  for (const glade of map.glades) {
    const sites = gladeTiles(map, glade.id).filter(i => !clear.has(i) && buildableAt(g, i))
    for (const i of sites.slice(0, glade.kind === 'outer' ? 16 : 17)) {
      const owner = g.party[count % players]
      const tower = placeTower(g, owner, i, count % 3, g.next, { prepaid: true })
      assert.ok(tower)
      tower.building = 0
      count++
    }
  }
  assert.equal(count, 99)
  refreshRaiderRoute(g)
  for (const entry of THREE_WATCHES_ENTRIES) assert.ok(g.next[greatwoodEntryTile(g, entry)] >= 0)
  // Start measuring as the packs reach the first line of towers.
  for (let i = 0; i < 320; i++) step(g)
  assert.equal(new Set(g.units.map(u => u.road)).size, 3)
  return snapshotState(g)
}
