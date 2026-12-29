import { traceShot } from './attack-ray.js'
import { eyeOf, heightOf, rifleRadius } from './camp-map.js'

// CS 1.6-flavoured AK-47: 30-round magazine, 600 RPM, controlled bursts,
// recoil that climbs and recovers, stance/movement accuracy and locational
// damage. Simulation ticks run at 20 Hz, so cycle/reload are in ticks.
export const RIFLE = Object.freeze({
  name: 'AK-47',
  magazine: 30,
  cycle: 2,
  reload: 50,
  range: 24,
  body: 40,
  botBody: 17,
  headMult: 2.5,
  legMult: 0.7,
  headFrom: 0.82,
  legsBelow: 0.28,
  runSpread: 0.05,
  slowSpread: 0.018,
  crouchSpread: 0.006,
  airSpread: 0.07,
  bloom: 0.45,
  crouchSteady: 0.65,
  kick: 0.012,
  crouchKick: 0.72,
  maxRecoil: 0.12,
  recover: 0.86,
  drift: 0.0032,
  maxDrift: 0.04,
  botBurst: 3,
  botPause: 26,
})

export const WEAPONS = Object.freeze({
  ak: Object.freeze({
    ...RIFLE, id: 'ak', name: 'AK-47', slot: 1, price: 60, auto: true,
  }),
  awp: Object.freeze({
    id: 'awp', name: 'AWP', slot: 1, price: 90, auto: false, scoped: true,
    magazine: 5, cycle: 30, reload: 70, range: 48,
    body: 100, botBody: 45, headMult: 2.5, legMult: 0.7,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0.085, slowSpread: 0.055, crouchSpread: 0.045, airSpread: 0.14,
    bloom: 0.2, crouchSteady: 0.7, scopedSpread: 0.001, unscopedSpread: 0.065,
    kick: 0.055, crouchKick: 0.75, maxRecoil: 0.14, recover: 0.82,
    drift: 0.0018, maxDrift: 0.02,
  }),
  pump: Object.freeze({
    id: 'pump', name: 'Pumpgun', slot: 1, price: 40, auto: false,
    magazine: 8, cycle: 15, reload: 9, shellReload: true, pellets: 8, range: 9,
    body: 13, botBody: 5, headMult: 1.5, legMult: 0.7,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0.115, slowSpread: 0.085, crouchSpread: 0.07, airSpread: 0.14,
    bloom: 0.2, crouchSteady: 0.75,
    kick: 0.03, crouchKick: 0.72, maxRecoil: 0.1, recover: 0.84,
    drift: 0.004, maxDrift: 0.03,
  }),
  // World-gated primary launcher. It is never added to the ordinary weapon
  // lists or inventories; only an eligible world's policy allows it.
  rocket: Object.freeze({
    id: 'rocket', name: 'Rocket Launcher', slot: 1, price: 0, auto: false,
    launcher: true, magazine: 4, cycle: 20, reload: 55, range: 48,
    body: 0, botBody: 0, headMult: 1, legMult: 1,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0, slowSpread: 0, crouchSpread: 0, airSpread: 0,
    bloom: 0, crouchSteady: 1, kick: 0, crouchKick: 1, maxRecoil: 0, recover: 1,
    drift: 0, maxDrift: 0,
  }),
  pistol: Object.freeze({
    id: 'pistol', name: 'Pistol', slot: 2, price: 0, auto: false,
    magazine: 12, cycle: 7, reload: 28, range: 18,
    body: 25, botBody: 12, headMult: 2.5, legMult: 0.7,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0.032, slowSpread: 0.014, crouchSpread: 0.005, airSpread: 0.06,
    bloom: 0.22, crouchSteady: 0.65,
    kick: 0.008, crouchKick: 0.75, maxRecoil: 0.07, recover: 0.85,
    drift: 0.002, maxDrift: 0.025,
  }),
  knife: Object.freeze({
    id: 'knife', name: 'Knife', slot: 3, price: 0, auto: false, melee: true,
    magazine: 0, cycle: 9, reload: 0, range: 1.35,
    body: 55, botBody: 30, headMult: 1.5, legMult: 0.7,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0, slowSpread: 0, crouchSpread: 0, airSpread: 0,
    bloom: 0, crouchSteady: 1, kick: 0, crouchKick: 1, maxRecoil: 0, recover: 1,
    drift: 0, maxDrift: 0,
  }),
  shovel: Object.freeze({
    id: 'shovel', name: 'Feldspaten', slot: 3, price: 10, auto: false, melee: true,
    magazine: 0, cycle: 10, reload: 0, range: 1.35,
    body: 45, botBody: 24, headMult: 1.5, legMult: 0.7,
    headFrom: RIFLE.headFrom, legsBelow: RIFLE.legsBelow,
    runSpread: 0, slowSpread: 0, crouchSpread: 0, airSpread: 0,
    bloom: 0, crouchSteady: 1, kick: 0, crouchKick: 1, maxRecoil: 0, recover: 1,
    drift: 0, maxDrift: 0,
  }),
})

