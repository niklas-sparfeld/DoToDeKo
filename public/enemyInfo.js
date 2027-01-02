import { enemy, rules } from './config.js'
import { enemyAvatarMarkup, statIcons, svgWrap } from './icons.js'
import { statGrid } from './statView.js'
import { t, content } from './i18n.js'

// Armor is a percentage in combat; this label names the broad protection tier
// for the inspection card without changing how damage is calculated.
export function armorType(armor = 0) {
  if (!(armor > 0)) return t('enemy.armor.none')
  if (armor >= 25) return t('enemy.armor.heavy')
  if (armor >= 15) return t('enemy.armor.medium')
  return t('enemy.armor.light')
}
export function armorGrade(armor = 0) {
  if (!(armor > 0)) return t('enemy.grade.none')
  if (armor >= 25) return t('enemy.grade.heavy')
  if (armor >= 15) return t('enemy.grade.medium')
  return t('enemy.grade.light')
}
export function magicResistanceLabel(resist = 0) {
  if (!(resist > 0)) return ''
  if (resist >= 30) return t('enemy.resist.high')
  if (resist >= 15) return t('enemy.resist.normal')
  return t('enemy.resist.minor')
}
const secondsText = ticks => +(Math.round((ticks ?? 0) / 2) / 10).toFixed(1)
const secondsLabel = ticks => secondsText(ticks) + 's'
function taskBadge(task) {
  if (task === 'escort' || task === 'officer' || task === 'bearer') return t('enemy.task.' + task)
  return ''
}
function statusTags(unit) {
  const tags = []
  if (unit.remembered) tags.push({ text: t('observation.lastSeen') })
  if (unit.tradeShield) {
    const trades = (unit.tradeMarks ?? []).map(id => t('commands.tradeMark.' + id))
    tags.push({ icon: 'shield', text: t(unit.tradeShield === 'partial' ? 'enemy.tag.tradePartial' : 'enemy.tag.tradeShield',
      { marks: trades.length, trades: trades.join(' · ') }) })
  }
  if (unit.warded) tags.push({ icon: 'shield', text: t('enemy.tag.warded') })
  if (unit.stun > 0) tags.push({ icon: 'stun', text: t('enemy.tag.stunned') })
  if (unit.rootTicks > 0) tags.push({ icon: 'stun', text: t('enemy.tag.rooted') })
  if (unit.slowTicks > 0) tags.push({ icon: 'slow', text: t('enemy.tag.slowed') })
  const iceImmune = unit.immune === 'ice' || unit.immunity === 'ice' || unit.iceImmune === true ||
    (Array.isArray(unit.immunities) && unit.immunities.includes('ice'))
  const plantImmune = unit.immune === 'plant' || unit.immunity === 'plant' || unit.plantImmune === true ||
    (Array.isArray(unit.immunities) && unit.immunities.includes('plant'))
  if (iceImmune) tags.push({ icon: 'slow', text: t('enemy.tag.iceImmune') })
  if (plantImmune) tags.push({ icon: 'pull', text: t('enemy.tag.plantImmune') })
  if (unit.vulnTicks > 0) tags.push({ icon: 'vuln', text: t('enemy.tag.marked') })
  if (unit.stun > 0 && (unit.frostLockTick != null || unit.freezeLockTick != null))
    tags.push({ icon: 'slow', text: t('enemy.tag.frozen') })
  if (unit.plateBlocked > 0) tags.push({ icon: 'armor', text: t('enemy.tag.plated', { amount: unit.plateBlocked }) })
  if (unit.healedTick != null && unit.healedTick > 0)
    tags.push({ icon: 'heal', text: t('enemy.tag.healed') })
  if (unit.shieldedBy != null && unit.shieldReduction > 0)
    tags.push({ icon: 'shield', text: t('enemy.tag.shielded', { percent: Math.round(unit.shieldReduction * 100) }) })
  if (unit.broodBorn > 0 && (unit.broodBorn ?? 0) >= 0 && unit.type === 'broodmother')
    tags.push({ icon: 'hp', text: t('stats.brood') + ' ' + unit.broodBorn })
  if (unit.state === 'recall') tags.push({ icon: 'delay', text: t('enemy.tag.recalling') })
  else if (unit.state === 'retreat') tags.push({ text: t('enemy.tag.retreating') })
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
    ? t(unit.locked ? 'enemy.structure.locked' : 'enemy.structure.normal')
    : [armorName, magicLabel].filter(Boolean).join(' · ')
  const badge = structure
    ? unit.locked ? t('enemy.badge.locked') : ''
    : stats.heroFinish || stats.boss ? t('enemy.badge.boss') : taskBadge(unit.task)
  const chips = []
  if (attack > 0) chips.push({
    key: 'attack', icon: 'attack', label: t('enemy.stat.attack'), value: Math.round(attack),
    title: t('enemy.stat.attackTitle', { value: Math.round(attack) }),
  })
  if (structure && unit.structure === 'Tower' && laneRules.towerRange > 0) chips.push({
    key: 'range', icon: 'range', label: t('enemy.stat.range'), value: laneRules.towerRange,
    title: t('enemy.stat.rangeTitle', { value: laneRules.towerRange }),
  })
  chips.push({
    key: 'armor', icon: 'armor', label: t('enemy.stat.armor'), value: armor, unit: '%',
    note: structure ? '' : armorGrade(armor),
    title: t('enemy.stat.armorTitle', {
      value: armor,
      suffix: structure ? '' : t('enemy.stat.armorSuffix', { grade: armorName }),
    }),
  })
  chips.push({
    key: 'resist', icon: 'resist', label: t('enemy.stat.resist'), value: resist, unit: '%',
    title: t('enemy.stat.resistTitle', {
      value: resist,
      suffix: magicLabel ? ' · ' + magicLabel : '',
    }),
  })
  if (!structure && stats.plate > 0) chips.push({
    key: 'plate', icon: 'armor', label: t('enemy.stat.plate'), value: stats.plate,
    title: t('enemy.stat.plateTitle', { value: stats.plate }),
  })
  if (!structure && stats.heal?.amount > 0) chips.push({
    key: 'heal', icon: 'heal', label: t('enemy.stat.heal'), value: stats.heal.amount,
    note: t('stats.healRange', { radius: stats.heal.radius }),
    title: t('enemy.stat.healTitle', { value: stats.heal.amount }),
  })
  if (!structure && stats.shieldField?.reduction > 0) chips.push({
    key: 'shieldField', icon: 'shield', label: t('enemy.stat.shieldField'),
    value: Math.round(stats.shieldField.reduction * 100), unit: '%',
    note: t('stats.healRange', { radius: stats.shieldField.radius }),
    title: t('enemy.stat.shieldFieldTitle', {
      percent: Math.round(stats.shieldField.reduction * 100), radius: stats.shieldField.radius,
    }),
  })
  if (!structure && stats.brood?.count > 0) chips.push({
    key: 'brood', icon: 'hp', label: t('enemy.stat.brood'), value: stats.brood.count,
    note: secondsLabel(stats.brood.intervalTicks),
    title: t('enemy.stat.broodTitle', {
      seconds: secondsText(stats.brood.intervalTicks), count: stats.brood.count,
    }),
  })
  if (!structure && stats.controlResist > 0) chips.push({
    key: 'controlResist', icon: 'stun', label: t('enemy.stat.controlResist'),
    value: stats.controlResist, unit: '%',
    title: t('enemy.stat.controlResistTitle', { value: stats.controlResist }),
  })
  if (!structure && !laneCreep && stats.speed > 0) {
    const speed = +(stats.speed * 20).toFixed(1)
    chips.push({
      key: 'speed', icon: 'haste', label: t('enemy.stat.speed'), value: speed, unit: '/s',
      title: t('enemy.stat.speedTitle', { value: speed }),
    })
  }
  const foot = []
  if (!structure) {
    if (unit.unpaid) foot.push({ text: t('enemy.foot.noReward') })
    else {
      if (stats.reward > 0) foot.push({ icon: 'gold', text: t('enemy.foot.reward'), value: stats.reward })
      if (stats.xp > 0) foot.push({ icon: 'xp', text: t('enemy.foot.xp'), value: stats.xp })
    }
  }
  const name = unit.structure
    ? (unit.structure === 'Tower' ? t('content.structure.tower.name') : t('content.structure.nexus.name'))
    : unit.arenaBoss ? t('content.enemy.champion.name')
      : unit.task === 'officer' && unit.attack ? t('enemy.officer')
        : unit.type && content('enemy', unit.type, 'name', '') ? content('enemy', unit.type, 'name')
          : stats.name ?? unit.type ?? t('enemy.enemyFallback')
  return {
    id: unit.id,
    name,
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
  $('enemyHpText').textContent = t('enemy.hp', { hp: info.hp, max: info.maxHp })
  const bar = $('enemyHealth')
  bar.setAttribute('aria-valuenow', String(info.hpPercent))
  bar.setAttribute('aria-valuetext', t('enemy.hpOf', { hp: info.hp, max: info.maxHp }))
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
