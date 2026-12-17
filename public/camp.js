// Timberwatch uses metres, with the flag at the origin and teal spawning to the south.
export const radius = 4, target = 600, capture = 60
export const cover = []
for (const side of [-1, 1]) {
  for (const flank of [-1, 1]) {
    cover.push({ kind: 'tent', x: flank * 9, z: side * 6, w: 4, d: 5 })
    cover.push({ kind: 'wall', x: flank * 6, z: side * 10, w: 5, d: 0.6 })
    cover.push({ kind: 'crate', x: flank * 4.8, z: side * 3, w: 1.6, d: 1.6 })
  }
  cover.push({ kind: 'wall', x: side * 12, z: 0, w: 0.6, d: 6 })
}

function spawn(f) {
  const sign = f.team ? -1 : 1
  Object.assign(f, {
    x: [0, -2.6, 2.6, -1.3, 1.3][f.slot] * sign, z: 14 * sign,
    hp: 100, wait: 0, yaw: f.team * Math.PI, pitch: 0, cooldown: 0, input: null,
  })
}

export function newCamp() {
  const fighters = Array.from({ length: 10 }, (_, i) => {
    const f = { team: i % 2, slot: Math.floor(i / 2), player: null }
    spawn(f)
    return f
  })
  return { fighters, time: 0, score: [0, 0], flag: 0, winner: null, shots: [], inside: [0, 0] }
}

export function campAction(g, player, kind, input) {
  const c = g.camp
  if (c.winner !== null) return 'Battle over'
  const f = c.fighters.find(u => u.player === player)
  if (kind === 'joinCamp') {
    if (f) return
    const counts = [0, 0]
    for (const u of c.fighters) if (u.player) counts[u.team]++
    const team = g.mode === 'journey' || counts[0] <= counts[1] ? 0 : 1
    const bot = c.fighters.find(u => !u.player && u.team === team)
    if (!bot) return 'Squad full'
    bot.player = player
    return
  }
  if (!f || kind !== 'campInput') return 'Join the battle first'
  const { forward, right, yaw, pitch, fire } = input ?? {}
  if (![forward, right, yaw, pitch].every(Number.isFinite) || Math.abs(pitch) > 1.4 ||
      Math.abs(yaw) > 2 * Math.PI || Math.abs(forward) > 1 || Math.abs(right) > 1 ||
      typeof fire !== 'boolean') return 'Invalid controls'
  f.input = { forward, right, fire, until: c.time + 5 }
  f.yaw = yaw
  f.pitch = pitch
}

function open(x, z) {
  return Math.abs(x) < 14 && Math.abs(z) < 16 &&
    !cover.some(o => Math.abs(x - o.x) < o.w / 2 + 0.32 && Math.abs(z - o.z) < o.d / 2 + 0.32)
}

// Segment against the same solid footprints used for walking.
function clearFraction(a, b) {
  let nearest = 1
  for (const o of cover) {
    let lo = 0, hi = 1
    for (const [axis, size] of [['x', o.w], ['z', o.d]]) {
      const delta = b[axis] - a[axis], offset = o[axis] - a[axis]
      if (!delta) {
        if (Math.abs(offset) > size / 2) {
          lo = Infinity
          break
        }
      } else {
        const half = size / (2 * Math.abs(delta))
        lo = Math.max(lo, offset / delta - half)
        hi = Math.min(hi, offset / delta + half)
      }
    }
    if (lo <= hi) nearest = Math.min(nearest, lo)
  }
  return nearest
}

function botMove(c, f) {
  const sign = f.team ? -1 : 1
  const angle = f.slot * 1.257 + c.time * 0.008
  const x = 2.6 * Math.sin(angle) * sign - f.x
  const z = 2.6 * Math.cos(angle) * sign - f.z
  const length = Math.max(1, Math.hypot(x, z))
  let enemy, range = 17
  for (const u of c.fighters) {
    if (u.team === f.team || !u.hp) continue
    const d = Math.hypot(f.x - u.x, f.z - u.z)
    if (d < range && clearFraction(f, u) === 1) {
      range = d
      enemy = u
    }
  }
  f.yaw = enemy ? Math.atan2(enemy.x - f.x, f.z - enemy.z) : Math.atan2(x, -z)
  f.pitch = 0
  return { dx: x / length * 0.15, dz: z / length * 0.15, fire: !!enemy }
}

function move(f, c) {
  if (!f.player) return botMove(c, f)
  if (!f.input || f.input.until < c.time) return { dx: 0, dz: 0, fire: false }
  const { forward, right, fire } = f.input
  const speed = 0.23 / Math.max(1, Math.hypot(forward, right))
  const s = Math.sin(f.yaw), k = Math.cos(f.yaw)
  return { dx: (s * forward + k * right) * speed, dz: (s * right - k * forward) * speed, fire }
}

function shoot(c, f) {
  const bot = !f.player
  const roll = Math.abs(Math.sin(c.time * 42.37 + f.slot * 83 + f.team * 9))
  f.cooldown = bot ? 19 + Math.floor(roll * 12) : 9
  const yaw = f.yaw + (bot ? (roll - 0.6) * 0.25 : 0)
  const dx = Math.sin(yaw), dz = -Math.cos(yaw)
  let hit, range = 36 * clearFraction(f, { x: f.x + 36 * dx, z: f.z + 36 * dz })
  for (const u of c.fighters) {
    if (!u.hp || f.team === u.team) continue
    const x = u.x - f.x, z = u.z - f.z
    const along = dx * x + dz * z, height = 1.55 + along * Math.tan(f.pitch)
    if (along <= 0 || along >= range || Math.abs(x * dz - z * dx) > 0.46 ||
        height < 0 || height > 1.95) continue
    hit = u
    range = along
  }
  c.shots.push({ x: f.x, z: f.z, endX: f.x + range * dx, endZ: f.z + range * dz,
    y: 1.55 + range * Math.tan(f.pitch), team: f.team, time: c.time, player: f.player, hit: !!hit })
  if (!hit) return
  hit.hp = Math.max(0, hit.hp - (bot ? 17 : 40))
  if (!hit.hp) hit.wait = 80
}

export function stepCamp(c) {
  if (c.winner !== null || !c.fighters.some(f => f.player)) return
  c.time++
  c.shots = c.shots.filter(s => c.time - s.time < 3)
  const shooting = []
  for (const f of c.fighters) {
    if (f.wait) {
      if (!--f.wait) spawn(f)
      continue
    }
    const { dx, dz, fire } = move(f, c)
    if (open(f.x + dx, f.z)) f.x += dx
    if (open(f.x, f.z + dz)) f.z += dz
    if (f.cooldown) f.cooldown--
    if (fire && !f.cooldown) shooting.push(f)
  }
  for (const f of shooting) shoot(c, f)
  c.inside = [0, 0]
  for (const f of c.fighters)
    if (f.hp && Math.hypot(f.x, f.z) <= radius) c.inside[f.team]++
  const lead = c.inside[0] - c.inside[1]
  c.flag = Math.max(-capture, Math.min(capture, c.flag + Math.sign(lead)))
  if (Math.abs(c.flag) === capture && (lead || !c.inside[0])) {
    const team = c.flag > 0 ? 0 : 1
    if (++c.score[team] >= target) c.winner = team
  }
}