export const LAUNCHER_ID = 'rocket'
export const LAUNCHER = WEAPONS.rocket
export const GUNS = Object.freeze(['ak', 'awp', 'pump', 'pistol'])
export const AMMO_GUNS = Object.freeze([...GUNS, LAUNCHER_ID])
export const PRIMARIES = Object.freeze(['ak', 'awp', 'pump'])
export const GRENADE_ITEMS = Object.freeze({
  flash: Object.freeze({
    id: 'flash', name: 'Flash', slot: 4, price: 10, kind: 'flash',
    fuse: 24, radius: 8, blind: 100,
  }),
  explosive: Object.freeze({
    id: 'explosive', name: 'Explosive', slot: 4, price: 15, kind: 'explosive',
    fuse: 40, radius: 3.2, damage: 50, push: 1.5,
  }),
})
export const GRENADES = Object.freeze(['flash', 'explosive'])
export const SHOP_ITEMS = Object.freeze([
  WEAPONS.ak, WEAPONS.awp, WEAPONS.pump, WEAPONS.pistol, WEAPONS.knife,
  GRENADE_ITEMS.flash, GRENADE_ITEMS.explosive, WEAPONS.shovel,
])
export const ITEMS = Object.freeze(Object.fromEntries(SHOP_ITEMS.map(item => [item.id, item])))
export const SLOT_ITEMS = Object.freeze({
  1: Object.freeze(['ak', 'awp', 'pump']),
  2: Object.freeze(['pistol']),
  3: Object.freeze(['knife', 'shovel']),
  4: Object.freeze(['flash', 'explosive']),
})

const ALIASES = Object.freeze({
  ak: 'ak', ak47: 'ak', 'ak-47': 'ak', rifle: 'ak',
  awp: 'awp', sniper: 'awp',
  pump: 'pump', pumpgun: 'pump', shotgun: 'pump',
  pistol: 'pistol', sidearm: 'pistol',
  knife: 'knife', melee: 'knife', shovel: 'shovel', spade: 'shovel', spaten: 'shovel', feldspaten: 'shovel',
  flash: 'flash', flashbang: 'flash',
  explosive: 'explosive', grenade: 'explosive', he: 'explosive',
  rocket: 'rocket', launcher: 'rocket', 'rocket-launcher': 'rocket', raketenwerfer: 'rocket',
})

export function itemId(name) {
  if (typeof name !== 'string') return null
  return ALIASES[name.trim().toLowerCase()] ?? null
}

export function isGrenade(id) {
  return id === 'flash' || id === 'explosive'
}

export function isPrimary(id) {
  return id === 'ak' || id === 'awp' || id === 'pump'
}

export function meleeItem(h) {
  return h?.meleeItem === 'shovel' ? 'shovel' : 'knife'
}

export function ownsShovel(h) {
  return meleeItem(h) === 'shovel'
}

const weaponOptions = (options) => {
  if (typeof options === 'boolean') return { launcher: options }
  return options && typeof options === 'object' ? options : {}
}
const allowsLauncher = options => weaponOptions(options).launcher === true
const validItem = (id, launcher = false) =>
  !!id && (Object.hasOwn(ITEMS, id) || (launcher && id === LAUNCHER_ID))
const validPrimary = (id, launcher = false) =>
  isPrimary(id) || (launcher && id === LAUNCHER_ID)

export const HIT_ZONES = Object.freeze([
  Object.freeze({ id: 'head', label: 'headshot' }),
  Object.freeze({ id: 'body', label: 'body' }),
  Object.freeze({ id: 'legs', label: 'legs' }),
])

function weaponOf(h) {
  return WEAPONS[h?.weapon] ?? WEAPONS.ak
}

