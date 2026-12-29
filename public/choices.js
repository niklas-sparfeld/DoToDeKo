import { isResonatorDetector, watchSupport, watchTowerAura, towerAuraBonus, towerTrade } from './watch-trades.js'
import { rebalancedForest, FOREST_EYE_RANGE } from './forest-layout.js'
import {
  rules, heroStats, skillDef, skillRank, skillRankLevel, rankedSkill, levelOf, range, towerStats, refund, itemKind, itemTint,
} from './config.js'
import { ravineHint } from './actions.js'
import { specialAt, laneAt } from './world.js'
import { towerStatChips, upgradeLabel } from './towerInfo.js'
import { skillIcons, towerIcons, towerIconKey, itemIcons, skillIconKey, itemIconKey } from './icons.js'
import { statText, withUpgrade } from './statView.js'
import { isAct1, act1OldTower, act1GuardingLabel } from './act1.js'
import { controllerName, heroDisplayName, itemDisplayName, itemDisplayDescription } from './roster.js'
import { t, content } from './i18n.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { ironwoodRecipe, ironwoodTowerInWeapon } from './ironwood.js'

const accessText = tower => t(tower.structure === 'rune' ? 'choices.accessCross' : 'choices.accessBlock')
const accessTag = tower => ({ icon: tower.structure === 'rune' ? 'walk' : 'block', text: accessText(tower) })
function towerTitle(tower, fallback = '') {
  return tower.id ? content('tower', tower.id, 'name', fallback || tower.name) : (fallback || tower.name)
}
function towerDescriptionText(tower) {
  return tower.id ? content('tower', tower.id, 'description', tower.description ?? '') : (tower.description ?? '')
}
function towerDescriptionFor(g, type) {
  if (isResonatorDetector(g, type)) return t('commands.resonatorDetection')
  if (rules.towers[type].detect && watchSupport(g)?.eye) return t('commands.shortEye')
  return towerDescriptionText(rules.towers[type])
}
function towerMarkTags(g, type, tower = null) {
  if (!rebalancedForest(g) || !g.threeWatches) return []
  const marks = [...new Set([towerTrade(type), ...(towerAuraBonus(g, tower)?.trades ?? [])].filter(Boolean))]
  return marks.length ? [{ icon: 'shield', text: t('commands.shotTrade', {
    trades: marks.map(trade => t('commands.tradeMark.' + trade)).join(' · '),
  }) }] : []
}
function towerDisplayStats(g, type, stats) {
  if (isResonatorDetector(g, type)) return { ...stats, aura: watchTowerAura(g, type) }
  if (rules.towers[type].detect && watchSupport(g)?.eye) return { ...stats, range: FOREST_EYE_RANGE }
  return stats
}
export const towerLabel = (type) => {
  const tower = rules.towers[type]
  return towerTitle(tower) + ' · ' + t('choices.goldCost', { cost: tower.levels[0].cost })
}
export function towerCard(type, g) {
  const tower = rules.towers[type]
  const base = towerDisplayStats(g, type, tower.levels[0])
  return {
    kind: 'tower',
    title: towerTitle(tower),
    color: tower.color,
    iconArt: towerIcons[towerIconKey(tower)],
    badge: { icon: 'gold', label: t('choices.cost'), value: base.cost },
    description: towerDescriptionFor(g, type),
    stats: towerStatChips(base),
    tags: [accessTag(tower), ...towerMarkTags(g, type)],
  }
}
export function towerDescription(type, g) {
  const card = towerCard(type, g)
  return [
    card.title + ' · ' + t('choices.goldCost', { cost: card.badge.value }),
    card.description,
    card.stats.map(statText).join(' · '),
    card.tags[0].text,
  ].filter(Boolean).join('\n')
}
const toSeconds = ticks => +(ticks / 20).toFixed(2)
const seconds = ticks => toSeconds(ticks) + 's'
function skillStats(s) {
  const stats = []
  const add = (icon, label, value, unit = '', note = '') => {
    stats.push({ key: label, icon, label, value, unit, note })
  }
  if (s.attack) add('attack', t('stats.physicalDamage'), s.attack)
  if (s.magic) add('magic', t('stats.magicDamage'), s.magic)
  if (s.armor) add('armor', t('stats.armor'), s.armor, '%')
  if (s.hp) add('hp', t('stats.health'), s.hp)
  if (s.shield) add('shield', t('stats.shield'), s.shield, '', s.shieldTicks ? seconds(s.shieldTicks) : '')
  if (s.heal) add('heal', t('stats.healing'), '+' + s.heal)
  if (s.boost) add('boost', t('stats.attackBoost'), '+' + s.boost, '', s.boostTicks ? seconds(s.boostTicks) : '')
  if (s.haste) add('haste', t('stats.moveSpeed'), '+' + s.haste, '%', s.hasteTicks ? seconds(s.hasteTicks) : '')
  if (s.stun) add('stun', t('stats.stun'), toSeconds(s.stun), 's')
  if (s.slow) add('slow', t('stats.slow'), s.slow, '%', s.slowTicks ? seconds(s.slowTicks) : '')
  if (s.vuln) add('vuln', t('stats.damageTaken'), '+' + s.vuln, '%', s.vulnTicks ? seconds(s.vulnTicks) : '')
  if (s.pull) add('pull', t('stats.pull'), s.pull)
  if (s.range) add('range', t('stats.range'), s.range)
  if (s.radius) add('radius', t(s.shape === 'line' ? 'stats.lineHalfWidth' : 'stats.radius'), s.radius)
  if (s.delay) add('delay', t('stats.cooldown'), toSeconds(s.delay), 's')
  return stats
}
export function skillInfo(h, slot = 0, key = 'QWER'[slot]) {
  const base = skillDef(h, slot),
    rank = skillRank(h, slot),
    max = base.maxRank ?? 4,
    unlock = base.unlockLevel ?? 1,
    level = levelOf(h),
    points = h.points ?? 0,
    locked = level < unlock,
    learned = rank > 0
  const hints = []
  let badge, stats, statsCaption
  if (!learned) {
    badge = locked ? t('common.lvCompact', { level: unlock }) : t('choices.notLearned')
    statsCaption = t('choices.rank1Preview')
    stats = skillStats(rankedSkill(base, 1))
    if (locked) hints.push({ text: t('choices.unlocksAtLevel', { level: unlock }) })
    else if (points > 0) hints.push({ keys: ['Ctrl+' + key, '+'], text: t('choices.learn') })
    else hints.push({ text: t('choices.noSkillPointsYet') })
  } else if (rank < max) {
    badge = t('choices.rankOf', { rank, max })
    statsCaption = t('choices.rankUpgrade', { from: rank, to: rank + 1 })
    stats = withUpgrade(skillStats(rankedSkill(base, rank)), skillStats(rankedSkill(base, rank + 1)))
    const nextLevel = skillRankLevel(base, rank + 1)
    if (level < nextLevel) hints.push({ text: t('choices.rankUnlockLevel', { rank: rank + 1, level: nextLevel }) })
    else if (points > 0) hints.push({ keys: ['Ctrl+' + key, '+'], text: t('choices.upgrade') })
    else hints.push({ text: t('choices.noSkillPointsYet') })
  } else {
    badge = t('choices.rankOf', { rank, max })
    statsCaption = t('choices.maximumRank')
    stats = skillStats(rankedSkill(base, rank))
  }
  if (learned) {
    if (base.shape === 'line') hints.push({ keys: ['Shift+' + key], text: t('choices.aim') })
    else if (base.shape === 'self') hints.push({ keys: ['Shift+' + key, 'Alt+' + key], text: t('choices.aroundYou') })
    else {
      hints.push({ keys: ['Shift+' + key], text: t('choices.smartCast') })
      hints.push({ keys: ['Alt+' + key], text: t('choices.selfCast') })
    }
    hints.push({ keys: ['Alt-click'], text: t('choices.shareCooldown') })
  }
  const skillId = base === skillDef(h, slot) ? (heroStats(h).skills?.[slot] ?? null) : null
  const skillName = skillId ? content('skill', skillId, 'name', base.name) : base.name
  const skillDesc = skillId ? content('skill', skillId, 'description', base.description ?? '') : (base.description ?? '')
  return {
    kind: 'skill',
    title: skillName,
    badge,
    iconArt: skillIcons[skillIconKey(base, slot)],
    description: skillDesc,
    statsCaption,
    stats,
    hints,
  }
}
export function skillLabel(h, slot = 0, key = 'QWER'[slot]) {
  const info = skillInfo(h, slot, key)
  return [
    info.title + ' · ' + info.badge,
    info.description,
    info.statsCaption,
    info.stats.map(statText).join(' · '),
    info.hints.map(hint => hint.keys
      ? hint.keys.join(' / ') + (hint.text ? ' ' + hint.text : '')
      : hint.text).join(' · '),
  ].filter(Boolean).join('\n')
}
export function itemStats(entry) {
  const stats = []
  const add = (key, icon, label, value, unit = '', note = '') => {
    stats.push({ key, icon, label, value, unit, note })
  }
  if (entry.attack) add('attack', 'attack', t('stats.attack'), '+' + entry.attack)
  if (entry.magic) add('magic', 'magic', t('stats.magic'), '+' + entry.magic)
  if (entry.armor) add('armor', 'armor', t('stats.armor'), '+' + entry.armor, '%')
  if (entry.heal) add('heal', 'heal', t('stats.healing'), '+' + entry.heal)
  if (entry.shield) add('shield', 'shield', t('stats.shield'), entry.shield, '', entry.shieldTicks ? seconds(entry.shieldTicks) : '')
  if (entry.boost) add('boost', 'boost', t('stats.attackBoost'), '+' + entry.boost, '', entry.boostTicks ? seconds(entry.boostTicks) : '')
  if (entry.haste) add('haste', 'haste', t('stats.moveSpeed'), '+' + entry.haste, '%', entry.hasteTicks ? seconds(entry.hasteTicks) : '')
  if (entry.radius > 0) add('radius', 'radius', t('stats.alliesRadius'), entry.radius)
  if (itemKind(entry) === 'active' && entry.delay) add('delay', 'delay', t('stats.cooldown'), seconds(entry.delay))
  return stats
}
export function itemBonus(entry) {
  const stats = itemStats(entry)
  return stats.length ? stats.map(statText).join(' · ') + '.' : t('choices.noBonus')
}
export function itemCard(entry, { cooldown = 0, key = 'U' } = {}) {
  const kind = itemKind(entry)
  const badge = t(kind === 'active' ? 'choices.active' : kind === 'consumable' ? 'choices.singleUse' : 'choices.passive')
  const hints = []
  if (kind === 'active')
    hints.push({ keys: [key], text: cooldown > 0
      ? t('choices.readyIn', { seconds: Math.ceil(cooldown / 20) })
      : t('choices.use') })
  else if (kind === 'consumable') hints.push({ keys: [key], text: t('choices.use') })
  else hints.push({ text: t('choices.passiveItem') })
  hints.push({ text: t('choices.itemHint') })
  return {
    kind: 'item',
    title: itemDisplayName(entry),
    badge,
    iconArt: itemIcons[itemIconKey(entry)],
    color: itemTint(entry),
    description: itemDisplayDescription(entry),
    stats: itemStats(entry),
    hints,
  }
}
export function inspectTip(g, i) {
  const towerHit = g.towers.find((entry) => entry.i === i)
  if (towerHit) {
    const tower = rules.towers[towerHit.type]
    const base = tower.levels[0]
    if (isAct1(g) && act1OldTower(g, towerHit)) {
      const builder = Number.isInteger(towerHit.owner) ? controllerName(g.run?.roster, towerHit.owner) : t('character.builder')
      const guarding = act1GuardingLabel(g, towerHit)
      return {
        title: towerTitle(tower) + ' ' + t('common.lvCompact', { level: towerHit.level + 1 }),
        color: tower.color,
        iconArt: towerIcons[towerIconKey(tower)],
        description: t('choices.guardingBuilder', { guarding, builder }),
        tags: [accessTag(tower), ...towerMarkTags(g, towerHit.type, towerHit)],
        foot: [{ text: guarding }, { text: t('choices.builderRole', { builder }) }],
      }
    }
    const branch = towerHit.branch ? tower.branches?.find(item => item.id === towerHit.branch) : null
    const branchName = branch ? content('branch', branch.id, 'name', branch.name) : ''
    const weapon = (isIronwood(g) || isGatheringStorm(g)) ? ironwoodTowerInWeapon(g, towerHit) : null
    const recipe = weapon ? ironwoodRecipe(weapon.recipe, g) : null
    const recipeName = recipe ? content('recipe', recipe.id, 'name', recipe.name) : ''
    const level = branch ? tower.levels.length + 1 : towerHit.level + 1
    return {
      title: towerTitle(tower) + (branchName ? ' · ' + branchName : recipeName ? ' · ' + recipeName : '') + ' ' + t('common.lvCompact', { level }),
      color: tower.color,
      iconArt: towerIcons[towerIconKey(tower)],
      stats: towerStatChips(towerDisplayStats(g, towerHit.type, towerStats(towerHit)), +range(towerHit, g).toFixed(2)),
      tags: [accessTag(tower), ...towerMarkTags(g, towerHit.type, towerHit),
        ...(weapon ? [{ icon: 'shield', text: t('tower.weaponComponent') }] : [])],
      foot: towerHit.fixed ? [{ text: t('choices.fixedDevice') }] : weapon
        ? [{ text: t('tower.weaponComponent') }]
        : [
          { icon: 'gold', text: upgradeLabel(g, towerHit) },
          { icon: 'gold', text: t('choices.sellGold', { amount: refund(g, towerHit) }) },
        ],
    }
  }
  const tile = specialAt(g, i)
  if (laneAt(g, i)) {
    if (tile?.speed < 1) return {
      title: t('choices.ravineFloor'),
      description: t('choices.ravineFloorDesc'),
      tags: [{ text: tile.id ? content('terrain', tile.id, 'name', tile.name) : tile.name }],
      stats: [{ icon: 'slow', label: t('choices.enemySpeed'), value: Math.round(tile.speed * 100), unit: '%' }],
    }
    return t('choices.ravineFloorHint')
  }
  if (!tile) return null
  const stats = []
  if (tile.range) stats.push({ icon: 'range', label: t('choices.towerRangeBonus'), value: '+' + tile.range })
  if (tile.speed < 1) stats.push({ icon: 'slow', label: t('choices.enemySpeed'), value: Math.round(tile.speed * 100), unit: '%' })
  return { title: tile.id ? content('terrain', tile.id, 'name', tile.name) : tile.name, stats }
}
export function inspect(g, i) {
  const info = inspectTip(g, i)
  if (typeof info === 'string') return info
  if (!info) return null
  return [
    info.title,
    info.description,
    info.stats?.map(statText).join(' · '),
    info.tags?.map(tag => tag.text).join(' · '),
    info.foot?.map(entry => entry.text).filter(Boolean).join(' · '),
  ].filter(Boolean).join(' · ')
}
