// The server sends a complete, validated catalog before the first snapshot of each round.
import { configureWorld, specialAt } from './world.js'
export let rules, terrain
export function configure(config) {
  rules = config
  terrain = config.terrain
  configureWorld(config.terrain)
}
function column(name, repeats, interval = 20, pattern = ['runner'], minionScale = 1) {
  return { name, repeats, interval, pattern, growth: 0, minionScale }
}
const mixed = ['guard', 'runner', 'runner']
// Last Light encounters use their own smaller formations; their base enemy
// stats were raised with the three-player defense baseline.
const columns = {
  6: [column('The spring', 12, 10, ['runner'], 0.25), column('The officer', 0),
    column('North bank', 18, 10, ['runner'], 0.25), column('South bank', 18, 10, ['runner'], 0.25)],
  7: [column('The watch', 8, 24, ['guard'], 0.24), column('Red pennant', 16, 10, ['runner'], 0.24),
    column('The stack', 5, 15, mixed, 0.24), column('Twin columns', 6, 12, mixed, 0.24)],
  9: ['Near', 'Middle', 'Far'].map(name => column(name + ' shutter', 8, 20, ['runner'], 0.24)),
  10: ['A', 'B', 'C'].map(name => column('Pin ' + name, 12, 20, ['runner'], 0.25)),
}
export const waves = g => (g?.light && columns[g.depth]) || rules.wave.forest
export const currentWave = (g) => waves(g)[g.wave % waves(g).length]
export function waveSize(g) {
  const { pattern, repeats } = currentWave(g)
  return pattern.length * repeats
}
export const difficultyKey = (g) => {
  const key = g?.difficulty
  return typeof key === 'string' && rules.wave.difficulties?.[key] ? key : 'normal'
}
export const difficultyStats = (g) =>
  rules.wave.difficulties?.[difficultyKey(g)] ?? { health: 1 }
