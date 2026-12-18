import { enemy, rules } from './config.js'
import { enemyAvatarMarkup, statIcons, svgWrap } from './icons.js'
import { statGrid } from './statView.js'

// Armor is a percentage in combat; this label names the broad protection tier
// for the inspection card without changing how damage is calculated.
export function armorType(armor = 0) {
  if (!(armor > 0)) return 'Unarmored'
  if (armor >= 25) return 'Heavy armor'
  if (armor >= 15) return 'Medium armor'
  return 'Light armor'
}
export function armorGrade(armor = 0) {
  if (!(armor > 0)) return 'None'
  if (armor >= 25) return 'Heavy'
  if (armor >= 15) return 'Medium'
  return 'Light'
}
export function magicResistanceLabel(resist = 0) {
  if (!(resist > 0)) return ''
  if (resist >= 30) return 'High magic resistance'
  if (resist >= 15) return 'Magic resistance'
  return 'Minor magic resistance'
}
function taskBadge(task) {
  if (task === 'escort') return 'Escort'
  if (task === 'officer') return 'Officer'
  if (task === 'bearer') return 'Standard bearer'
  if (task === 'pin') return 'Pin'
  return ''
}
function statusTags(unit) {
  const tags = []
  if (unit.warded) tags.push({ icon: 'shield', text: 'Warded' })
  if (unit.stun > 0) tags.push({ icon: 'stun', text: 'Stunned' })
  if (unit.slowTicks > 0) tags.push({ icon: 'slow', text: 'Slowed' })
  if (unit.vulnTicks > 0) tags.push({ icon: 'vuln', text: 'Marked' })
  if (unit.state === 'recall') tags.push({ icon: 'delay', text: 'Recalling' })
  else if (unit.state === 'retreat') tags.push({ text: 'Retreating' })
  return tags
}
export function enemyInfo(g, unit) {
  if (!unit || !(unit.hp > 0)) return null
  const stats = enemy(unit) ?? {}
  const structure = !!unit.structure
  const maxHp = Math.max(1, Math.round(unit.max ?? stats.hp ?? 1))
  const hp = Math.max(0, Math.min(maxHp, Math.round(unit.hp)))
  const armor = stats.armor ?? 0
  const resist = stats.resist ?? 0
  const color = /^#[0-9a-f]{3,8}$/i.test(stats.color ?? '') ? stats.color : '#ba3941'
  const lane = g?.area === 'ruins'
  const laneCreep = lane && !structure && !stats.heroFinish
  const laneRules = rules?.wave?.lane ?? {}
  const attack = structure
    ? (unit.structure === 'Tower' ? laneRules.towerAttack ?? 0 : 0)
    : Number.isFinite(unit.attack)
      ? unit.attack
      : laneCreep
        ? laneRules.creepAttack ?? 0
        : stats.attack ?? 0
  const armorName = armorType(armor)
  const magicLabel = magicResistanceLabel(resist)
  const subtitle = structure
    ? unit.locked ? 'Locked structure' : 'Structure'
    : [armorName, magicLabel].filter(Boolean).join(' · ')
  const badge = structure
    ? unit.locked ? 'Locked' : ''
    : stats.heroFinish ? 'Boss' : taskBadge(unit.task)
  const chips = []
  if (attack > 0) chips.push({
    key: 'attack', icon: 'attack', label: 'Attack', value: Math.round(attack),
    title: 'Attack ' + Math.round(attack) + ' per hit',
  })
  if (structure && unit.structure === 'Tower' && laneRules.towerRange > 0) chips.push({
    key: 'range', icon: 'range', label: 'Range', value: laneRules.towerRange,
    title: 'Attack range ' + laneRules.towerRange + ' tiles',
  })
  chips.push({
    key: 'armor', icon: 'armor', label: 'Armor', value: armor, unit: '%',
    note: structure ? '' : armorGrade(armor),
    title: 'Armor ' + armor + '%' + (structure ? '' : ' · ' + armorName) +
      ' — physical damage is reduced by ' + armor + '%',
  })
  chips.push({
    key: 'resist', icon: 'resist', label: 'Resistance', value: resist, unit: '%',
    title: 'Resistance ' + resist + '%' + (magicLabel ? ' · ' + magicLabel : '') +
      ' — magic damage is reduced by ' + resist + '%',
  })
  if (!structure && !laneCreep && stats.speed > 0) {
    const speed = +(stats.speed * 20).toFixed(1)
    chips.push({
      key: 'speed', icon: 'haste', label: 'Move speed', value: speed, unit: '/s',
      title: 'Move speed ' + speed + ' tiles per second',
    })
  }
  const foot = []
  if (!structure) {
    if (unit.unpaid) foot.push({ text: 'No reward' })
    else {
      if (stats.reward > 0) foot.push({ icon: 'gold', text: 'Reward', value: stats.reward })
      if (stats.xp > 0) foot.push({ icon: 'xp', text: 'Experience', value: stats.xp })
    }
  }
  return {
    id: unit.id,
    name: stats.name ?? unit.type ?? 'Enemy',
    badge,
    subtitle,
    color,
    avatar: enemyAvatarMarkup(unit, stats),
    hp,
    maxHp,
    hpPercent: Math.round((hp / maxHp) * 100),
    stats: chips,
    tags: statusTags(unit),
    foot,
  }
}

export function renderEnemyInfo(panel, info) {
  const key = JSON.stringify(info)
  if (panel.dataset.enemyKey === key) return
  panel.dataset.enemyKey = key
  const $ = (id) => panel.querySelector('#' + id)
  panel.style.setProperty('--enemy-color', info.color)
  $('enemyAvatar').innerHTML = info.avatar
  $('enemyName').textContent = info.name
  $('enemySubtitle').textContent = info.subtitle
  const badge = $('enemyBadge')
  badge.textContent = info.badge ?? ''
  badge.hidden = !info.badge
  $('enemyHpText').textContent = info.hp + ' / ' + info.maxHp + ' HP'
  const bar = $('enemyHealth')
  bar.setAttribute('aria-valuenow', String(info.hpPercent))
  bar.setAttribute('aria-valuetext', info.hp + ' of ' + info.maxHp + ' HP')
  const fill = $('enemyHpFill')
  fill.style.width = info.hpPercent + '%'
  fill.classList.toggle('low', info.hpPercent <= 30)
  $('enemyStats').replaceChildren(statGrid(info.stats, { focusable: false }))
  const tags = $('enemyTags')
  tags.replaceChildren()
  tags.hidden = !info.tags.length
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
  const foot = $('enemyFoot')
  foot.replaceChildren()
  foot.hidden = !info.foot.length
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
      b.textContent = String(entry.value) + (entry.unit ?? '')
      item.append(b)
    }
    foot.append(item)
  }
}
