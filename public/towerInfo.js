import { rules, range, towerStats } from './config.js'
import { levelLimit } from './expedition.js'
import { towerIcons as defaultTowerIcons, towerIconKey } from './icons.js'
import { statGrid } from './statView.js'
import { isAct1, act1OldTower, act1GuardingLabel } from './act1.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { ironwoodRecipe, ironwoodTowerInWeapon } from './ironwood.js'
import { controllerName } from './roster.js'
import { t as tr, content } from './i18n.js'

export function upgradeLabel(g, t) {
  const def = rules.towers[t.type]
  const next = def.levels[t.level + 1]
  if ((isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && !t.branch && !next && def.branches?.length)
    return tr('tower.chooseSpecialization')
  if (t.branch || !next) return tr('tower.maxLevel')
  return t.level + 1 < levelLimit(g) ? tr('tower.upgradeCost', { cost: next.cost }) : tr('tower.nextLevelLocked')
}
const seconds = ticks => +(ticks / 20).toFixed(2)
export function towerStatChips(level, rangeValue = level.range) {
  const stats = []
  const add = (icon, label, value, unit = '', note = '') => {
    if (value || note) stats.push({ key: label, icon, label, value, unit, note })
  }
  if (level.aura) {
    const aura = level.aura
    if (aura.kind === 'range') add('range', tr('stats.auraRange'), '+' + aura.value)
    else if (aura.kind === 'delay') add('delay', tr('stats.auraDelay'), Math.round(aura.value * 100), '%')
    else if (aura.kind === 'damage') add('attack', tr('stats.auraDamage'), Math.round(aura.value * 100), '%')
    if (aura.kind === 'detect') add('radius', tr('stats.detectionRadius'), aura.radius)
    else if (aura.radius) add('radius', tr('stats.auraRadius'), aura.radius)
    return stats
  }
  add('attack', tr('stats.attack'), level.attack)
  add('magic', tr('stats.magic'), level.magic)
  add('range', tr('stats.range'), rangeValue)
  if (level.radius) add('radius', tr('stats.splashRadius'), level.radius)
  add('delay', tr('stats.attackInterval'), seconds(level.delay), 's')
  if (level.slow) add('slow', tr('stats.slow'), level.slow, '%', level.slowTicks ? seconds(level.slowTicks) + 's' : '')
  if (level.rootTicks) add('slow', tr('stats.root'), seconds(level.rootTicks), 's')
  if (level.bounces) add('attack', tr('stats.bounces'), level.bounces + 1)
  if (level.heaviest) add('stats', tr('stats.heaviest'), tr('stats.toughest'))
  if (level.shots) add('attack', tr('stats.shots'), level.shots)
  if (level.pierce) add('range', tr('stats.pierce'), tr('stats.pierceLine'))
  if (level.ground) add('magic', tr('stats.groundFire'), level.ground.magic, '', seconds(level.ground.ticks))
  if (level.freezeTicks) add('slow', tr('stats.freeze'), seconds(level.freezeTicks), 's',
    level.freezeLockTicks ? seconds(level.freezeLockTicks) + 's' : '')
  if (level.continuousSlow) add('slow', tr('stats.continuousSlow'), level.continuousSlow, '%')
  return stats
}
export function towerInfo(g, selected) {
  const groups = new Map()
  const distance = t => +range(t, g).toFixed(2)
  for (const t of selected) {
    const retired = isAct1(g) && act1OldTower(g, t)
    const guarding = retired ? act1GuardingLabel(g, t) : undefined
    const builder = retired && Number.isInteger(t.owner)
      ? controllerName(g.run?.roster, t.owner) : retired ? tr('character.builder') : undefined
    const weapon = (isIronwood(g) || isGatheringStorm(g)) ? ironwoodTowerInWeapon(g, t) : null
    const weaponRecipe = weapon ? ironwoodRecipe(weapon.recipe, g) : null
    const key = [t.type, t.level, t.branch ?? '', t.priority ?? '', distance(t), guarding ?? '', builder ?? '', weapon?.id ?? ''].join('/')
    if (groups.has(key)) {
      groups.get(key).count++
      continue
    }
    const tower = rules.towers[t.type]
    const branch = t.branch ? tower.branches?.find(item => item.id === t.branch) : null
    const current = towerStats(t)
    const branchChoice = (isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && !t.branch && !tower.levels[t.level + 1] && tower.branches?.length
    const next = !retired && !branch && !branchChoice && t.level + 1 < levelLimit(g)
      ? tower.levels[t.level + 1] : null
    const branchName = branch ? content('branch', branch.id, 'name', branch.name) : null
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
    const baseName = content('tower', tower.id, 'name', tower.name)
    const weaponName = weaponRecipe ? content('recipe', weaponRecipe.id, 'name', weaponRecipe.name) : ''
    groups.set(key, {
      name: branchName ? baseName + ' · ' + branchName
        : weaponName ? baseName + ' · ' + weaponName : baseName,
      structure: tower.structure, icon: towerIconKey(tower),
      color: tower.color, count: 1,
      level: branch ? tower.levels.length + 1 : t.level + 1,
      cost: branchChoice || weapon ? undefined : next?.cost,
      status: weapon ? tr('tower.weaponComponent') : retroStatus(g, t, retired, guarding), stats,
      ...(t.branch ? { branch: t.branch } : {}),
      ...(t.priority ? { priority: t.priority } : {}),
      ...(weapon ? { weapon: weapon.recipe } : {}),
      ...(retired ? { guarding, builder } : {}),
    })
  }
  return [...groups.values()]
}

function retroStatus(g, t, retired, guarding) {
  if (retired) return guarding
  const def = rules.towers[t.type]
  if ((isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) && !t.branch && !def.levels[t.level + 1] && def.branches?.length)
    return tr('tower.chooseSpecialization')
  return upgradeLabel(g, t)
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
    const level = add(title, 'b', tr('common.lvCompact', { level: group.level }))
    if (group.cost) add(level, 'em', '→' + (group.level + 1))
    if (group.guarding) {
      add(title, 'small', group.guarding).title = group.guarding
      const builder = add(row, 'div', tr('choices.builderRole', { builder: group.builder }))
      builder.className = 'tower-builder'
    } else if (group.weapon) {
      add(title, 'small', tr('tower.weaponComponent')).title = group.status
    } else {
      add(title, 'small', group.cost ? '↑' + group.cost + 'g'
        : group.status === tr('tower.maxLevel') ? tr('tower.max')
        : group.status === tr('tower.chooseSpecialization') ? tr('tower.specialize')
        : tr('tower.locked')).title = group.status
    }
    row.append(statGrid(group.stats))
  }
}
