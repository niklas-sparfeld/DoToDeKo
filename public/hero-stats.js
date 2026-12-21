// Basic HUD stat pages cycled by Ctrl+C. Advanced stats stay behind holding C.
import {
  rules, heroStats, heroAttackDamage, heroAttackSpeed, heroArmor, heroSpeed, item,
} from './config.js'
import { t } from './i18n.js'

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
      label: t('heroStats.combat'),
      stats: [
        {
          key: 'damage',
          icon: magicFocus ? 'magic' : 'attack',
          label: t(magicFocus ? 'stats.magicDamage' : 'stats.physicalDamage'),
          value: damage,
          title: t(magicFocus ? 'heroStats.magicDamageTitle' : 'heroStats.physicalDamageTitle'),
        },
        { key: 'speed', icon: 'delay', label: t('stats.attackSpeed'), value: speed.toFixed(2), unit: '/s', title: t('heroStats.attackSpeedTitle') },
        { key: 'range', icon: 'range', label: t('stats.range'), value: stats.range, title: t('heroStats.rangeTitle') },
        { key: 'armor', icon: 'armor', label: t('stats.armor'), value: armor, unit: '%', title: t('heroStats.armorTitle') },
      ],
    },
    {
      key: 'vitals',
      label: t('heroStats.vitals'),
      stats: [
        { key: 'hp', icon: 'hp', label: t('stats.health'), value: hp + '/' + stats.hp, title: t('heroStats.healthTitle') },
        {
          key: 'move', icon: 'haste', label: t('stats.moveSpeed'),
          value: (heroSpeed(h) * 20).toFixed(1), title: t('heroStats.moveTitle'),
        },
        { key: 'physical', icon: 'attack', label: t('stats.physicalDamage'), value: physical, title: t('heroStats.physicalHitTitle') },
        { key: 'magic', icon: 'magic', label: t('stats.magicDamage'), value: magic, title: t('heroStats.magicHitTitle') },
      ],
    },
  ]
}
