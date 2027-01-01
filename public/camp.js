import { moveBody, topAt, campOpen } from './voxel-world.js'
import { worldPolicy, isTrenchworks, shovelAllowed } from './world-policy.js'
import { resolveMovementProfile, rifleBlastStride } from './movement.js'
import { botMove } from './camp-ai.js'
import { cell, worldCell, isGreatwood, boardHeight, fieldCell, x, y, position } from './world.js'
import { greatwoodDeath } from './greatwood.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { vulnFactor } from './combat.js'
import { walkRoute, closestGround } from './pathing.js'
import { slide, pointOpen } from './navigation.js'
import {
  flags, flagOwner, contested, radius, capture, respawnTicks, rifleRadius,
  ticketStart, bleedTicks, deathTicket, recordDeath,
  eyeOf, heightOf, rangerHeight, visible, sight, contactMemory, deathMemory,
} from './camp-map.js'
import {
  ensureRangerKit, resetRangerKit, refillRangerKit, clearPlayerRangerSkills,
  clearActorRangerSkills, rangerKey, rangerShotDamage,
  normalizeRangerSkills, stepRifleSkills, rangerControl, savePlayerInventory,
  restorePlayerInventory, throwGrenade, teamPurse, PURSE_PER_SLOT, TEAM_SLOTS, rifleBattle,
} from './rifle-skills.js'
import { queueShovelSwing } from './shovel.js'
import {
  RIFLE, WEAPONS, ensureRangerWeapon, starterRangerWeapon, refillRangerWeapons,
  resetRangerWeapon, startReload, advanceRifle, takeWeaponShot, takeRifleShot,
  traceRifle, zoneDamageFor, selectWeaponSlot, cycleWeapon, toggleScope,
  isGrenade, rifleSpread, syncAmmo,
} from './rifle.js'
import {
  reconcileMixedFillers, markExcessBots, mixedSpawnPosition, applyBotPreset, fillerPresetForSlot,
  hurtMixedRifleTarget, ensureFiller, mixedRedBearers, isNearFriendlySpawn,
} from './rifle-fillers.js'
export { capture, ticketStart, respawnTicks } from './camp-map.js'
export { normalizeRangerSkills } from './rifle-skills.js'
export { reconcileMixedFillers } from './rifle-fillers.js'

const CAMP_SPAWN_OFFSETS = Object.freeze([
  [0, 0], [0, -3], [0, 3], [0, -1.5], [0, 1.5],
])

function campSpawnSpot(g, f, team, slot) {
  const sign = team ? -1 : 1
  const baseA = 30.5 + 25.5 * sign
  const fighters = [...(g.party ?? []), ...(g.camp?.bots ?? [])]
  const free = (a, b) => {
    if (a < 1 || a > g.width - 1 || b < 2.5 || b > 17.5) return false
    if (!campOpen(g, a, b, rifleRadius, rangerHeight)) return false
    for (const u of fighters) {
      if (!u || u === f || !(u.hp > 0) || u.respawn) continue
      if (!Number.isFinite(u.a) || !Number.isFinite(u.b)) continue
      if (Math.hypot(u.a - a, u.b - b) < 0.42) return false
    }
    return Number.isFinite(topAt(g, a, b, rifleRadius))
  }
  const candidates = []
  if (Number.isInteger(slot) && slot >= 0 && slot < CAMP_SPAWN_OFFSETS.length) {
    const [da, db] = CAMP_SPAWN_OFFSETS[slot]
    candidates.push([baseA + da, 10 + db * sign])
  }
  const first = CAMP_SPAWN_OFFSETS.length
  const index = Number.isInteger(slot) && slot >= first ? slot - first : 0
  // Deterministic fan of extra slots around each team's spawn clearing.
  const ringOffsets = []
  for (let r = 0; r < 12; r++) {
    const db = ((r % 9) - 4) * 0.75
    const daOptions = [0, 1, -1, 2, -2, 3, -3]
    for (const da of daOptions) ringOffsets.push([da, db])
  }
  for (let k = 0; k < ringOffsets.length; k++) {
    const [da, db] = ringOffsets[(k + index * 3) % ringOffsets.length]
    candidates.push([baseA + da, 10 + db])
  }
  for (let r = 0; r < 16; r++) {
    for (let d = -r; d <= r; d++) {
      candidates.push([baseA + d, 10 + r * 0.6])
      if (r) candidates.push([baseA + d, 10 - r * 0.6])
    }
  }
  for (const [a, b] of candidates) if (free(a, b)) return [a, b]
  return [baseA, 10]
}

function campBotKit(f) {
  resetRangerKit(f)
  if (f.botPreset === 'ak' || f.botPreset === 'pump') {
    f.primary = f.botPreset
    f.ammoByGun[f.botPreset] = WEAPONS[f.botPreset].magazine
    f.weapon = f.botPreset
    f.lastWeapon = f.botPreset
    syncAmmo(f)
  }
}

