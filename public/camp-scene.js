import * as T from './vendor/three.module.min.js'
import { Batch, unit } from './voxels.js'
import { clayModel } from './clay-geometry.js'
import { flags, fires, radius, flagOwner, rangerEye, crouchEye, surface } from './camp-map.js'
import { campModels, yardModels } from './cover-models.js'
import { rangeModels, rangeStaticModels } from './range-models.js'
import { appendRangeFoundations } from './range-foundation-mesh.js'
import { isSprengplatz, isTrenchworks } from './world-policy.js'
import { yardFires } from './world.js'
import { pingColor, PING_TICKS } from './ping.js'
import { RIFLE, WEAPONS } from './rifle.js'
import { SKIN_LOOKS, skinForSeat } from './skins.js'

const colors = [0x22e7ce, 0xff5142]
const timber = 0x825032, iron = 0x344055, brass = 0xffbc53
// A shot Rifleman recoils, topples onto one side, bounces once and fades.
// Ages are simulation ticks (20 Hz) from the recorded death.
export const DEATH_TICKS = 30
const DEATH_FALL = 12, DEATH_BOUNCE = 5, DEATH_FADE = 8, DEATH_SIDE = 0.635
export function deathPose(age, side = 1) {
  if (!(age >= 0) || age >= DEATH_TICKS) return null
  const fall = Math.min(1, age / DEATH_FALL)
  let angle = 1.5 * fall * fall
  let hop = 0
  if (age > DEATH_FALL) {
    const bounce = Math.min(1, (age - DEATH_FALL) / DEATH_BOUNCE)
    angle += Math.sin(bounce * Math.PI) * 0.07
    hop = Math.sin(bounce * Math.PI) * 0.14
  }
  const recoil = age < 4 ? 0.18 * (1 - age / 4) : 0
  const fadeStart = DEATH_TICKS - DEATH_FADE
  const alpha = age <= fadeStart ? 1 : Math.max(0, 1 - (age - fadeStart) / DEATH_FADE)
  return {
    angle: side * angle,
    lift: DEATH_SIDE * Math.sin(Math.min(1.5, angle)) + hop,
    recoil,
    alpha,
  }
}
const tileBoxes = box => (x, y, z, w, h, d, color) =>
  box(x * unit, y * unit, z * unit, w * unit, h * unit, d * unit, color)