export function syncAmmo(h) {
  if (!h) return
  const id = h.weapon
  h.ammo = AMMO_GUNS.includes(id) ? (h.ammoByGun?.[id] ?? 0) : 0
}

function clampAmmo(value, max) {
  if (!Number.isInteger(value)) return max
  return Math.max(0, Math.min(max, value))
}

export function ensureRangerWeapon(h, options = undefined) {
  if (!h) return
  const launcher = allowsLauncher(options)
  const legacy = !h.ammoByGun
  if (legacy) {
    // Old in-progress saves used one implicit AK. Preserve its magazine
    // count, reload, cooldown and recoil while adding the four-slot kit.
    const oldAk = Number.isInteger(h.ammo) || h.type !== 'ranger' || h.task === 'bearer' ||
      h.team != null && h.player == null
    if (oldAk && h.weapon === undefined) {
      h.ammoByGun = {
        ak: clampAmmo(Number.isInteger(h.ammo) ? h.ammo : RIFLE.magazine, RIFLE.magazine),
        awp: WEAPONS.awp.magazine,
        pump: WEAPONS.pump.magazine,
        pistol: WEAPONS.pistol.magazine,
      }
      h.primary = 'ak'
      h.weapon = 'ak'
    } else {
      h.ammoByGun = {
        ak: RIFLE.magazine, awp: WEAPONS.awp.magazine,
        pump: WEAPONS.pump.magazine, pistol: WEAPONS.pistol.magazine,
      }
      if (!validPrimary(h.primary, launcher)) h.primary = null
      if (!validItem(h.weapon, launcher) || isGrenade(h.weapon)) h.weapon = h.primary ?? 'pistol'
    }
  }
  if (!h.ammoByGun || typeof h.ammoByGun !== 'object') h.ammoByGun = {}
  if (h.meleeItem !== 'shovel' && h.meleeItem !== 'knife') h.meleeItem = 'knife'
  for (const gun of GUNS) {
    const max = WEAPONS[gun].magazine
    if (!Number.isInteger(h.ammoByGun[gun]) || h.ammoByGun[gun] < 0 || h.ammoByGun[gun] > max)
      h.ammoByGun[gun] = max
  }
  if (launcher) {
    const max = WEAPONS[LAUNCHER_ID].magazine
    if (!Number.isInteger(h.ammoByGun[LAUNCHER_ID]) || h.ammoByGun[LAUNCHER_ID] < 0 || h.ammoByGun[LAUNCHER_ID] > max)
      h.ammoByGun[LAUNCHER_ID] = max
  } else if (Object.hasOwn(h.ammoByGun, LAUNCHER_ID)) {
    delete h.ammoByGun[LAUNCHER_ID]
  }
  if (!validPrimary(h.primary, launcher)) h.primary = null
  if (!h.grenades || typeof h.grenades !== 'object') h.grenades = {}
  for (const g of GRENADES) {
    if (!Number.isInteger(h.grenades[g]) || h.grenades[g] < 0) h.grenades[g] = 0
    if (h.grenades[g] > 1) h.grenades[g] = 1
  }
  const melee = meleeItem(h)
  if (!validItem(h.weapon, launcher) ||
      (isGrenade(h.weapon)
        ? !(h.grenades[h.weapon] > 0)
        : h.weapon !== 'pistol' && h.weapon !== melee && h.weapon !== h.primary))
    h.weapon = h.primary ?? 'pistol'
  if (!validItem(h.lastWeapon, launcher) || isGrenade(h.lastWeapon) ||
      (h.lastWeapon !== 'pistol' && h.lastWeapon !== melee && h.lastWeapon !== h.primary))
    h.lastWeapon = h.primary ?? 'pistol'
  if (!isGrenade(h.weapon)) h.lastWeapon = h.weapon
  if (!Number.isInteger(h.reload) || h.reload < 0) h.reload = 0
  if (!Number.isFinite(h.cooldown) || h.cooldown < 0) h.cooldown = 0
  if (!Number.isFinite(h.recoil) || h.recoil < 0) h.recoil = 0
  if (!Number.isFinite(h.recoilYaw)) h.recoilYaw = 0
  if (!Number.isInteger(h.spray) || h.spray < 0) h.spray = 0
  if (typeof h.scope !== 'boolean') h.scope = false
  if (h.weapon !== 'awp') h.scope = false
  if (typeof h.trigger !== 'boolean') h.trigger = false
  if (!Number.isInteger(h.pressId) || h.pressId < 0) h.pressId = 0
  if (typeof h.fireQueued !== 'boolean') h.fireQueued = false
  if (typeof h.semiHeld !== 'boolean') h.semiHeld = false
  const blindTicks = Number.isFinite(h.blindTicks) ? Math.max(0, Math.floor(h.blindTicks))
    : Number.isFinite(h.blind) ? Math.max(0, Math.floor(h.blind)) : 0
  h.blindTicks = blindTicks
  h.blind = blindTicks
  // Legacy cooldown fields belonged to the retired free-throw kit.
  if (Object.hasOwn(h, 'flareCool')) delete h.flareCool
  if (Object.hasOwn(h, 'grenadeCool')) delete h.grenadeCool
  syncAmmo(h)
}

