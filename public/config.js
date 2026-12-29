import { rebalancedForest, FOREST_EYE_RANGE } from './forest-layout.js'
// The server sends a complete, validated catalog before the first snapshot of each round.
import { awardBounty } from './gold.js'
import { configureWorld, hashSeed, seededRandom, specialAt, isForestBoard } from './world.js'
import { isBuilderType } from './builders.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
export let rules, terrain
let waveDecks = new Map()
export function configure(config) {
  rules = config
  terrain = config.terrain
  waveDecks = new Map()
  configureWorld(config.terrain)
}
const areaCodes = { forest: 1, ravine: 2, ruins: 3, camp: 4 }
const legacyAreas = new Set(['ravine', 'forest', 'ruins'])
const areaOf = (g) => legacyAreas.has(g?.mode) ? g.mode : g?.area
const isEndless = (g) => g?.mode === 'endless' || legacyAreas.has(g?.mode)
const columnIds = {
  'The spring': 'the-spring', 'The officer': 'the-officer', 'North bank': 'north-bank',
  'South bank': 'south-bank', 'Spring flood': 'spring-flood', 'Warded column': 'warded-column',
  'Twin banks': 'twin-banks', 'Last thaw': 'last-thaw', 'The watch': 'the-watch',
  'Red pennant': 'red-pennant', 'The stack': 'the-stack', 'Twin columns': 'twin-columns',
  'Crossed yard': 'crossed-yard', 'Runner relay': 'runner-relay', 'Guard line': 'guard-line',
  'Last haul': 'last-haul', 'Towpath': 'towpath', 'Far bank': 'far-bank', 'Bell rope': 'bell-rope',
  'Crossing': 'crossing', 'Gun crews': 'gun-crews', 'Second ferry': 'second-ferry',
  'Rising water': 'rising-water', 'The last crossing': 'the-last-crossing',
  'Near shutter': 'near-shutter', 'Middle shutter': 'middle-shutter', 'Far shutter': 'far-shutter',
  'Near shutter II': 'near-shutter-ii', 'Middle shutter II': 'middle-shutter-ii',
  'Far shutter II': 'far-shutter-ii', 'Middle shutter III': 'middle-shutter-iii',
  'Far shutter III': 'far-shutter-iii',
}
function column(name, repeats, interval = 20, pattern = ['runner'], minionScale = 1) {
  return { id: columnIds[name] ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name, repeats, interval, pattern, growth: 0, minionScale }
}
const mixed = ['guard', 'runner', 'runner']
// Last Light encounters use their own fixed formations instead of the shared
// wave deck. Their scales are calibrated against the raised baseline enemy
// stats; Lamp House waves are small objective columns, so their minion scales
// carry the health of a full post-camp formation.
const columns = {
  6: [column('The spring', 12, 10, ['runner'], 2.5), column('The officer', 0),
    column('North bank', 18, 10, ['runner'], 2.5), column('South bank', 18, 10, ['runner'], 2.5),
    column('Spring flood', 20, 9, ['runner'], 2.7),
    column('Warded column', 3, 16, ['guard', 'runner', 'runner'], 0.7),
    column('Twin banks', 8, 8, ['runner', 'runner', 'guard'], 1.1),
    column('Last thaw', 26, 8, ['runner'], 3.0)],
  7: [column('The watch', 8, 24, ['guard'], 0.5), column('Red pennant', 16, 10, ['runner'], 1.0),
    column('The stack', 5, 15, mixed, 1.0), column('Twin columns', 6, 12, mixed, 1.0),
    column('Crossed yard', 6, 14, ['guard', 'runner', 'raider'], 1.0),
    column('Runner relay', 20, 9, ['runner'], 1.0),
    column('Guard line', 4, 13, ['guard', 'raider', 'guard', 'runner'], 1.0),
    column('Last haul', 4, 11, ['guard', 'raider', 'runner', 'guard', 'runner'], 1.1)],
  8: [column('Towpath', 6, 20, ['raider', 'runner'], 1.0),
    column('Far bank', 7, 18, ['runner', 'guard'], 1.0),
    column('Bell rope', 4, 16, ['raider', 'runner', 'guard'], 1.0),
    column('Crossing', 16, 15, ['runner'], 1.0),
    column('Gun crews', 5, 14, ['raider', 'runner', 'runner'], 1.0),
    column('Second ferry', 9, 13, ['runner', 'guard'], 1.0),
    column('Rising water', 4, 12, ['raider', 'runner', 'guard', 'runner'], 1.0),
    column('The last crossing', 7, 11, ['runner', 'guard', 'raider'], 1.1)],
  9: [
    column('Near shutter', 8, 20, ['runner'], 1.05),
    column('Middle shutter', 8, 17, ['runner'], 0.97),
    column('Far shutter', 8, 14, ['runner'], 0.77),
    column('Near shutter II', 8, 19, ['runner'], 1.27),
    column('Middle shutter II', 8, 16, ['runner'], 1.16),
    column('Far shutter II', 8, 13, ['runner'], 0.91),
    column('Middle shutter III', 8, 18, ['runner'], 1.16),
    column('Far shutter III', 8, 12, ['runner'], 0.99)],
}
// Each world gets its own fixed deck derived from the run seed. Only the
// current wave is exposed in the HUD, but retries replay the same warnings.
const sharedEndless = g =>
  g?.mode === 'endless' && g?.act1Economy === 1 &&
  !isForestBoard(g)
