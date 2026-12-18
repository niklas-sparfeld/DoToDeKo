import { moveBody, raycast, topAt } from './voxel-world.js'
import { botMove, botSkills } from './camp-ai.js'
import { cell, worldCell } from './world.js'
import { creditKill } from './stats.js'
import { vulnFactor } from './combat.js'
import {
  flags, flagOwner, contested, radius, target, capture, respawnTicks, rifleRadius,
  eyeOf, heightOf, rangerHeight, visible, sight, contactMemory, deathMemory,
} from './camp-map.js'
import {
  ensureRangerKit, resetRangerKit, clearPlayerRangerSkills, clearActorRangerSkills, rangerKey,
  rangerSkill, rangerShotDamage, normalizeRangerSkills, stepRifleSkills,
} from './rifle-skills.js'
export { capture, target, respawnTicks } from './camp-map.js'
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
    bots, time: 0, score: [0, 0], winner: null, shots: [], intel: [], deaths: [],
    flags: flags.map(flag => ({ ...flag, progress: 0, inside: [0, 0] })),
    mines: [], flares: [], flareBursts: [], nextRifleId: 1,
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
  const { forward, right, yaw, pitch, fire, jump = false, crouch = false, slow = false } = input ?? {}
  if (![forward, right, yaw, pitch].every(Number.isFinite) || Math.abs(pitch) > 1.4 ||
      Math.abs(yaw) > 2 * Math.PI || Math.abs(forward) > 1 || Math.abs(right) > 1 ||
      typeof fire !== 'boolean' || typeof jump !== 'boolean' ||
      typeof crouch !== 'boolean' || typeof slow !== 'boolean') return 'Invalid controls'
  f.input = { forward, right, fire, jump: jump || !!f.input?.jump, crouch, slow, until: time + 5 }
  f.yaw = yaw
  f.pitch = pitch
}

function move(g, f, c, fighters) {
  if (!f.player) return botMove(g, fighters, f)
  if (!f.input || f.input.until < c.time)
    return { da: 0, db: 0, fire: false, crouch: false, slow: false }
  const { forward, right, fire, jump, crouch, slow } = f.input
  f.input.jump = false
  const stride = (crouch ? 0.58 : 1) * (slow ? 0.52 : 1)
  const speed = 0.15 * stride / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { da: (s * forward + k * right) * speed, db: (s * right - k * forward) * speed, fire, jump, crouch, slow }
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
  const roll = Math.abs(Math.sin(c.time * 42.37 + f.slot * 83 + f.team * 9))
  f.cooldown = bot ? 19 + Math.floor(roll * 12) : 9
  let yaw = f.yaw, pitch = f.pitch
  if (bot) yaw += (roll - 0.6) * 0.18
  else {
    // Standing grounded shots are true. Moving, walking and airborne shots sway the
    // muzzle; crouching steadies it most and slow walking next.
    const spread = !f.grounded ? 0.07 : f.moving ? (f.crouch ? 0.004 : f.slow ? 0.018 : 0.05) : 0
    if (spread) {
      yaw += (roll - 0.5) * 2 * spread
      pitch += Math.sin(c.time * 57.13 + f.slot * 31 + f.team * 5) * spread * 0.5
    }
  }
  const hit = trace(g, fighters, f, yaw, pitch, c)
  if (!hit) return
  hit.hp = Math.max(0, hit.hp - rangerShotDamage(g, hit, bot ? 17 : 40))
  hit.hurt = c.time
  if (!hit.hp) {
    hit.respawn = respawnTicks
    c.deaths.push({ a: hit.a, b: hit.b, team: hit.team, slot: hit.slot, time: c.time })
    if (f.player) creditKill(g, hit, { player: f.player, source: 'self', heroVictim: true })
  }
}

