import { moveBody, topAt } from './voxel-world.js'
import { botMove, botSkills } from './camp-ai.js'
import { cell, worldCell, isGreatwood } from './world.js'
import { greatwoodDeath } from './greatwood.js'
import { creditKill } from './stats.js'
import { pushNotice } from './notices.js'
import { vulnFactor } from './combat.js'
import {
  flags, flagOwner, contested, radius, capture, respawnTicks, rifleRadius,
  ticketStart, bleedTicks, deathTicket, recordDeath,
  eyeOf, heightOf, rangerHeight, visible, sight, contactMemory, deathMemory,
} from './camp-map.js'
import {
  ensureRangerKit, resetRangerKit, clearPlayerRangerSkills, clearActorRangerSkills, rangerKey,
  rangerSkill, rangerShotDamage, normalizeRangerSkills, stepRifleSkills,
} from './rifle-skills.js'
import {
  RIFLE, ensureRangerWeapon, resetRangerWeapon, startReload, advanceRifle,
  takeRifleShot, traceRifle, zoneDamage,
} from './rifle.js'
export { capture, ticketStart, respawnTicks } from './camp-map.js'
export { normalizeRangerSkills } from './rifle-skills.js'

function spawn(g, f) {
  const sign = f.team ? -1 : 1
  const a = 30.5 + 25.5 * sign, b = 10 + [0, -3, 3, -1.5, 1.5][f.slot] * sign
  const i = cell(a, b, g.width)
  Object.assign(f, {
    type: 'ranger', used: 0, active: true, a, b, i, to: i, z: topAt(g, a, b, rifleRadius), vz: 0, grounded: true,
    hp: 100, respawn: 0, hurt: null, plan: null, yaw: -sign * Math.PI / 2, pitch: 0, cooldown: 0, input: null,
    crouch: false, slow: false, moving: false, markTicks: 0, markTeam: null,
  })
  resetRangerWeapon(f)
  ensureRangerKit(f)
}

export function newCamp(g) {
  const bots = Array.from({ length: 10 }, (_, i) => {
    const f = { team: i % 2, slot: Math.floor(i / 2) }
    spawn(g, f)
    resetRangerKit(f)
    return f
  })
  return {
    bots, time: 0, tickets: [ticketStart, ticketStart], bleed: [0, 0], winner: null, shots: [], intel: [], deaths: [],
    flags: flags.map(flag => ({ ...flag, progress: 0, inside: [0, 0] })),
    mines: [], grenades: [], grenadeBursts: [], nextRifleId: 1,
  }
}

export function releaseRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return
  clearPlayerRangerSkills(g, player)
  g.party.splice(g.party.indexOf(f), 1)
  delete f.player
  f.input = f.plan = null
  resetRangerKit(f)
  g.camp.bots.push(f)
}

export function retreatRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return false
  spawn(g, f)
  return true
}

export function campAction(g, player, kind, type, input, slot = 0, yaw = 0, pitch = 0) {
  const c = g.camp
  if (c.winner !== null) return 'Battle over'
  const f = g.party.find(u => u.player === player)
  if (kind === 'deploy') {
    if (!Number.isInteger(player) || player <= 0 || type !== 'ranger') return 'Choose Rifleman'
    if (f) return 'Redeploy first'
    const teal = g.party.filter(u => !u.team).length
    const team = g.mode === 'journey' || teal * 2 <= g.party.length ? 0 : 1
    let index = c.bots.findIndex(u => u.team === team && u.hp > 0)
    if (index < 0) index = c.bots.findIndex(u => u.team === team)
    if (index < 0) return 'Squad full'
    const [actor] = c.bots.splice(index, 1)
    if (!actor.hp || actor.respawn) spawn(g, actor)
    clearActorRangerSkills(g, rangerKey(actor))
    resetRangerKit(actor)
    actor.plan = null
    actor.player = player
    g.party.push(actor)
    g.phase = 'play'
    return
  }
  if (!f) return 'Deploy first'
  if (kind === 'redeploy') return releaseRanger(g, player)
  if (kind === 'rangerSkill') return rangerSkill(g, f, slot, yaw, pitch)
  if (kind !== 'campInput') return 'Rifleman controls only'
  return rifleInput(f, input, c.time)
}

