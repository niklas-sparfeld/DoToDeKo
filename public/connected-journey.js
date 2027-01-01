// Connected Journey simulation for historical fixtures and balance runs.
// Converted attempts retain their saved geometry and never grow another sector.
import { rules, heroStats, saveHeroProgress, meetHeroes, buffTotal } from './config.js'
import { ensureExploration } from './explore.js'
import { newCamp } from './camp.js'
import { setupLight } from './light.js'
import { setupLane } from './lane.js'
import { W, areaAt } from './world.js'
import { refreshRaiderRoute } from './pathing.js'
import { clearOrders, clearStatus, clearBuffs } from './units.js'
import { heroesAvailable } from './expedition.js'
import { isAct1 } from './act1.js'
import { saveCheckpoint } from './checkpoints.js'
import { remapTiles } from './continuation.js'
import { deepWood } from './deep-wood.js'
import { GREATWOOD_VERSION } from './greatwood-map.js'
import { THREE_WATCHES_VERSION } from './three-watches-map.js'
import { FORKED_PATH_VERSION } from './forked-path-map.js'
import { IRONWOOD_VERSION } from './ironwood-map.js'

const versions = {
  greatwood: GREATWOOD_VERSION, threeWatches: THREE_WATCHES_VERSION,
  forkedPath: FORKED_PATH_VERSION, ironwood: IRONWOOD_VERSION,
}

export function markEarlierForests(g, worldId) {
  for (const { id, key } of deepWood) {
    if (id === worldId) break
    g[key] = { version: versions[key], completed: true }
  }
}

// A Journey started directly at a Camp branch still owns every earlier
// world on the route. Build the full Act I route, finish Rook into Camp, and
// keep the saved Camp snapshot as the parent of the outing.
export function prepareConnectedCamp(g, worldId) {
  g.area = 'camp'
  g.depth = 5
  g.light.location = 'timberwatch'
  markEarlierForests(g, worldId)
  saveCheckpoint(g)
  return g
}

export function advanceConnectedJourney(g, initializeAct1) {
  const depth = g.frontier + 1
  delete g.worldScaling
  if (g.camp && depth !== 5) delete g.camp
  g.party = g.party.filter(h => h.type !== 'ranger')
  const wide = areaAt(depth, g) === 'camp'
  if (wide) g.blocks ??= Array.from({ length: g.frontier }, (_, i) => g.frontier - i)
  if (g.blocks) g.blocks.unshift(depth)
  if (wide) g.blocks.unshift(depth)
  const oldWidth = g.width, newWidth = oldWidth + (wide ? 2 * W : W)
  remapTiles(g, oldWidth, newWidth)
  g.width = newWidth
  g.frontier++
  g.depth = g.frontier
  g.area = areaAt(g.frontier, g)
  g.cleared = false
  ensureExploration(g)
  g.phase = 'plan'
  g.countdown = rules.wave.countdown
  g.wave = 0
  g.epoch++
  g.spawned = 0
  g.waveStart = 0
  g.units = []
  g.shots = []
  g.blueprintJobs = []
  for (const t of g.towers ?? []) delete t.focusId
  g.allies = g.allies.filter(u => u.structure)
  for (const u of g.allies) clearStatus(u)
  g.reviveAt = 0
  for (const h of g.party) {
    clearOrders(h)
    h.respawn = 0
    h.cool.fill(0)
    if (Array.isArray(h.itemCool)) h.itemCool.fill(0)
    h.ready = g.tick
    h.hp = heroStats(h).hp
    clearBuffs(h)
  }
  if (g.area === 'camp') {
    for (const h of g.party) saveHeroProgress(g, h)
    g.party = []
    g.camp = newCamp(g)
  }
  const act1 = isAct1(g)
  if (!act1) {
    const prospecting = buffTotal(g, 'coin')
    if (prospecting > 0) g.gold += prospecting * 20
  }
  if (g.routeVersion && g.frontier >= 6) setupLight(g, { preserveGold: act1 })
  if (g.area === 'ruins') setupLane(g)
  if (act1) initializeAct1(g, { notice: true })
  refreshRaiderRoute(g)
  if (heroesAvailable(g)) meetHeroes(g)
  saveCheckpoint(g)
}