function generatedWaves(g) {
  const base = rules.wave.forest
  const styles = rules.wave.styles ?? []
  if (!Array.isArray(base) || !base.length || !styles.length) return base
  const world = worldNumber(g)
  const key = [
    g.seed >>> 0, world, areaCodes[areaOf(g)] ?? 0,
    g.mode === 'journey' || sharedEndless(g) ? 1 : 0,
  ].join('|')
  const cached = waveDecks.get(key)
  if (cached) return cached
  const rng = seededRandom(hashSeed(...key.split('|').map(Number), 0x57a9e))
  const mixed = styles.find(style => !style.pure) ?? null
  const pure = styles.filter(style => style.pure)
  const order = []
  const need = Math.max(0, base.length - (mixed ? 1 : 0))
  if (pure.length) {
    while (order.length < need) {
      const round = [...pure]
      for (let i = round.length - 1; i > 0; i--) {
        const j = rng(i + 1)
        ;[round[i], round[j]] = [round[j], round[i]]
      }
      order.push(...round)
    }
  }
  const deck = base.map((source, index) => {
    let style
    if (index === 0 && mixed) style = mixed
    else style = order.length ? order[index - (mixed ? 1 : 0)] : (mixed ?? pure[0] ?? styles[0])
    style ??= mixed ?? pure[0] ?? styles[0]
    if (!style || !style.pure) return { ...source, variant: style?.id ?? 'mixed', variantName: style?.name ?? 'Mixed' }
    const types = [...new Set(source.pattern)]
    const type = types[rng(types.length)]
    const stats = rules.wave.enemies[type]
    const baseCount = source.pattern.length * source.repeats
    const rawHp = source.pattern.reduce((sum, id) =>
      sum + (rules.wave.enemies[id]?.hp ?? 1) * source.repeats, 0)
    const health = style.health ?? 1
    const count = Math.max(2, Math.round(rawHp * (style.total ?? 1) / Math.max(1, stats.hp * health)))
    const window = Math.max(1, (baseCount - 1) * source.interval * (style.duration ?? 1))
    const interval = Math.max(4, Math.round(count > 1 ? window / (count - 1) : source.interval))
    const totalGrowth = baseCount * source.growth * Math.max(0, source.repeats - 1) / 2
    const growth = count > 1 && health > 0
      ? Math.round(2 * totalGrowth * (style.total ?? 1) / (health * count * (count - 1)) * 100) / 100
      : 0
    const minionScale = Math.round(source.minionScale * health * 1000) / 1000
    return {
      name: style.name + ' ' + stats.name + (count === 1 ? '' : 's'),
      variant: style.id, variantName: style.name,
      interval, repeats: count, growth, minionScale, pattern: [type],
    }
  })
  waveDecks.set(key, deck)
  return deck
}
export const waves = g => isThreeWatches(g)
  ? (g.threeWatches?.waves ?? rules.wave.threeWatches?.waves ?? [])
  : isForkedPath(g)
    ? (g.forkedPath?.waves ?? rules.wave.forkedPath?.waves ?? [])
    : isIronwood(g)
      ? (g.ironwood?.waves ?? rules.wave.ironwood?.waves ?? [])
      : isGatheringStorm(g)
        ? (g.gatheringStorm?.tuning?.rounds ?? rules.wave.gatheringStorm?.rounds ?? [])
        : isGreatwood(g)
          ? (g.greatwood?.waves ?? rules.wave.greatwood?.waves ?? [])
          : (g?.light && columns[g.depth]) || (g ? generatedWaves(g) : rules.wave.forest)
