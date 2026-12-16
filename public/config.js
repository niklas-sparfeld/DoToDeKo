// The server sends a complete, validated catalog before the first snapshot of each round.
import { configureWorld, specialAt } from './world.js'
export let rules, terrain
export function configure(config) {
  rules = config
  terrain = config.terrain
  configureWorld(config.terrain)
}
export const waves = () => rules.wave.forest
export const currentWave = (g) => waves(g)[g.wave % waves(g).length]
export function waveSize(g) {
  const { pattern, repeats } = currentWave(g)
  return pattern.length * repeats
}
export const leveling = () => rules.loadouts.leveling
export const levelOf = (h) => h.level ?? 1
export const xpForLevel = (level) => {
  const l = leveling()
  return l.xpBase + (level - 1) * l.xpStep
}
export const areasRevealed = (g) =>
  Math.max(1, g.mode === 'journey' ? g.frontier ?? 1 : g.depth ?? 1)
export const expectedLevel = (g) => areasRevealed(g) * (leveling().levelsPerArea ?? 4)
export function xpScale(g, h) {
  if (h.type === -1) return 1
  const excess = levelOf(h) - expectedLevel(g)
  if (excess < 0) return 1
  const l = leveling()
  return Math.max(l.minXpScale ?? 0.05, Math.pow(l.overLevelScale ?? 0.4, excess + 1))
}
export function heroStats(h) {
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
