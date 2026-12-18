import {
  rules, skillDef, skillRank, skillRankLevel, rankedSkill, levelOf, item, range, towerStats, refund,
} from './config.js'
import { ravineHint } from './actions.js'
import { specialAt, laneAt } from './world.js'
import { towerStatChips, upgradeLabel } from './towerInfo.js'
import { skillIcons, towerIcons, skillIconKey } from './icons.js'
import { statGrid, statText, withUpgrade } from './statView.js'

const access = t => t.structure === 'rune' ? 'Players can cross' : 'Blocks everyone'
const accessTag = t => ({ icon: t.structure === 'rune' ? 'walk' : 'block', text: access(t) })
export const towerLabel = (type) => {
  const t = rules.towers[type]
  return t.name + ' · ' + t.levels[0].cost + ' gold'
}
export function towerCard(type) {
  const tower = rules.towers[type]
  const base = tower.levels[0]
  return {
    kind: 'tower',
    title: tower.name,
    color: tower.color,
    iconArt: towerIcons[base.slow ? 'frost' : tower.structure],
    badge: { icon: 'gold', label: 'Cost', value: base.cost },
    description: tower.description ?? '',
    stats: towerStatChips(base),
    tags: [accessTag(tower)],
  }
}
export function towerDescription(type) {
  const card = towerCard(type)
  return [
    card.title + ' · ' + card.badge.value + ' gold',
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
  if (s.attack) add('attack', 'Physical damage', s.attack)
  if (s.magic) add('magic', 'Magic damage', s.magic)
  if (s.armor) add('armor', 'Armor', s.armor, '%')
  if (s.hp) add('hp', 'Health', s.hp)
  if (s.shield) add('shield', 'Shield', s.shield, '', s.shieldTicks ? seconds(s.shieldTicks) : '')
  if (s.heal) add('heal', 'Healing', '+' + s.heal)
  if (s.boost) add('boost', 'Attack boost', '+' + s.boost, '', s.boostTicks ? seconds(s.boostTicks) : '')
  if (s.haste) add('haste', 'Move speed', '+' + s.haste, '%', s.hasteTicks ? seconds(s.hasteTicks) : '')
  if (s.stun) add('stun', 'Stun', toSeconds(s.stun), 's')
  if (s.slow) add('slow', 'Slow', s.slow, '%', s.slowTicks ? seconds(s.slowTicks) : '')
  if (s.vuln) add('vuln', 'Damage taken', '+' + s.vuln, '%', s.vulnTicks ? seconds(s.vulnTicks) : '')
  if (s.pull) add('pull', 'Pull', s.pull)
  if (s.range) add('range', 'Range', s.range)
  if (s.radius) add('radius', s.shape === 'line' ? 'Line half-width' : 'Radius', s.radius)
  if (s.delay) add('delay', 'Cooldown', toSeconds(s.delay), 's')
  return stats
}
export function skillInfo(h, slot = 0) {
  const base = skillDef(h, slot),
    rank = skillRank(h, slot),
    max = base.maxRank ?? 4,
    unlock = base.unlockLevel ?? 1,
    key = 'QWER'[slot],
    level = levelOf(h),
    points = h.points ?? 0,
    locked = level < unlock,
    learned = rank > 0
  const hints = []
  let badge, stats, statsCaption
  if (!learned) {
    badge = locked ? 'Lv ' + unlock : 'Not learned'
    statsCaption = 'Rank 1 preview'
    stats = skillStats(rankedSkill(base, 1))
    if (locked) hints.push({ text: 'Unlocks at level ' + unlock })
    else if (points > 0) hints.push({ keys: ['Ctrl+' + key, '+'], text: 'learn' })
    else hints.push({ text: 'No skill points yet' })
  } else if (rank < max) {
    badge = 'Rank ' + rank + '/' + max
    statsCaption = 'Rank ' + rank + ' → ' + (rank + 1)
    stats = withUpgrade(skillStats(rankedSkill(base, rank)), skillStats(rankedSkill(base, rank + 1)))
    const nextLevel = skillRankLevel(base, rank + 1)
    if (level < nextLevel) hints.push({ text: 'Rank ' + (rank + 1) + ' unlocks at level ' + nextLevel })
    else if (points > 0) hints.push({ keys: ['Ctrl+' + key, '+'], text: 'upgrade' })
    else hints.push({ text: 'No skill points yet' })
  } else {
    badge = 'Rank ' + rank + '/' + max
    statsCaption = 'Maximum rank'
    stats = skillStats(rankedSkill(base, rank))
  }
  if (learned) {
    if (base.shape === 'line') hints.push({ keys: ['Shift+' + key], text: 'aim' })
    else if (base.shape === 'self') hints.push({ keys: ['Shift+' + key, 'Alt+' + key], text: 'around you' })
    else {
      hints.push({ keys: ['Shift+' + key], text: 'smart cast' })
      hints.push({ keys: ['Alt+' + key], text: 'self cast' })
    }
    hints.push({ keys: ['Alt-click'], text: 'share cooldown' })
  }
  return {
    kind: 'skill',
    title: base.name,
    badge,
    iconArt: skillIcons[skillIconKey(base, slot)],
    description: base.description ?? '',
    statsCaption,
    stats,
    hints,
  }
}
export function skillLabel(h, slot = 0) {
  const info = skillInfo(h, slot)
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
  if (entry.attack) stats.push({ icon: 'attack', label: 'Attack', value: '+' + entry.attack })
  if (entry.magic) stats.push({ icon: 'magic', label: 'Magic', value: '+' + entry.magic })
  if (entry.armor) stats.push({ icon: 'armor', label: 'Armor', value: '+' + entry.armor, unit: '%' })
  return stats
}
export function itemBonus(entry) {
  const stats = itemStats(entry)
  return stats.length ? stats.map(statText).join(' · ') + '.' : 'No bonus.'
}
export function inspectTip(g, i) {
  const t = g.towers.find((t) => t.i === i)
  if (t) {
    const tower = rules.towers[t.type]
    const base = tower.levels[0]
    return {
      title: tower.name + ' Lv ' + (t.level + 1),
      color: tower.color,
      iconArt: towerIcons[base.slow ? 'frost' : tower.structure],
      stats: towerStatChips(towerStats(t), +range(t, g).toFixed(2)),
      tags: [accessTag(tower)],
      foot: t.fixed ? [{ text: 'Fixed device' }] : [
        { icon: 'gold', text: upgradeLabel(g, t) },
        { icon: 'gold', text: 'Sell +' + refund(g, t) + 'g' },
      ],
    }
  }
  const tile = specialAt(g, i)
  if (laneAt(g, i)) {
    if (tile?.speed < 1) return {
      title: 'Ravine floor',
      description: 'Build on the raised banks or grassy approaches',
      tags: [{ text: tile.name }],
      stats: [{ icon: 'slow', label: 'Enemy speed', value: Math.round(tile.speed * 100), unit: '%' }],
    }
    return ravineHint
  }
  if (!tile) return null
  const stats = []
  if (tile.range) stats.push({ icon: 'range', label: 'Tower range bonus', value: '+' + tile.range })
  if (tile.speed < 1) stats.push({ icon: 'slow', label: 'Enemy speed', value: Math.round(tile.speed * 100), unit: '%' })
  return { title: tile.name, stats }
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
const bar = document.getElementById('choices')
let last
// Rebuild only on selection changes, so snapshot traffic never interrupts a click.
export function choices(g, hero, equip) {
  const actor = g.hero
  const key = [rules, actor.type, actor.item, g.phase, hero, g.exploration?.found?.length ?? 0]
  if (key.every((v, i) => v === last?.[i])) return
  last = key
  bar.replaceChildren()
  if (!hero || g.phase !== 'plan') return
  const entry = item(actor)
  const bonus = itemBonus(entry)
  const prompt = document.createElement('span')
  prompt.className = 'item-prompt'
  prompt.textContent = 'Select Item (Shortcut: I):'
  const b = document.createElement('button')
  b.style.setProperty('--accent', '#ffe5ac')
  const name = document.createElement('strong')
  name.textContent = entry.name
  const stats = itemStats(entry)
  if (stats.length) b.append(name, statGrid(stats, { inline: true, compact: true, focusable: false, className: 'item-stats' }))
  else {
    const detail = document.createElement('small')
    detail.textContent = 'No bonus'
    b.append(name, detail)
  }
  b.setAttribute('aria-pressed', false)
  b.setAttribute('aria-label', 'Select item: ' + entry.name + ', ' + bonus + ' Press I to cycle')
  b.onclick = equip
  bar.append(prompt, b)
}