export const currentWave = (g) => {
  const list = waves(g)
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g)) return list[Math.min(list.length - 1, Math.max(0, Number(g.wave) || 0))]
  if (isGatheringStorm(g)) return list[Math.min(list.length - 1, Math.max(0, Number(g.gatheringStorm?.round ?? g.wave) || 0))]
  if (isGreatwood(g) && list.length >= 3 && g.wave >= list.length) {
    const over = g.wave - list.length
    return list[list.length - 3 + (over % 3)]
  }
  return list[g.wave % list.length]
}
export function waveSize(g) {
  const wave = currentWave(g)
  if (isForkedPath(g) || isIronwood(g)) {
    let total = 0
    for (const packet of wave?.packets ?? []) total += packet.count ?? 0
    return total
  }
  if (isGatheringStorm(g)) {
    let total = 0
    for (const group of g.gatheringStorm?.army ?? []) total += group.count ?? 0
    return total
  }
  if (isThreeWatches(g)) {
    const tuning = g.threeWatches?.tuning ?? rules.wave.threeWatches ?? {}
    const solo = g.threeWatches?.solo ?? ((g.party?.length ?? 0) <= 1)
    const roads = [...new Set((wave?.packets ?? []).map(packet => packet.road))]
    const active = new Set(solo && !rebalancedForest(g) ? roads.slice(0, 2) : roads)
    let total = 0
    for (const packet of wave?.packets ?? []) {
      if (!active.has(packet.road)) continue
      const count = tuning[packet.kind]?.count ?? 0
      total += solo ? Math.ceil(count / 2) : count
    }
    return total
  }
  if (Array.isArray(wave?.groups)) {
    let total = 0
    for (const group of wave.groups) {
      const pattern = group.pattern ?? ['raider']
      total += pattern.length * (group.repeats ?? 1)
      total += group.bearers?.length ?? 0
    }
    return total
  }
  const { pattern, repeats } = wave
  return pattern.length * repeats
}
export function waveComposition(wave) {
  const counts = new Map()
  if (Array.isArray(wave?.packets) && wave.packets.some(packet => typeof packet.type === 'string')) {
    for (const packet of wave.packets) {
      if (!packet.type) continue
      counts.set(packet.type, (counts.get(packet.type) ?? 0) + (packet.count ?? 0))
    }
  } else if (Array.isArray(wave?.packets)) {
    const tuning = rules.wave.threeWatches ?? {}
    for (const packet of wave.packets) {
      const def = tuning[packet.kind]
      if (!def) continue
      counts.set(def.type, (counts.get(def.type) ?? 0) + def.count)
    }
  } else if (Array.isArray(wave?.groups)) {
    for (const group of wave.groups) {
      const pattern = group.pattern ?? ['raider']
      const total = pattern.length * (group.repeats ?? 1)
      for (let n = 0; n < total; n++) {
        const type = pattern[n % pattern.length]
        counts.set(type, (counts.get(type) ?? 0) + 1)
      }
      for (const bearer of group.bearers ?? []) {
        const type = typeof bearer === 'string' ? 'guard' : (bearer.type ?? 'guard')
        counts.set(type, (counts.get(type) ?? 0) + 1)
      }
    }
  } else {
    if (!wave?.pattern?.length) return []
    const total = wave.pattern.length * wave.repeats
    for (let n = 0; n < total; n++) {
      const type = wave.pattern[n % wave.pattern.length]
      counts.set(type, (counts.get(type) ?? 0) + 1)
    }
  }
  return [...counts].map(([type, count]) => ({
    type, count, name: rules.wave.enemies[type]?.name ?? type,
  }))
}
export function waveSummary(wave) {
  if (!wave) return ''
  if (Array.isArray(wave.packets)) return wave.name ?? ''
  const parts = waveComposition(wave).map(entry => entry.count + ' ' + entry.name)
  return (wave.variantName ? wave.variantName + ' · ' : '') + parts.join(' & ')
}
export const difficultyKey = (g) => {
  const key = g?.difficulty
  return typeof key === 'string' && rules.wave.difficulties?.[key] ? key : 'normal'
}
export const difficultyStats = (g) =>
  rules.wave.difficulties?.[difficultyKey(g)] ?? { health: 1, attack: 1 }
export const difficultyAttack = (g) => {
  const attack = difficultyStats(g).attack
  return Number.isFinite(attack) && attack > 0 ? attack : 1
}
// Creeps deal reduced damage to player characters everywhere. Towers, bosses
// and structures use their own damage paths and keep full damage.
export const heroDamageScale = () => {
  const scale = rules.wave?.heroDamageScale
  return Number.isFinite(scale) && scale > 0 ? Math.max(0.05, Math.min(1, scale)) : 1
}
export const difficultyAvailable = (g) =>
  !!g && g.mode !== 'camp' && !g.camp && g.phase === 'plan' &&
  (!g.worldScaling || g.worldScaling.world !== worldNumber(g))