function spawn(g, f, { respawn = false } = {}) {
  const team = f.team ?? 0
  const [a, b] = campSpawnSpot(g, f, team, f.slot ?? 0)
  const i = cell(a, b, g.width)
  Object.assign(f, {
    type: 'ranger', used: 0, active: true, a, b, i, to: i,
    z: topAt(g, a, b, rifleRadius), vz: 0, grounded: true,
    hp: 100, respawn: 0, hurt: null, plan: null,
    yaw: -((team ? -1 : 1)) * Math.PI / 2, pitch: 0, cooldown: 0, input: null,
    crouch: false, slow: false, moving: false, markTicks: 0, markTeam: null,
    blindTicks: 0, blind: 0,
  })
  delete f.moveDebt
  delete f.blastVelocity
  f.trigger = false
  f.triggerSource = null
  f.fireQueued = false
  f.semiHeld = false
  f.pressId = 0
  if (f.player) {
    // Respawning or retreating humans keep their bought loadout and unspent grenades.
    if (!f.ammoByGun) resetRangerKit(f)
    else { refillRangerWeapons(f); ensureRangerKit(f) }
  } else if (!f.ammoByGun) {
    resetRangerKit(f)
  } else if (respawn) {
    f.respawns = (f.respawns ?? 0) + 1
    if ((f.respawns ?? 0) >= 1) {
      if (!f.botPreset || f.botPreset === 'pistol') f.botPreset = fillerPresetForSlot(f.slot ?? 0)
      applyBotPreset(f, { afterRespawn: true })
    }
    refillRangerWeapons(f)
    ensureRangerKit(f)
  } else {
    refillRangerWeapons(f)
    ensureRangerKit(f)
  }
}

function newBot(g, team, slot) {
  const c = g.camp
  const f = {
    team, slot,
    botId: c.nextBotId ?? 1,
    botPreset: null,
    respawns: 0,
    retire: false,
  }
  c.nextBotId = (c.nextBotId ?? 1) + 1
  spawn(g, f)
  campBotKit(f)
  return f
}

export function newCamp(g) {
  const camp = {
    bots: [], time: 0, tickets: [ticketStart, ticketStart], bleed: [0, 0], captures: [0, 0], eliminations: [0, 0], winner: null, shots: [], intel: [], deaths: [],
    flags: flags.map(flag => ({ ...flag, progress: 0, inside: [0, 0] })),
    grenades: [], grenadeBursts: [], nextRifleId: 1, nextFillerId: 1,
    saved: {}, buyOrders: [], nextBotId: 1,
    purses: [PURSE_PER_SLOT * TEAM_SLOTS, PURSE_PER_SLOT * TEAM_SLOTS],
    gold: [PURSE_PER_SLOT * TEAM_SLOTS, PURSE_PER_SLOT * TEAM_SLOTS],
  }
  // Install the store before spawning so collision checks see the roster.
  g.camp = camp
  for (let i = 0; i < 10; i++) {
    const f = {
      team: i % 2, slot: Math.floor(i / 2),
      botId: camp.nextBotId++,
      botPreset: null, respawns: 0, retire: false,
    }
    spawn(g, f)
    campBotKit(f)
    camp.bots.push(f)
  }
  return camp
}

function freeTeamSlot(g, team) {
  const used = new Set()
  for (const f of [...(g.party ?? []), ...(g.camp?.bots ?? [])]) {
    if (!f || f.type !== 'ranger' || (f.team ?? 0) !== team) continue
    if (Number.isInteger(f.slot)) used.add(f.slot)
  }
  for (let slot = 0; slot < 64; slot++) if (!used.has(slot)) return slot
  return used.size + 1
}

function removeCampBot(g, bot) {
  const c = g.camp
  const index = c.bots.indexOf(bot)
  if (index >= 0) c.bots.splice(index, 1)
  clearActorRangerSkills(g, rangerKey(bot))
  bot.retire = false
}

function botAtSpawn(g, bot) {
  if (!Number.isFinite(bot.a) || !Number.isFinite(bot.b)) return true
  const [a, b] = campSpawnSpot(g, bot, bot.team ?? 0, bot.slot ?? 0)
  return Math.hypot(bot.a - a, bot.b - b) <= 1.6
}

// Keep both Timberwatch sides at max(5, largest human side), counting all
// assigned human Riflemen including those waiting to respawn. Existing bots
// keep their slot identities; excess bots retire at a safe respawn.
export function reconcileCampRoster(g) {
  const c = g?.camp
  if (!c) return
  const humans = [0, 0]
  for (const p of g.party ?? []) {
    if (p && p.type === 'ranger' && (p.player ?? 0) > 0) humans[p.team === 1 ? 1 : 0]++
  }
  const target = Math.max(5, humans[0], humans[1])
  for (const team of [0, 1]) {
    const bots = c.bots.filter(b => b && b.type === 'ranger' && (b.team ?? 0) === team)
    let total = humans[team] + bots.length
    while (total < target) {
      c.bots.push(newBot(g, team, freeTeamSlot(g, team)))
      total++
    }
    markExcessBots(bots, total - target)
  }
}

export function releaseRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return
  savePlayerInventory(g, player, f)
  clearPlayerRangerSkills(g, player)
  g.party.splice(g.party.indexOf(f), 1)
  delete f.player
  f.input = f.plan = null
  // Paid human gear stays with the owner; the bot returns to its preset kit.
  campBotKit(f)
  f.retire = false
  g.camp.bots.push(f)
  reconcileCampRoster(g)
}