// Compare the first hostile body entry with the first world obstruction.
function trace(g, fighters, f, yaw, pitch, c) {
  const da = Math.sin(yaw), db = -Math.cos(yaw), slope = Math.tan(pitch)
  const start = f.z + eyeOf(f)
  let hit, range = 24
  for (const u of fighters) {
    if (!u.hp || f.team === u.team) continue
    const a = u.a - f.a, b = u.b - f.b
    const along = da * a + db * b, side = a * db - b * da
    if (Math.abs(side) > rifleRadius) continue
    const half = Math.sqrt(rifleRadius ** 2 - side ** 2)
    let entry = Math.max(0, along - half), exit = along + half
    if (slope) {
      const foot = (u.z - start) / slope, head = (u.z + heightOf(u) - start) / slope
      entry = Math.max(entry, Math.min(foot, head))
      exit = Math.min(exit, Math.max(foot, head))
    } else if (start < u.z || start > u.z + heightOf(u)) continue
    if (entry > exit || entry >= range) continue
    hit = u
    range = entry
  }
  const obstruction = raycast(g, { a: f.a, b: f.b, z: start },
    { a: f.a + range * da, b: f.b + range * db, z: start + range * slope })
  if (obstruction < 1) {
    range *= obstruction
    hit = null
  }
  c.shots.push({ from: [f.a, start, f.b], to: [f.a + range * da, start + range * slope, f.b + range * db],
    team: f.team, time: c.time, player: f.player, hit: !!hit })
  return hit
}

// In mixed battles the road and lane simulations own casualties and rewards.
// Rifle fire is for duels over flags, leaving the column to towers.
export function stepRifles(g) {
  const l = g.light
  l.time = (l.time ?? 0) + 1
  l.shots = (l.shots ?? []).filter(s => l.time - s.time < 3)
  const teal = g.party.filter(h => h.type === 'ranger' && !h.respawn && h.hp > 0)
  const red = g.units.filter(u => u.task === 'bearer' && u.hp > 0)
  for (const u of red) {
    u.team = 1
    const floor = topAt(g, u.a, u.b, rifleRadius)
    u.z = Number.isFinite(floor) ? floor : 0
    u.yaw = Math.PI - (u.facing ?? 0)
  }
  for (const f of teal) {
    const order = move(g, f, l, teal)
    f.slow = order.slow
    travel(g, f, order)
    if (f.cooldown) f.cooldown--
    if (!order.fire || f.cooldown || g.phase !== 'play') continue
    f.cooldown = 9
    const hit = trace(g, red, f, f.yaw, f.pitch, l)
    if (!hit) continue
    hit.hp = Math.max(0, hit.hp - Math.max(1, Math.round(40 * vulnFactor(hit))))
    if (!hit.hp) hit.killedBy = { player: f.player, source: 'self' }
  }
  for (const u of red) {
    if (!u.hp || u.stun > 0 || g.phase !== 'play') continue
    const foe = teal.find(h => h.hp && Math.hypot(u.a - h.a, u.b - h.b) < 12)
    if (!foe) continue
    u.yaw = Math.atan2(foe.a - u.a, u.b - foe.b)
    if (u.ready > g.tick) continue
    u.ready = g.tick + 25
    const pitch = Math.atan2(foe.z + 0.3 - u.z - eyeOf(u), Math.hypot(u.a - foe.a, u.b - foe.b))
    const hit = trace(g, teal, u, u.yaw, pitch, l)
    if (!hit) continue
    hit.hp = Math.max(0, hit.hp - Math.max(1, Math.round(17 * vulnFactor(hit))))
    if (!hit.hp) hit.respawn = respawnTicks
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
  // A flare keeps its targets on the marking team's map even behind cover.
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
    if (f.cooldown) f.cooldown--
    if (order.fire && !f.cooldown) shooting.push(f)
  }
  stepRifleSkills(g)
  botSkills(g, fighters)
  for (const f of shooting) shoot(g, fighters, f)
  updateIntel(g, c, fighters)
  for (const flag of c.flags) {
    flag.inside = [0, 0]
    for (const f of fighters)
      if (f.type === 'ranger' && f.hp && Math.hypot(f.a - flag.a, f.b - flag.b) <= radius) flag.inside[f.team]++
    const lead = flag.inside[0] - flag.inside[1]
    flag.progress = Math.max(-capture, Math.min(capture, flag.progress + Math.sign(lead)))
    const owner = flagOwner(flag)
    if (owner !== null && !contested(flag)) c.score[owner]++
  }
  // Red can also win by taking the whole field, even on a tied score.
  if (c.flags.every(flag => flagOwner(flag) === 1)) c.winner = 1
  else if (Math.max(...c.score) >= target && c.score[0] !== c.score[1])
    c.winner = c.score[0] > c.score[1] ? 0 : 1
}

