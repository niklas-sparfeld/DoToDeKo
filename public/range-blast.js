import * as T from './vendor/three.module.min.js'

// One draw for the whole salvo. Keep the flash, billows and ballistic
// fragments on separate trajectories, all anchored at the actual hit.
export function rangeBlasts(scene) {
  const shape = new T.Object3D(), tint = new T.Color()
  const capacity = 1024
  let cloud
  function puff(x, y, z, w, h, color, angle) {
    if (w <= 0 || cloud.count >= capacity) return
    shape.position.set(x, y, z)
    shape.rotation.set(angle * 0.6, angle, angle * 0.3)
    shape.scale.set(w, h, w)
    shape.updateMatrix()
    cloud.setMatrixAt(cloud.count, shape.matrix)
    cloud.setColorAt(cloud.count++, tint.setHex(color))
  }

  function draw(b) {
    const age = Math.max(0, (32 - b.life) / 20)
    const size = b.kind === 'rocket' ? 1.5 : 1.8
    const base = b.z + 0.08
    const seed = b.a + b.b
    const spread = 1 - Math.exp(-age * 11)
    const core = size * Math.max(0, 1 - age * 3)
    puff(b.a, base, b.b, core, core, 0xfffbd6, seed)
    if (age < 0.18) {
      for (let i = 0; i < 10; i++) {
        const a = i * 2.4 + seed
        puff(b.a + Math.cos(a) * core * 0.42, base + i % 4 * core * 0.13,
          b.b + Math.sin(a) * core * 0.42, core * 0.52, core * 0.65, i % 2 ? 0xffdc57 : 0xff9519, a)
      }
    }
    for (let i = 0; i < 46; i++) {
      const angle = seed + i * 2.4
      const x = Math.cos(angle), z = Math.sin(angle)
      const speed = 0.5 + (i * 13 % 19) / 20
      const r = size * speed * spread * (i % 4 ? 1 : 0.32)
      const t = age - i % 6 * 0.023
      if (t >= 0) {
        const heat = t / (0.29 + 0.2 * speed)
        const fire = heat < 1
        const color = heat < 0.24 ? 0xfff6ad : heat < 0.55 ? 0xffbf22 : heat < 0.8 ? 0xff6412 :
          fire ? 0xc63309 : heat < 1.22 ? 0x502918 : [0x171719, 0x302d2c, 0x242123][i % 3]
        const width = size * (0.22 + speed * 0.21) * Math.min(1, 0.3 + t * 9, (1.55 - t - i % 4 * 0.1) * 2)
        const lift = size * (0.12 + (1.55 - speed) * spread * 0.65 + t * (0.75 + i % 5 * 0.16))
        puff(b.a + x * r * 0.6 + t * t * 0.32, base + lift, b.b + z * r * 0.6,
          width, width * (fire ? 1.4 : 1), color, angle + t * 1.2)
      }
      if (age < 0.75) {
        const lift = age * (2.6 + i % 7 * 0.65 - 9 * age)
        const distance = r * (0.5 + age * 1.8)
        if (lift > 0) puff(b.a + x * distance, base + lift, b.b + z * distance,
          0.036, 0.16 - age * 0.14, i % 3 ? 0xffbc43 : 0x472a1f, angle + age * 8)
        if (age < 0.32) puff(b.a + x * size * spread, base, b.b + z * size * spread,
          0.22 - age * 0.66, 0.08, 0xffd989, angle)
      }
    }
  }

  return range => {
    if (cloud) cloud.visible = false
    if (!range?.rocketBursts?.length && !range?.grenadeBursts?.length) return
    if (!cloud) {
      cloud = new T.InstancedMesh(billowGeometry(), new T.MeshBasicMaterial({ vertexColors: true }), capacity)
      cloud.frustumCulled = false
      cloud.instanceMatrix.setUsage(T.DynamicDrawUsage)
      scene.add(cloud)
    }
    cloud.count = 0
    for (const b of range.rocketBursts) draw(b)
    for (const b of range.grenadeBursts) draw(b)
    cloud.visible = cloud.count > 0
    cloud.instanceMatrix.needsUpdate = true
    if (cloud.instanceColor) cloud.instanceColor.needsUpdate = true
  }
}

// Faceted, self-lit billows keep their warm highlights in shadow.
function billowGeometry() {
  const geo = new T.DodecahedronGeometry(0.64)
  const normals = geo.attributes.normal, colors = []
  for (let i = 0; i < normals.count; i++) {
    const shade = 0.8 + normals.getY(i) * 0.18 + normals.getX(i) * 0.12
    colors.push(shade, shade, shade)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geo
}