// Journey frontiers and endless wave cycles are separate worlds; practice
// modes play in world 1.
export function worldNumber(g) {
  if (g.mode === 'journey') return Math.max(1, g.frontier ?? 1)
  if (isGreatwood(g)) {
    const base = g.act1Economy === 1 ? Math.max(1, g.frontier ?? 1) : 1
    return base + Math.floor((g.wave ?? 0) / Math.max(1, waves(g).length || 1))
  }
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return g.act1Economy === 1 ? Math.max(1, g.frontier ?? 1) : 1
  const area = areaOf(g)
  const total = g?.light
    ? (columns[g.depth]?.length ?? rules.wave.forest.length)
    : rules.wave.forest.length
  if (isEndless(g) && (area === 'forest' || area === 'ravine')) {
    const base = sharedEndless(g) ? Math.max(1, g.depth ?? 1) : 1
    return base + Math.floor((g.wave ?? 0) / Math.max(1, total || 1))
  }
  if (sharedEndless(g)) return Math.max(1, g.depth ?? 1)
  return 1
}
// Active seats come from the server roster when present; headless simulations
// have no roster and treat every deployed character as a human-scale player.
function activeParty(g) {
  const party = Array.isArray(g?.party) ? g.party : []
  const seats = g?.seats
  if (!seats || !Array.isArray(seats.humans) || !Array.isArray(seats.bots))
    return { members: party, humans: party.length, bots: 0 }
  const humanSeats = new Set(seats.humans)
  const botSeats = new Set(seats.bots)
  const members = party.filter((h) =>
    Number.isInteger(h?.player) && (humanSeats.has(h.player) || botSeats.has(h.player)))
  let humans = 0, bots = 0
  for (const h of members) {
    if (botSeats.has(h.player)) bots++
    else humans++
  }
  return { members, humans, bots }
}
function partyKind(members) {
  if (!members.length) return null
  if (members.some((h) => Number.isInteger(h?.type) && h.type >= 0)) return 'heroes'
  return members.every((h) => isBuilderType(h?.type)) ? 'builder' : null
}
function partyTableScale(g, kind, humans, bots) {
  const table = rules.wave.partyHealth?.[kind]
  if (!table || typeof table !== 'object') return 1
  const count = humans + bots
  if (!count) return 1
  const entries = Object.entries(table)
    .map(([key, value]) => [Number(key), value])
    .filter(([key, value]) => Number.isInteger(key) && key >= 1 && Number.isFinite(value))
    .sort((a, b) => a[0] - b[0])
  if (!entries.length) return 1
  const min = entries[0][0]
  if (count < min) return 1
  const weights = rules.wave.partyWeights ?? {}
  const humanWeight = Number.isFinite(weights.human) ? weights.human : 1
  const botWeight = Number.isFinite(weights.bot) ? weights.bot : 0.5
  const effective = Math.max(min, Math.min(entries.at(-1)[0], humans * humanWeight + bots * botWeight))
  let base = entries[0][1]
  if (effective >= entries.at(-1)[0]) base = entries.at(-1)[1]
  else {
    for (let i = 0; i < entries.length - 1; i++) {
      const [a, av] = entries[i], [b, bv] = entries[i + 1]
      if (effective <= b) {
        const t = b === a ? 0 : (effective - a) / (b - a)
        base = av + (bv - av) * t
        break
      }
    }
  }
  const area = rules.wave.partyAreaHealth?.[kind]?.[g.area]
  return base * (Number.isFinite(area) ? area : 1)
}
function livePartyHealthScale(g) {
  const { members, humans, bots } = activeParty(g)
  const kind = partyKind(members)
  return kind ? partyTableScale(g, kind, humans, bots) : 1
}
// Freeze the active roster for the whole world when its first wave begins.
export function lockWorldScaling(g) {
  const world = worldNumber(g)
  if (g.worldScaling?.world === world) return
  const { members, humans, bots } = activeParty(g)
  g.worldScaling = { world, kind: partyKind(members), humans, bots }
}
export function partyHealthScale(g) {
  const locked = g?.worldScaling
  if (locked && typeof locked === 'object' && locked.world === worldNumber(g) &&
      (locked.kind === null || locked.kind === 'builder' || locked.kind === 'heroes') &&
      Number.isInteger(locked.humans) && locked.humans >= 0 &&
      Number.isInteger(locked.bots) && locked.bots >= 0) {
    return locked.kind ? partyTableScale(g, locked.kind, locked.humans, locked.bots) : 1
  }
  return livePartyHealthScale(g)
}
// Enemy scaling for the active wave. Shared by the simulation and balance
// bots so catalog/progression/cycle/difficulty/party changes cannot drift between them.
export function waveScale(g, wave = currentWave(g)) {
  const journey = g.mode === 'journey'
  const staged = journey || (g.mode === 'endless' && !!g.routeVersion)
  const stage = journey ? g.frontier ?? 1 : g.depth ?? 1
  const legacy = journey && g.discovered == null
  const chapterIndex = staged ? Math.min(Math.max(1, stage), 3) : 0
  const chapter = staged && (legacy || stage <= 3)
    ? rules.progression[chapterIndex - 1]
    : null
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return { areaScale: 1, cycle: 0, healthScale: 1 }
  const area = areaOf(g)
  const greatwoodCycle = isGreatwood(g) &&
    waves(g).length > 0 && g.wave >= waves(g).length
    ? Math.floor((g.wave - waves(g).length) / 3) + 1 : 0
  const areaScale = wave.minionScale * (chapter?.scale ?? 1) *
    (greatwoodCycle ? 1 + greatwoodCycle * 0.08 : 1)
  const cycle = greatwoodCycle || (isEndless(g) && (area === 'forest' || area === 'ravine')
    ? Math.floor(g.wave / waves(g).length) : 0)
  // Early Journey chapters already carry their own builder-only pacing curve.
  const partyScale = chapter ? 1 : partyHealthScale(g)
  const health = (difficultyStats(g).health ?? 1) *
    (rules.wave.areaHealth?.[area] ?? 1) * partyScale
  const cycleGrowth = greatwoodCycle ? 0.12 : 0.6
  return { areaScale, cycle, healthScale: areaScale * (1 + cycle * cycleGrowth) * health }
}
export const leveling = () => rules.loadouts.leveling
export const levelOf = (h) => h.level ?? 1
export const INVENTORY_ROWS = 2
export const INVENTORY_COLS = 2
export const INVENTORY_SIZE = INVENTORY_ROWS * INVENTORY_COLS
export const itemKind = (entry) => ['active', 'consumable'].includes(entry?.kind) ? entry.kind : 'passive'
export const itemTint = (entry) => ({ passive: '#ffd46b', active: '#7fe9ff', consumable: '#9ef0b0' }[itemKind(entry)])
export function emptyInventory() {
  return Array(INVENTORY_SIZE).fill(null)
}
export function emptyCooldowns() {
  return Array(INVENTORY_SIZE).fill(0)
}
export function normalizeInventory(raw) {
  const list = emptyInventory()
  if (!Array.isArray(raw)) return list
  for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
    const id = raw[slot]
    if (Number.isInteger(id) && id > 0 && rules.loadouts.items[id]) list[slot] = id
  }
  return list
}
export function startingInventory(type) {
  const list = emptyInventory()
  const items = Number.isInteger(type) ? rules.loadouts.heroes?.[type]?.startingItems : null
  if (Array.isArray(items)) {
    let slot = 0
    for (const id of items)
      if (slot < INVENTORY_SIZE && Number.isInteger(id) && id > 0 && rules.loadouts.items[id])
        list[slot++] = id
  }
  return list
}
function inventoryFromProgress(value, type) {
  if (Array.isArray(value?.inventory)) return normalizeInventory(value.inventory)
  if (Number.isInteger(value?.item) && value.item > 0 && rules.loadouts.items[value.item])
    return [value.item, ...Array(INVENTORY_SIZE - 1).fill(null)]
  return startingInventory(type)
}
export function defaultHeroProgress(type) {
  return {
    level: 1, xp: 0, points: 1, learned: {},
    inventory: Number.isInteger(type) ? startingInventory(type) : emptyInventory(),
  }
}
// Once the Wardens join, every hero on the expedition has a progress entry so
// those left on the bench can keep training through bench XP.
export function meetHeroes(g) {
  const store = progressStore(g)
  for (let type = 0; type < rules.loadouts.heroes.length; type++)
    if (!store[type] || typeof store[type] !== 'object' || Array.isArray(store[type]))
      store[type] = defaultHeroProgress(type)
}
export const skillRankLevel = (base, rank) => {
  const unlock = base.unlockLevel ?? 1
  return unlock + Math.max(0, rank - 1) * (base.rankLevelStep ?? 0)
}
export function skillRankLimit(base, level) {
  const unlock = base.unlockLevel ?? 1
  if (level < unlock) return 0
  const max = base.maxRank ?? 4
  const step = base.rankLevelStep ?? 0
  return step > 0 ? Math.min(max, 1 + Math.floor((level - unlock) / step)) : max
}
function sanitizeLearned(level, learned) {
  const result = {}
  let refund = 0
  if (!learned || typeof learned !== 'object' || Array.isArray(learned)) return { learned: result, refund }
  for (const [id, rank] of Object.entries(learned)) {
    if (!Number.isInteger(rank) || rank <= 0) continue
    const base = rules.loadouts.skills[id]
    if (!base) {
      result[id] = rank
      continue
    }
    const allowed = Math.min(rank, skillRankLimit(base, level))
    if (allowed > 0) result[id] = allowed
    refund += rank - allowed
  }
  return { learned: result, refund }
}
function progressStore(g) {
  if (!g.heroProgress || typeof g.heroProgress !== 'object' || Array.isArray(g.heroProgress))
    g.heroProgress = {}
  return g.heroProgress
}
// Named hero progress lives on the shared run, not on a player's temporary
// deployment entry. The active party member keeps a synced copy for the sim.
export function loadHeroProgress(g, h) {
  const store = progressStore(g)
  const saved = store[h.type] ?? (store[h.type] = defaultHeroProgress(h.type))
  h.level = Number.isInteger(saved.level) && saved.level >= 1 ? saved.level : 1
  h.xp = Number.isFinite(saved.xp) && saved.xp >= 0 ? saved.xp : 0
  h.points = Number.isInteger(saved.points) && saved.points >= 0 ? saved.points : 0
  h.learned = { ...(saved.learned && typeof saved.learned === 'object' ? saved.learned : {}) }
  h.inventory = normalizeInventory(saved.inventory)
  h.itemCool = emptyCooldowns()
}
export function saveHeroProgress(g, h) {
  if (!Number.isInteger(h?.type)) return
  const store = progressStore(g)
  const saved = store[h.type] && typeof store[h.type] === 'object' && !Array.isArray(store[h.type])
    ? store[h.type]
    : null
  const previous = { ...defaultHeroProgress(), ...(saved ?? {}) }
  if (Array.isArray(saved?.inventory)) previous.inventory = normalizeInventory(saved.inventory)
  else if (saved) previous.inventory = inventoryFromProgress(saved, h.type)
  if (Number.isInteger(h.level) && h.level >= 1) previous.level = h.level
  if (Number.isFinite(h.xp) && h.xp >= 0) previous.xp = h.xp
  if (Number.isInteger(h.points) && h.points >= 0) previous.points = h.points
  if (h.learned && typeof h.learned === 'object' && !Array.isArray(h.learned))
    previous.learned = { ...h.learned }
  if (Array.isArray(h.inventory)) previous.inventory = normalizeInventory(h.inventory)
  delete previous.item
  store[h.type] = previous
}
export function normalizeHeroProgress(g) {
  const raw = g.heroProgress
  const store = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      const type = Number(key)
      if (!Number.isInteger(type) || (!isBuilderType(type) && !rules.loadouts.heroes[type])) continue
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = defaultHeroProgress(type)
      if (Number.isInteger(value.level) && value.level >= 1) entry.level = value.level
      if (Number.isFinite(value.xp) && value.xp >= 0) entry.xp = value.xp
      if (Number.isInteger(value.points) && value.points >= 0) entry.points = value.points
      const learned = sanitizeLearned(entry.level, value.learned)
      entry.learned = learned.learned
      entry.points += learned.refund
      entry.inventory = inventoryFromProgress(value, type)
      store[type] = entry
    }
  }
  g.heroProgress = store
  // Active deployments, including saves from before heroProgress existed, are authoritative.
  for (const h of g.party) {
    if (!Number.isInteger(h.type)) continue
    const isHero = h.type >= 0
    if (isHero) {
      const learned = sanitizeLearned(h.level ?? 1, h.learned)
      h.learned = learned.learned
      if (learned.refund && Number.isInteger(h.points)) h.points += learned.refund
      if (Array.isArray(h.inventory)) h.inventory = normalizeInventory(h.inventory)
      else if (Number.isInteger(h.item) && h.item > 0 && rules.loadouts.items[h.item])
        h.inventory = [h.item, ...Array(INVENTORY_SIZE - 1).fill(null)]
      else if (store[h.type]) h.inventory = normalizeInventory(store[h.type].inventory)
      else h.inventory = startingInventory(h.type)
      h.itemCool = Array.isArray(h.itemCool) && h.itemCool.length === INVENTORY_SIZE
        ? h.itemCool.map((n) => Number.isFinite(n) && n > 0 ? Math.round(n) : 0)
        : emptyCooldowns()
      delete h.item
    } else delete h.item
    saveHeroProgress(g, h)
  }
}
export const xpForLevel = (level) => {
  const l = leveling()
  return l.xpBase + (level - 1) * l.xpStep
}
// New Journeys begin with three builder-only frontiers before heroes join at
// the Sunken Road, so the first hero-siege expects level 4, not level 16.
export const areasRevealed = (g) => {
  const reached = g.mode === 'journey' ? g.frontier ?? 1 : g.depth ?? 1
  const campaign = (g.mode === 'journey' && g.discovered != null) ||
    (g.mode === 'endless' && !!g.routeVersion)
  const heroAreas = campaign ? reached - 3 : reached
  return Math.max(1, heroAreas)
}
export const expectedLevel = (g) => areasRevealed(g) * (leveling().levelsPerArea ?? 4)
export function xpScaleAtLevel(g, level) {
  const excess = level - expectedLevel(g)
  if (excess < 0) return 1
  const l = leveling()
  return Math.max(l.minXpScale ?? 0.05, Math.pow(l.overLevelScale ?? 0.4, excess + 1))
}
export function xpScale(g, h) {
  if (isBuilderType(h.type)) return 1
  return xpScaleAtLevel(g, levelOf(h))
}
export const ranger = { name: 'Rifleman', color: '#22e7ce', hp: 100, armor: 0, range: 24, speed: 0.15 }
export function heroStats(h) {
  if (h.type === 'ranger') return ranger
  if (isBuilderType(h.type)) return rules.loadouts.builder
  const base = rules.loadouts.heroes[h.type]
  const level = levelOf(h)
  if (level <= 1 || !base.growth) return base
  const growth = base.growth,
    steps = level - 1
  return {
    ...base,
    hp: base.hp + growth.hp * steps,
    attack: base.attack + growth.attack * steps,
    magic: base.magic + growth.magic * steps,
    armor: Math.min(95, base.armor + growth.armor * steps),
  }
}
export const skillId = (h, slot = 0) => heroStats(h).skills[slot]
export const skillDef = (h, slot = 0) => rules.loadouts.skills[skillId(h, slot)]
export const skillRank = (h, slot = 0) => {
  const id = skillId(h, slot)
  return id ? (h.learned?.[id] ?? 0) : 0
}
export const SKILL_EFFECTS = [
  'stun', 'slow', 'slowTicks', 'pull', 'vuln', 'vulnTicks',
  'shield', 'shieldTicks', 'boost', 'boostTicks', 'haste', 'hasteTicks', 'heal',
]
const round3 = (value) => Math.round(value * 1000) / 1000
export function rankedSkill(base, rank) {
  const steps = Math.max(0, rank - 1),
    growth = base.growth ?? {}
  const ranked = {
    ...base,
    rank: Math.max(1, rank),
    maxRank: base.maxRank ?? 4,
    unlockLevel: base.unlockLevel ?? 1,
    attack: round3(base.attack + (growth.attack ?? 0) * steps),
    magic: round3(base.magic + (growth.magic ?? 0) * steps),
    delay: Math.max(10, Math.round(base.delay - (growth.delay ?? 0) * steps)),
    range: round3(base.range + (growth.range ?? 0) * steps),
    radius: round3(base.radius + (growth.radius ?? 0) * steps),
  }
  for (const key of SKILL_EFFECTS)
    ranked[key] = round3((base[key] ?? 0) + (growth[key] ?? 0) * steps)
  return ranked
}
export function heroSpeed(h) {
  const base = heroStats(h).speed
  const slowed = (h.slowTicks ?? 0) > 0 ? 1 - Math.min(95, h.slow ?? 0) / 100 : 1
  return base * slowed * ((h.hasteTicks ?? 0) > 0 ? 1 + (h.haste ?? 0) / 100 : 1)
}
export function heroAttackDamage(h) {
  const stats = heroStats(h)
  const boost = (h.boostTicks ?? 0) > 0 ? h.boost ?? 0 : 0
  const gear = item(h)
  const attack = stats.attack || boost ? Math.max(0, stats.attack + boost) + (gear.attack ?? 0) : 0
  const magic = stats.magic ? stats.magic + (gear.magic ?? 0) : 0
  return attack + magic
}
// Deterministic 20 Hz basic-attack timing: windup commits the attack, release
// lands it, and the rest of the interval is recovery before the next windup.
export function attackTiming(h, g) {
  const delay = Math.max(3, heroStats(h).delay - buffTotal(g, 'strike'))
  const windup = Math.min(4, Math.max(1, Math.round(delay * 0.25)))
  return { delay, windup, recovery: Math.max(0, delay - windup) }
}
export function heroAttackSpeed(h, g) {
  return 20 / attackTiming(h, g).delay
}
export function heroArmor(h) {
  return Math.min(95, (heroStats(h).armor ?? 0) + (item(h).armor ?? 0))
}
export const skill = (h, slot = 0) => rankedSkill(skillDef(h, slot), Math.max(1, skillRank(h, slot)))
export function buffTotal(g, key) {
  const found = g?.exploration?.found
  if (!Array.isArray(found) || !found.length) return 0
  let total = 0
  for (const entry of found) {
    const value = rules.exploration?.treasures?.[entry?.treasure]?.buffs?.[key]
    if (Number.isFinite(value)) total += value
  }
  return total
}
// Sum the passive bonuses of every item the hero carries. Callers that only
// need one carried slot should read actor.inventory directly.
export function item(actor) {
  const bonus = { attack: 0, magic: 0, armor: 0 }
  const ids = Array.isArray(actor?.inventory)
    ? actor.inventory
    : Number.isInteger(actor?.type) && actor.type >= 0 && Number.isInteger(actor?.item) && actor.item > 0
      ? [actor.item]
      : []
  for (const id of ids) {
    const entry = rules.loadouts.items[id]
    if (!entry) continue
    bonus.attack += entry.attack ?? 0
    bonus.magic += entry.magic ?? 0
    bonus.armor += entry.armor ?? 0
  }
  return bonus
}
export const enemy = (u) => u.structure
  ? { name: u.structure, color: '#ff596c', size: 2.8, armor: 0, resist: 0, reward: 0, xp: 0 }
  : u.arenaBoss
    ? {
        ...rules.wave.enemies.champion, name: 'Rook',
        size: rules.wave.rook?.size ?? 6.5,
        armor: rules.wave.rook?.armor ?? 15,
        resist: rules.wave.rook?.resist ?? 10,
        color: '#3d3445',
      }
    : u.task === 'officer' && u.attack
      ? { ...rules.wave.enemies.guard, name: 'Officer', size: 1.65, color: '#e33429' }
      : rules.wave.enemies[u.type ?? rules.wave.forest[0].pattern[0]]
