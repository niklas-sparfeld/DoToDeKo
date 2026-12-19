// Basic HUD stat pages cycled by Ctrl+C. Advanced stats stay behind holding C.
import {
  rules, heroStats, heroAttackDamage, heroAttackSpeed, heroArmor, heroSpeed, item,
} from './config.js'

export const BASIC_STAT_PAGES = Object.freeze(['combat', 'vitals'])

export function normalizeBasicStatPage(page, count = BASIC_STAT_PAGES.length) {
  if (!Number.isInteger(page) || page < 0 || !(count > 0)) return 0
  return page % count
}

export function nextBasicStatPage(page, count = BASIC_STAT_PAGES.length) {
  return (normalizeBasicStatPage(page, count) + 1) % count
}

export function basicStatPages(g, h) {
  if (!Number.isInteger(h?.type) || h.type < 0 || !rules?.loadouts?.heroes?.[h.type]) return []
  const stats = heroStats(h)
  const magicFocus = (stats.magic ?? 0) > (stats.attack ?? 0)
  const damage = heroAttackDamage(h)
  const speed = heroAttackSpeed(h, g)
  const armor = heroArmor(h)
  const gear = item(h)
  const boost = (h.boostTicks ?? 0) > 0 ? h.boost ?? 0 : 0
  const physical = stats.attack || boost ? Math.max(0, (stats.attack || 0) + boost) + (gear.attack ?? 0) : 0
  const magic = stats.magic ? stats.magic + (gear.magic ?? 0) : 0
  const hp = Math.max(0, Math.ceil(h.hp ?? 0))
  return [
    {
      key: 'combat',
      label: 'Combat',
      stats: [
        {
          key: 'damage',
          icon: magicFocus ? 'magic' : 'attack',
          label: magicFocus ? 'Magic damage' : 'Physical damage',
          value: damage,
          title: magicFocus
            ? 'Magic damage per hit — reduced by resistance'
            : 'Physical damage per hit — reduced by armor',
        },
        { key: 'speed', icon: 'delay', label: 'Attack speed', value: speed.toFixed(2), unit: '/s', title: 'Attacks per second' },
        { key: 'range', icon: 'range', label: 'Range', value: stats.range, title: 'Attack range in tiles' },
        { key: 'armor', icon: 'armor', label: 'Armor', value: armor, unit: '%', title: 'Physical damage reduction' },
      ],
    },
    {
      key: 'vitals',
      label: 'Vitals',
      stats: [
        { key: 'hp', icon: 'hp', label: 'Health', value: hp + '/' + stats.hp, title: 'Current / maximum health' },
        {
          key: 'move', icon: 'haste', label: 'Move speed',
          value: (heroSpeed(h) * 20).toFixed(1), title: 'Move speed in tiles per second',
        },
        { key: 'physical', icon: 'attack', label: 'Physical damage', value: physical, title: 'Physical damage per hit' },
        { key: 'magic', icon: 'magic', label: 'Magic damage', value: magic, title: 'Magic damage per hit' },
      ],
    },
  ]
}