export function retreatRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return false
  f.trigger = false
  f.triggerSource = null
  spawn(g, f)
  return true
}

function deployRanger(g, player) {
  const c = g.camp
  if (!Number.isInteger(player) || player <= 0) return 'Choose Rifleman'
  const teal = (g.party ?? []).filter(u => u.type === 'ranger' && !u.team).length
  const red = (g.party ?? []).filter(u => u.type === 'ranger' && u.team).length
  const team = g.mode === 'journey' || teal <= red ? 0 : 1
  let index = c.bots.findIndex(u => u.team === team && !u.retire)
  if (index < 0) index = c.bots.findIndex(u => u.team === team)
  let actor
  if (index >= 0) {
    ;[actor] = c.bots.splice(index, 1)
    clearActorRangerSkills(g, rangerKey(actor))
  } else {
    actor = {
      team, slot: freeTeamSlot(g, team),
      botId: c.nextBotId ?? 1, botPreset: null, respawns: 0, retire: false,
    }
    c.nextBotId = (c.nextBotId ?? 1) + 1
    spawn(g, actor)
  }
  // Replacing a bot preserves its health and respawn delay, never its gear.
  actor.plan = null
  actor.input = null
  actor.retire = false
  actor.player = player
  const restored = restorePlayerInventory(g, player, actor)
  if (!restored) resetRangerKit(actor)
  else ensureRangerKit(actor)
  if (!actor.respawn && !(actor.hp > 0)) actor.hp = 100
  if (actor.respawn > 0) actor.hp = 0
  g.party.push(actor)
  g.phase = 'play'
  reconcileCampRoster(g)
  return undefined
}

export function campAction(g, player, kind, type, input, slot = 0, yaw, pitch, details = {}) {
  const c = g.camp
  if (c.winner !== null) return 'Battle over'
  const f = g.party.find(u => u.player === player)
  if (kind === 'deploy') {
    if (type !== 'ranger') return 'Choose Rifleman'
    if (f) return 'Redeploy first'
    return deployRanger(g, player)
  }
  if (!f) return 'Deploy first'
  if (kind === 'redeploy') return releaseRanger(g, player)
  if (kind !== 'campInput') {
    return rangerControl(g, f, {
      ...details, kind, type, slot,
      ...(Number.isFinite(yaw) ? { yaw } : {}),
      ...(Number.isFinite(pitch) ? { pitch } : {}),
    })
  }
  const result = rifleInput(f, input, c.time, g)
  if (result !== undefined) return result
  return undefined
}

export function rifleInput(f, input, time, g = null) {
  const { forward, right, yaw, pitch, fire, reload = false, jump = false, crouch = false, slow = false } = input ?? {}
  if (![forward, right, yaw, pitch].every(Number.isFinite) || Math.abs(pitch) > 1.4 ||
      Math.abs(yaw) > 2 * Math.PI || Math.abs(forward) > 1 || Math.abs(right) > 1 ||
      typeof fire !== 'boolean' || typeof reload !== 'boolean' || typeof jump !== 'boolean' ||
      typeof crouch !== 'boolean' || typeof slow !== 'boolean') return 'Invalid controls'
  const options = { launcher: worldPolicy(g).launcher }
  ensureRangerWeapon(f, options)
  // Optional control fields carried on continuous input make short taps and
  // weapon selection deterministic even between two 20 Hz simulation ticks.
  const extra = input ?? {}
  const selectRaw = extra.select ?? extra.selected ?? extra.slot ?? extra.slotKey ?? extra.weapon ??
    extra.switchTo ?? extra.equip
  if (selectRaw != null) {
    const way = typeof selectRaw === 'string' && !Number.isFinite(Number(selectRaw)) ? selectRaw : Number(selectRaw)
    if (typeof way === 'string') {
      const id = way.toLowerCase().startsWith('slot') ? Number(way.slice(4)) : null
      if (id != null) selectWeaponSlot(f, id, options)
      else selectWeaponSlotByName(f, way, options)
    } else selectWeaponSlot(f, way, options)
  }
  const cycleRaw = extra.cycle ?? extra.wheel ?? extra.cycleWeapon ?? extra.dir
  if (cycleRaw != null) cycleWeapon(f, Number(cycleRaw) < 0 ? -1 : 1, options)
  if (extra.scope === true || extra.toggleScope === true) toggleScope(f, options)
  if (selectRaw != null || cycleRaw != null || extra.scope === true || extra.toggleScope === true) {
    // Switching cancels a held trigger; explicit release events still apply below.
    f.trigger = false
    f.triggerSource = null
    f.fireQueued = false
    f.semiHeld = false
  }
  const pressed = extra.firePressed === true || extra.fireDown === true || extra.pressed === true ||
    extra.triggerDown === true || extra.triggerPressed === true || extra.down === true
  const released = extra.fireReleased === true || extra.fireUp === true || extra.released === true ||
    extra.triggerUp === true || extra.triggerReleased === true || extra.up === true
  const fill = extra.fill === true || extra.button === 'right' || extra.button === 2 || extra.mode === 'fill'
  if (pressed && !f.trigger) {
    f.trigger = true
    f.triggerSource = g ? 'input' : null
    f.triggerUntil = time + 5
    f.fireQueued = true
    f.semiHeld = false
    f.pressId = (f.pressId ?? 0) + 1
    if (f.weapon === 'shovel') f.shovelMode = fill ? 'fill' : 'dig'
  }
  if (released) {
    f.trigger = false
    f.triggerSource = null
    f.semiHeld = false
    if (g && isGrenade(f.weapon)) {
      const error = throwGrenade(g, f, f.weapon, yaw, pitch)
      if (error) return error
    }
  }
  if (fire) {
    if (!f.trigger) {
      f.trigger = true
      f.triggerSource = g ? 'input' : null
      f.triggerUntil = time + 5
      f.fireQueued = true
      f.semiHeld = false
      f.pressId = (f.pressId ?? 0) + 1
    }
    if (f.weapon === 'shovel') f.shovelMode = fill ? 'fill' : 'dig'
  } else if (f.trigger && f.triggerSource !== 'action') {
    const wasSelected = f.weapon
    f.trigger = false
    f.triggerSource = null
    f.semiHeld = false
    if (f.cooldown > 0 || f.reload > 0) f.fireQueued = false
    if (g && isGrenade(wasSelected)) {
      const error = throwGrenade(g, f, wasSelected, yaw, pitch)
      if (error) return error
    }
  }
  if (extra.throw != null && g) {
    const kind = extra.throw === true ? f.weapon : extra.throw
    const error = throwGrenade(g, f, kind, yaw, pitch)
    if (error) return error
  }
  if (extra.cancel === true || extra.cancelHold === true) {
    f.trigger = false
    f.triggerSource = null
    f.fireQueued = false
    f.semiHeld = false
    f.pressId = (f.pressId ?? 0) + 1
  }
  if (fire) f.triggerUntil = time + 5
  f.input = { forward, right, fire, reload, jump: jump || !!f.input?.jump, crouch, slow, until: time + 5 }
  f.yaw = yaw
  f.pitch = pitch
}