function geometry(build, clay = false) {
  const emit = box => build(tileBoxes(box))
  if (clay) return clayModel(emit).geometry()
  const batch = new Batch()
  emit(batch.at(0, 0))
  return batch.geometry()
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
export function clearing(width, gateSide = false) {
  return geometry(box => {
    campModels(width, box, box, gateSide)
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
    yardModels(box, () => {
      for (const [a, b] of yardFires) drawFire(box, a, b)
    })
  })
}

export function rangeCamp() {
  return geometry(box => rangeModels(box))
}

export function rangeBaseCamp() {
  const batch = new Batch()
  rangeStaticModels(tileBoxes(batch.at(0, 0)))
  appendRangeFoundations(batch)
  return batch.geometry()
}

// Stocky dwarf rifleman in team colours: broad hat with a team crown, long
// braided beard, heavy coat and a long rifle held across the body.
function rifleman(box, color, skinId = 'classic') {
  const look = SKIN_LOOKS[skinId] ?? null
  const santa = skinId === 'santa'
  const steel = 0x566377, darkSteel = 0x2b3442,
    leather = look?.leather ?? 0x6d452a, darkLeather = look?.darkLeather ?? 0x452b20,
    cloth = look?.cloth ?? 0x3a4658, skin = look?.skin ?? 0xe2a273,
    beard = look?.beard ?? 0xb85e2b, beardLight = look?.beardLight ?? 0xd67c3a,
    wood = 0x7a4a2b
  const coat = look?.coat ?? color
  const trim = look?.trim ?? color
  const hat = look?.hat ?? color
  const metal = look?.metal ?? brass
  for (const side of [-1, 1]) {
    box(side * 0.18, 0, -0.05, 0.32, 0.22, 0.5, darkLeather)
    box(side * 0.18, 0.18, -0.245, 0.3, 0.07, 0.05, look ? trim : color)
    box(side * 0.18, 0.2, 0, 0.29, 0.34, 0.38, cloth)
    box(side * 0.5, 0.94, 0, 0.24, 0.22, 0.46, leather)
    box(side * 0.5, 1.06, 0, 0.27, 0.08, 0.5, look ? trim : color)
    box(side * 0.49, 0.72, -0.02, 0.24, 0.28, 0.3, coat)
    box(side * 0.25, 1.22, -0.02, 0.09, 0.28, 0.34, beard)
    box(side * 0.12, 1.24, -0.3, 0.22, 0.1, 0.12, beardLight)
    box(side * 0.14, 0.58, -0.33, 0.13, 0.26, 0.11, beardLight)
    box(side * 0.14, 0.67, -0.335, 0.16, 0.07, 0.13, metal)
    box(side * 0.13, 1.42, -0.235, 0.07, 0.06, 0.04, 0x2a2630)
    box(side * 0.14, 1.48, -0.245, 0.17, 0.06, 0.05, beard)
  }
  box(0, 0.44, 0, 0.86, 0.14, 0.55, look ? trim : color)
  box(0, 0.5, 0, 0.82, 0.66, 0.5, coat)
  box(0, 0.68, 0, 0.86, 0.13, 0.54, leather)
  box(0, 0.69, -0.285, 0.22, 0.14, 0.05, metal)
  box(0.33, 0.52, -0.18, 0.16, 0.2, 0.14, darkLeather)
  box(0, 0.74, 0.3, 0.5, 0.34, 0.14, darkLeather)
  box(0, 0.98, 0, 0.92, 0.18, 0.52, coat)
  box(0, 1.14, 0, 0.28, 0.1, 0.3, skin)
  box(0, 1.2, 0, 0.5, 0.38, 0.46, skin)
  box(0, 1.31, -0.27, 0.15, 0.14, 0.12, look?.nose ?? 0xd58f62)
  box(0, 0.82, -0.28, 0.52, 0.46, 0.14, beard)
  box(0, 0.94, -0.33, 0.42, 0.3, 0.09, beardLight)
  box(0, 0.62, -0.3, 0.24, 0.24, 0.11, beard)
  box(0, 0.72, -0.31, 0.16, 0.07, 0.12, metal)
  box(0, 1.55, 0, 0.82, 0.09, 0.78, look ? trim : leather)
  box(0, 1.6, 0, 0.56, 0.06, 0.54, darkLeather)
  box(0, 1.66, 0, 0.5, 0.2, 0.48, hat)
  box(0, 1.84, 0, 0.34, 0.04, 0.32, look ? trim : darkLeather)
  if (santa) {
    box(0, 1.88, 0, 0.18, 0.16, 0.18, trim)
    box(0, 1.4, -0.34, 0.25, 0.16, 0.14, beardLight)
  }
  box(0, 1.61, -0.28, 0.16, 0.1, 0.04, metal)
  box(0.35, 0.72, -0.02, 0.24, 0.2, 0.24, coat)
  box(-0.12, 0.74, -0.4, 0.56, 0.2, 0.24, coat)
  box(0.25, 0.76, 0.03, 0.15, 0.16, 0.16, skin)
  box(0.2, 0.76, -0.48, 0.15, 0.16, 0.16, skin)
  box(0.2, 0.78, 0.16, 0.13, 0.18, 0.5, wood)
  box(0.2, 0.76, 0.42, 0.15, 0.22, 0.12, darkLeather)
  box(0.2, 0.82, -0.55, 0.12, 0.11, 0.88, wood)
  box(0.2, 0.88, -0.58, 0.075, 0.075, 0.86, steel)
  box(0.2, 0.88, -1.03, 0.1, 0.1, 0.1, metal)
  box(0.2, 0.9, -0.07, 0.1, 0.16, 0.18, darkSteel)
  box(0.26, 0.98, -0.05, 0.05, 0.1, 0.07, metal)
  box(0.2, 0.78, -0.32, 0.15, 0.13, 0.06, metal)
  box(0.2, 0.78, -0.78, 0.15, 0.13, 0.06, metal)
}

// First-person AK-pattern rifle: wooden stock and handguard, stamped
// receiver, gas tube, front sight and a stepped curved magazine.
function rifle(box) {
  const wood = 0x7b4a2a, darkWood = 0x5c3520, steel = 0x3d4654, darkSteel = 0x242b36, bake = 0x69351f
  // Stock and wooden pistol grip behind the receiver.
  box(0, -0.015, 0.58, 0.15, 0.19, 0.4, wood)
  box(0, -0.045, 0.79, 0.17, 0.24, 0.1, darkWood)
  box(0, -0.15, 0.33, 0.11, 0.2, 0.13, darkWood)
  // Stamped receiver, dust cover and rear sight block.
  box(0, 0.01, 0.12, 0.14, 0.17, 0.48, darkSteel)
  box(0, 0.105, 0.06, 0.115, 0.05, 0.27, steel)
  box(0, 0.14, -0.12, 0.045, 0.05, 0.08, brass)
  // Trigger guard and charging handle.
  box(0, -0.09, 0.12, 0.035, 0.04, 0.17, darkSteel)
  box(0.1, 0.035, 0.03, 0.07, 0.035, 0.055, brass)
  // Wooden handguard and gas tube above the barrel.
  box(0, 0.025, -0.43, 0.135, 0.135, 0.34, wood)
  box(0, 0.105, -0.39, 0.07, 0.065, 0.43, steel)
  box(0, 0.045, -0.76, 0.05, 0.05, 0.46, steel)
  // Front sight, muzzle and cleaning rod.
  box(0, 0.145, -0.93, 0.035, 0.15, 0.04, darkSteel)
  box(0, 0.045, -1.01, 0.075, 0.075, 0.09, darkSteel)
  box(0, -0.01, -0.8, 0.025, 0.025, 0.34, darkSteel)
  // Banana magazine, stepped forward as it curves down.
  box(0, -0.15, -0.06, 0.095, 0.2, 0.17, bake)
  box(0, -0.28, -0.1, 0.09, 0.15, 0.15, bake)
  box(0, -0.39, -0.15, 0.085, 0.11, 0.13, bake)
}

// Compact first-person models for the other equipment slots. Short weapons
// include a blocky hand and sleeve so they read as held instead of floating
// in front of the camera.
function pistolModel(box) {
  const steel = 0x3a4352, dark = 0x222932, wood = 0x5a3520,
    skin = 0xd79a6c, sleeve = 0x33404c, cuff = 0x452b20
  box(0, 0.02, 0.08, 0.085, 0.09, 0.26, steel)
  box(0, 0.075, 0.06, 0.07, 0.04, 0.2, dark)
  box(0, -0.13, 0.16, 0.075, 0.2, 0.13, wood)
  box(0, 0.02, -0.12, 0.055, 0.055, 0.2, dark)
  // Hand wrapped around the grip, cuff and sleeve trailing to bottom-right.
  box(0, -0.145, 0.17, 0.135, 0.17, 0.16, skin)
  box(-0.07, -0.105, 0.16, 0.045, 0.13, 0.15, skin)
  box(0, -0.24, 0.31, 0.15, 0.17, 0.15, cuff)
  box(0.055, -0.35, 0.56, 0.17, 0.19, 0.44, sleeve)
}
function knifeModel(box) {
  const steel = 0x9aa8b6, edge = 0xd9e4ed, grip = 0x3a2b22, brass = 0xffbc53,
    skin = 0xd79a6c, sleeve = 0x33404c, cuff = 0x452b20
  box(0, 0.02, 0.2, 0.07, 0.06, 0.26, grip)
  box(0, 0.02, 0.05, 0.12, 0.045, 0.05, brass)
  box(0, 0.02, -0.2, 0.065, 0.025, 0.44, steel)
  box(0.02, 0.02, -0.25, 0.02, 0.02, 0.34, edge)
  // Hand clenched around the grip, cuff and sleeve trailing to bottom-right.
  box(0, 0.015, 0.21, 0.13, 0.14, 0.17, skin)
  box(-0.068, 0.05, 0.17, 0.05, 0.07, 0.12, skin)
  box(0.02, -0.13, 0.36, 0.14, 0.16, 0.15, cuff)
  box(0.075, -0.24, 0.6, 0.16, 0.18, 0.44, sleeve)
}
function shovelModel(box) {
  const steel = 0x8c99a5, edge = 0xc5d1db, wood = 0x7a4a2b, skin = 0xd79a6c,
    sleeve = 0x33404c, cuff = 0x452b20
  // Long wooden handle, T-grip and a broad steel spade.
  box(0, 0.02, 0.12, 0.055, 0.055, 0.7, wood)
  box(0, 0.02, 0.5, 0.13, 0.06, 0.055, wood)
  box(0, 0.02, -0.34, 0.24, 0.035, 0.24, steel)
  box(0, 0.02, -0.5, 0.18, 0.025, 0.16, edge)
  // Hand gripping the shaft, cuff and sleeve trailing to bottom-right.
  box(0, 0.02, 0.12, 0.13, 0.14, 0.17, skin)
  box(-0.07, 0.04, 0.1, 0.05, 0.07, 0.12, skin)
  box(0.02, -0.12, 0.3, 0.14, 0.16, 0.15, cuff)
  box(0.075, -0.23, 0.54, 0.16, 0.18, 0.44, sleeve)
}
function pumpModel(box) {
  const wood = 0x6f4326, darkWood = 0x4f2e1c, steel = 0x333c49, dark = 0x1d232b
  box(0, -0.02, 0.58, 0.15, 0.19, 0.38, wood)
  box(0, -0.01, 0.12, 0.14, 0.16, 0.44, steel)
  box(0, 0.03, -0.55, 0.07, 0.07, 0.86, dark)
  box(0, -0.07, -0.45, 0.14, 0.12, 0.34, darkWood)
  box(0, 0.02, -0.35, 0.09, 0.09, 0.32, steel)
  box(0, 0.09, -0.88, 0.04, 0.1, 0.04, steel)
}
function rocketLauncherModel(box) {
  const olive = 0x49523f, darkOlive = 0x343c2d, steel = 0x2a313b, dark = 0x1b2027,
    wood = 0x5c3924, skin = 0xd79a6c, sleeve = 0x33404c
  // Shoulder tube with flared muzzle, sight block and wooden grip.
  box(0, 0.03, 0.18, 0.18, 0.18, 0.78, olive)
  box(0, 0.01, 0.66, 0.2, 0.22, 0.16, darkOlive)
  box(0, 0.04, -0.28, 0.16, 0.16, 0.26, dark)
  box(0, 0.04, -0.4, 0.24, 0.24, 0.06, steel)
  box(0, 0.15, 0.02, 0.08, 0.12, 0.3, dark)
  box(0, 0.13, 0.05, 0.045, 0.06, 0.08, 0x76a7b8)
  box(0, -0.18, 0.12, 0.09, 0.22, 0.12, wood)
  box(0, -0.12, -0.08, 0.12, 0.16, 0.14, skin)
  box(-0.06, -0.16, 0.16, 0.13, 0.16, 0.16, skin)
  box(0.02, -0.28, 0.38, 0.16, 0.18, 0.42, sleeve)
  // Rocket nose visible in the tube.
  box(0, 0.04, -0.47, 0.11, 0.11, 0.1, 0xc96b42)
}

function awpModel(box) {
  const olive = 0x4c5a3f, darkOlive = 0x36422e, steel = 0x2d343f, glass = 0x76a7b8
  box(0, -0.02, 0.62, 0.16, 0.19, 0.42, olive)
  box(0, -0.06, 0.82, 0.17, 0.24, 0.1, darkOlive)
  box(0, 0.02, 0.12, 0.14, 0.17, 0.52, darkOlive)
  box(0, 0.04, -0.58, 0.055, 0.055, 1.05, steel)
  box(0, 0.16, -0.02, 0.075, 0.075, 0.48, steel)
  box(0, 0.16, -0.26, 0.1, 0.1, 0.08, glass)
  box(0, 0.16, 0.2, 0.1, 0.1, 0.08, glass)
  box(0.13, 0.05, 0.14, 0.045, 0.045, 0.2, steel)
  box(0, -0.12, 0.22, 0.09, 0.18, 0.12, 0x2b2f2a)
}

export function rangerView(scene, lit, effects) {
  const { put, paint, overlayPaint, circle, pixel, ring, surfaceMaterial } = effects
  const camera = new T.PerspectiveCamera(73, 1, 0.012, 65)
  const fog = new T.FogExp2(0xe4cdab, 0.041)
  const men = new Map(), clayMen = new Map()
  let clay = false
  function manGeometry(team, skinId, soft) {
    const cache = soft ? clayMen : men
    const key = (skinId ?? 'classic') + ':' + (team ? 1 : 0)
    if (!cache.has(key)) cache.set(key, geometry(box => rifleman(box, colors[team ? 1 : 0], skinId), soft))
    return cache.get(key)
  }
  const builds = { ak: rifle, awp: awpModel, pump: pumpModel, pistol: pistolModel,
    knife: knifeModel, shovel: shovelModel, rocket: rocketLauncherModel }
  const weaponGeometries = new Map()
  const weapons = Object.fromEntries(Object.entries(builds).map(([name, build]) => {
    const base = geometry(build)
    weaponGeometries.set(name, { base })
    const mesh = new T.Mesh(base, lit)
    mesh.scale.setScalar(0.35)
    mesh.visible = false
    camera.add(mesh)
    return [name, mesh]
  }))
  function setClay(enabled) {
    clay = enabled
    for (const [name, mesh] of Object.entries(weapons)) {
      if (!enabled) mesh.geometry = weaponGeometries.get(name).base
      mesh.material = surfaceMaterial(lit)
    }
  }
  const poses = {
    ak: { x: 0.078, y: -0.105, z: -0.37, pitch: -0.02, yaw: 0.12, roll: 0.025 },
    awp: { x: 0.078, y: -0.105, z: -0.37, pitch: -0.02, yaw: 0.12, roll: 0.025 },
    pump: { x: 0.078, y: -0.105, z: -0.37, pitch: -0.02, yaw: 0.12, roll: 0.025 },
    pistol: { x: 0.105, y: -0.12, z: -0.34, pitch: -0.02, yaw: 0.16, roll: 0.015 },
    knife: { x: 0.115, y: -0.13, z: -0.33, pitch: 0.12, yaw: 0.28, roll: -0.08 },
    shovel: { x: 0.11, y: -0.14, z: -0.35, pitch: 0.15, yaw: 0.22, roll: -0.1 },
    rocket: { x: 0.09, y: -0.11, z: -0.4, pitch: -0.015, yaw: 0.13, roll: 0.02 },
  }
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
  const deathMats = new Map()
  function deathMat(alpha) {
    if (alpha >= 0.999) return lit
    const step = Math.max(0.2, Math.min(0.8, Math.round(alpha * 5) / 5))
    if (!deathMats.has(step)) deathMats.set(step, new T.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: step,
    }))
    return deathMats.get(step)
  }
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
    const chosen = pov ? weapons[pov.actor.weapon] ?? null : null
    for (const mesh of Object.values(weapons)) mesh.visible = false
    if (chosen) {
      chosen.visible = !!pov.actor.hp && !(pov.actor.weapon === 'awp' && pov.actor.scope)
      if (clay && chosen.visible) {
        const name = pov.actor.weapon
        const entry = weaponGeometries.get(name)
        entry.clay ??= geometry(builds[name], true)
        chosen.geometry = entry.clay
      }
    }
    const weapon = chosen ?? weapons.ak
    if (!pov) return
    const { actor, yaw, pitch, crouch, slow } = pov
    camera.aspect = view.w / view.h
    camera.fov = actor.weapon === 'awp' && actor.scope ? 28 : crouch ? 69 : 73
    camera.updateProjectionMatrix()
    camera.position.set(pov.a, pov.z + (actor.hp ? (crouch ? crouchEye : rangerEye) : 0.23), pov.b)
    // Server recoil climbs the view so the crosshair stays on the true cone.
    const viewPitch = Math.max(-1.42, Math.min(1.42, pitch + (actor.recoil ?? 0)))
    const viewYaw = yaw + (actor.recoilYaw ?? 0)
    camera.rotation.set(viewPitch, -viewYaw, 0, 'YXZ')
    const settle = (slow ? 0.35 : 1) * (crouch ? 0.45 : 1)
    const kick = Math.min(1.2, Math.max(0, actor.cooldown - 1) * 0.35 +
      Math.min(1, (actor.recoil ?? 0) / 0.06) * 0.65)
    const reloadLeft = actor.reload ?? 0
    const reloadTotal = (WEAPONS[actor.weapon]?.reload ?? RIFLE.reload) || RIFLE.reload
    const reloadDip = reloadLeft > 0
      ? Math.min(1, (reloadTotal - reloadLeft) / 8, reloadLeft / 8) : 0
    const pose = poses[actor.weapon] ?? poses.ak
    weapon.position.set(
      pose.x + Math.sin(time * 1.7) * 0.0016 * settle,
      pose.y - (crouch ? 0.012 : 0) - reloadDip * 0.055 + Math.sin(3.2 * time) * 0.0018 * settle,
      pose.z + kick * 0.035 + reloadDip * 0.02,
    )
    weapon.rotation.set(
      pose.pitch + kick * 0.1 + reloadDip * 0.45,
      pose.yaw - (crouch ? 0.015 : 0) + Math.sin(time * 1.7) * 0.006 * settle - reloadDip * 0.15,
      pose.roll + (crouch ? -0.085 : 0) + Math.sin(3.2 * time) * 0.004 * settle + reloadDip * 0.3,
    )
    return camera
  }
  function drawCamp(g, offset, width, active, pov, time) {
    const range = isSprengplatz(g)
    const soilWorld = isTrenchworks(g)
    const c = active && (range ? g.range : soilWorld ? g.trench : g.camp)
    if (!range && !soilWorld) {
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
    if (range && Array.isArray(c.structureEvents) && c.structureEvents.length) {
      const state = g.structureState
      const life = 14
      for (const event of c.structureEvents) {
        if (!state || event.generation !== c.generation) continue
        const age = (c.time ?? 0) - event.tick
        if (!(age >= 0) || age >= life) continue
        const owner = state.ownerAt(event.ownerId)
        if (!owner) continue
        const cells = event.type === 'collapse' ? (event.cells ?? []) : (event.cell ? [event.cell] : [])
        const fade = 1 - age / life
        for (let i = 0; i < cells.length && i < 8; i++) {
          const cell = cells[i]
          if (!cell || !Number.isFinite(cell.x) || !Number.isFinite(cell.y) || !Number.isFinite(cell.z)) continue
          const a = owner.col + cell.x / 32
          const b = owner.row + cell.z / 32
          if (pov && Math.hypot(a - pov.a, b - pov.b) > 30) continue
          const y = owner.baseY + cell.y / 32 - age * age * 0.045
          const size = 0.045 + 0.055 * fade
          const color = event.color ?? (event.material === 'stone' ? 0x9a958c
            : event.material === 'foliage' ? 0x4d7634 : 0xb68655)
          put(pixel, paint(color), a, Math.max(0.02, y), b, size, size, size)
        }
      }
    }
    drawRifles([...g.party, ...(c.bots ?? [])], c, pov, g)
  }
  function drawRifles(fighters, c, pov, g = null) {
    // First-person bodies keep true scale for eye height; overhead riflemen
    // are enlarged so the stocky figures read clearly beside heroes and towers.
    const scale = pov ? 0.35 : 0.55
    const viewerTeam = pov?.actor.team ?? g?.hero?.team ?? 0
    for (const f of fighters) {
      if (!f.hp || f === pov?.actor ||
          (Number.isInteger(f.player) && f.player === pov?.actor?.player && f.type === 'ranger') ||
          (f.type !== 'ranger' && f.task !== 'bearer') || f.team == null) continue
      const soft = clay && f.team === viewerTeam
      const mesh = manGeometry(f.team, skinForSeat(g, f.player), soft)
      put(mesh, lit, f.a, f.z, f.b, scale, scale * (f.crouch ? 0.8 : 1), scale, soft).rotation.y = -f.yaw
      if ((f.markTicks ?? 0) > 0 || (f.vulnTicks ?? 0) > 0) {
        const head = f.z + (pov ? 0.78 : 1.06) * (f.crouch ? 0.86 : 1)
        put(pixel, paint(0xffd166), f.a, head + 0.06, f.b, 0.085, 0.085, 0.085)
        put(pixel, paint(0xfff4c7), f.a, head + 0.06, f.b, 0.04, 0.04, 0.04)
      }
    }
    // A fallen rifleman's body stays where the shot landed and plays its
    // topple before fading, sharing the between-snapshot timebase.
    for (const d of c.deaths ?? []) {
      if (!Number.isFinite(d.a) || !Number.isFinite(d.b) || !Number.isFinite(d.time)) continue
      if (pov && d.player && d.player === pov.actor?.player) continue
      const age = (c.time ?? 0) - d.time
      const side = (d.slot ?? 0) & 1 ? -1 : 1
      const pose = deathPose(age, side)
      if (!pose) continue
      const floor = Number.isFinite(d.z) ? d.z : 0
      const team = d.team === 1 ? 1 : 0
      const soft = clay && team === viewerTeam
      const mesh = manGeometry(team, skinForSeat(g, d.player), soft)
      const body = put(mesh, deathMat(pose.alpha), d.a,
        floor + pose.lift * scale, d.b, scale, scale * (d.crouch ? 0.8 : 1), scale, soft)
      body.rotation.set(pose.recoil, -(d.yaw ?? 0), pose.angle, 'YXZ')
      if (age >= 10 && age <= 20) {
        const k = (age - 10) / 10
        const dust = dustMat[Math.min(2, Math.floor(k * 3))]
        const spread = 0.28 + k * 0.5
        for (let i = 0; i < 6; i++) {
          const ang = i * Math.PI / 3 + d.a * 1.7
          const r = spread * (0.65 + 0.35 * (i % 2))
          cube(dust, d.a + Math.cos(ang) * r,
            floor + 0.06 + k * (0.18 + (i % 3) * 0.06),
            d.b + Math.sin(ang) * r, 0.12 * (1 - k) + 0.025)
        }
      }
    }
    // Grenades share the same first-person and overhead rendering path.
    for (const gr of c.grenades ?? []) {
      const z = (Number.isFinite(gr.z) ? gr.z : 0) + 0.09
      const team = colors[gr.team ?? 0]
      const blink = ((gr.fuse ?? 0) % 5) < 2 ? 0xfff2a6 : 0xff8b4a
      put(pixel, paint(0x343d4a), gr.a, z, gr.b, 0.17, 0.2, 0.17)
      put(pixel, paint(team), gr.a, z + 0.01, gr.b, 0.18, 0.055, 0.18)
      put(pixel, paint(0xffd47a), gr.a, z + 0.13, gr.b, 0.075, 0.055, 0.075)
      put(pixel, paint(blink), gr.a + 0.03, z + 0.17, gr.b, 0.045, 0.045, 0.045)
    }
    // Rocket projectiles: dark tube, hot nose and a short exhaust flare.
    for (const rocket of c.rockets ?? []) {
      if (!Number.isFinite(rocket.a) || !Number.isFinite(rocket.b)) continue
      const dir = rocket.direction ?? { a: 1, b: 0, z: 0 }
      const len = Math.hypot(dir.a, dir.b, dir.z) || 1
      const v = new T.Vector3(dir.a / len, dir.z / len, dir.b / len)
      const z = (Number.isFinite(rocket.z) ? rocket.z : 0)
      const body = put(pixel, paint(0x46515d), rocket.a, z, rocket.b, 0.1, 0.36, 0.1)
      body.quaternion.setFromUnitVectors(up, v)
      const nose = put(pixel, paint(0xd85f3c), rocket.a + v.x * 0.2, z + v.y * 0.2, rocket.b + v.z * 0.2, 0.11, 0.12, 0.11)
      nose.quaternion.copy(body.quaternion)
      const flame = put(pixel, paint(0xffb347), rocket.a - v.x * 0.24, z - v.y * 0.24, rocket.b - v.z * 0.24, 0.08, 0.16, 0.08)
      flame.quaternion.copy(body.quaternion)
      streak(
        new T.Vector3(rocket.a - v.x * 0.3, z - v.y * 0.3, rocket.b - v.z * 0.3),
        new T.Vector3(rocket.a - v.x * 0.95, z - v.y * 0.95, rocket.b - v.z * 0.95),
        glowMat[1], 0.07,
      )
    }
    if (!g?.range) for (const b of c.grenadeBursts ?? []) {
      const k = Math.max(0, Math.min(1, (b.life ?? 0) / 8))
      const max = b.radius ?? 3.2
      const r = max * (0.25 + (1 - k) * 0.75)
      const z = (b.z ?? 0) + 0.06
      const flashBurst = b.kind === 'flash'
      put(ring, paint(flashBurst ? 0xfffbe8 : 0xff9d45), b.a, z, b.b, r, r, 1).rotation.x = -Math.PI / 2
      put(ring, paint(flashBurst ? 0xffffff : 0xffe9a8), b.a, z + 0.02, b.b, r * 0.62, r * 0.62, 1).rotation.x = -Math.PI / 2
      for (let i = 0; i < 7; i++) {
        const ang = i * 0.8976 + (b.a + b.b)
        const lift = 0.12 + k * 0.42 + (i % 2) * 0.12
        put(pixel, paint(flashBurst ? (i % 2 ? 0xf4ffff : 0xffffff) : i % 2 ? 0xffc45c : 0xfff0b0),
          b.a + Math.cos(ang) * r * 0.42, z + lift,
          b.b + Math.sin(ang) * r * 0.42, 0.07 + k * 0.05, 0.07 + k * 0.05, 0.07 + k * 0.05)
      }
    }
    // Rifle tracers: bright core with a warm halo, flying from muzzle to impact.
    // Melee strikes have no projectile or muzzle flash.
    for (const s of c.shots ?? []) {
      if (s.melee) continue
      const age = Number.isFinite(c.time) && Number.isFinite(s.time)
        ? Math.max(0, Math.min(2, c.time - s.time)) : 0
      const stage = Math.min(2, Math.floor(age))
      const rawFrom = new T.Vector3(...s.from), rawTo = new T.Vector3(...s.to)
      const span = rawTo.clone().sub(rawFrom)
      const dist = span.length()
      if (dist < 1e-4) continue
      const dir = span.clone().divideScalar(dist)
      // Start at the rifle muzzle instead of the shooter's eye.
      const from = rawFrom.clone().addScaledVector(dir, Math.min(0.55, dist * 0.45))
      const line = rawTo.clone().sub(from)
      const len = line.length()
      if (len > 0.02) {
        const headFrac = Math.min(1, (age + 1) / 3)
        const trail = Math.min(len, 2.6)
        const head = from.clone().addScaledVector(line, headFrac)
        const tail = from.clone().addScaledVector(line, Math.max(0, headFrac - trail / len))
        const fade = 1 - age * 0.18
        streak(tail, head, glowMat[stage], 0.06 * fade)
        streak(tail, head, coreMat[stage], 0.02 * fade)
        cube(coreMat[stage], head.x, head.y, head.z, 0.05 * fade)
      }
      if (age < 1) {
        const m = from.clone().addScaledVector(dir, Math.min(len, 0.1))
        cube(flashMat, m.x, m.y, m.z, 0.16)
        streak(from, from.clone().addScaledVector(dir, Math.min(len, 0.5)), glowMat[0], 0.11)
        for (let k = 0; k < 3; k++) {
          const ang = k * 2.094 + s.time * 1.3
          cube(flashMat, m.x + Math.cos(ang) * 0.1, m.y + Math.sin(ang) * 0.08, m.z + Math.sin(ang * 2) * 0.06, 0.055)
        }
      }
      if (s.hit || (age < 2 && s.blocked !== false)) {
        const mats = s.hit ? hotMat : dustMat
        const spread = (s.hit ? 0.13 : 0.08) * (0.6 + age * 0.55)
        const count = s.hit ? 6 : 4
        for (let k = 0; k < count; k++) {
          const ang = k * 2.399 + s.time * 1.7
          const r = spread * (0.55 + 0.45 * Math.sin(k * 2.1 + s.time) ** 2)
          const lift = Math.sin(k * 1.31 + rawTo.x) * 0.7
          cube(mats[stage], rawTo.x + Math.cos(ang) * r, rawTo.y + lift * r + (s.hit ? 0.02 : 0.05) + age * 0.025,
            rawTo.z + Math.sin(ang) * r, (s.hit ? 0.065 : 0.055) * (1 - age * 0.22))
        }
      }
    }
    // Loose shovel dirt is cosmetic and never authoritative terrain.
    for (const event of c.soilEvents ?? []) {
      if (event.blocked || !Number.isFinite(event.col) || !Number.isFinite(event.row)) continue
      const age = (c.time ?? 0) - (event.tick ?? 0)
      if (!(age >= 0) || age > 10) continue
      const fade = 1 - age / 10
      for (let k = 0; k < 5; k++) {
        const ang = k * 1.256 + event.col * 0.7 + event.row * 0.3
        const r = (0.08 + (event.mode === 'fill' ? 0.12 : 0.3) * age / 10) * (0.6 + (k % 2) * 0.4)
        const lift = age * 0.025 + (k % 3) * 0.02
        put(pixel, paint(k % 2 ? 0x9b7250 : 0x7d5a3c),
          event.col + Math.cos(ang) * r,
          -((event.previous ?? 0) / 32) + lift,
          event.row + Math.sin(ang) * r,
          0.055 * fade + 0.01, 0.055 * fade + 0.01, 0.055 * fade + 0.01)
      }
    }
  }
  return { perspective, drawCamp, drawRifles, setClay }
}