// Fresh encounter / fresh role starter kit: pistol and knife only.
export function starterRangerWeapon(h) {
  if (!h) return
  h.ammoByGun = {
    ak: RIFLE.magazine, awp: WEAPONS.awp.magazine,
    pump: WEAPONS.pump.magazine, pistol: WEAPONS.pistol.magazine,
  }
  h.primary = null
  h.meleeItem = 'knife'
  h.grenades = { flash: 0, explosive: 0 }
  h.weapon = 'pistol'
  h.lastWeapon = 'pistol'
  h.reload = 0
  h.cooldown = 0
  h.recoil = 0
  h.recoilYaw = 0
  h.spray = 0
  h.scope = false
  h.trigger = false
  h.triggerSource = null
  h.pressId = 0
  h.fireQueued = false
  h.semiHeld = false
  h.blindTicks = 0
  h.blind = 0
  syncAmmo(h)
}

// Refill owned guns on respawn, keep the primary and only unspent grenades.
export function refillRangerWeapons(h, { select = true, launcher = false } = {}) {
  if (!h) return
  ensureRangerWeapon(h, { launcher })
  for (const gun of AMMO_GUNS) {
    if (gun === LAUNCHER_ID && !launcher) continue
    h.ammoByGun[gun] = WEAPONS[gun].magazine
  }
  const wanted = h.primary ?? 'pistol'
  if (select) h.weapon = wanted
  else if (isGrenade(h.weapon) || h.weapon !== meleeItem(h) && h.weapon !== 'pistol' && h.weapon !== h.primary)
    h.weapon = wanted
  if (!isGrenade(h.weapon)) h.lastWeapon = h.weapon
  h.triggerSource = null
  h.reload = 0
  h.cooldown = 0
  h.recoil = 0
  h.recoilYaw = 0
  h.spray = 0
  h.scope = false
  h.trigger = false
  h.triggerSource = null
  h.pressId = 0
  h.fireQueued = false
  h.semiHeld = false
  h.blindTicks = 0
  h.blind = 0
  syncAmmo(h)
}

export function resetRangerWeapon(h, options = undefined) {
  if (!h) return
  ensureRangerWeapon(h, options)
  const id = h.weapon
  if (AMMO_GUNS.includes(id) && (id !== LAUNCHER_ID || allowsLauncher(options)))
    h.ammoByGun[id] = WEAPONS[id].magazine
  h.reload = 0
  h.cooldown = 0
  h.recoil = 0
  h.recoilYaw = 0
  h.spray = 0
  h.scope = false
  h.trigger = false
  h.triggerSource = null
  h.fireQueued = false
  h.semiHeld = false
  syncAmmo(h)
}

export function ownedItems(h, options = undefined) {
  const launcher = allowsLauncher(options)
  ensureRangerWeapon(h, options)
  const list = []
  if (h.primary && (h.primary !== LAUNCHER_ID || launcher)) list.push(h.primary)
  list.push('pistol', meleeItem(h))
  for (const id of GRENADES) if ((h.grenades[id] ?? 0) > 0) list.push(id)
  return list
}

export function ownsItem(h, id, options = undefined) {
  const launcher = allowsLauncher(options)
  ensureRangerWeapon(h, options)
  if (id === 'pistol') return true
  if (id === 'knife') return meleeItem(h) === 'knife'
  if (id === 'shovel') return meleeItem(h) === 'shovel'
  if (id === LAUNCHER_ID) return launcher && h.primary === LAUNCHER_ID
  if (isPrimary(id)) return h.primary === id
  if (isGrenade(id)) return (h.grenades[id] ?? 0) > 0
  return false
}