// Early worlds are builder-only, while later worlds add unique Wardens. Scale
// the same catalog curve by the current party shape and size so a three-,
// four- or five-player run stays near the same pressure even though extra
// builders add much less raw damage than extra heroes.
export function partyHealthScale(g) {
  const party = Array.isArray(g?.party) ? g.party : []
  if (!party.length) return 1
  const kind = party.some((h) => Number.isInteger(h?.type) && h.type >= 0)
    ? 'heroes'
    : party.every((h) => h?.type === -1) ? 'builder' : null
  if (!kind) return 1
  const table = rules.wave.partyHealth?.[kind]
  if (!table || typeof table !== 'object') return 1
  const count = party.length
  let matched = 0
  let scale = 1
  for (const [key, value] of Object.entries(table)) {
    const n = Number(key)
    if (Number.isInteger(n) && n > matched && n <= count && Number.isFinite(value)) {
      matched = n
      scale = value
    }
  }
  const area = rules.wave.partyAreaHealth?.[kind]?.[g.area]
  return scale * (Number.isFinite(area) ? area : 1)
}
// Enemy scaling for the active wave. Shared by the simulation and balance
// bots so catalog/journal/cycle/difficulty/party changes cannot drift between them.
export function waveScale(g, wave = currentWave(g)) {
  const legacy = g.mode === 'journey' && g.discovered == null
  const chapterIndex = g.mode === 'journey'
    ? Math.min(Math.max(1, g.frontier ?? 1), 3)
    : 0
  const chapter = g.mode === 'journey' && (legacy || g.frontier <= 3)
    ? rules.journal[chapterIndex - 1]
    : null
  const areaScale = wave.minionScale * (chapter?.scale ?? 1)
  const cycle = ['forest', 'ravine'].includes(g.mode) ? Math.floor(g.wave / waves(g).length) : 0
  // Early Journey chapters already carry their own builder-only pacing curve.
  const partyScale = chapter ? 1 : partyHealthScale(g)
  const health = (difficultyStats(g).health ?? 1) *
    (rules.wave.areaHealth?.[g.area] ?? 1) * partyScale
  return { areaScale, cycle, healthScale: areaScale * (1 + cycle * 0.6) * health }
}
export const leveling = () => rules.loadouts.leveling
export const levelOf = (h) => h.level ?? 1
export function defaultHeroProgress() {
  return { level: 1, xp: 0, points: 1, learned: {}, item: 0 }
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
  const saved = store[h.type] ?? (store[h.type] = defaultHeroProgress())
  h.level = Number.isInteger(saved.level) && saved.level >= 1 ? saved.level : 1
  h.xp = Number.isFinite(saved.xp) && saved.xp >= 0 ? saved.xp : 0
  h.points = Number.isInteger(saved.points) && saved.points >= 0 ? saved.points : 0
  h.learned = { ...(saved.learned && typeof saved.learned === 'object' ? saved.learned : {}) }
  h.item = Number.isInteger(saved.item) && saved.item >= 0 ? saved.item : 0
}
export function saveHeroProgress(g, h) {
  if (!Number.isInteger(h?.type)) return
  const store = progressStore(g)
  const saved = store[h.type] && typeof store[h.type] === 'object' && !Array.isArray(store[h.type])
    ? store[h.type]
    : defaultHeroProgress()
  const previous = { ...defaultHeroProgress(), ...saved }
  if (Number.isInteger(h.level) && h.level >= 1) previous.level = h.level
  if (Number.isFinite(h.xp) && h.xp >= 0) previous.xp = h.xp
  if (Number.isInteger(h.points) && h.points >= 0) previous.points = h.points
  if (h.learned && typeof h.learned === 'object' && !Array.isArray(h.learned))
    previous.learned = { ...h.learned }
  if (Number.isInteger(h.item) && h.item >= 0) previous.item = h.item
  store[h.type] = previous
}
export function normalizeHeroProgress(g) {
  const raw = g.heroProgress
  const store = {}
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      const type = Number(key)
      if (!Number.isInteger(type) || (type !== -1 && !rules.loadouts.heroes[type])) continue
      if (!value || typeof value !== 'object' || Array.isArray(value)) continue
      const entry = defaultHeroProgress()
      if (Number.isInteger(value.level) && value.level >= 1) entry.level = value.level
      if (Number.isFinite(value.xp) && value.xp >= 0) entry.xp = value.xp
      if (Number.isInteger(value.points) && value.points >= 0) entry.points = value.points
      const learned = sanitizeLearned(entry.level, value.learned)
      entry.learned = learned.learned
      entry.points += learned.refund
      if (Number.isInteger(value.item) && rules.loadouts.items[value.item]) entry.item = value.item
      store[type] = entry
    }
  }
  g.heroProgress = store
  // Active deployments, including saves from before heroProgress existed, are authoritative.
  for (const h of g.party) {
    if (!Number.isInteger(h.type)) continue
    if (h.type >= 0) {
      const learned = sanitizeLearned(h.level ?? 1, h.learned)
      h.learned = learned.learned
      if (learned.refund && Number.isInteger(h.points)) h.points += learned.refund
    }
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
  const heroAreas = g.mode === 'journey' && g.discovered != null ? reached - 3 : reached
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
  if (h.type === -1) return 1
  return xpScaleAtLevel(g, levelOf(h))
}
export const ranger = { name: 'Rifleman', color: '#22e7ce', hp: 100 }
export function heroStats(h) {
  if (h.type === 'ranger') return ranger
  if (h.type === -1) return rules.loadouts.builder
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
  return (h.hasteTicks ?? 0) > 0 ? base * (1 + (h.haste ?? 0) / 100) : base
}
export const skill = (h, slot = 0) => rankedSkill(skillDef(h, slot), Math.max(1, skillRank(h, slot)))
export const item = (actor) => rules.loadouts.items[actor.item]
export const enemy = (u) => u.structure
  ? { name: u.structure, color: '#ff596c', size: 2.8, armor: 0, resist: 0, reward: 0, xp: 0 }
  : rules.wave.enemies[u.type ?? rules.wave.forest[0].pattern[0]]
export const structure = (t) => rules.towers[t.type].structure
export const deckHeight = 15 / 32
export const towerStats = (t) => rules.towers[t.type].levels[t.level]
export const range = (t, g) =>
  towerStats(t).range + (t.rangeBonus ?? (g ? specialAt(g, t.i)?.range : 0) ?? 0)
export const refund = (g, t) => Math.floor(t.spent * (g.phase === 'plan' ? 1 : rules.wave.refund))

export function gainXp(g, h, amount) {
  if (h.type === -1 || !(amount > 0)) return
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
  for (const h of g.party) {
    if (h.type === -1 || h.active === false || h.respawn || h.hp <= 0) continue
    if (Math.hypot((h.a ?? a) - a, (h.b ?? b) - b) <= reach) gainXp(g, h, amount)
  }
}
export function laneGoldScale(g) {
  const l = rules.wave.lane
  const budget = l.goldBudget ?? 100
  const excess = Math.floor((g.laneGold ?? 0) / budget)
  return Math.max(l.minGoldScale ?? 0.05, Math.pow(l.overGoldScale ?? 0.4, excess))
}
export function awardLaneGold(g, amount) {
  if (!(amount > 0)) return
  g.gold += Math.max(1, Math.round(amount * laneGoldScale(g)))
  g.laneGold = (g.laneGold ?? 0) + amount
}

if (typeof window === 'undefined') {
  const { readCatalog } = await import('../catalog.mjs')
  configure(readCatalog())
}
