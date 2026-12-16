import {
  rules, skillDef, skillRank, rankedSkill, levelOf, item, terrain, range, towerStats, refund,
} from './config.js'
import { localTile } from './world.js'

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
export function skillLabel(h, slot = 0) {
  const base = skillDef(h, slot),
    rank = skillRank(h, slot),
    max = base.maxRank ?? 4,
    unlock = base.unlockLevel ?? 1,
    key = 'QWER'[slot],
    shape = { line: 'Pierce', circle: 'Target area', self: 'Around you' }[base.shape]
  if (levelOf(h) < unlock)
    return base.name + ' · Unlocks at level ' + unlock + '\n' + shape + ' · Shift+' + key + ' smart cast'
  const points = (h.points ?? 0) > 0
  const lines = []
  if (rank < 1) {
    lines.push(base.name + ' · Not learned (0/' + max + ') · ' + shape)
    lines.push('Rank 1: ' + stats(rankedSkill(base, 1)))
    lines.push('Learn with Ctrl+' + key + ' or +' + (points ? '' : ' · No skill points yet'))
  } else {
    const current = rankedSkill(base, rank)
    lines.push(base.name + ' · Rank ' + rank + '/' + max + ' · ' + shape)
    lines.push(stats(current))
    if (rank < max) {
      lines.push('Next: ' + stats(rankedSkill(base, rank + 1)))
      lines.push('Upgrade with Ctrl+' + key + ' or +' + (points ? '' : ' · No skill points yet'))
    } else lines.push('Maximum rank')
  }
  lines.push('Shift+' + key + ' smart cast at cursor · Alt+' + key + ' self-cast')
  return lines.join('\n')
}
function stats(s) {
  return [
    s.attack && s.attack + ' attack',
    s.magic && s.magic + ' magic',
    s.armor && s.armor + '% armor',
    s.hp && s.hp + ' HP',
    s.range && s.range + ' range',
    s.radius && s.radius + ' radius',
    s.delay && s.delay / 20 + 's',
  ]
    .filter(Boolean)
    .join(' · ')
}
export function inspect(g, i) {
  const t = g.towers.find((t) => t.i === i)
  if (t) {
    const tower = rules.towers[t.type],
      next = tower.levels[t.level + 1]
    return [
      tower.name + ' Lv ' + (t.level + 1),
      access(tower),
      stats({ ...towerStats(t), range: range(t) }),
      next ? 'Upgrade ' + next.cost + 'g' : 'Max',
      'Sell ' + refund(g, t) + 'g',
    ].join(' · ')
  }
  const tile = terrain[localTile(g, i)]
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

const bar = document.getElementById('choices')
let last
// Rebuild only on selection changes, so snapshot traffic never interrupts a click.
export function choices(g, hero, equip) {
  const actor = g.hero
  const key = [actor.type, actor.item, g.phase, hero, g.paused]
  if (key.every((v, i) => v === last?.[i])) return
  last = key
  bar.replaceChildren()
  if (!hero || g.phase !== 'plan') return
  const b = document.createElement('button')
  b.style.setProperty('--accent', '#ffe5ac')
  b.textContent = 'I  ' + item(actor).name
  b.title = stats(item(actor)) || 'Cycle item before combat'
  b.setAttribute('aria-pressed', false)
  b.disabled = g.paused
  b.onclick = equip
  bar.append(b)
}