function selectWeaponSlotByName(f, name, options = undefined) {
  const lower = String(name).toLowerCase()
  if (['primary', '1'].includes(lower)) return selectWeaponSlot(f, 1, options)
  if (['pistol', 'sidearm', '2'].includes(lower)) return selectWeaponSlot(f, 2, options)
  if (['knife', 'melee', 'shovel', 'spade', 'spaten', '3'].includes(lower)) return selectWeaponSlot(f, 3, options)
  if (['grenade', 'flash', 'explosive', '4'].includes(lower)) return selectWeaponSlot(f, 4, options)
  return false
}

function move(g, f, c, fighters) {
  if (!f.player) return botMove(g, fighters, f)
  if (!f.input || f.input.until < c.time) {
    if (f.triggerSource === 'input') {
      f.trigger = false
      f.triggerSource = null
      f.semiHeld = false
      f.fireQueued = false
    }
    return { da: 0, db: 0, reload: false, crouch: false, slow: false }
  }
  const { forward, right, reload, jump, crouch, slow } = f.input
  f.input.jump = false
  f.input.reload = false
  const stride = (crouch ? 0.58 : 1) * (slow ? 0.52 : 1)
  const speed = 0.15 * stride / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { da: (s * forward + k * right) * speed, db: (s * right - k * forward) * speed, reload, jump, crouch, slow }
}

function travel(g, f, { da, db, jump, crouch: orderCrouch }) {
  if (jump && f.grounded) f.vz = 0.23
  f.vz -= 0.023
  if (f.crouch && !orderCrouch && topAt(g, f.a, f.b, rifleRadius, f.z + rangerHeight) <= f.z)
    f.crouch = false
  if (orderCrouch) f.crouch = true
  const profile = resolveMovementProfile(g, f)
  ;[da, db] = rifleBlastStride(f, da, db)
  const requested = Math.hypot(da, db)
  const stride = 0.15 * (f.crouch ? 0.58 : 1) * (f.slow ? 0.52 : 1)
  const budget = requested > 0 ? requested : stride
  const { ground, z } = moveBody(g, f, da, db, f.z + f.vz, rifleRadius, heightOf(f), profile,
    profile ? { budget } : undefined)
  // Follow terrain steps down without an airborne tick on the lip.
  const drop = profile ? profile.maxDown / 32 : 0.16
  f.grounded = z <= ground || (f.grounded && f.vz <= 0 && f.z - ground <= drop)
  f.z = f.grounded ? ground : z
  if (f.grounded) f.vz = 0
  f.i = f.to = worldCell(g, f.a, f.b)
}