function applySwitch(h, id, options = undefined) {
  let target = itemId(id)
  if (!target) return false
  ensureRangerWeapon(h, options)
  if (target === 'knife' && meleeItem(h) === 'shovel') target = 'shovel'
  if (!ownsItem(h, target, options)) return false
  const before = h.weapon
  if (isGrenade(before) && before !== target) {
    // Leaving a held grenade returns it to the last usable weapon first.
  }
  h.weapon = target
  if (!isGrenade(target)) h.lastWeapon = target
  h.scope = false
  h.reload = 0
  h.spray = 0
  h.trigger = false
  h.triggerSource = null
  h.fireQueued = false
  h.semiHeld = false
  h.pressId = (h.pressId ?? 0) + 1
  syncAmmo(h)
  return true
}

export function selectWeapon(h, id, options = undefined) {
  return applySwitch(h, id, options)
}

export function selectWeaponSlot(h, slot, options = undefined) {
  ensureRangerWeapon(h, options)
  const key = Number(slot)
  if (!Number.isInteger(key) || key < 1 || key > 4) return false
  if (key === 1) return h.primary ? applySwitch(h, h.primary, options) : false
  if (key === 2) return applySwitch(h, 'pistol', options)
  if (key === 3) return applySwitch(h, meleeItem(h), options)
  const owned = GRENADES.filter(id => (h.grenades[id] ?? 0) > 0)
  if (!owned.length) return false
  if (isGrenade(h.weapon)) {
    const index = owned.indexOf(h.weapon)
    if (owned.length === 1) return false
    return applySwitch(h, owned[(Math.max(0, index) + 1) % owned.length], options)
  }
  return applySwitch(h, owned[0], options)
}

export function cycleWeapon(h, direction = 1, options = undefined) {
  ensureRangerWeapon(h, options)
  const list = ownedItems(h, options)
  if (list.length <= 1) return null
  let index = list.indexOf(h.weapon)
  if (index < 0) index = 0
  const step = direction < 0 ? -1 : 1
  return applySwitch(h, list[(index + step + list.length) % list.length], options) ? h.weapon : null
}

export function toggleScope(h, options = undefined) {
  ensureRangerWeapon(h, options)
  if (h.weapon !== 'awp') return false
  h.scope = !h.scope
  h.trigger = false
  h.triggerSource = null
  h.fireQueued = false
  h.semiHeld = false
  h.pressId = (h.pressId ?? 0) + 1
  return true
}

export function startReload(h, options = undefined) {
  ensureRangerWeapon(h, options)
  const def = weaponOf(h)
  if (!def || def.melee || !def.magazine) return false
  if (isGrenade(h.weapon)) return false
  if (h.reload > 0 || (h.ammoByGun[h.weapon] ?? 0) >= def.magazine) return false
  h.reload = def.reload
  h.spray = 0
  h.scope = false
  return true
}

// Advance reload, cadence and recoil recovery once per simulation tick.
export function advanceRifle(h, options = undefined) {
  if (!h) return
  ensureRangerWeapon(h, options)
  const def = weaponOf(h)
  if (h.reload > 0) {
    h.reload--
    if (h.reload === 0) {
      if (AMMO_GUNS.includes(h.weapon) && (h.weapon !== LAUNCHER_ID || allowsLauncher(options))) {
        const max = def.magazine
        if (def.shellReload) {
          h.ammoByGun[h.weapon] = Math.min(max, (h.ammoByGun[h.weapon] ?? 0) + 1)
          if (h.ammoByGun[h.weapon] < max) h.reload = def.reload
        } else {
          h.ammoByGun[h.weapon] = max
        }
        syncAmmo(h)
      }
    }
  }
  if (h.cooldown > 0) h.cooldown--
  if (h.recoil) {
    h.recoil *= RIFLE.recover
    if (h.recoil < 0.0005) h.recoil = 0
  }
  if (h.recoilYaw) {
    h.recoilYaw *= RIFLE.recover
    if (Math.abs(h.recoilYaw) < 0.0005) h.recoilYaw = 0
  }
  if (!h.trigger && h.semiHeld) h.semiHeld = false
}

