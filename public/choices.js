import {
  rules, skillDef, skillRank, skillRankLevel, rankedSkill, levelOf, item, range, towerStats, refund,
} from './config.js'
import { ravineHint } from './actions.js'
import { specialAt, laneAt } from './world.js'
import { upgradeLabel } from './towerInfo.js'

const access = t => t.structure === 'rune' ? 'Players can cross' : 'Blocks everyone'
export const towerLabel = (type) => {
  const t = rules.towers[type]
  return t.name + ' · ' + t.levels[0].cost + ' gold'
}
export function towerDescription(type) {
  const t = rules.towers[type]
  const base = t.levels[0]
  return [towerLabel(type), t.description, stats(base), access(t)].filter(Boolean).join('\n')
}
const seconds = ticks => +(ticks / 20).toFixed(2) + 's'
export function skillLabel(h, slot = 0) {
  const base = skillDef(h, slot),
    rank = skillRank(h, slot),
    max = base.maxRank ?? 4,
    unlock = base.unlockLevel ?? 1,
    key = 'QWER'[slot],
    shape = { line: 'Pierce', circle: 'Target area', self: 'Around you', dash: 'Leap' }[base.shape]
  if (levelOf(h) < unlock)
    return base.name + ' · Unlocks at level ' + unlock + '\n' + shape + ' · Shift+' + key + ' smart cast'
  const points = (h.points ?? 0) > 0
  const lines = []
  if (rank < 1) {
    lines.push(base.name + ' · Not learned (0/' + max + ') · ' + shape)
    if (base.description) lines.push(base.description)
    lines.push('Rank 1: ' + stats(rankedSkill(base, 1)))
    lines.push('Learn with Ctrl+' + key + ' or +' + (points ? '' : ' · No skill points yet'))
  } else {
    const current = rankedSkill(base, rank)
    lines.push(base.name + ' · Rank ' + rank + '/' + max + ' · ' + shape)
    if (base.description) lines.push(base.description)
    lines.push(stats(current))
    if (rank < max) {
      const next = rank + 1,
        nextLevel = skillRankLevel(base, next)
      lines.push('Next: ' + stats(rankedSkill(base, next)))
      if (levelOf(h) < nextLevel) lines.push('Rank ' + next + ' unlocks at level ' + nextLevel)
      else lines.push('Upgrade with Ctrl+' + key + ' or +' + (points ? '' : ' · No skill points yet'))
    } else lines.push('Maximum rank')
  }
  lines.push(base.shape === 'line'
    ? 'Shift+' + key + ' smart cast toward cursor'
    : base.shape === 'self'
      ? 'Shift+' + key + ' or Alt+' + key + ' cast around you'
      : 'Shift+' + key + ' smart cast at cursor · Alt+' + key + ' self-cast')
  return lines.join('\n')
}
function stats(s) {
  return [
    s.attack && s.attack + ' attack',
    s.magic && s.magic + ' magic',
    s.armor && s.armor + '% armor',
    s.hp && s.hp + ' HP',
    s.shield && s.shield + ' shield' + (s.shieldTicks ? ' for ' + seconds(s.shieldTicks) : ''),
    s.heal && 'heals ' + s.heal + ' HP',
    s.boost && '+' + s.boost + ' attack' + (s.boostTicks ? ' for ' + seconds(s.boostTicks) : ''),
    s.haste && '+' + s.haste + '% speed' + (s.hasteTicks ? ' for ' + seconds(s.hasteTicks) : ''),
    s.stun && 'stuns ' + seconds(s.stun),
    s.slow && s.slow + '% slow' + (s.slowTicks ? ' for ' + seconds(s.slowTicks) : ''),
    s.vuln && '+' + s.vuln + '% damage taken' + (s.vulnTicks ? ' for ' + seconds(s.vulnTicks) : ''),
    s.pull && 'pulls ' + s.pull + ' tiles',
    s.range && s.range + ' range',
    s.radius && s.radius + ' radius',
    s.delay && seconds(s.delay),
  ]
    .filter(Boolean)
    .join(' · ')
}
export function inspect(g, i) {
  const t = g.towers.find((t) => t.i === i)
  if (t) {
    const tower = rules.towers[t.type]
    return [
      tower.name + ' Lv ' + (t.level + 1),
      access(tower),
      stats({ ...towerStats(t), range: range(t, g) }),
      t.fixed ? 'Fixed device' : upgradeLabel(g, t) + ' · Sell ' + refund(g, t) + 'g',
    ].join(' · ')
  }
  const tile = specialAt(g, i)
  if (laneAt(g, i)) {
    if (tile?.speed < 1) return ravineHint + ' · ' + tile.name + ' · ' + Math.round(tile.speed * 100) + '% enemy speed'
    return ravineHint
  }
  return (
    tile &&
    [
      tile.name,
      tile.range && '+' + tile.range + ' tower range',
      tile.speed < 1 && Math.round(tile.speed * 100) + '% enemy speed',
    ]
      .filter(Boolean)
      .join(' · ')
  )
}

function itemBonus(entry) {
  const parts = [
    entry.attack && '+' + entry.attack + ' Physical Damage',
    entry.magic && '+' + entry.magic + ' Magic Damage',
    entry.armor && '+' + entry.armor + '% Armor',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') + '.' : 'No bonus.'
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
  const detail = document.createElement('small')
  detail.textContent = bonus
  b.append(name, detail)
  b.title = entry.name + ' · ' + bonus + ' Only one item can be equipped per hero · Click or press I to cycle before combat'
  b.setAttribute('aria-pressed', false)
  b.setAttribute('aria-label', 'Select item: ' + entry.name + ', ' + bonus + ' Press I to cycle')
  b.onclick = equip
  bar.append(prompt, b)
}