function shoot(g, fighters, f) {
  const c = g.camp, bot = !f.player
  if ((f.blindTicks ?? 0) > 0 && bot) return
  const aim = takeWeaponShot(f, c.time, { bot })
  if (!aim) return
  for (const pellet of aim.shots) {
    const hit = traceRifle(g, fighters, f, pellet.yaw, pellet.pitch, c.shots, c.time, f.player, {
      range: aim.range, weapon: aim.weapon, melee: aim.melee,
    })
    if (!hit) continue
    const damage = rangerShotDamage(g, hit.target,
      zoneDamageFor(aim.weapon, hit.zone, aim.body))
    hit.target.hp = Math.max(0, hit.target.hp - damage)
    hit.target.hurt = c.time
    if (!hit.target.hp) {
      hit.target.respawn = respawnTicks
      const death = recordDeath(c.deaths, hit.target, c.time, hit.zone)
      if (aim.weapon) death.weapon = aim.weapon
      if (f.player) creditKill(g, hit.target, {
        player: f.player, source: 'rifle', heroVictim: true, zone: hit.zone, weapon: aim.weapon,
      })
      else if (hit.target.player) pushNotice(g, {
        kind: 'kill', source: 'rifle', team: f.team ? 1 : 0, player: 0,
        actor: (f.team ? 'Red' : 'Teal') + ' Rifleman',
        victimPlayer: hit.target.player, victim: 'Rifleman', zone: hit.zone, weapon: aim.weapon,
      })
    }
  }
}

// In mixed battles the road and lane simulations own casualties and rewards.
// Rifle fire is for duels over flags, leaving the column to towers.
export function stepRifles(g) {
  reconcileMixedFillers(g)
  const l = rifleBattle(g) ?? (g.greatwood.rifle ??= {
    time: 0, shots: [], deaths: [], nextRifleId: 1, grenades: [],
    grenadeBursts: [], fillers: [], nextFillerId: 1, saved: {}, buyOrders: [],
  })
  l.time = (l.time ?? 0) + 1
  l.shots = (l.shots ?? []).filter(s => l.time - s.time < 3)
  l.deaths = (l.deaths ?? []).filter(d => l.time - d.time < deathMemory)
  const store = l
  const trench = isTrenchworks(g)
  const teal = (g.party ?? []).filter(h => h.type === 'ranger' && !h.respawn && h.hp > 0)
  const red = trench
    ? (g.units ?? []).filter(u => u.hp > 0 && !u.structure && !u.task)
    : (g.units ?? []).filter(u => u.task === 'bearer' && u.hp > 0)
  const structures = (g.units ?? []).filter(u => u.structure && u.siege && u.hp > 0)
  for (const u of structures) { u.team = 1; u.z = 0 }
  if (trench) for (const u of red) {
    // Discard stale absolute coordinates from earlier Feldstellung saves.
    // Raiders move by route progress. Only rifle tracing needs a fixed pose.
    delete u.a
    delete u.b
    const [a, b] = position(u, g.width)
    u.a = a; u.b = b
    const floor = topAt(g, a, b, rifleRadius)
    u.z = Number.isFinite(floor) ? floor : 0
  }
  if (!trench) for (const u of red) {
    u.team = 1
    const floor = topAt(g, u.a, u.b, rifleRadius)
    u.z = Number.isFinite(floor) ? floor : 0
    u.yaw = Math.PI - (u.facing ?? 0)
    if (!u.ammoByGun) {
      u.ammoByGun = {
        ak: RIFLE.magazine, awp: WEAPONS.awp.magazine,
        pump: WEAPONS.pump.magazine, pistol: WEAPONS.pistol.magazine,
      }
      u.primary = 'ak'
      u.weapon = 'ak'
    }
    ensureRangerWeapon(u)
  }
  const redFillers = (store.fillers ?? []).filter(f => f.team === 1)
  const tealFillers = (store.fillers ?? []).filter(f => f.team === 0)
  const redTargets = [...red, ...redFillers]
  const tealTargets = [...teal, ...tealFillers]
  for (const f of teal) {
    const order = move(g, f, l, teal)
    f.slow = order.slow
    const a0 = f.a, b0 = f.b
    travel(g, f, order)
    f.moving = Math.abs(f.a - a0) + Math.abs(f.b - b0) > 1e-4
    advanceRifle(f)
    if (order.reload) startReload(f)
    const wants = !!(f.trigger || f.fireQueued)
    if (!wants) f.spray = 0
    const planning = trench && g.phase === 'plan'
    if (!wants || f.cooldown || (g.phase !== 'play' && !planning) || g.camp?.winner != null) continue
    const aim = takeWeaponShot(f, l.time)
    if (!aim) continue
    if (aim.weapon === 'shovel' && f.shovelMode === 'fill' && shovelAllowed(g)) {
      queueShovelSwing(g, f, 'fill', g.tick ?? l.time)
      continue
    }
    let shovelHit = false
    for (const pellet of aim.shots) {
      const hit = traceRifle(g, [...redTargets, ...structures], f, pellet.yaw, pellet.pitch,
        l.shots, l.time, f.player, { range: aim.range, weapon: aim.weapon, melee: aim.melee })
      if (!hit || hit.target.warded) continue
      if (aim.weapon === 'shovel') shovelHit = true
      if (hit.target.filler) {
        hurtMixedRifleTarget(g, store, hit.target,
          zoneDamageFor(aim.weapon, hit.zone, aim.body), {
            player: f.player, source: 'rifle', zone: hit.zone, weapon: aim.weapon, base: aim.body,
          })
        continue
      }
      const dealt = Math.max(1, Math.round(zoneDamageFor(aim.weapon, hit.zone, aim.body) *
        vulnFactor(hit.target)))
      hit.target.hp = Math.max(0, hit.target.hp - dealt)
      if (!hit.target.hp) {
        hit.target.killedBy = {
          player: f.player, source: 'rifle', zone: hit.zone, weapon: aim.weapon,
        }
        // Red bearers are removed by reap/cleanLane, which records their death.
      }
    }
    if (aim.weapon === 'shovel' && !shovelHit && shovelAllowed(g))
      queueShovelSwing(g, f, 'dig', g.tick ?? l.time)
  }
  if (!trench) for (const u of red) {
    if (!u.hp || u.stun > 0 || g.phase !== 'play') continue
    advanceRifle(u)
    if ((u.blindTicks ?? 0) > 0) {
      u.spray = 0
      continue
    }
    const foe = tealTargets.find(h => h.hp > 0 && !(h.respawn > 0) &&
      Math.hypot(u.a - h.a, u.b - h.b) < 12)
    if (!foe) {
      u.spray = 0
      continue
    }
    u.yaw = Math.atan2(foe.a - u.a, u.b - foe.b)
    if (u.ready > g.tick) continue
    u.pitch = Math.atan2(foe.z + 0.3 - u.z - eyeOf(u), Math.hypot(u.a - foe.a, u.b - foe.b))
    if (u.cooldown) continue
    const aim = takeWeaponShot(u, l.time, { bot: true })
    if (!aim) continue
    for (const pellet of aim.shots) {
      const hit = traceRifle(g, tealTargets, u, pellet.yaw, pellet.pitch,
        l.shots, l.time, u.player, { range: aim.range, weapon: aim.weapon, melee: aim.melee })
      if (!hit) continue
      const dealt = Math.max(1, Math.round(zoneDamageFor(aim.weapon, hit.zone, aim.body) *
        vulnFactor(hit.target)))
      if (hit.target.filler) {
        hurtMixedRifleTarget(g, store, hit.target, dealt, {
          source: 'rifle', zone: hit.zone, weapon: aim.weapon, team: 1, base: dealt,
        })
        continue
      }
      hit.target.hp = Math.max(0, hit.target.hp - dealt)
      if (!hit.target.hp) {
        recordDeath(l.deaths, hit.target, l.time, hit.zone)
        if (isGreatwood(g)) {
          hit.target.input = null
          hit.target.destination = null
          hit.target.moving = false
          greatwoodDeath(g, hit.target)
        } else hit.target.respawn = respawnTicks
        if (hit.target.player) pushNotice(g, {
          kind: 'kill', source: 'rifle', team: 1, player: 0, actor: 'Red Rifleman',
          victimPlayer: hit.target.player, victim: 'Rifleman', zone: hit.zone, weapon: aim.weapon,
        })
      }
    }
  }
  stepMixedFillers(g, store, tealTargets, redTargets, structures)
  if (trench) for (const u of red) {
    delete u.a
    delete u.b
    delete u.z
  }
  // Reconcile again so departures and scheduled bearer arrivals take effect
  // on the same tick without creating duplicate actors.
  reconcileMixedFillers(g)
}

