import { RingGeometry, Vector3 } from './vendor/three.module.min.js'
import { x, boardRow, eyeHeight, unitHeight } from './world.js'

// The simulation resolves hits immediately. Fit both travel and impact into
// the existing shot lifetime, interpolating only between received ticks.
export function weaponEffects({ beam, spark, put, glow }) {
  // Reuse a thin ribbon per active wavefront, sampling the actual turf
  // under each vertex so a bank cannot swallow half the spell.
  const rings = []
  let tick, start
  const shards = new Set(['frost', 'earthshatter', 'leap', 'bulwark'])
  const white = '#fff9db'
  return function draw(g, time, ground) {
    const frameTick = Number.isFinite(g.tick) ? Math.floor(g.tick) : g.tick
    if (tick !== frameTick) {
      tick = frameTick
      start = time
    }
    const fraction = g.paused ? 0 : Math.min(0.99, (time - start) * 20)
    let used = 0
    function wave(a, b, radius, color) {
      if (radius <= 0.02) return
      const ring = rings[used++] ??= new RingGeometry(0.967, 1, 64)
      const pos = ring.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const h = ground(a + radius * pos.getX(i), b - radius * pos.getY(i))
        pos.setZ(i, h + 0.055)
      }
      pos.needsUpdate = true
      ring.computeBoundingSphere()
      put(ring, glow(color), a, 0, b, radius, radius, 1).rotation.x = -Math.PI / 2
    }
    for (const s of g.shots ?? []) {
      const [a, b] = s.target ?? s.point
      const floor = ground(a, b)
      const end = new Vector3(a, s.targetZ ?? (floor + (s.targetHeight ?? unitHeight / 2)), b)
      const color = s.color ?? '#8ffff3'
      const radius = s.radius ?? 0
      const kind = s.effect
      const duration = s.duration ?? (s.siege ? 4 : s.pierce ? 5 : s.point ? 6 : 4)
      const age = Math.max(0, 1 - (s.life - fraction) / duration)
      let impact = age
      if (s.target) {
        const [u, v] = s.from ?? [x(s.i, g.width), boardRow(g, s.i)]
        const from = new Vector3(u, s.fromZ ?? (ground(u, v) + (s.height ?? eyeHeight)), v)
        if (s.cast) {
          beam(from, end, color, 0.14)
          continue
        }
        if (s.pierce || kind === 'blink') {
          // A line spell hits along its whole path, including intervening units.
          beam(from, end, color, 0.11 * (1 - age))
          if (kind === 'hook') {
            for (let i = 1; i < 12; i++) {
              const p = from.clone().lerp(end, i / 12)
              spark(p.x, p.y, p.z, 0.14 * (1 - age), i % 2 ? white : '#679339')
            }
          } else beam(from, from.clone().lerp(end, Math.min(1, age * 3)), white, 0.045 * (1 - age))
          if (s.pierce) {
            for (const d of s.contacts ?? []) {
              if (!(d >= 0 && d <= 1)) continue
              const point = from.clone().lerp(end, d)
              const h = point.y
              for (let i = 0; i < 4; i++)
                spark(point.x + Math.cos(i*1.57)*age*0.4, h + age*0.3,
                  point.z + Math.sin(i*1.57)*age*0.4, 0.1 * (1-age), white)
            }
            continue
          }
        } else {
          const t = Math.min(1, age * 2 + 0.12)
          const arc = kind === 'ember' || kind === 'leap' ? 1.1 : kind === 'spire' ? 0 : 0.26
          const at = p => {
            const point = from.clone().lerp(end, p)
            point.y += arc * 4 * p * (1 - p)
            return point
          }
          if (t < 1) {
            const head = at(t)
            const size = kind === 'ember' ? 0.19 : kind === 'spire' ? 0.12 : 0.085
            beam(at(Math.max(0, t - 0.24)), head, color, size * 0.65)
            beam(at(Math.max(0, t - 0.12)), head, white, size * 0.75)
            spark(head.x, head.y, head.z, size, white)
            if (radius) for (let i = 1; i <= 4; i++) {
              const p = at(Math.max(0, t - i * 0.07))
              spark(p.x, p.y + Math.sin(i*4) * 0.1, p.z, size * (1 - 0.15*i), color)
            }
            continue
          }
          impact = (age - 0.44) / 0.56
        }
      }
      if (s.cast) {
        wave(a, b, radius, color)
        continue
      }
      const fade = 1 - impact
      const pull = kind === 'singularity' || kind === 'blackstar'
      const distance = radius ? radius * (pull ? fade : 1 - fade ** 3) : 0.12 + impact * 0.32
      if (radius) {
        wave(a, b, radius, color)
        wave(a, b, distance, pull ? '#d79aff' : white)
      }
      if (pull) {
        const core = spark(a, s.targetZ ?? floor + 0.5, b, (kind === 'blackstar' ? 0.78 : 0.44) * fade, '#251838')
        core.rotation.set(0.72, age * 5, 0.72)
      } else spark(a, end.y, b, 0.2 * fade, white).rotation.z = 0.78
      const count = radius ? 12 : 6
      for (let i = 0; i < count; i++) {
        const angle = i * Math.PI * 2 / count + (pull ? impact * 3 : kind === 'bola' ? impact * 2 : 0)
        const r = kind === 'arrowstorm' ? radius * Math.sqrt((i + 1) / count) : distance
        const u = a + Math.cos(angle) * r, v = b + Math.sin(angle) * r
        const h = ground(u, v) + 0.06
        const tint = i % 3 ? color : white
        if (kind === 'arrowstorm') {
          const fall = Math.max(0, 2 + (i % 4) * 0.55 - age * 6)
          beam(new Vector3(u, h + fall, v), new Vector3(u + 0.17, h + fall + 0.65, v), tint, 0.055)
        } else if (shards.has(kind)) {
          const height = kind === 'bulwark' ? 0.8 : 0.32 + (i % 3) * 0.16
          const shard = spark(u, h + height * fade / 2, v, 0.085 * Math.sqrt(fade), tint)
          shard.scale.y = height * fade
          shard.rotation.set(kind === 'bulwark' ? 0 : 0.35, Math.PI / 2 - angle, 0, 'YXZ')
          if (kind === 'bulwark') shard.scale.x = 0.48
        } else {
          const lift = pull ? impact : 4 * impact * fade * (0.28 + i % 3 * 0.16)
          const mote = spark(u, h + lift + 0.12, v, (radius ? 0.105 : 0.075) * fade, tint)
          mote.rotation.set(0.4, angle, i * 0.73)
          if (kind === 'ember' || kind === 'hex') mote.scale.y *= 2.2
          if (kind === 'bola') mote.scale.x *= 3
        }
      }
    }
  }
}
