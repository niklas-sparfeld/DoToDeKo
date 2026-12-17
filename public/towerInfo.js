import { rules, range, towerStats } from './config.js'
import { levelLimit } from './expedition.js'

export function upgradeLabel(g, t) {
  const next = rules.towers[t.type].levels[t.level + 1]
  if (!next) return 'Max level'
  return t.level + 1 < levelLimit(g) ? 'Upgrade ' + next.cost + 'g' : 'Next level locked'
}

export function towerInfo(g, selected) {
  const groups = new Map()
  const distance = t => +range(t, g).toFixed(2)
  for (const t of selected) {
    const key = [t.type, t.level, distance(t)].join('/')
    if (groups.has(key)) {
      groups.get(key).count++
      continue
    }
    const tower = rules.towers[t.type]
    const current = towerStats(t)
    const next = t.level + 1 < levelLimit(g) ? tower.levels[t.level + 1] : null
    const stats = []
    function stat(label, value, after, unit = '') {
      if (value || after) stats.push({ label, value, after: next && after !== value ? after : null, unit })
    }
    stat('Attack', current.attack, next?.attack)
    stat('Magic', current.magic, next?.magic)
    stat('Range', distance(t), next && distance({ ...t, level: t.level + 1 }))
    stat('Splash radius', current.radius, next?.radius)
    stat('Attack interval', current.delay / 20, next && next.delay / 20, 's')
    groups.set(key, {
      name: tower.name, structure: tower.structure, color: tower.color, count: 1,
      level: t.level + 1, cost: next?.cost, status: upgradeLabel(g, t), stats,
    })
  }
  return [...groups.values()]
}

const icons = {
  Attack: '<path fill="#ffb584" d="M22 2l-2 7-10 9-4-4L15 4z"/><path stroke="#ffe0a2" stroke-width="2.5" d="M4 12l8 8m-4-4-6 6"/>',
  Magic: '<path fill="#c6a0ff" d="M12 0l3 9 8 3-8 3-3 9-3-9-8-3 8-3z"/><path fill="white" d="M19 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
  Range: '<g stroke="#86ddf7" fill="none" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 0v8m0 8v8M0 12h8m8 0h8"/></g><circle cx="12" cy="12" r="2" fill="white"/>',
  'Splash radius': '<g stroke="#ff9662" fill="none" stroke-width="2"><ellipse cx="12" cy="16" rx="11" ry="6"/><ellipse cx="12" cy="16" rx="5" ry="2.5"/><path d="M12 1v9M4 4l4 5m12-5-4 5"/></g>',
  'Attack interval': '<g stroke="#addf9d" fill="none" stroke-width="2"><circle cx="12" cy="14" r="8.5"/><path d="M9 2h6m-3 0v3m0 3v6l4 2m2-9 3-3"/></g>',
}

export function renderTowerInfo(panel, groups, towerIcons) {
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
  function icon(parent, svg) {
    add(parent, 'span').innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' + svg + '</svg>'
  }
  for (const group of groups) {
    const row = add(panel, 'section')
    const title = add(row, 'strong')
    title.style.color = group.color
    icon(title, towerIcons[group.structure])
    add(title, 'span', (group.count > 1 ? group.count + '× ' : '') + group.name)
    const level = add(title, 'b', 'Lv ' + group.level)
    if (group.cost) add(level, 'em', '→' + (group.level + 1))
    add(title, 'small', group.cost ? '↑' + group.cost + 'g' : group.status === 'Max level' ? 'Max' : 'Locked').title = group.status
    const grid = add(row, 'div')
    for (const { label, value, after, unit } of group.stats) {
      const cell = add(grid, 'span')
      cell.tabIndex = 0
      cell.title = label
      cell.setAttribute('role', 'img')
      cell.setAttribute('aria-label', label + ' ' + value + unit + (after == null ? '' : ' → ' + after + unit))
      icon(cell, icons[label])
      const number = add(cell, 'b', value + unit)
      if (after != null) add(number, 'em', '→' + after + unit)
    }
  }
}
