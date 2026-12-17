import * as T from './vendor/three.module.min.js'
import { Batch, random } from './voxels.js'
import { cover, roof, flags, fires, radius, flagOwner, rangerEye } from './camp-map.js'

const colors = [0x22e7ce, 0xff5142]
const timber = 0x825032, iron = 0x344055, brass = 0xffbc53
function geometry(build) {
  const batch = new Batch()
  build((x, y, z, w, h, d, color) => batch.box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color))
  return batch.geometry()
}

// Local sector geometry travels with the landscape when the frontier moves.
export function clearing(width) {
  return geometry(box => {
    const rand = random(731)
    for (let a = 1; a < width - 1; a++) for (let b = 4; b <= 16; b++) {
      const road = Math.round(10 + 3 * Math.sin((a - 30.5) / 9))
      if (Math.abs(b - road) > 0.6 && !flags.some(f => Math.hypot(a - f.a, b - f.b) <= 2.65 + rand(7) / 10)) continue
      box(a, 0.006, b, 1, 0, 1, [0xad8153, 0xb68b60, 0xc09566][rand(3)])
      for (let i = 0; i < 7; i++) box(a + rand(90) / 100 - 0.45, 0.009, b + rand(90) / 100 - 0.45,
        0.04 + rand(10) / 100, 0.004, 0.07, 0x966d49)
    }
    for (const { kind, a, b, w, d, h } of cover) {
      if (a >= width - 1) continue
      if (kind === 'tent') {
        const front = a - Math.sign(a - 30.5) * 1.5
        for (let i = -7; i <= 7; i++) {
          const height = roof(i * 0.2), z = b + i * 0.2
          box(a, 0, z, w, height, 0.2, i % 4 ? 0xe9bd7a : 0xc7985a)
          if (Math.abs(i) < 3) box(front, 0, z, 0.02, height - 0.2, 0.2, 0x37292a)
          for (const side of [-1, 1]) box(a + side * 1.4, height - 0.09, z, 0.14, 0.1, 0.21, 0x9c5535)
        }
        box(a, h, b, 3.25, 0.06, 0.07, timber)
        box(front, 0, b, 0.07, h, 0.07, timber)
      } else if (kind === 'wall') {
        const across = w > d
        for (let i = 0; i < Math.max(w, d) * 5; i++) {
          const t = (i + 0.5) / 5 - Math.max(w, d) / 2
          const u = a + (across ? t : 0), v = b + (across ? 0 : t), height = h - rand(6) * 0.012
          box(u, 0, v, 0.19, height, 0.19, rand(2) ? timber : 0x995f39)
          box(u, height, v, 0.12, 0.05, 0.12, 0xd59f63)
        }
        for (const y of [0.15, 0.61]) box(a, y, b, w, 0.1, d, 0x593528)
      } else {
        box(a, 0, b, w, h, d, 0xb17943)
        for (const y of [0.05, 0.56]) box(a, y, b, w + 0.02, 0.07, d + 0.02, iron)
        for (const side of [-1, 1]) box(a, 0, b + side * 0.36, w + 0.01, h, 0.08, timber)
      }
    }
    for (const [a, b] of fires) {
      if (a >= width) continue
      for (let i = 0; i < 12; i++)
        box(a + Math.sin(i * Math.PI / 6) * 0.46, 0, b + Math.cos(i * Math.PI / 6) * 0.46, 0.21, 0.16, 0.21, 0x68636a)
      for (const s of [-1, 1]) {
        box(a, 0, b + s * 0.15, 0.7, 0.1, 0.12, timber)
        box(a + s * 0.15, 0.1, b, 0.12, 0.1, 0.7, timber)
      }
    }
    for (const { a, b } of flags) if (a < width - 1) {
      box(a, 0, b, 0.06, 3.2, 0.06, timber)
      box(a, 3.2, b, 0.12, 0.12, 0.12, brass)
    }
  })
}

function ranger(box, color) {
  for (const side of [-1, 1]) {
    box(side * 0.17, 0, 0, 0.26, 0.75, 0.33, iron)
    box(side * 0.17, 0, -0.06, 0.29, 0.24, 0.48, 0x412b27)
    box(side * 0.4, 1, -0.24, 0.22, 0.25, 0.75, timber)
    box(side * 0.39, 1.13, 0, 0.26, 0.28, 0.45, color)
  }
  box(0, 0.63, 0, 0.61, 0.8, 0.4, color)
  box(0, 0.81, 0, 0.64, 0.15, 0.42, timber)
  box(0, 1.41, 0, 0.5, 0.46, 0.48, 0xe4a370)
  box(0, 1.54, -0.23, 0.51, 0.1, 0.05, iron)
  box(0, 1.66, 0, 0.61, 0.22, 0.58, iron)
  box(0, 1.68, 0, 0.64, 0.09, 0.6, color)
  box(0, 1.15, -0.7, 0.18, 0.17, 0.8, timber)
  box(0, 1.18, -0.89, 0.87, 0.1, 0.12, iron)
}

