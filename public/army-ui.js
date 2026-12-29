// World 15 · visible deployment group inspection panel.
import { rules } from './config.js'
import { enemyAvatarMarkup } from './icons.js'
import { statGrid } from './statView.js'
import { t, content } from './i18n.js'
import { GATHERING_STORM_ROADS } from './gathering-storm-map.js'

function roadName(id) {
  const road = GATHERING_STORM_ROADS.find(item => item.id === id)
  return content('road', id, 'name', road?.name ?? id)
}

function abilityText(ability) {
  if (ability.id === 'shieldField') return t('gs.ability.shieldField', {
    percent: Math.round(ability.reduction * 100), radius: ability.radius,
  })
  if (ability.id === 'heal') return t('gs.ability.heal', {
    amount: ability.amount, radius: ability.radius, seconds: +(ability.intervalTicks / 20).toFixed(1),
  })
  if (ability.id === 'brood') return t('gs.ability.brood', {
    count: ability.count, seconds: +(ability.intervalTicks / 20).toFixed(1),
  })
  if (ability.id === 'split') return t('gs.ability.split', { count: ability.count })
  if (ability.id === 'plate') return t('gs.ability.plate', { value: ability.value })
  if (ability.id === 'controlResist') return t('gs.ability.controlResist', { value: ability.value })
  if (ability.id === 'boss') return t('gs.ability.boss')
  return ability.id
}

export function gatheringStormGroupInfo(g, inspect) {
  if (!inspect) return null
  const stats = inspect.stats ?? rules.wave.enemies?.[inspect.type] ?? {}
  const color = /^#[0-9a-f]{6}$/i.test(inspect.color ?? '') ? inspect.color : '#ba3941'
  const chips = [
    { key: 'count', icon: 'hp', label: t('gs.group.count'), value: inspect.count,
      title: t('gs.group.countTitle', { count: inspect.count }) },
    { key: 'speed', icon: 'haste', label: t('enemy.stat.speed'),
      value: +(Number(stats.speed ?? 0) * 20).toFixed(1), unit: '/s',
      title: t('enemy.stat.speedTitle', { value: +(Number(stats.speed ?? 0) * 20).toFixed(1) }) },
    { key: 'armor', icon: 'armor', label: t('enemy.stat.armor'), value: stats.armor ?? 0, unit: '%',
      title: t('enemy.stat.armorTitle', { value: stats.armor ?? 0, suffix: '' }) },
    { key: 'resist', icon: 'resist', label: t('enemy.stat.resist'), value: stats.resist ?? 0, unit: '%',
      title: t('enemy.stat.resistTitle', { value: stats.resist ?? 0, suffix: '' }) },
  ]
  if ((stats.leak ?? inspect.stats?.leak ?? 1) > 1) chips.push({
    key: 'leak', icon: 'attack', label: t('gs.group.leak'), value: stats.leak ?? 1,
    title: t('gs.group.leakTitle', { count: stats.leak ?? 1 }),
  })
  const tags = (inspect.abilities ?? []).map(ability => ({ text: abilityText(ability) }))
  if (inspect.immune) tags.push({ icon: inspect.immune === 'ice' ? 'slow' : 'pull',
    text: t(inspect.immune === 'ice' ? 'enemy.tag.iceImmune' : 'enemy.tag.plantImmune') })
  if (inspect.invisible) tags.push({ text: t('light.prepareDetection.' + (g.gatheringStorm?.support?.eye ? 'eye' : 'resonator')) })
  const status = inspect.pending > 0 && inspect.alive > 0
    ? t('gs.group.marching', { alive: inspect.alive, pending: inspect.pending })
    : inspect.pending > 0 ? t('gs.group.waiting', { pending: inspect.pending })
      : inspect.alive > 0 ? t('gs.group.fighting', { alive: inspect.alive })
        : inspect.count > 0 && g.gatheringStorm?.phase === 'fight'
          ? t('gs.group.cleared') : t('gs.group.waiting', { pending: inspect.pending })
  const foot = [
    { text: t('gs.group.entry') + ': ' + roadName(inspect.entry) },
    { text: t('gs.group.order') + ': ' + (inspect.marchingOrder + 1) },
    { text: t('gs.group.route') + ': ' + inspect.routeLength },
  ]
  return {
    id: inspect.id,
    name: content('enemy', inspect.type, 'name', inspect.name),
    badge: '×' + inspect.count,
    subtitle: inspect.newcomer ? t('gs.group.newcomer') : status,
    color,
    avatar: enemyAvatarMarkup({ type: inspect.type }, stats),
    stats: chips,
    tags,
    foot,
    route: inspect.route,
    routeLength: inspect.routeLength,
    type: inspect.type,
  }
}

export function renderArmyInfo(panel, info) {
  const key = JSON.stringify(info)
  if (panel.dataset.armyKey === key) return
  panel.dataset.armyKey = key
  const $ = (id) => panel.querySelector('#' + id)
  panel.style.setProperty('--enemy-color', info.color)
  $('armyAvatar').innerHTML = info.avatar
  $('armyName').textContent = info.name
  $('armySubtitle').textContent = info.subtitle
  $('armyBadge').textContent = info.badge
  $('armyStats').replaceChildren(statGrid(info.stats, { focusable: false }))
  const tags = $('armyTags')
  tags.replaceChildren()
  tags.hidden = !info.tags.length
  for (const tag of info.tags) {
    const item = document.createElement('span')
    item.className = 'tip-tag'
    item.textContent = tag.text
    tags.append(item)
  }
  const foot = $('armyFoot')
  foot.replaceChildren()
  foot.hidden = !info.foot.length
  for (const entry of info.foot) {
    const item = document.createElement('span')
    item.textContent = entry.text
    foot.append(item)
  }
}
