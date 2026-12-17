import { rules, range, towerStats } from './config.js'
import { levelLimit } from './expedition.js'

export function upgradeLabel(g, t) {
  const next = rules.towers[t.type].levels[t.level + 1]
  if (!next) return 'Max level'
  return t.level + 1 < levelLimit(g) ? 'Upgrade ' + next.cost + 'g' : 'Next level locked'
}

export function towerInfo(g, selected, preview = false) {
  const groups = new Map()
  for (const t of selected) {
    const tower = rules.towers[t.type]
    const current = towerStats(t)
    const next = preview && t.level + 1 < levelLimit(g) ? tower.levels[t.level + 1] : null
    const change = (a, b) => next && a !== b ? a + ' → ' + b : a
    const distance = t => +range(t, g).toFixed(2)
    const stats = [
      (current.attack || next?.attack) && 'Attack ' + change(current.attack, next?.attack),
      (current.magic || next?.magic) && 'Magic ' + change(current.magic, next?.magic),
      'Range ' + change(distance(t), next && distance({ ...t, level: t.level + 1 })),
      (current.radius || next?.radius) && 'Radius ' + change(current.radius, next?.radius),
      'Interval ' + change(current.delay / 20, next && next.delay / 20) + 's',
    ]
    const label = tower.name + ' · Lv ' + change(t.level + 1, t.level + 2)
    const text = label + ' · ' + upgradeLabel(g, t) + '\n' + stats.filter(Boolean).join(' · ')
    groups.set(text, (groups.get(text) ?? 0) + 1)
  }
  return Array.from(groups, ([text, count]) => count > 1 ? count + '× ' + text : text).join('\n\n')
}
