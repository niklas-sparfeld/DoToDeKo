import * as T from './vendor/three.module.min.js'
import { seededRandom } from './world.js'
import { ruinModel } from './ruin-model.js'
import { paint, unit } from './voxels.js'

// A small repeating stipple in linear light. Keep the individual pixels up
// close and let mipmaps average them as the camera pulls back.
function stipple() {
  const size = 64, data = new Uint8Array(size * size * 4), r = seededRandom(903)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = (x + y) % 2 ? 36 : 0
    const l = 143 + d + r(76)
    data.set([l, l, l, 255], (x + size * y) * 4)
  }
  const map = new T.DataTexture(data, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.NearestFilter
  map.minFilter = T.NearestMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}
export const ruinMaterial = new T.MeshLambertMaterial({ vertexColors: true, map: stipple() })

const cube = new T.BoxGeometry()
const crag = new T.IcosahedronGeometry(0.5)
const drum = new T.CylinderGeometry(0.5, 0.5, 1, 16)
const up = new T.Vector3(0, 1, 0)
// One indexed mesh per site, in the same 32 units per tile as the watchtowers.
// Project grain onto each face in model space so long beams keep fine detail.
function masonry(coarse) {
  const positions = [], colors = [], uv = [], indices = []
  const v = new T.Vector3(), n = new T.Vector3(), q = new T.Quaternion()
  function add(shape, x, y, z, w, h, d, color, rotation, shade = 1) {
    // Retain the masonry cores and silhouette, omit ivy and small stones.
    if (coarse && Math.max(w, h, d) < 12) return
    const offset = positions.length / 3, { position, normal } = shape.attributes
    const c = paint(color)
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).set(v.x * w, v.y * h, v.z * d)
      n.fromBufferAttribute(normal, i)
      if (rotation) {
        v.applyQuaternion(rotation)
        n.applyQuaternion(rotation)
      }
      v.x += x
      v.y += y
      v.z += z
      positions.push(v.x / unit, v.y / unit, v.z / unit)
      const side = Math.abs(n.x) > Math.abs(n.z)
      const top = Math.abs(n.y) > Math.max(Math.abs(n.x), Math.abs(n.z))
      uv.push((side && !top ? v.z : v.x) / 32, (top ? v.z : v.y) / 32)
      const light = shade * (0.84 + 0.34 * position.getY(i))
      colors.push(c.r * light, c.g * light, c.b * light)
    }
    const index = shape.index
    for (let i = 0; i < (index?.count ?? position.count); i++) indices.push(offset + (index ? index.getX(i) : i))
  }
  function box(x, y, z, w, h, d, color, shade, yaw = 0) {
    add(cube, x, y + h/2, z, w, h, d, color, q.setFromAxisAngle(up, yaw), shade)
  }
  function beam(a, b, w, color, d = w) {
    const dir = new T.Vector3(b[0]-a[0], b[1]-a[1], b[2]-a[2])
    const length = dir.length()
    add(cube, (a[0]+b[0])/2, (a[1]+b[1])/2, (a[2]+b[2])/2, w, length, d, color,
      q.setFromUnitVectors(up, dir.normalize()))
  }
  function rock(x, y, z, w, h, d, color, angle = 0) {
    add(crag, x, y, z, w, h, d, color, q.setFromAxisAngle(up, angle))
  }
  function cylinder(x, y, z, diameter, h, color) {
    add(drum, x, y + h/2, z, diameter, h, diameter, color)
  }
  function geometry() {
    const geo = new T.BufferGeometry()
    geo.setIndex(indices)
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.computeVertexNormals()
    return geo
  }
  return { box, beam, rock, cylinder, geometry }
}

export function ruinGeometry(depth, coarse = false) {
  const mesh = masonry(coarse)
  ruinModel(depth, mesh)
  return mesh.geometry()
}