export function rifleInput(f, input, time) {
  const { forward, right, yaw, pitch, fire, reload = false, jump = false, crouch = false, slow = false } = input ?? {}
  if (![forward, right, yaw, pitch].every(Number.isFinite) || Math.abs(pitch) > 1.4 ||
      Math.abs(yaw) > 2 * Math.PI || Math.abs(forward) > 1 || Math.abs(right) > 1 ||
      typeof fire !== 'boolean' || typeof reload !== 'boolean' || typeof jump !== 'boolean' ||
      typeof crouch !== 'boolean' || typeof slow !== 'boolean') return 'Invalid controls'
  f.input = { forward, right, fire, reload, jump: jump || !!f.input?.jump, crouch, slow, until: time + 5 }
  f.yaw = yaw
  f.pitch = pitch
}

function move(g, f, c, fighters) {
  if (!f.player) return botMove(g, fighters, f)
  if (!f.input || f.input.until < c.time)
    return { da: 0, db: 0, fire: false, reload: false, crouch: false, slow: false }
  const { forward, right, fire, reload, jump, crouch, slow } = f.input
  f.input.jump = false
  const stride = (crouch ? 0.58 : 1) * (slow ? 0.52 : 1)
  const speed = 0.15 * stride / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { da: (s * forward + k * right) * speed, db: (s * right - k * forward) * speed, fire, reload, jump, crouch, slow }
}

function travel(g, f, { da, db, jump, crouch: orderCrouch }) {
  if (jump && f.grounded) f.vz = 0.23
  f.vz -= 0.023
  if (f.crouch && !orderCrouch && topAt(g, f.a, f.b, rifleRadius, f.z + rangerHeight) <= f.z)
    f.crouch = false
  if (orderCrouch) f.crouch = true
  const { ground, z } = moveBody(g, f, da, db, f.z + f.vz, rifleRadius, heightOf(f))
  // Follow terrain steps down without an airborne tick on the lip.
  f.grounded = z <= ground || (f.grounded && f.vz <= 0 && f.z - ground <= 0.16)
  f.z = f.grounded ? ground : z
  if (f.grounded) f.vz = 0
  f.i = f.to = worldCell(g, f.a, f.b)
}

function shoot(g, fighters, f) {
  const c = g.camp, bot = !f.player
  const aim = takeRifleShot(f, c.time, { bot })
  if (!aim) return
  const hit = traceRifle(g, fighters, f, aim.yaw, aim.pitch, c.shots, c.time, f.player)
  if (!hit) return
  const damage = rangerShotDamage(g, hit.target, zoneDamage(hit.zone, bot ? RIFLE.botBody : RIFLE.body))
  hit.target.hp = Math.max(0, hit.target.hp - damage)
  hit.target.hurt = c.time
  if (!hit.target.hp) {
    hit.target.respawn = respawnTicks
    recordDeath(c.deaths, hit.target, c.time, hit.zone)
    if (f.player) creditKill(g, hit.target, { player: f.player, source: 'rifle', heroVictim: true, zone: hit.zone })
    else if (hit.target.player) pushNotice(g, {
      kind: 'kill', source: 'rifle', team: f.team ? 1 : 0, player: 0,
      actor: (f.team ? 'Red' : 'Teal') + ' Rifleman',
      victimPlayer: hit.target.player, victim: 'Rifleman', zone: hit.zone,
    })
  }
}