// Current cone of fire in radians. Running is worst, slow walking steadier,
// crouching steadies every stance, and accumulated recoil blooms the cone.
export function rifleSpread(h) {
  const def = h?.weapon && WEAPONS[h.weapon] ? WEAPONS[h.weapon] : RIFLE
  if (def.melee || isGrenade(h?.weapon)) return 0
  const moving = h.moving
    ? h.crouch ? def.crouchSpread : h.slow ? def.slowSpread : def.runSpread
    : 0
  let base
  if (def.scoped) {
    if (h.scope) {
      base = h.grounded === false ? def.airSpread
        : h.moving ? (h.crouch ? def.slowSpread : def.runSpread) : def.scopedSpread
    } else {
      base = (h.grounded === false ? def.airSpread : moving) + def.unscopedSpread
    }
  } else base = h.grounded === false ? def.airSpread : moving
  const bloom = Math.max(0, h.recoil ?? 0) * (def.scoped ? (h.scope ? def.bloom * 0.35 : def.bloom) : def.bloom)
  return (base + bloom) * (h.crouch ? def.crouchSteady : 1)
}

export function hitZone(target, z) {
  const height = heightOf(target)
  const rel = height > 0 ? (z - (target.z ?? 0)) / height : 0
  if (rel >= RIFLE.headFrom) return 'head'
  if (rel < RIFLE.legsBelow) return 'legs'
  return 'body'
}

export function zoneDamage(zone, base) {
  const mult = zone === 'head' ? RIFLE.headMult : zone === 'legs' ? RIFLE.legMult : 1
  return Math.max(1, Math.round(base * mult))
}

export function zoneDamageFor(weapon, zone, base) {
  const def = WEAPONS[weapon] ?? WEAPONS.ak
  const mult = zone === 'head' ? def.headMult : zone === 'legs' ? def.legMult : 1
  return Math.max(1, Math.round(base * mult))
}

// Fire one shot (or one shotgun volley) if the weapon is ready. Returns the
// perturbed aim(s) used for this shot, or null while reloading/cooling/empty.
export function takeWeaponShot(h, time, { bot = false, launcher = false } = {}) {
  ensureRangerWeapon(h, { launcher })
  if (isGrenade(h.weapon)) return null
  const def = weaponOf(h)
  if (def.id === LAUNCHER_ID && !launcher) return null
  if (def.melee) {
    if (h.cooldown > 0) return null
    if (!bot && !(h.fireQueued || h.trigger)) return null
    h.fireQueued = false
    h.cooldown = def.cycle
    h.scope = false
    return {
      weapon: def.id, yaw: h.yaw ?? 0, pitch: h.pitch ?? 0, spread: 0,
      shots: [{ yaw: h.yaw ?? 0, pitch: h.pitch ?? 0 }],
      range: def.range, body: bot ? def.botBody : def.body, melee: true,
    }
  }
  if (h.reload > 0) {
    // Shotgun shell reloads are interruptible when a shell is already loaded.
    if (!(def.shellReload && (h.ammoByGun[h.weapon] ?? 0) > 0 && (bot || h.trigger || h.fireQueued)))
      return null
    h.reload = 0
  }
  if ((h.ammoByGun[h.weapon] ?? 0) <= 0) {
    startReload(h, { launcher })
    return null
  }
  if (h.cooldown > 0) return null
  if (!bot) {
    if (!h.fireQueued && !h.trigger) return null
    // The pistol and launcher are strictly one shot per press; the other
    // guns repeat on their own pump/bolt cadence while the trigger stays held.
    if ((def.id === 'pistol' || def.id === LAUNCHER_ID) && !h.fireQueued && h.semiHeld) return null
  }
  const spread = rifleSpread(h)
  const seed = (h.slot ?? 0) * 83 + (h.team ?? 0) * 9
  const swirl = Math.abs(Math.sin((time + 1) * 42.37 + seed))
  const sway = Math.sin((time + 1) * 57.13 + (h.slot ?? 0) * 31 + (h.team ?? 0) * 5)
  const baseYaw = (h.yaw ?? 0) + (h.recoilYaw ?? 0) + (swirl - 0.5) * 2 * spread
  const basePitch = (h.pitch ?? 0) + (h.recoil ?? 0) + sway * spread * 0.5
  const pellets = Math.max(1, def.pellets ?? 1)
  const shots = []
  if (pellets === 1) {
    shots.push({ yaw: baseYaw, pitch: basePitch })
  } else {
    for (let p = 0; p < pellets; p++) {
      const ring = Math.sqrt((p + 0.5) / pellets) * spread
      const angle = p * 2.399963 + seed * 0.37 + time * 0.61
      const dy = Math.cos(angle) * ring
      const dp = Math.sin(angle) * ring
      shots.push({ yaw: baseYaw + dy, pitch: basePitch + dp })
    }
  }
  h.ammoByGun[h.weapon] = Math.max(0, (h.ammoByGun[h.weapon] ?? 0) - 1)
  syncAmmo(h)
  h.fireQueued = false
  if (def.id === 'pistol' || def.id === LAUNCHER_ID) h.semiHeld = true
  const n = h.spray ?? 0
  h.spray = n + 1
  h.cooldown = def.cycle
  const kick = def.kick * (bot ? 0.75 : 1) * (h.crouch ? def.crouchKick : 1) *
    (1 + Math.min(1.2, n * 0.12))
  h.recoil = Math.min(def.maxRecoil, (h.recoil ?? 0) + kick)
  const drift = Math.sin((n + 1) * 1.9 + seed) * def.drift * (h.crouch ? def.crouchSteady : 1)
  h.recoilYaw = Math.max(-def.maxDrift, Math.min(def.maxDrift, (h.recoilYaw ?? 0) + drift))
  if (bot && def.botBurst && h.spray >= def.botBurst) {
    h.spray = 0
    const jitter = Math.floor((Math.abs(Math.sin(time * 0.91 + seed)) * 9))
    h.cooldown = def.botPause + jitter
  }
  if ((h.ammoByGun[h.weapon] ?? 0) <= 0) startReload(h, { launcher })
  return {
    weapon: def.id, yaw: baseYaw, pitch: basePitch, spread,
    shots, pellets, range: def.range, body: bot ? def.botBody : def.body, melee: false,
  }
}

