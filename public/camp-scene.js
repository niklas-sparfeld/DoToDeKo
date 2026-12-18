import * as T from './vendor/three.module.min.js'
import { Batch, random } from './voxels.js'
import { cover, roof, flags, fires, radius, flagOwner, rangerEye, crouchEye, surface } from './camp-map.js'
import { yardCover, yardFires, yardBarricades } from './world.js'
import { pingColor, PING_TICKS } from './ping.js'

const colors = [0x22e7ce, 0xff5142]
const timber = 0x825032, iron = 0x344055, brass = 0xffbc53
function geometry(build) {
  const batch = new Batch()
  build((x, y, z, w, h, d, color) => batch.box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color))
  return batch.geometry()
}

function drawCover(box, { kind, a, b, w, d, h, front: facing }, rand) {
  if (kind === 'tent') {
    const front = facing ?? a - Math.sign(a - 30.5) * 1.5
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

function drawFire(box, a, b) {
  for (let i = 0; i < 12; i++)
    box(a + Math.sin(i * Math.PI / 6) * 0.46, 0, b + Math.cos(i * Math.PI / 6) * 0.46, 0.21, 0.16, 0.21, 0x68636a)
  for (const s of [-1, 1]) {
    box(a, 0, b + s * 0.15, 0.7, 0.1, 0.12, timber)
    box(a + s * 0.15, 0.1, b, 0.12, 0.1, 0.7, timber)
  }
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
    for (const o of cover) {
      if (o.a >= width - 1) continue
      drawCover(box, o, rand)
    }
    for (const [a, b] of fires) {
      if (a >= width) continue
      drawFire(box, a, b)
    }
    for (const { a, b } of flags) if (a < width - 1) {
      box(a, 0, b, 0.06, 3.2, 0.06, timber)
      box(a, 3.2, b, 0.12, 0.12, 0.12, brass)
    }
  })
}

export function yardCamp() {
  return geometry(box => {
    const rand = random(911)
    for (const o of yardCover) drawCover(box, o, rand)
    for (const [a, b] of yardFires) drawFire(box, a, b)
    // Reserved barricade strips: low wooden sills and sockets stay in place
    // while the timber fence rises with the flag's signal.
    for (const bar of yardBarricades) for (const [a, b] of bar.tiles) {
      box(a, 0, b, 0.78, 0.07, 0.16, 0x5b3827)
      box(a, 0, b, 0.16, 0.07, 0.78, 0x5b3827)
      for (const side of [-1, 1])
        box(a, 0.05, b + side * 0.33, 0.14, 0.12, 0.14, 0x76452c)
    }
  })
}

