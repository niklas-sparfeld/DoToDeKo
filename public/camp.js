import { botMove } from './camp-ai.js'
import { cell } from './world.js'
import {
  flags, flagOwner, contested, radius, target, capture, respawnTicks, surface, rangerEye, rangerHeight,
} from './camp-map.js'
export { capture, target, respawnTicks } from './camp-map.js'

function spawn(g, f) {
  const sign = f.team ? -1 : 1
  const a = 30.5 + 25.5 * sign, b = 10 + [0, -3, 3, -1.5, 1.5][f.slot] * sign
  const i = cell(a, b, g.width)
  Object.assign(f, {
    type: 'ranger', used: 0, active: true, a, b, i, to: i, z: 0, vz: 0, grounded: true,
    hp: 100, respawn: 0, hurt: null, plan: null, yaw: -sign * Math.PI / 2, pitch: 0, cooldown: 0, input: null,
  })
}

export function newCamp(g) {
  const bots = Array.from({ length: 10 }, (_, i) => {
    const f = { team: i % 2, slot: Math.floor(i / 2) }
    spawn(g, f)
    return f
  })
  return {
    bots, time: 0, score: [0, 0], winner: null, shots: [],
    flags: flags.map(flag => ({ ...flag, progress: 0, inside: [0, 0] })),
  }
}

export function releaseRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return
  g.party.splice(g.party.indexOf(f), 1)
  delete f.player
  f.input = f.plan = null
  g.camp.bots.push(f)
}

export function retreatRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return false
  spawn(g, f)
  return true
}

export function campAction(g, player, kind, type, input) {
  const c = g.camp
  if (c.winner !== null) return 'Battle over'
  const f = g.party.find(u => u.player === player)
  if (kind === 'deploy') {
    if (!Number.isInteger(player) || player <= 0 || type !== 'ranger') return 'Choose Ranger'
    if (f) return 'Redeploy first'
    const teal = g.party.filter(u => !u.team).length
    const team = g.mode === 'journey' || teal * 2 <= g.party.length ? 0 : 1
    const index = c.bots.findIndex(u => u.team === team)
    if (index < 0) return 'Squad full'
    const [actor] = c.bots.splice(index, 1)
    actor.plan = null
    actor.player = player
    g.party.push(actor)
    g.phase = 'play'
    return
  }
  if (!f) return 'Deploy first'
  if (kind === 'redeploy') return releaseRanger(g, player)
  if (kind !== 'campInput') return 'Ranger controls only'
  const { forward, right, yaw, pitch, fire, jump = false } = input ?? {}
  if (![forward, right, yaw, pitch].every(Number.isFinite) || Math.abs(pitch) > 1.4 ||
      Math.abs(yaw) > 2 * Math.PI || Math.abs(forward) > 1 || Math.abs(right) > 1 ||
      typeof fire !== 'boolean' || typeof jump !== 'boolean') return 'Invalid controls'
  f.input = { forward, right, fire, jump: jump || !!f.input?.jump, until: c.time + 5 }
  f.yaw = yaw
  f.pitch = pitch
}

function move(g, f, c, fighters) {
  if (!f.player) return botMove(g, fighters, f)
  if (!f.input || f.input.until < c.time) return { da: 0, db: 0, fire: false }
  const { forward, right, fire, jump } = f.input
  f.input.jump = false
  const speed = 0.15 / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { da: (s * forward + k * right) * speed, db: (s * right - k * forward) * speed, fire, jump }
}

function travel(g, f, { da, db, jump }) {
  if (jump && f.grounded) f.vz = 0.23
  f.vz -= 0.023
  const z = f.z + f.vz
  const reach = Math.max(z, f.z) + (f.grounded ? 0.16 : 0)
  function floor(a, b) {
    return Math.max(surface(g, a - 0.12, b), surface(g, a + 0.12, b),
      surface(g, a, b - 0.12), surface(g, a, b + 0.12))
  }
  if (floor(f.a + da, f.b) <= reach) f.a += da
  if (floor(f.a, f.b + db) <= reach) f.b += db
  const ground = floor(f.a, f.b)
  f.grounded = z <= ground
  f.z = Math.max(z, ground)
  if (f.grounded) f.vz = 0
  f.i = f.to = cell(f.a, f.b, g.width)
}

// March a pitched ray against the same heights used for landing and against elevated bodies.
function shoot(g, fighters, f) {
  const c = g.camp, bot = !f.player
  const roll = Math.abs(Math.sin(c.time * 42.37 + f.slot * 83 + f.team * 9))
  f.cooldown = bot ? 19 + Math.floor(roll * 12) : 9
  const yaw = f.yaw + (bot ? (roll - 0.6) * 0.18 : 0)
  const da = Math.sin(yaw), db = -Math.cos(yaw), slope = Math.tan(f.pitch)
  const start = f.z + rangerEye
  let hit, range = 24
  for (const u of fighters) {
    if (!u.hp || f.team === u.team) continue
    const a = u.a - f.a, b = u.b - f.b
    const along = da * a + db * b, height = start + along * slope - u.z
    if (along <= 0 || along >= range || Math.abs(a * db - b * da) > 0.19 ||
        height < 0 || height > rangerHeight) continue
    hit = u
    range = along
  }
  for (let d = 0.06; d < range; d += 0.06) {
    if (surface(g, f.a + da * d, f.b + db * d) < start + d * slope) continue
    range = d
    hit = null
    break
  }
  c.shots.push({ from: [f.a, start - 0.06, f.b], to: [f.a + range * da, start + range * slope, f.b + range * db],
    team: f.team, time: c.time, player: f.player, hit: !!hit })
  if (!hit) return
  hit.hp = Math.max(0, hit.hp - (bot ? 17 : 40))
  hit.hurt = c.time
  if (!hit.hp) hit.respawn = respawnTicks
}

export function stepCamp(g) {
  const c = g.camp
  if (c.winner !== null || !g.party.length) return
  const fighters = [...g.party, ...c.bots]
  c.time++
  g.tick++
  c.shots = c.shots.filter(s => c.time - s.time < 3)
  const shooting = []
  for (const f of fighters) {
    if (f.respawn) {
      if (!--f.respawn) spawn(g, f)
      continue
    }
    // Break contact to recover. Humans and bots follow the same rule.
    if (f.hp < 100 && c.time - f.hurt >= 60) f.hp++
    const order = move(g, f, c, fighters)
    travel(g, f, order)
    if (f.cooldown) f.cooldown--
    if (order.fire && !f.cooldown) shooting.push(f)
  }
  for (const f of shooting) shoot(g, fighters, f)
  for (const flag of c.flags) {
    flag.inside = [0, 0]
    for (const f of fighters)
      if (f.hp && Math.hypot(f.a - flag.a, f.b - flag.b) <= radius) flag.inside[f.team]++
    const lead = flag.inside[0] - flag.inside[1]
    flag.progress = Math.max(-capture, Math.min(capture, flag.progress + Math.sign(lead)))
    const owner = flagOwner(flag)
    if (owner !== null && !contested(flag)) c.score[owner]++
  }
  // Score all three before comparing totals. An exact tie goes to the next lead.
  if (Math.max(...c.score) >= target && c.score[0] !== c.score[1])
    c.winner = c.score[0] > c.score[1] ? 0 : 1
}

