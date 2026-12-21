import { statIcons, statIconByLabel, svgWrap } from './icons.js'
import { formatQuantity } from './i18n.js'

export const statIconMarkup = name => svgWrap(statIcons[name] ?? statIcons.attack)
const valueText = (value, unit = '') =>
  (typeof value === 'number' && Number.isFinite(value) ? formatQuantity(value) : String(value ?? '')) + (unit ?? '')
const noteText = (note, afterNote, hasAfter) => {
  if (note && hasAfter && afterNote && afterNote !== note) return note + '→' + afterNote
  if (note) return note
  if (hasAfter && afterNote) return '→' + afterNote
  return ''
}
export function statText(stat) {
  const hasAfter = stat.after != null
  const after = hasAfter ? ' → ' + valueText(stat.after, stat.afterUnit ?? stat.unit) : ''
  const note = noteText(stat.note, stat.afterNote, hasAfter)
  const label = stat.label ? stat.label + ' ' : ''
  return (label + valueText(stat.value, stat.unit) + (note ? ' (' + note + ')' : '') + after).trim()
}
export function withUpgrade(stats, next) {
  if (!next?.length) return stats
  const byKey = new Map(next.map(stat => [stat.key ?? stat.label, stat]))
  return stats.map(stat => {
    const upcoming = byKey.get(stat.key ?? stat.label)
    if (!upcoming) return stat
    const changed = String(upcoming.value) !== String(stat.value) ||
      (upcoming.unit ?? '') !== (stat.unit ?? '') ||
      (upcoming.note ?? '') !== (stat.note ?? '')
    if (!changed) return stat
    return {
      ...stat,
      after: upcoming.value,
      afterUnit: upcoming.unit ?? stat.unit,
      afterNote: upcoming.note ?? '',
    }
  })
}
export function statChip(stat, { focusable = true } = {}) {
  const cell = document.createElement('span')
  cell.className = 'stat-chip'
  const spoken = statText(stat)
  if (spoken) cell.title = stat.title ?? spoken
  if (focusable) {
    cell.tabIndex = 0
    cell.setAttribute('role', 'img')
    cell.setAttribute('aria-label', stat.title ?? spoken)
  }
  const iconName = stat.icon ?? statIconByLabel[stat.label] ?? 'attack'
  const icon = document.createElement('span')
  icon.className = 'stat-icon'
  icon.innerHTML = svgWrap(statIcons[iconName] ?? statIcons.attack)
  const number = document.createElement('b')
  number.textContent = valueText(stat.value, stat.unit)
  if (stat.after != null) {
    const em = document.createElement('em')
    em.textContent = '→' + valueText(stat.after, stat.afterUnit ?? stat.unit)
    number.append(em)
  }
  cell.append(icon, number)
  const note = noteText(stat.note, stat.afterNote, stat.after != null)
  if (note) {
    const small = document.createElement('small')
    if (stat.note && stat.after != null && stat.afterNote && stat.afterNote !== stat.note) {
      small.append(stat.note)
      const em = document.createElement('em')
      em.textContent = '→' + stat.afterNote
      small.append(em)
    } else small.textContent = note
    cell.append(small)
  }
  return cell
}
export function statGrid(stats, { inline = false, compact = false, focusable = true, className = '' } = {}) {
  const grid = document.createElement('div')
  grid.className = ['stat-grid', inline && 'inline', compact && 'compact', className].filter(Boolean).join(' ')
  for (const stat of stats) grid.append(statChip(stat, { focusable }))
  return grid
}
export function renderStats(container, stats, options = {}) {
  const key = JSON.stringify(stats)
  if (container.dataset.statsKey === key) return
  container.dataset.statsKey = key
  container.replaceChildren(statGrid(stats, options))
}
export function renderTip(panel, tip) {
  panel.replaceChildren()
  const head = document.createElement('div')
  head.className = 'tip-head'
  if (tip.iconArt) {
    const icon = document.createElement('span')
    icon.className = 'tip-icon'
    if (tip.color) icon.style.color = tip.color
    icon.innerHTML = svgWrap(tip.iconArt)
    head.append(icon)
  }
  const title = document.createElement('strong')
  title.textContent = tip.title
  head.append(title)
  if (tip.badge != null) {
    if (typeof tip.badge === 'object') {
      const badge = document.createElement('span')
      badge.className = 'tip-badge tip-cost'
      const spoken = statText(tip.badge)
      if (spoken) badge.title = spoken
      badge.setAttribute('aria-label', spoken)
      const icon = document.createElement('span')
      icon.className = 'stat-icon'
      icon.innerHTML = svgWrap(statIcons[tip.badge.icon] ?? statIcons.gold)
      const value = document.createElement('b')
      value.textContent = valueText(tip.badge.value, tip.badge.unit)
      badge.append(icon, value)
      head.append(badge)
    } else {
      const badge = document.createElement('span')
      badge.className = 'tip-badge'
      badge.textContent = tip.badge
      head.append(badge)
    }
  }
  panel.append(head)
  if (tip.description) {
    const desc = document.createElement('div')
    desc.className = 'tip-desc'
    desc.textContent = tip.description
    panel.append(desc)
  }
  if (tip.stats?.length) {
    if (tip.statsCaption) {
      const caption = document.createElement('div')
      caption.className = 'tip-caption'
      caption.textContent = tip.statsCaption
      panel.append(caption)
    }
    panel.append(statGrid(tip.stats))
  }
  if (tip.tags?.length) {
    const tags = document.createElement('div')
    tags.className = 'tip-tags'
    for (const tag of tip.tags) {
      const item = document.createElement('span')
      item.className = 'tip-tag'
      if (tag.icon) {
        const icon = document.createElement('span')
        icon.className = 'stat-icon'
        icon.innerHTML = svgWrap(statIcons[tag.icon] ?? '')
        item.append(icon)
      }
      item.append(document.createTextNode(tag.text))
      tags.append(item)
    }
    panel.append(tags)
  }
  if (tip.hints?.length) {
    const hints = document.createElement('div')
    hints.className = 'tip-hints'
    for (const hint of tip.hints) {
      const row = document.createElement('span')
      row.className = 'tip-hint'
      if (hint.keys?.length) {
        hint.keys.forEach((key, index) => {
          if (index) row.append(document.createTextNode(' / '))
          const kbd = document.createElement('kbd')
          kbd.textContent = key
          row.append(kbd)
        })
        if (hint.text) row.append(document.createTextNode(' ' + hint.text))
      } else if (hint.text) row.append(document.createTextNode(hint.text))
      hints.append(row)
    }
    panel.append(hints)
  }
}
export function renderInspect(panel, info) {
  if (typeof info === 'string') {
    const key = 'text:' + info
    if (panel.dataset.inspectKey === key) return
    panel.dataset.inspectKey = key
    panel.replaceChildren(document.createTextNode(info))
    return
  }
  const key = JSON.stringify(info)
  if (panel.dataset.inspectKey === key) return
  panel.dataset.inspectKey = key
  const nodes = []
  const head = document.createElement('div')
  head.className = 'inspect-head'
  if (info.iconArt) {
    const icon = document.createElement('span')
    icon.className = 'tip-icon'
    if (info.color) icon.style.color = info.color
    icon.innerHTML = svgWrap(info.iconArt)
    head.append(icon)
  }
  const title = document.createElement('strong')
  title.textContent = info.title
  head.append(title)
  nodes.push(head)
  if (info.description) {
    const desc = document.createElement('div')
    desc.className = 'inspect-desc'
    desc.textContent = info.description
    nodes.push(desc)
  }
  if (info.stats?.length) nodes.push(statGrid(info.stats, { inline: true, compact: true, focusable: false }))
  if (info.tags?.length) {
    const tags = document.createElement('div')
    tags.className = 'tip-tags'
    for (const tag of info.tags) {
      const item = document.createElement('span')
      item.className = 'tip-tag'
      if (tag.icon) {
        const icon = document.createElement('span')
        icon.className = 'stat-icon'
        icon.innerHTML = svgWrap(statIcons[tag.icon] ?? '')
        item.append(icon)
      }
      item.append(document.createTextNode(tag.text))
      tags.append(item)
    }
    nodes.push(tags)
  }
  if (info.foot?.length) {
    const foot = document.createElement('div')
    foot.className = 'inspect-foot'
    for (const entry of info.foot) {
      const item = document.createElement('span')
      if (entry.icon) {
        const icon = document.createElement('span')
        icon.className = 'stat-icon'
        icon.innerHTML = svgWrap(statIcons[entry.icon] ?? '')
        item.append(icon)
      }
      if (entry.text) item.append(document.createTextNode(entry.text))
      if (entry.value != null) {
        const b = document.createElement('b')
        b.textContent = valueText(entry.value, entry.unit)
        item.append(b)
      }
      foot.append(item)
    }
    nodes.push(foot)
  }
  panel.replaceChildren(...nodes)
}