// Stocky dwarf rifleman in team colours: broad hat with a team crown, long
// braided beard, heavy coat and a long rifle held across the body.
function rifleman(box, color) {
  const steel = 0x566377, darkSteel = 0x2b3442, leather = 0x6d452a, darkLeather = 0x452b20,
    cloth = 0x3a4658, skin = 0xe2a273, beard = 0xb85e2b, beardLight = 0xd67c3a, wood = 0x7a4a2b
  for (const side of [-1, 1]) {
    box(side * 0.18, 0, -0.05, 0.32, 0.22, 0.5, darkLeather)
    box(side * 0.18, 0.18, -0.245, 0.3, 0.07, 0.05, color)
    box(side * 0.18, 0.2, 0, 0.29, 0.34, 0.38, cloth)
    box(side * 0.5, 0.94, 0, 0.24, 0.22, 0.46, leather)
    box(side * 0.5, 1.06, 0, 0.27, 0.08, 0.5, color)
    box(side * 0.49, 0.72, -0.02, 0.24, 0.28, 0.3, color)
    box(side * 0.25, 1.22, -0.02, 0.09, 0.28, 0.34, beard)
    box(side * 0.12, 1.24, -0.3, 0.22, 0.1, 0.12, beardLight)
    box(side * 0.14, 0.58, -0.33, 0.13, 0.26, 0.11, beardLight)
    box(side * 0.14, 0.67, -0.335, 0.16, 0.07, 0.13, brass)
    box(side * 0.13, 1.42, -0.235, 0.07, 0.06, 0.04, 0x2a2630)
    box(side * 0.14, 1.48, -0.245, 0.17, 0.06, 0.05, beard)
  }
  box(0, 0.44, 0, 0.86, 0.14, 0.55, color)
  box(0, 0.5, 0, 0.82, 0.66, 0.5, color)
  box(0, 0.68, 0, 0.86, 0.13, 0.54, leather)
  box(0, 0.69, -0.285, 0.22, 0.14, 0.05, brass)
  box(0.33, 0.52, -0.18, 0.16, 0.2, 0.14, darkLeather)
  box(0, 0.74, 0.3, 0.5, 0.34, 0.14, darkLeather)
  box(0, 0.98, 0, 0.92, 0.18, 0.52, color)
  box(0, 1.14, 0, 0.28, 0.1, 0.3, skin)
  box(0, 1.2, 0, 0.5, 0.38, 0.46, skin)
  box(0, 1.31, -0.27, 0.15, 0.14, 0.12, 0xd58f62)
  box(0, 0.82, -0.28, 0.52, 0.46, 0.14, beard)
  box(0, 0.94, -0.33, 0.42, 0.3, 0.09, beardLight)
  box(0, 0.62, -0.3, 0.24, 0.24, 0.11, beard)
  box(0, 0.72, -0.31, 0.16, 0.07, 0.12, brass)
  box(0, 1.55, 0, 0.82, 0.09, 0.78, leather)
  box(0, 1.6, 0, 0.56, 0.06, 0.54, darkLeather)
  box(0, 1.66, 0, 0.5, 0.2, 0.48, color)
  box(0, 1.84, 0, 0.34, 0.04, 0.32, darkLeather)
  box(0, 1.61, -0.28, 0.16, 0.1, 0.04, brass)
  box(0.35, 0.72, -0.02, 0.24, 0.2, 0.24, color)
  box(-0.12, 0.74, -0.4, 0.56, 0.2, 0.24, color)
  box(0.25, 0.76, 0.03, 0.15, 0.16, 0.16, skin)
  box(0.2, 0.76, -0.48, 0.15, 0.16, 0.16, skin)
  box(0.2, 0.78, 0.16, 0.13, 0.18, 0.5, wood)
  box(0.2, 0.76, 0.42, 0.15, 0.22, 0.12, darkLeather)
  box(0.2, 0.82, -0.55, 0.12, 0.11, 0.88, wood)
  box(0.2, 0.88, -0.58, 0.075, 0.075, 0.86, steel)
  box(0.2, 0.88, -1.03, 0.1, 0.1, 0.1, brass)
  box(0.2, 0.9, -0.07, 0.1, 0.16, 0.18, darkSteel)
  box(0.26, 0.98, -0.05, 0.05, 0.1, 0.07, brass)
  box(0.2, 0.78, -0.32, 0.15, 0.13, 0.06, brass)
  box(0.2, 0.78, -0.78, 0.15, 0.13, 0.06, brass)
}

// First-person rifle, carried low on the right.
function rifle(box) {
  const wood = 0x7b4a2a, darkWood = 0x5c3520, steel = 0x566377, darkSteel = 0x2b3442
  box(0, -0.05, 0.6, 0.2, 0.3, 0.14, darkWood)
  box(0, -0.02, 0.36, 0.17, 0.19, 0.5, wood)
  box(0, -0.085, 0.17, 0.13, 0.15, 0.2, wood)
  box(0, -0.01, 0.14, 0.11, 0.14, 0.3, darkSteel)
  box(0.06, 0.09, 0.16, 0.045, 0.11, 0.07, brass)
  box(0, -0.11, 0.13, 0.05, 0.045, 0.17, brass)
  box(0, -0.02, -0.23, 0.15, 0.12, 0.58, wood)
  box(0, 0.035, -0.53, 0.08, 0.08, 0.82, steel)
  box(0, 0.035, -0.97, 0.11, 0.11, 0.1, darkSteel)
  box(0, 0.1, -0.88, 0.035, 0.07, 0.06, brass)
  box(0, -0.005, -0.08, 0.165, 0.14, 0.06, brass)
  box(0, -0.015, -0.44, 0.165, 0.135, 0.06, brass)
  box(0, -0.075, -0.4, 0.04, 0.04, 0.72, darkSteel)
}