// Compatibility wrapper used by older callers and tests.
export function takeRifleShot(h, time, options = {}) {
  return takeWeaponShot(h, time, options)
}

// Compare the first hostile body entry with the first world obstruction and
// classify the struck band (head, body or legs) for locational damage.
const targetRadius = u => u.structure ? 1.15 : rifleRadius
const targetHeight = u => u.structure === 'Nexus' ? 2.2 : u.structure ? 2.0 : heightOf(u)

export function traceRifle(g, targets, shooter, yaw, pitch, shots, time, player, rangeOrOptions = RIFLE.range) {
  const opts = typeof rangeOrOptions === 'object' && rangeOrOptions !== null
    ? rangeOrOptions : { range: rangeOrOptions }
  const limit = Number.isFinite(opts.range) ? opts.range : RIFLE.range
  const da = Math.sin(yaw), db = -Math.cos(yaw), slope = Math.tan(pitch)
  const start = shooter.z + eyeOf(shooter)
  let hit, zone = 'body', range = limit
  for (const u of targets) {
    if (!u || !u.hp || shooter.team === u.team) continue
    const a = u.a - shooter.a, b = u.b - shooter.b
    const along = da * a + db * b, side = a * db - b * da
    const radius = targetRadius(u)
    if (Math.abs(side) > radius) continue
    const half = Math.sqrt(Math.max(0, radius ** 2 - side ** 2))
    let entry = Math.max(0, along - half), exit = along + half
    const height = targetHeight(u)
    if (slope) {
      const foot = ((u.z ?? 0) - start) / slope, head = ((u.z ?? 0) + height - start) / slope
      entry = Math.max(entry, Math.min(foot, head))
      exit = Math.min(exit, Math.max(foot, head))
    } else if (start < (u.z ?? 0) || start > (u.z ?? 0) + height) continue
    if (entry > exit || entry >= range) continue
    hit = u
    zone = u.structure ? 'body' : hitZone(u, start + entry * slope)
    range = entry
  }
  const ray = traceShot(g, { a: shooter.a, b: shooter.b, z: start },
    { a: shooter.a + range * da, b: shooter.b + range * db, z: start + range * slope })
  const blocked = ray.fraction < 1
  if (blocked) hit = undefined
  const shot = {
    from: [shooter.a, start, shooter.b],
    to: [ray.end.a, ray.end.z, ray.end.b], blocked,
    team: shooter.team, time, player, hit: !!hit,
  }
  if (opts.weapon) shot.weapon = opts.weapon
  if (opts.melee) shot.melee = true
  if (hit) shot.zone = zone
  shots.push(shot)
  return hit ? { target: hit, zone } : null
}