function fillerTargetSites(g) {
  if (g.light?.sites?.length) return g.light.sites
  if (g.greatwood?.rings?.length) return g.greatwood.rings
  return []
}

function siteTile(g, site) {
  return fieldCell(site.a, site.b, g.width, boardHeight(g))
}

function chooseFillerSite(g, f, sites) {
  if (!sites.length) return null
  const n = sites.length
  const role = f.slot % 3
  if (role === 0) {
    // Contest the flag with the weakest friendly hold / most enemy pressure.
    let best = 0, score = Infinity
    for (let i = 0; i < n; i++) {
      const s = sites[i]
      const enemy = s.inside?.[1] ?? 0
      const own = s.progress ?? 0
      const cost = (f.team === 0 ? own : -own) - enemy * 2
      if (cost < score) { score = cost; best = i }
    }
    return sites[best]
  }
  if (role === 1) {
    // Defend friendly flags; fall back to the home half.
    const held = sites.filter(s => f.team === 0 ? (s.progress ?? 0) > 0 : (s.progress ?? 0) < 0)
    if (held.length) return held[f.slot % held.length]
    return sites[f.team === 0 ? n - 1 : 0]
  }
  // Flankers target an off-centre flag.
  return sites[(f.slot + 1) % n]
}

function stepMixedFillers(g, store, tealTargets, redTargets, structures) {
  if (!store.fillers?.length || g.phase !== 'play') return
  const l = store
  const sites = fillerTargetSites(g)
  const allTargets = [...tealTargets, ...redTargets]
  for (const f of [...store.fillers]) {
    if (!f || !store.fillers.includes(f)) continue
    if (f.respawn > 0) {
      if (!--f.respawn) {
        if (f.retire) {
          store.fillers = store.fillers.filter(u => u !== f)
          continue
        }
        const pos = mixedSpawnPosition(g, f.team, f.slot, store, f)
        f.a = pos.a; f.b = pos.b; f.z = pos.z; f.i = pos.i; f.to = pos.to
        f.hp = 100
        f.blindTicks = 0; f.blind = 0
        f.respawns = (f.respawns ?? 0) + 1
        f.botPreset = f.botPreset && f.botPreset !== 'pistol' ? f.botPreset : fillerPresetForSlot(f.slot)
        applyBotPreset(f, { afterRespawn: true })
        refillRangerWeapons(f)
      }
      continue
    }
    if (!(f.hp > 0)) {
      f.hp = 0
      if (!f.respawn) f.respawn = respawnTicks
      continue
    }

    advanceRifle(f)
    const targets = f.team === 0 ? redTargets : tealTargets
    let enemy = null
    if ((f.blindTicks ?? 0) <= 0) {
      let best = Infinity
      for (const u of targets) {
        if (!u || !(u.hp > 0) || u.respawn || u.team === f.team) continue
        const d = Math.hypot(u.a - f.a, u.b - f.b)
        if (d > 14 || d >= best) continue
        if (!visible(g, f, u)) continue
        enemy = u
        best = d
      }
    }
    let moved = false
    const site = chooseFillerSite(g, f, sites)
    if (site) {
      const goalTile = siteTile(g, site)
      const paths = walkRoute(g, goalTile, g.towers ?? [], true)
      let next = Number.isInteger(f.i) ? paths[f.i] : -1
      if (!(next >= 0)) {
        const [a, b] = closestGround(paths, f, f.a, f.b, g)
        f.a = a; f.b = b
        f.i = fieldCell(a, b, g.width, boardHeight(g)) ?? f.i
        next = paths[f.i]
      }
      const near = Math.hypot(f.a - site.a, f.b - site.b) <= radius - 0.35
      if (!near) {
        let point
        if (next >= 0 && next !== f.i) point = [x(next, g.width), y(next, g.width)]
        else point = [site.a, site.b]
        const dx = point[0] - f.a, dy = point[1] - f.b
        const d = Math.hypot(dx, dy)
        if (d > 1e-4) {
          const speed = Math.min(d, 0.095)
          const a0 = f.a, b0 = f.b
          slide(g, paths, f, f.a + dx / d * speed, f.b + dy / d * speed)
          moved = Math.hypot(f.a - a0, f.b - b0) > 1e-4
          f.i = fieldCell(f.a, f.b, g.width, boardHeight(g)) ?? f.i
          f.to = Number.isInteger(next) && next >= 0 ? next : f.i
          const ground = topAt(g, f.a, f.b, rifleRadius)
          if (Number.isFinite(ground)) f.z = ground
          if (!enemy) f.yaw = Math.atan2(dx, -dy)
        }
      }
    }
    f.moving = moved
    if (enemy) {
      const dx = enemy.a - f.a, dy = enemy.b - f.b
      const d = Math.hypot(dx, dy)
      f.yaw = Math.atan2(dx, -dy)
      const targetZ = enemy.z != null ? enemy.z + (enemy.crouch ? 0.24 : heightOf(enemy) * 0.55) : 0.3
      f.pitch = Math.max(-1.3, Math.min(1.3, Math.atan2(targetZ - f.z - eyeOf(f), Math.max(0.05, d))))
      if (!f.cooldown && !f.reload) {
        const aim = takeWeaponShot(f, l.time ?? g.tick, { bot: true })
        if (aim) {
          for (const pellet of aim.shots) {
            const hit = traceRifle(g, targets, f, pellet.yaw, pellet.pitch,
              l.shots, l.time, 0, { range: aim.range, weapon: aim.weapon, melee: aim.melee })
            if (!hit) continue
            const raw = zoneDamageFor(aim.weapon, hit.zone, aim.body)
            if (hit.target.filler) {
              hurtMixedRifleTarget(g, store, hit.target, raw, {
                source: 'rifle', zone: hit.zone, weapon: aim.weapon, team: f.team, base: raw,
              })
            } else if (hit.target.type === 'ranger') {
              const dealt = Math.max(1, Math.round(raw * vulnFactor(hit.target)))
              hit.target.hp = Math.max(0, hit.target.hp - dealt)
              hit.target.hurt = l.time
              if (!hit.target.hp) {
                recordDeath(l.deaths, hit.target, l.time, hit.zone)
                if (isGreatwood(g)) {
                  hit.target.input = null
                  hit.target.destination = null
                  hit.target.moving = false
                  greatwoodDeath(g, hit.target)
                } else hit.target.respawn = respawnTicks
                if (hit.target.player) pushNotice(g, {
                  kind: 'kill', source: 'rifle', team: 1, player: 0,
                  actor: f.team ? 'Red Rifleman' : 'Teal Rifleman',
                  victimPlayer: hit.target.player, victim: 'Rifleman', zone: hit.zone, weapon: aim.weapon,
                })
              }
            } else if (hit.target.task === 'bearer' || hit.target.structure) {
              const dealt = Math.max(1, Math.round(raw * vulnFactor(hit.target)))
              hit.target.hp = Math.max(0, hit.target.hp - dealt)
              if (!hit.target.hp) hit.target.killedBy = {
                player: 0, source: 'rifle', zone: hit.zone, weapon: aim.weapon,
              }
            }
          }
        }
      }
    } else if (f.ammo != null && f.ammo <= 0 && !f.reload) startReload(f)
  }
}

