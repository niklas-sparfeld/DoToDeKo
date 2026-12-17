import * as T from './vendor/three.module.min.js'
import { Batch, random } from './voxels.js'
import { cover, radius, capture } from './camp.js'

const colors = [0x22e7ce, 0xff5142]
const timber = 0x825032, iron = 0x344055, brass = 0xffbc53
function model(build) {
  const batch = new Batch()
  build((x, y, z, w, h, d, color) => batch.box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color))
  const mesh = new T.Mesh(batch.geometry(), new T.MeshLambertMaterial({ vertexColors: true }))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

function clearing(box) {
  const rand = random(731)
  box(0, -0.5, 0, 100, 0.5, 100, 0x63814b)
  for (let x = -14; x <= 14; x++) for (let z = -16; z <= 16; z++) {
    const path = Math.abs(x) < 2 + rand(2) || Math.hypot(x, z) < 5 + rand(2) || Math.abs(z) < 2
    const shades = path ? [0xad8153, 0xb68b60, 0xc09566] : [0x7d944e, 0x708849, 0x748e52]
    box(x, 0, z, 1, 0, 1, shades[rand(3)])
    for (let i = 0; i < 4; i++) {
      const px = x + rand(90) / 100 - 0.45, pz = z + rand(90) / 100 - 0.45
      box(px, 0.003, pz, 0.06 + rand(18) / 100, path ? 0.008 : rand(22) / 100, 0.09,
        path ? 0x966d49 : rand(17) ? 0x9dae55 : 0xffcd6c)
    }
  }
  for (let i = 0; i < 620; i++) {
    const x = rand(720) / 10 - 36, z = rand(720) / 10 - 36
    if (Math.abs(x) < 15 && Math.abs(z) < 17) continue
    const h = 6 + rand(10)
    box(x, 0, z, 0.7, h, 0.7, 0x603e30)
    for (let j = 0; j < 5; j++) {
      const w = (5 - j) * h * 0.1
      box(x, h * (0.28 + j * 0.15), z, w, h * 0.19, w, [0x18443d, 0x235645, 0x30694a, 0x407f50, 0x619657][j])
    }
    box(x, 0, z, 2, rand(21) / 10, 2, 0x38613f)
  }
  for (const o of cover) {
    const { x, z, w, d } = o
    if (o.kind === 'tent') {
      const front = z - Math.sign(z) * 2.5
      for (let i = -10; i <= 10; i++) {
        const height = 3.25 - Math.abs(i) * 0.28
        const a = x + i * 0.19
        box(a, 0, z, 0.2, height, d, i % 4 ? 0xe9bd7a : 0xc7985a)
        if (Math.abs(i) < 4) box(a, 0, front, 0.2, height - 0.43, 0.03, 0x37292a)
        for (const side of [-1, 1]) box(a, height - 0.18, z + side * 2.32, 0.21, 0.21, 0.24, 0x9c5535)
      }
      box(x, 3.22, z, 0.16, 0.17, 5.7, timber)
      box(x, 0, front, 0.13, 3.3, 0.16, timber)
    } else if (o.kind === 'wall') {
      const across = w > d
      for (let i = 0; i < Math.max(w, d) * 3; i++) {
        const t = (i + 0.5) / 3 - Math.max(w, d) / 2
        const a = x + (across ? t : 0), b = z + (across ? 0 : t), h = 1.8 + rand(4) / 10
        box(a, 0, b, 0.32, h, 0.32, rand(2) ? timber : 0x995f39)
        box(a, h, b, 0.22, 0.16, 0.22, 0xd59f63)
      }
      for (const y of [0.35, 1.35]) box(x, y, z, w, 0.18, d, 0x593528)
    } else {
      box(x, 0, z, w, 1.65, d, 0xb17943)
      for (const y of [0.1, 1.4]) box(x, y, z, w + 0.04, 0.14, d + 0.04, iron)
      for (const side of [-1, 1]) box(x + side * 0.6, 0, z, 0.14, 1.68, d + 0.02, timber)
    }
  }
  for (const x of [-6.6, 6.6]) {
    for (let i = 0; i < 12; i++)
      box(x + Math.sin(i * Math.PI / 6) * 0.86, 0, Math.cos(i * Math.PI / 6) * 0.86, 0.38, 0.32, 0.38, 0x68636a)
    for (const s of [-1, 1]) {
      box(x, 0, s * 0.3, 1.35, 0.23, 0.24, timber)
      box(x + s * 0.3, 0.23, 0, 0.24, 0.23, 1.35, timber)
    }
  }
  box(0, 0, 0, 0.12, 5.2, 0.12, timber)
  box(0, 5.2, 0, 0.23, 0.23, 0.23, brass)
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

export function campScene(canvas) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true })
  renderer.shadowMap.enabled = true
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(73, 1, 0.035, 90)
  scene.background = new T.Color(0xffdfae)
  scene.fog = new T.FogExp2(0xe4cdab, 0.037)
  const sun = new T.DirectionalLight(0xffdda1, 2.3)
  sun.position.set(-14, 23, -10)
  sun.castShadow = true
  sun.shadow.mapSize.set(1536, 1536)
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, far: 65 })
  sun.shadow.normalBias = 0.035
  scene.add(camera, sun, new T.HemisphereLight(0xfff8ee, 0xb2c0dc, 1.62), model(clearing))
  const weapon = model(crossbow)
  weapon.castShadow = false
  camera.add(weapon)
  const men = Array.from({ length: 10 }, (_, i) => model(box => ranger(box, colors[i % 2])))
  const flag = new T.Mesh(new T.BoxGeometry(2.1, 1.3, 0.06), new T.MeshBasicMaterial())
  const ring = new T.Mesh(new T.RingGeometry(radius - 0.12, radius, 64), flag.material)
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.035
  scene.add(...men, flag, ring)
  const fires = [-6.6, 6.6].map(x => {
    const light = new T.PointLight(0xff8126, 16, 8)
    light.position.set(x, 1.1, 0)
    scene.add(light)
    for (let i = 0; i < 7; i++) {
      const flame = new T.Mesh(new T.BoxGeometry(0.28, 1, 0.28), new T.MeshBasicMaterial({ color: i % 2 ? 0xff7822 : 0xffdc51 }))
      flame.position.set(Math.sin(i * 2) * 0.32, -0.55, Math.cos(i * 2) * 0.32)
      light.add(flame)
    }
    return light
  })
  const beam = new T.BoxGeometry(0.035, 0.035, 1)
  const shots = men.map(() => new T.Mesh(beam, new T.MeshBasicMaterial()))
  scene.add(...shots)
  return (c, me, yaw, pitch, now) => {
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      renderer.setSize(innerWidth, innerHeight, false)
      camera.aspect = innerWidth / innerHeight
      camera.updateProjectionMatrix()
    }
    const t = now / 1000
    if (me) {
      camera.position.set(me.x, me.hp ? 1.55 : 0.65, me.z)
      camera.rotation.set(pitch, -yaw, 0, 'YXZ')
    } else {
      camera.position.set(3, 4, 13)
      camera.lookAt(0, 1.9, 0)
    }
    weapon.visible = !!me?.hp
    weapon.position.set(0.14, -0.31 + Math.sin(3 * t) * 0.004, -0.49 + Math.max(0, (me?.cooldown ?? 0) - 5) * 0.014)
    weapon.rotation.y = 0.19
    flag.material.color.setHex(Math.abs(c.flag) < capture ? 0xffedb5 : colors[Number(c.flag < 0)])
    flag.position.set(1, 3.2 + Math.abs(c.flag) / capture, 0)
    flag.rotation.y = 0.14 * Math.sin(t * 3)
    fires.forEach(light => {
      light.intensity = 17 + Math.sin(t * 17) * 3
      light.children.forEach((f, i) => f.scale.y = 0.9 + 0.55 * Math.sin(t * 9 + i * 13))
    })
    men.forEach((mesh, i) => {
      const f = c.fighters[i]
      mesh.visible = !!f.hp && f !== me
      mesh.position.set(f.x, 0, f.z)
      mesh.rotation.y = -f.yaw
      const shot = c.shots[i], line = shots[i]
      line.visible = !!shot
      if (!shot) return
      line.material.color.setHex(colors[shot.team])
      line.position.set(shot.x, 1.35, shot.z)
      const end = new T.Vector3(shot.endX, shot.y, shot.endZ)
      line.scale.z = line.position.distanceTo(end)
      line.lookAt(end)
      line.position.lerp(end, 0.5)
    })
    renderer.render(scene, camera)
  }
}