export const structure = (t) => rules.towers[t.type].structure
export const deckHeight = 15 / 32
export const towerStats = (t) => {
  const def = rules.towers[t.type]
  if (t.branch) {
    const branch = def?.branches?.find(entry => entry.id === t.branch)
    if (branch) return branch
  }
  return def.levels[t.level]
}
function watchAuraRange(t, g) {
  if (!(g?.threeWatches || g?.forkedPath || g?.ironwood || g?.gatheringStorm) || !t || !Array.isArray(g.towers)) return 0
  const radius = g.threeWatches?.tuning?.auraRadius ?? g.forkedPath?.tuning?.auraRadius ??
    g.ironwood?.tuning?.auraRadius ?? g.gatheringStorm?.tuning?.auraRadius ??
    rules.wave.threeWatches?.auraRadius ?? rules.wave.forkedPath?.auraRadius ??
    rules.wave.ironwood?.auraRadius ?? rules.wave.gatheringStorm?.auraRadius ?? 3
  const width = g.width ?? 155
  const col = t.i % width, row = Math.floor(t.i / width)
  let bonus = 0
  for (const aura of g.towers ?? []) {
    if (!aura || aura.building > 0 || aura.weapon != null || aura.borrowed || (aura.hp != null && !(aura.hp > 0))) continue
    if (g.towerMove?.id === aura.id && g.towerMove?.stage === 'carry') continue
    const def = rules.towers[aura.type]?.levels?.[0]?.aura
    if (!def || def.kind !== 'range') continue
    const ac = aura.i % width, ar = Math.floor(aura.i / width)
    if (Math.hypot(col - ac, row - ar) <= radius) { bonus = Math.max(bonus, def.value); break }
  }
  return bonus
}
export const range = (t, g, auraRange) => {
  const stats = towerStats(t)
  if (stats.aura) return stats.aura.radius
  if (rules.towers[t.type]?.detect && g?.forestRevision &&
      (g.threeWatches ?? g.forkedPath ?? g.ironwood ?? g.gatheringStorm)?.support?.eye) return FOREST_EYE_RANGE
  return stats.range + (t.rangeBonus ?? (g ? specialAt(g, t.i)?.range : 0) ?? 0) +
    (g ? buffTotal(g, 'range') : 0) + (auraRange ?? watchAuraRange(t, g))
}
export const refund = (g, t) => Math.floor(t.spent * (g.phase === 'plan' ? 1 : rules.wave.refund))