// In mixed battles the road and lane simulations own casualties and rewards.
// Rifle fire is for duels over flags, leaving the column to towers.
export function stepRifles(g) {
  const l = g.light ?? (g.greatwood.rifle ??= { time: 0, shots: [], deaths: [], nextRifleId: 1, mines: [], grenades: [], grenadeBursts: [] })
  l.time = (l.time ?? 0) + 1
  l.shots = (l.shots ?? []).filter(s => l.time - s.time < 3)
  l.deaths = (l.deaths ?? []).filter(d => l.time - d.time < deathMemory)
  const teal = g.party.filter(h => h.type === 'ranger' && !h.respawn && h.hp > 0)
  const red = g.units.filter(u => u.task === 'bearer' && u.hp > 0)
  const structures = g.units.filter(u => u.structure && u.siege && u.hp > 0)
  for (const u of structures) { u.team = 1; u.z = 0 }
  for (const u of red) {
    u.team = 1
    const floor = topAt(g, u.a, u.b, rifleRadius)
    u.z = Number.isFinite(floor) ? floor : 0
    u.yaw = Math.PI - (u.facing ?? 0)
    ensureRangerWeapon(u)
  }
  for (const f of teal) {
    const order = move(g, f, l, teal)
    f.slow = order.slow
    const a0 = f.a, b0 = f.b
    travel(g, f, order)
    f.moving = Math.abs(f.a - a0) + Math.abs(f.b - b0) > 1e-4
    advanceRifle(f)
    if (order.reload) startReload(f)
    if (!order.fire) f.spray = 0
    if (!order.fire || f.cooldown || g.phase !== 'play') continue
    const aim = takeRifleShot(f, l.time)
    if (!aim) continue
    const hit = traceRifle(g, [...red, ...structures], f, aim.yaw, aim.pitch, l.shots, l.time, f.player)
    if (!hit || hit.target.warded) continue
    const dealt = Math.max(1, Math.round(zoneDamage(hit.zone, RIFLE.body) * vulnFactor(hit.target)))
    hit.target.hp = Math.max(0, hit.target.hp - dealt)
    if (!hit.target.hp) {
      hit.target.killedBy = { player: f.player, source: 'rifle', zone: hit.zone }
      // Red bearers are removed by reap/cleanLane, which records their death.
    }
  }
  for (const u of red) {
    if (!u.hp || u.stun > 0 || g.phase !== 'play') continue
    advanceRifle(u)
    const foe = teal.find(h => h.hp && Math.hypot(u.a - h.a, u.b - h.b) < 12)
    if (!foe) {
      u.spray = 0
      continue
    }
    u.yaw = Math.atan2(foe.a - u.a, u.b - foe.b)
    if (u.ready > g.tick) continue
    u.pitch = Math.atan2(foe.z + 0.3 - u.z - eyeOf(u), Math.hypot(u.a - foe.a, u.b - foe.b))
    if (u.cooldown) continue
    const aim = takeRifleShot(u, l.time, { bot: true })
    if (!aim) continue
    const hit = traceRifle(g, teal, u, aim.yaw, aim.pitch, l.shots, l.time, u.player)
    if (!hit) continue
    const dealt = Math.max(1, Math.round(zoneDamage(hit.zone, RIFLE.botBody) * vulnFactor(hit.target)))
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
        victimPlayer: hit.target.player, victim: 'Rifleman', zone: hit.zone,
      })
    }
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
  const fighters = [...g.party, ...c.bots]
  c.time++
  g.tick++
  c.intel ??= []
  c.deaths ??= []
  c.shots = c.shots.filter(s => c.time - s.time < 3)
  c.deaths = c.deaths.filter(d => c.time - d.time < deathMemory)
  const shooting = []
  for (const f of fighters) {
    if (f.respawn) {
      if (!--f.respawn) spawn(g, f)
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
    if (!order.fire) f.spray = 0
    if (order.fire) shooting.push(f)
  }
  stepRifleSkills(g)
  botSkills(g, fighters)
  for (const f of shooting) shoot(g, fighters, f)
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
    if (owner !== null && owner !== before) pushNotice(g, { kind: 'flag', team: owner, flag: flag.id })
    if (owner !== null && !contested(flag)) {
      controlled[owner]++
      c.bleed[1 - owner]++
    }
  }
  // Every death costs its team one ticket, whether from rifle fire or a mine.
  for (const d of c.deaths) {
    if (d.time !== c.time) continue
    const team = d.team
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

