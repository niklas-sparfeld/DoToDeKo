import { cell, treeAt, elevationAt, areaOf, W } from './world.js'
import { deckHeight, structure } from './config.js'

// Positions and heights are in shared map tiles. The active frontier is always on the left.
export const flagA = 15, flagB = 10, radius = 2.4, target = 600, capture = 60
export const rangerEye = 0.53, rangerHeight = 0.66
export const cover = []
for (const side of [-1, 1]) {
  for (const flank of [-1, 1]) {
    cover.push({ kind: 'tent', a: 15 + side * 4, b: 10 + flank * 5, w: 3, d: 3, h: 1.36 })
    cover.push({ kind: 'wall', a: 15 + side * 7, b: 10 + flank * 4, w: 0.46, d: 4, h: 0.88 })
    cover.push({ kind: 'crate', a: 15 + side * 2, b: 10 + flank * 3, w: 1, d: 1, h: 0.68 })
  }
  cover.push({ kind: 'wall', a: 15, b: 10 + side * 6, w: 3, d: 0.46, h: 0.88 })
}

// A tent has a stepped roof rising toward its ridge. The renderer uses the same profile.
export const roof = offset => 1.36 - Math.min(7, Math.floor(Math.abs(offset) * 5)) * 0.15
export function campHeight(a, b) {
  for (const o of cover) {
    if (Math.abs(o.a - a) > o.w / 2 || Math.abs(o.b - b) > o.d / 2) continue
    return o.kind === 'tent' ? roof(b - o.b) : o.h
  }
  return 0
}

export function surface(g, a, b) {
  const i = cell(a, b, g.width)
  if (i == null || treeAt(g, i)) return Infinity
  if (areaOf(g, i) === 'camp') return campHeight(a - Math.floor((a + 0.5) / W) * W, b)
  const base = elevationAt(g, i)
  const t = g.towers.find(t => t.i === i)
  if (t) {
    const h = structure(t) === 'deck' ? deckHeight : structure(t) === 'rune' ? 0.24 : 1.4
    return base + h * (t.building ? 0.4 : 1)
  }
  const building = g.allies.find(u => u.structure && u.i === i)
  if (building) return building.structure === 'Nexus' ? 1.35 : 1.63
  return base
}

function spawn(g, f) {
  const sign = f.team ? -1 : 1
  const a = flagA + 10 * sign, b = flagB + [0, -1.5, 1.5, -0.75, 0.75][f.slot] * sign
  const i = cell(a, b, g.width)
  Object.assign(f, {
    type: 'ranger', used: 0, active: true, a, b, i, to: i, z: 0, vz: 0, grounded: true,
    hp: 100, respawn: 0, yaw: -sign * Math.PI / 2, pitch: 0, cooldown: 0, input: null,
  })
}

export function newCamp(g) {
  const bots = Array.from({ length: 10 }, (_, i) => {
    const f = { team: i % 2, slot: Math.floor(i / 2) }
    spawn(g, f)
    return f
  })
  return { bots, time: 0, score: [0, 0], flag: 0, winner: null, shots: [], inside: [0, 0] }
}

export function releaseRanger(g, player) {
  const f = g.party.find(u => u.player === player && u.type === 'ranger')
  if (!f) return
  g.party.splice(g.party.indexOf(f), 1)
  delete f.player
  f.input = null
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

function botMove(c, fighters, f) {
  const sign = f.team ? -1 : 1
  const angle = f.slot * 1.257 + c.time * 0.008
  const da = flagA + 1.6 * Math.cos(angle) * sign - f.a
  const db = flagB - 1.6 * Math.sin(angle) * sign - f.b
  const length = Math.max(0.6, Math.hypot(da, db))
  let enemy, range = 11
  for (const u of fighters) {
    if (u.team === f.team || !u.hp) continue
    const d = Math.hypot(f.a - u.a, f.b - u.b)
    if (d < range) {
      range = d
      enemy = u
    }
  }
  f.yaw = enemy ? Math.atan2(enemy.a - f.a, f.b - enemy.b) : Math.atan2(da, -db)
  f.pitch = enemy ? Math.atan2(enemy.z - f.z - 0.08, range) : 0
  return { da: da / length * 0.1, db: db / length * 0.1, fire: !!enemy }
}

function move(f, c, fighters) {
  if (!f.player) return botMove(c, fighters, f)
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
  if (!hit.hp) hit.respawn = 80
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
    const order = move(f, c, fighters)
    travel(g, f, order)
    if (f.cooldown) f.cooldown--
    if (order.fire && !f.cooldown) shooting.push(f)
  }
  for (const f of shooting) shoot(g, fighters, f)
  c.inside = [0, 0]
  for (const f of fighters)
    if (f.hp && Math.hypot(f.a - flagA, f.b - flagB) <= radius) c.inside[f.team]++
  const lead = c.inside[0] - c.inside[1]
  c.flag = Math.max(-capture, Math.min(capture, c.flag + Math.sign(lead)))
  if (Math.abs(c.flag) === capture && (lead || !c.inside[0])) {
    const team = c.flag > 0 ? 0 : 1
    if (++c.score[team] >= target) c.winner = team
  }
}