function crossbow(box) {
  box(0, 0, 0, 0.095, 0.095, 0.62, timber)
  box(0, 0.095, 0, 0.055, 0.01, 0.61, iron)
  for (const z of [-0.24, 0.13]) box(0, -0.01, z, 0.105, 0.12, 0.05, brass)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      box(s * (0.05 + i * 0.046), 0.06, -0.25 + i * i * 0.004, 0.06, 0.045, 0.06, i === 5 ? brass : iron)
      box(s * (0.025 + i * 0.05), 0.112, 0.09 - i * 0.045, 0.053, 0.007, 0.05, 0xffe6bc)
    }
  }
  box(0, 0.111, -0.14, 0.018, 0.018, 0.49, 0xf3da99)
  box(0, 0.108, -0.39, 0.04, 0.027, 0.07, iron)
}

export function rangerView(scene, lit, effects) {
  const { put, paint, circle, beam, pixel } = effects
  const camera = new T.PerspectiveCamera(73, 1, 0.012, 65)
  const fog = new T.FogExp2(0xe4cdab, 0.041)
  const men = colors.map(color => geometry(box => ranger(box, color)))
  const weapon = new T.Mesh(geometry(crossbow), lit)
  weapon.scale.setScalar(0.35)
  weapon.rotation.y = 0.19
  camera.add(weapon)
  scene.add(camera)
  function perspective(pov, view, time) {
    scene.fog = pov ? fog : null
    weapon.visible = !!pov?.actor.hp
    if (!pov) return
    const { actor, yaw, pitch } = pov
    camera.aspect = view.w / view.h
    camera.updateProjectionMatrix()
    camera.position.set(pov.a, pov.z + (actor.hp ? rangerEye : 0.23), pov.b)
    camera.rotation.set(pitch, -yaw, 0, 'YXZ')
    weapon.position.set(0.049, -0.109 + Math.sin(3 * time) * 0.0015, -0.172 + Math.max(0, actor.cooldown - 5) * 0.005)
    return camera
  }
  function drawCamp(g, offset, width, active, pov, time) {
    const c = active && g.camp
    for (const [i, flag] of flags.entries()) {
      if (flag.a >= width - 1) continue
      const owner = c ? flagOwner(c.flags[i]) : 0
      const color = colors[owner] ?? 0x453850
      const a = offset + flag.a
      const wave = 0.12 * Math.sin(time * 3)
      put(pixel, paint(color), a, 2.63, flag.b - 0.65, 0.035, 0.88, 1.3).rotation.y = wave
      // Legible from either approach, even when both flags share a team colour.
      const glyph = ['010101111101101', '110101110101110', '111100100100111'][i]
      for (let k = 0; k < glyph.length; k++) if (glyph[k] === '1') {
        const d = (k % 3 - 1) * 0.13
        put(pixel, paint(0xffedb5), a + d * Math.sin(wave), 2.89 - Math.floor(k / 3) * 0.13,
          flag.b - 0.65 + d, 0.065, 0.135, 0.135).rotation.y = wave
      }
      if (c) circle(a, flag.b, radius, paint(colors[owner] ?? 0xffedb5))
    }
    for (const [a, b] of fires) if (a < width) for (let i = 0; i < 7; i++) {
      const h = 0.38 + 0.22 * Math.sin(time * 9 + i * 13)
      put(pixel, paint(i % 2 ? 0xff7822 : 0xffdc51), offset + a + Math.sin(i * 2) * 0.17, 0.16 + h / 2,
        b + Math.cos(i * 2) * 0.17, 0.14, h, 0.14)
    }
    if (!c) return
    for (const f of [...g.party, ...c.bots]) {
      if (!f.hp || f === pov?.actor || f.type !== 'ranger') continue
      put(men[f.team], lit, f.a, f.z, f.b, 0.35, 0.35, 0.35).rotation.y = -f.yaw
      if (!pov) circle(f.a, f.b, 0.32, paint(colors[f.team]), undefined, f.z)
    }
    for (const s of c.shots) beam(new T.Vector3(...s.from), new T.Vector3(...s.to), colors[s.team], 0.014)
  }
  return { perspective, drawCamp }
}