// Keep shared team intel: spotted enemies are refreshed every tick, last-known
// positions linger as lost contact, and the dead drop off both lists.
function updateIntel(g, c, fighters) {
  const spotted = new Map()
  for (const viewer of fighters) {
    if (!viewer.hp) continue
    for (const enemy of fighters) {
      if (!enemy.hp || enemy.team === viewer.team) continue
      const key = viewer.team + ':' + enemy.slot
      if (!spotted.has(key) && visible(g, viewer, enemy, sight)) spotted.set(key, enemy)
    }
  }
  // A mark keeps its targets on the marking team's map even behind cover.
  for (const enemy of fighters) {
    if (!enemy.hp || !((enemy.markTicks ?? 0) > 0)) continue
    const team = enemy.markTeam ?? (1 - enemy.team)
    if (team === enemy.team) continue
    spotted.set(team + ':' + enemy.slot, enemy)
  }
  c.intel = c.intel.filter(e => {
    const target = fighters.find(u => u.team === 1 - e.team && u.slot === e.slot)
    return target?.hp && (c.time - e.time <= contactMemory ||
      (target.markTicks ?? 0) > 0 && target.markTeam === e.team)
  })
  for (const e of c.intel) e.marked = false
  for (const [key, enemy] of spotted) {
    const [team, slot] = key.split(':')
    let e = c.intel.find(u => u.team + ':' + u.slot === key)
    if (!e) c.intel.push(e = {
      team: Number(team), slot: enemy.slot,
      a: enemy.a, b: enemy.b, z: enemy.z, time: c.time,
    })
    else {
      e.a = enemy.a
      e.b = enemy.b
      e.z = enemy.z
      e.time = c.time
    }
    e.marked = (enemy.markTicks ?? 0) > 0 && enemy.markTeam === Number(team)
  }
}