export function gainXp(g, h, amount) {
  if (isBuilderType(h.type) || !(amount > 0)) return
  h.level ??= 1
  h.xp ??= 0
  h.points ??= 0
  h.learned ??= {}
  const before = heroStats(h).hp
  h.xp += amount * xpScale(g, h)
  let gained = false
  while (h.xp >= xpForLevel(h.level)) {
    h.xp -= xpForLevel(h.level)
    h.level++
    h.points++
    gained = true
  }
  if (gained && !h.respawn && h.hp > 0) {
    const after = heroStats(h).hp
    h.hp = Math.min(after, h.hp + (after - before))
  }
  saveHeroProgress(g, h)
}
export function awardXp(g, amount, a, b) {
  if (!(amount > 0) || !g.party?.length) return
  const reach = leveling().xpRange ?? 12
  const deployed = new Set()
  let earnedXp = false
  for (const h of g.party) {
    if (!Number.isInteger(h.type) || h.type < 0) continue
    deployed.add(h.type)
    if (h.active === false || h.respawn || h.hp <= 0) continue
    if (Math.hypot((h.a ?? a) - a, (h.b ?? b) - b) <= reach) {
      gainXp(g, h, amount)
      earnedXp = true
    }
  }
  if (!earnedXp) return
  const share = leveling().benchXpShare ?? 0
  const store = g.heroProgress
  if (!(share > 0) || !store || typeof store !== 'object' || Array.isArray(store)) return
  for (let type = 0; type < rules.loadouts.heroes.length; type++) {
    if (deployed.has(type)) continue
    const saved = store[type]
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) continue
    const hero = { ...saved, type, learned: { ...(saved.learned ?? {}) } }
    gainXp(g, hero, amount * share)
  }
}
export function laneGoldScale(g) {
  const l = rules.wave.lane
  const budget = l.goldBudget ?? 100
  const excess = Math.floor((g.laneGold ?? 0) / budget)
  return Math.max(l.minGoldScale ?? 0.05, Math.pow(l.overGoldScale ?? 0.4, excess))
}
export function awardLaneGold(g, amount, player) {
  if (!(amount > 0)) return
  awardBounty(g, Math.max(1, Math.round(amount * laneGoldScale(g))), player)
  g.laneGold = (g.laneGold ?? 0) + amount
}

if (typeof process !== 'undefined' && process.versions?.node) {
  const { readCatalog } = await import('../catalog.mjs')
  configure(readCatalog())
}
