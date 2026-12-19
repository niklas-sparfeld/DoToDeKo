import { rules, range, towerStats } from './config.js'
import { levelLimit } from './expedition.js'
import { towerIcons as defaultTowerIcons } from './icons.js'
import { statGrid } from './statView.js'
import { isAct1, act1OldTower, act1GuardingLabel } from './act1.js'
import { controllerName } from './roster.js'

export function upgradeLabel(g, t) {
  const next = rules.towers[t.type].levels[t.level + 1]
  if (!next) return 'Max level'
  return t.level + 1 < levelLimit(g) ? 'Upgrade ' + next.cost + 'g' : 'Next level locked'
}
const seconds = ticks => +(ticks / 20).toFixed(2)
export function towerStatChips(level, rangeValue = level.range) {
  const stats = []
  const add = (icon, label, value, unit = '', note = '') => {
    if (value || note) stats.push({ key: label, icon, label, value, unit, note })
  }
  add('attack', 'Attack', level.attack)
  add('magic', 'Magic', level.magic)
  add('range', 'Range', rangeValue)
  if (level.radius) add('radius', 'Splash radius', level.radius)
  add('delay', 'Attack interval', seconds(level.delay), 's')
  if (level.slow) add('slow', 'Slow', level.slow, '%', level.slowTicks ? seconds(level.slowTicks) + 's' : '')
  return stats
}
export function towerInfo(g, selected) {
  const groups = new Map()
  const distance = t => +range(t, g).toFixed(2)
  for (const t of selected) {
    const retired = isAct1(g) && act1OldTower(g, t)
    const guarding = retired ? act1GuardingLabel(g, t) : undefined
    const builder = retired && Number.isInteger(t.owner)
      ? controllerName(g.run?.roster, t.owner) : retired ? 'Builder' : undefined
    const key = [t.type, t.level, distance(t), guarding ?? '', builder ?? ''].join('/')
    if (groups.has(key)) {
      groups.get(key).count++
      continue
    }
    const tower = rules.towers[t.type]
    const current = towerStats(t)
    const next = !retired && t.level + 1 < levelLimit(g) ? tower.levels[t.level + 1] : null
    const currentStats = towerStatChips(current, distance(t))
    const nextStats = next ? towerStatChips(next, distance({ ...t, level: t.level + 1 })) : []
    const stats = currentStats.map(stat => {
      const upcoming = nextStats.find(candidate => candidate.key === stat.key)
      const after = next && upcoming && String(upcoming.value) !== String(stat.value) ? upcoming.value : null
      const entry = { label: stat.label, value: stat.value, after, unit: stat.unit }
      if (stat.note) {
        entry.note = stat.note
        if (after != null && upcoming.note && upcoming.note !== stat.note) entry.afterNote = upcoming.note
      }
      return entry
    })
    groups.set(key, {
      name: tower.name, structure: tower.structure, icon: tower.levels[0].slow ? 'frost' : tower.structure,
      color: tower.color, count: 1,
      level: t.level + 1, cost: next?.cost, status: retroStatus(g, t, retired, guarding), stats,
      ...(retired ? { guarding, builder } : {}),
    })
  }
  return [...groups.values()]
}

function retroStatus(g, t, retired, guarding) {
  return retired ? guarding : upgradeLabel(g, t)
}

export function renderTowerInfo(panel, groups, towerIcons = defaultTowerIcons) {
  const key = JSON.stringify(groups)
  if (panel.dataset.groups === key) return
  panel.dataset.groups = key
  panel.replaceChildren()
  function add(parent, tag, text = '') {
    const el = document.createElement(tag)
    el.textContent = text
    parent.append(el)
    return el
  }
  for (const group of groups) {
    const row = add(panel, 'section')
    const title = add(row, 'strong')
    title.style.color = group.color
    const icon = add(title, 'span')
    icon.className = 'stat-icon'
    icon.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' +
      (towerIcons[group.icon ?? group.structure] ?? '') + '</svg>'
    add(title, 'span', (group.count > 1 ? group.count + '× ' : '') + group.name)
    const level = add(title, 'b', 'Lv ' + group.level)
    if (group.cost) add(level, 'em', '→' + (group.level + 1))
    if (group.guarding) {
      add(title, 'small', group.guarding).title = group.guarding
      const builder = add(row, 'div', 'Builder · ' + group.builder)
      builder.className = 'tower-builder'
    } else {
      add(title, 'small', group.cost ? '↑' + group.cost + 'g' : group.status === 'Max level' ? 'Max' : 'Locked').title = group.status
    }
    row.append(statGrid(group.stats))
  }
}