export function stepCamp(g) {
  const c = g.camp
  // The battle begins when the first Rifleman deploys, not while the deployment
  // dialog is still open and the match could end before anyone joins.
  if (c.winner !== null || g.phase !== 'play') return
  reconcileCampRoster(g)
  const fighters = [...g.party, ...c.bots]
  c.time++
  g.tick++
  c.intel ??= []
  c.deaths ??= []
  c.shots = c.shots.filter(s => c.time - s.time < 3)
  c.deaths = c.deaths.filter(d => c.time - d.time < deathMemory)
  const shooting = []
  for (const f of [...fighters]) {
    if (f.respawn) {
      if (!--f.respawn) {
        if (f.retire && c.bots.includes(f)) {
          removeCampBot(g, f)
          continue
        }
        spawn(g, f, { respawn: true })
      }
      continue
    }
    // Break contact to recover. Humans and bots follow the same rule.
    if (f.hp < 100 && c.time - f.hurt >= 60) f.hp++
    const order = move(g, f, c, fighters)
    f.slow = !!order.slow
    const a0 = f.a, b0 = f.b
    travel(g, f, order)
    f.moving = Math.abs(f.a - a0) + Math.abs(f.b - b0) > 1e-4
    advanceRifle(f)
    if (order.reload) startReload(f)
    const wantsFire = f.player ? !!(f.trigger || f.fireQueued) : !!(order.fire && (f.blindTicks ?? 0) <= 0)
    if (!wantsFire) f.spray = 0
    if (wantsFire) shooting.push(f)
  }
  stepRifleSkills(g)
  for (const f of shooting) {
    if (!f.hp || f.respawn) continue
    shoot(g, fighters, f)
  }
  updateIntel(g, c, fighters)
  const controlled = [0, 0]
  for (const flag of c.flags) {
    flag.inside = [0, 0]
    for (const f of fighters)
      if (f.type === 'ranger' && f.hp && Math.hypot(f.a - flag.a, f.b - flag.b) <= radius) flag.inside[f.team]++
    const lead = flag.inside[0] - flag.inside[1]
    const before = flagOwner(flag)
    flag.progress = Math.max(-capture, Math.min(capture, flag.progress + Math.sign(lead)))
    const owner = flagOwner(flag)
    if (owner !== null && owner !== before) {
      c.captures ??= [0, 0]
      c.captures[owner]++
      pushNotice(g, { kind: 'flag', team: owner, flag: flag.id })
    }
    if (owner !== null && !contested(flag)) {
      controlled[owner]++
      c.bleed[1 - owner]++
    }
  }
  // Every death costs its team one ticket, whether from rifle fire or a grenade.
  for (const d of c.deaths) {
    if (d.time !== c.time) continue
    const team = d.team
    c.eliminations ??= [0, 0]
    c.eliminations[1 - team]++
    c.tickets[team] = Math.max(0, c.tickets[team] - deathTicket)
  }
  // Each uncontested held flag bleeds one enemy ticket per second.
  for (const team of [0, 1]) {
    if (c.tickets[team] <= 0) {
      c.bleed[team] = 0
      continue
    }
    while (c.bleed[team] >= bleedTicks && c.tickets[team] > 0) {
      c.tickets[team]--
      c.bleed[team] -= bleedTicks
    }
    if (c.tickets[team] <= 0) c.bleed[team] = 0
  }
  const empty = c.tickets.map(n => n <= 0)
  if (empty[0] || empty[1]) {
    if (!empty[0] || !empty[1]) c.winner = empty[0] ? 1 : 0
    // Both pools emptied together: the side holding more flags takes it.
    // If flags are level too, keep playing until the next flag lead.
    else if (controlled[0] !== controlled[1]) c.winner = controlled[0] > controlled[1] ? 0 : 1
  }
}