export function rangerView(scene, lit, effects) {
  const { put, paint, overlayPaint, circle, pixel, ring } = effects
  const camera = new T.PerspectiveCamera(73, 1, 0.012, 65)
  const fog = new T.FogExp2(0xe4cdab, 0.041)
  const men = colors.map(color => geometry(box => rifleman(box, color)))
  const weapon = new T.Mesh(geometry(rifle), lit)
  weapon.scale.setScalar(0.35)
  weapon.rotation.y = 0.12
  camera.add(weapon)
  scene.add(camera)
  const up = new T.Vector3(0, 1, 0)
  const glowMat = [0.4, 0.26, 0.14].map(opacity =>
    new T.MeshBasicMaterial({ color: 0xffab45, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, fog: false }))
  const coreMat = [0.95, 0.72, 0.4].map(opacity =>
    new T.MeshBasicMaterial({ color: 0xfff2c4, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, fog: false }))
  const hotMat = [1, 0.72, 0.34].map((opacity, i) =>
    new T.MeshBasicMaterial({ color: i < 2 ? 0xffb347 : 0xff8b4a, transparent: true, opacity, depthWrite: false, blending: T.AdditiveBlending, fog: false }))
  const dustMat = [0.6, 0.4, 0.2].map(opacity =>
    new T.MeshBasicMaterial({ color: 0xd7b98f, transparent: true, opacity, depthWrite: false, fog: false }))
  const flashMat = new T.MeshBasicMaterial({ color: 0xffedb0, transparent: true, opacity: 0.95, depthWrite: false, blending: T.AdditiveBlending, fog: false })
  function streak(from, to, mat, size) {
    const v = to.clone().sub(from)
    if (v.lengthSq() < 1e-8) return
    const mid = from.clone().lerp(to, 0.5)
    put(pixel, mat, mid.x, mid.y, mid.z, size, v.length(), size).quaternion.setFromUnitVectors(up, v.normalize())
  }
  function cube(mat, x, y, z, size) {
    put(pixel, mat, x, y, z, size, size, size)
  }
  function perspective(pov, view, time) {
    scene.fog = pov ? fog : null
    weapon.visible = !!pov?.actor.hp
    if (!pov) return
    const { actor, yaw, pitch, crouch, slow } = pov
    camera.aspect = view.w / view.h
    camera.fov = crouch ? 69 : 73
    camera.updateProjectionMatrix()
    camera.position.set(pov.a, pov.z + (actor.hp ? (crouch ? crouchEye : rangerEye) : 0.23), pov.b)
    camera.rotation.set(pitch, -yaw, 0, 'YXZ')
    const settle = (slow ? 0.35 : 1) * (crouch ? 0.45 : 1)
    const recoil = Math.max(0, actor.cooldown - 5) * 0.005
    weapon.position.set(
      0.074 + Math.sin(time * 1.7) * 0.0016 * settle,
      -0.102 - (crouch ? 0.012 : 0) + Math.sin(3.2 * time) * 0.0018 * settle,
      -0.32 + recoil * 1.6,
    )
    weapon.rotation.set(
      -0.02 + recoil * 2.2,
      0.12 - (crouch ? 0.015 : 0) + Math.sin(time * 1.7) * 0.006 * settle,
      (crouch ? -0.06 : 0.025) + Math.sin(3.2 * time) * 0.004 * settle,
    )
    return camera
  }
  function drawCamp(g, offset, width, active, pov, time) {
    const c = active && g.camp
    if (g.routeVersion && width === 62) for (const b of [2,18]) {
      const a = offset + 31
      for (const side of [-1,1]) {
        put(pixel,paint(timber),a+side*1.6,1.55,b,0.52,3.1,0.65)
        put(pixel,paint(brass),a+side*1.25,1.8,b,0.09,2.4,0.09)
      }
      put(pixel,paint(iron),a,3,b,4,0.42,0.7)
      put(pixel,paint(brass),a,2.55,b,0.7,0.65,0.7)
      if (!g.gates) for (let i=-6; i<=6; i++)
        put(pixel,paint(i%2 ? brass : iron),a+i*0.25,1+Math.abs(i)*0.12,b,0.23,0.28,0.33)
      else put(pixel,paint(0x66ffcd),a,0.1,b,2.7,0.13,1.4)
    }
    for (const [i, flag] of flags.entries()) {
      if (flag.a >= width - 1) continue
      const owner = c ? flagOwner(c.flags[i]) : null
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
    // The overhead scene draws 3D pings for every sector; only the
    // first-person view needs the surface-aware camp markers here.
    if (pov) for (const p of g.pings ?? []) {
      const color = pingColor(p.player)
      const colorMat = overlayPaint(color)
      const inkMat = overlayPaint('#0d1820')
      const ground = surface(g, p.a, p.b)
      const base = Number.isFinite(ground) ? ground : 0
      const life = Math.min(1, p.ttl / 12)
      const pop = Math.min(1, (PING_TICKS - p.ttl + 2) / 3)
      const pulse = 1 + 0.06 * Math.sin(time * 6.5 + p.player)
      const scale = life * pop * pulse
      if (scale <= 0.01) continue
      const mark = mesh => {
        mesh.renderOrder = 60
        return mesh
      }
      for (let k = 0; k < 2; k++) {
        const phase = (time * 0.85 + k * 0.5 + p.player * 0.13) % 1
        const r = (0.35 + phase * 0.95) * scale
        mark(put(ring, colorMat, p.a, base + 0.04, p.b, r, r, 1)).rotation.x = -Math.PI / 2
      }
      const pole = 2.3 * scale
      mark(put(pixel, inkMat, p.a, base + pole / 2 + 0.02, p.b, 0.085 * scale, pole, 0.085 * scale))
      mark(put(pixel, colorMat, p.a, base + pole / 2 + 0.02, p.b, 0.045 * scale, pole, 0.045 * scale))
      mark(put(pixel, inkMat, p.a + 0.22 * scale, base + pole - 0.2 * scale, p.b, 0.52 * scale, 0.36 * scale, 0.16 * scale))
      mark(put(pixel, colorMat, p.a + 0.2 * scale, base + pole - 0.2 * scale, p.b - 0.02 * scale, 0.4 * scale, 0.24 * scale, 0.14 * scale))
    }
    drawRifles([...g.party, ...c.bots], c, pov)
  }
  function drawRifles(fighters, c, pov) {
    // First-person bodies keep true scale for eye height; overhead riflemen
    // are enlarged so the stocky figures read clearly beside heroes and towers.
    const scale = pov ? 0.35 : 0.55
    for (const f of fighters) {
      if (!f.hp || f === pov?.actor || (f.type !== 'ranger' && f.task !== 'bearer') || f.team == null) continue
      put(men[f.team], lit, f.a, f.z, f.b, scale, scale * (f.crouch ? 0.8 : 1), scale).rotation.y = -f.yaw
      if (!pov) circle(f.a, f.b, 0.34, paint(colors[f.team]), undefined, f.z)
    }
    // Rifle tracers: bright core with a warm halo, flying from muzzle to impact.
    for (const s of c.shots ?? []) {
      const age = Math.max(0, Math.min(2, c.time - s.time))
      const rawFrom = new T.Vector3(...s.from), rawTo = new T.Vector3(...s.to)
      const span = rawTo.clone().sub(rawFrom)
      const dist = span.length()
      if (dist < 1e-4) continue
      const dir = span.clone().divideScalar(dist)
      // Start at the rifle muzzle instead of the shooter's eye.
      const from = rawFrom.clone().addScaledVector(dir, Math.min(0.55, dist * 0.45))
      from.y -= 0.075
      const line = rawTo.clone().sub(from)
      const len = line.length()
      if (len > 0.02) {
        const headFrac = Math.min(1, (age + 1) / 3)
        const trail = Math.min(len, 2.6)
        const head = from.clone().addScaledVector(line, headFrac)
        const tail = from.clone().addScaledVector(line, Math.max(0, headFrac - trail / len))
        const fade = 1 - age * 0.18
        streak(tail, head, glowMat[age], 0.06 * fade)
        streak(tail, head, coreMat[age], 0.02 * fade)
        cube(coreMat[age], head.x, head.y, head.z, 0.05 * fade)
      }
      if (age === 0) {
        const m = from.clone().addScaledVector(dir, 0.1)
        cube(flashMat, m.x, m.y, m.z, 0.16)
        streak(from, from.clone().addScaledVector(dir, 0.5), glowMat[0], 0.11)
        for (let k = 0; k < 3; k++) {
          const ang = k * 2.094 + s.time * 1.3
          cube(flashMat, m.x + Math.cos(ang) * 0.1, m.y + Math.sin(ang) * 0.08, m.z + Math.sin(ang * 2) * 0.06, 0.055)
        }
      }
      if (age <= 1 || s.hit) {
        const mats = s.hit ? hotMat : dustMat
        const spread = (s.hit ? 0.13 : 0.08) * (0.6 + age * 0.55)
        const count = s.hit ? 6 : 4
        for (let k = 0; k < count; k++) {
          const ang = k * 2.399 + s.time * 1.7
          const r = spread * (0.55 + 0.45 * Math.sin(k * 2.1 + s.time) ** 2)
          const lift = Math.sin(k * 1.31 + rawTo.x) * 0.7
          cube(mats[age], rawTo.x + Math.cos(ang) * r, rawTo.y + lift * r + (s.hit ? 0.02 : 0.05) + age * 0.025,
            rawTo.z + Math.sin(ang) * r, (s.hit ? 0.065 : 0.055) * (1 - age * 0.22))
        }
      }
    }
  }
  return { perspective, drawCamp, drawRifles }
}
