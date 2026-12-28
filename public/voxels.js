import { unit, gold, charcoal, wood, bone, slate, tileRed, beam, signs } from './voxel-models.js'
import { SKIN_LOOKS } from './skins.js'
export { unit, random, casting, vane, tower, gate } from './voxel-models.js'
import * as T from './vendor/three.module.min.js'

// Model coordinates are in voxels. Boxes are centered horizontally and start at their base.
const cube = new T.BoxGeometry()
// Each box already has three copies of each corner, one per face. In clay
// mode inset the faces and bridge the gaps. The original face coordinates
// remain in the normal axis, so restoring voxels needs no position backup.
const cornerFaces = Array.from({ length: 8 }, () => [])
const cornerCodes = Array.from({ length: 24 }, (_, i) => {
  const p = cube.attributes.position
  const corner = Number(p.getX(i) > 0) + 2 * Number(p.getY(i) > 0) + 4 * Number(p.getZ(i) > 0)
  cornerFaces[corner][Math.floor(i / 8)] = i
  return corner + 1
})
const bridges = []
for (const [corner, faces] of cornerFaces.entries()) {
  const positive = axis => (corner >> axis) & 1
  const [x, y, z] = faces
  if (positive(0) ^ positive(1) ^ positive(2)) bridges.push(x, y, z)
  else bridges.push(x, z, y)
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, c = (a + 2) % 3
    if (positive(c)) continue
    const end = cornerFaces[corner + (1 << c)]
    const [u, v] = positive(a) === positive(b) ? [a, b] : [b, a]
    bridges.push(faces[u], faces[v], end[v], faces[u], end[v], end[u])
  }
}

export function setClayEdges(geo, clay) {
  const codes = geo.attributes.clayCorner?.array
  if (!codes || !!geo.userData.rounded === clay) return
  const position = geo.attributes.position
  const p = position.array
  const limits = new Float32Array(6)
  const { starts, count } = geo.userData.clayEdges
  for (const start of starts) {
    for (let axis = 0; axis < 3; axis++) {
      limits[axis] = p[(start + cornerFaces[0][axis]) * 3 + axis]
      limits[axis + 3] = p[(start + cornerFaces[7][axis]) * 3 + axis]
    }
    const bank = (codes[start] - 1) >> 3
    const lip = Math.min(1.5 / unit, (limits[4] - limits[1]) * 0.6)
    for (let i = 0; i < 24; i++) {
      const corner = (codes[start + i] - 1) & 7
      const face = Math.floor(i / 8)
      for (let axis = 0; axis < 3; axis++) {
        if (axis === face) continue
        const high = (corner >> axis) & 1
        let inset = 0
        if (clay && bank) {
          // Only the upper rim facing a drop. Leave tile joins flush.
          const side = axis === 1 ? face : axis
          if ((corner & 2) && (axis === 1 || face === 1) &&
              (bank & (1 << (side + ((corner >> side) & 1))))) inset = lip
        } else if (clay) inset = (limits[axis + 3] - limits[axis]) * 0.235
        p[3 * (start + i) + axis] = limits[axis + high * 3] + (high ? -inset : inset)
      }
    }
  }
  position.needsUpdate = true
  geo.setDrawRange(0, clay ? geo.index.count : count)
  geo.userData.rounded = clay
}

export function prepareClayEdges(geo) {
  const codes = geo.attributes.clayCorner?.array
  if (!codes) return
  const starts = []
  for (let i = 0; i < codes.length; i++) if (codes[i]) {
    starts.push(i)
    i += 23
  }
  const old = geo.index.array
  const indices = new old.constructor(old.length + starts.length * bridges.length)
  indices.set(old)
  let cursor = old.length
  for (const start of starts) for (const offset of bridges) indices[cursor++] = start + offset
  geo.setIndex(new T.BufferAttribute(indices, 1))
  geo.setDrawRange(0, old.length)
  geo.userData.clayEdges = { starts: new Uint32Array(starts), count: old.length }
}

const colors = new Map()
export function paint(hex) {
  if (!colors.has(hex)) colors.set(hex, new T.Color(hex))
  return colors.get(hex)
}
export class Batch {
  constructor({ foliage = false } = {}) {
    this.canopies = foliage ? [] : null
    this.v = new Float32Array(0)
    this.n = new Float32Array(0)
    this.c = new Float32Array(0)
    this.i = new Uint32Array(0)
    this.vCount = 0
    this.iCount = 0
  }
  get vertices() { return this.v.subarray(0, this.vCount) }
  get normals() { return this.n.subarray(0, this.vCount) }
  get colors() { return this.c.subarray(0, this.vCount) }
  get indices() { return this.i.subarray(0, this.iCount) }
  get vertexCount() { return this.vCount / 3 }
  reserve(floats, indices = 0) {
    if (this.vCount + floats > this.v.length) {
      const size = Math.max(256, Math.ceil((this.vCount + floats) * 1.5))
      for (const key of ['v', 'n', 'c']) {
        const next = new Float32Array(size)
        next.set(this[key])
        this[key] = next
      }
    }
    if (this.iCount + indices > this.i.length) {
      const size = Math.max(384, Math.ceil((this.iCount + indices) * 1.5))
      const next = new Uint32Array(size)
      next.set(this.i)
      this.i = next
    }
  }
  addVertex(x, y, z, nx, ny, nz, r, g, b) {
    if (this.vCount + 3 > this.v.length) {
      const size = Math.max(256, Math.ceil((this.vCount + 3) * 1.5))
      for (const key of ['v', 'n', 'c']) {
        const next = new Float32Array(size)
        next.set(this[key])
        this[key] = next
      }
    }
    const i = this.vCount
    this.v[i] = x
    this.v[i + 1] = y
    this.v[i + 2] = z
    this.n[i] = nx
    this.n[i + 1] = ny
    this.n[i + 2] = nz
    this.c[i] = r
    this.c[i + 1] = g
    this.c[i + 2] = b
    this.vCount = i + 3
  }
  addTriangle(a, b, c) {
    if (this.iCount + 3 > this.i.length) {
      const size = Math.max(384, Math.ceil((this.iCount + 3) * 1.5))
      const next = new Uint32Array(size)
      next.set(this.i)
      this.i = next
    }
    const i = this.iCount
    this.i[i] = a
    this.i[i + 1] = b
    this.i[i + 2] = c
    this.iCount = i + 3
  }
  at(x, z) {
    return (a, y, b, w, h, d, color, shade = 1, meta) =>
      this.box(x * unit + a, y, z * unit + b, w, h, d, color, shade, meta)
  }
  box(x, y, z, w, h, d, color, shade = 1, meta) {
    const c = paint(color)
    const { position: p, normal: n } = cube.attributes
    const pa = p.array, na = n.array, ia = cube.index.array
    // A zero-height box is just its upper quad (ground details).
    const start = h ? 0 : 8,
      end = h ? 24 : 12
    const count = end - start
    const offset = this.vCount / 3
    if (this.canopies && ((meta?.role === 'foliage' && Math.min(w, h, d) >= 2) ||
        (meta?.material === 'stone' && Math.max(w, h, d) <= 8 && h >= 2))) this.canopies.push([offset, 0])
    if (this.canopies && meta?.bank && h > 0) this.canopies.push([offset, meta.bank])
    this.reserve(count * 3, count * 1.5)
    const v = this.v, normals = this.n, colors = this.c, indices = this.i
    const fn = typeof shade === 'function' ? shade : null
    const fixed = fn ? 0 : shade
    let vi = this.vCount
    for (let i = start; i < end; i++) {
      const j = i * 3
      const px = pa[j], py = pa[j + 1] + 0.5, pz = pa[j + 2]
      const ux = (x + px * w) / unit, uy = (y + py * h) / unit, uz = (z + pz * d) / unit
      v[vi] = ux
      v[vi + 1] = uy
      v[vi + 2] = uz
      normals[vi] = na[j]
      normals[vi + 1] = na[j + 1]
      normals[vi + 2] = na[j + 2]
      const brightness = fn ? fn(ux, uz) : fixed
      const light = brightness * (0.69 + 0.31 * py)
      colors[vi] = c.r * light
      colors[vi + 1] = c.g * light
      colors[vi + 2] = c.b * light
      vi += 3
    }
    let ii = this.iCount
    for (let i = start * 1.5; i < end * 1.5; i++) indices[ii++] = offset + ia[i] - start
    this.vCount = vi
    this.iCount = ii
  }
  // Terrain is immutable after upload except for the trail colour buffer.
  packed() {
    const geo = this.geometry(false)
    geo.computeBoundingSphere()
    const { center, radius } = geo.boundingSphere
    const normal = new Int8Array(this.vCount), color = new Uint8Array(this.vCount)
    for (let i = 0; i < this.vCount; i++) {
      normal[i] = Math.round(this.n[i] * 127)
      color[i] = Math.round(Math.max(0, Math.min(1, this.c[i])) * 255)
    }
    const index = this.vertexCount < 65536 ? new Uint16Array(this.indices) : this.indices.slice()
    const canopy = geo.getAttribute('clayCorner')?.array
    return { position: this.vertices.slice(), normal, color, index, canopy, sphere: { center: center.toArray(), radius } }
  }
  geometry(prepare = true) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(this.v.subarray(0, this.vCount), 3))
    geo.setAttribute('normal', new T.BufferAttribute(this.n.subarray(0, this.vCount), 3))
    geo.setAttribute('color', new T.BufferAttribute(this.c.subarray(0, this.vCount), 3))
    geo.setIndex(new T.BufferAttribute(this.i.subarray(0, this.iCount), 1))
    if (this.canopies?.length) {
      // Low three bits after subtracting one identify the box corner.
      // Upper bits mark exposed bank sides. Zero leaves a vertex alone.
      const corners = new Uint8Array(this.vertexCount)
      for (const [offset, mask] of this.canopies) {
        for (let i = 0; i < 24; i++) corners[offset + i] = cornerCodes[i] + mask * 8
      }
      geo.setAttribute('clayCorner', new T.BufferAttribute(corners, 1))
      if (prepare) prepareClayEdges(geo)
    }
    return geo
  }
}
// Collectible ground items. Each stands upright around the tile centre and is
// deliberately chunky so it reads from the overhead camera.
export function itemModel(b, entry, glowColor = '#ffd46b') {
  switch (entry?.icon) {
    case 'fang':
      b(0, 0, 0, 11, 3, 11, '#2a1c14')
      b(0, 3, 0, 8, 5, 8, '#7a4a27')
      b(0, 5, 0, 9, 1.2, 9, '#e3b45e')
      b(0, 8, 0, 4, 12, 4, '#f4ead0')
      b(2, 14, 1, 4, 7, 4, '#fbf3df')
      b(4, 20, 1, 4, 6, 3, '#fffaf0')
      b(5.5, 25, 1.5, 2, 4, 2, '#ffffff')
      b(-4.5, 5, 4, 1.5, 8, 1.5, '#8a5a32')
      b(4.5, 4, 4, 1.5, 7, 1.5, '#8a5a32')
      b(0, 9, 2.1, 1.4, 2, 0.8, '#ffe7a8')
      break
    case 'prism':
      b(0, 0, 0, 14, 3, 14, '#22314a')
      b(0, 3, 0, 10, 6, 10, '#5ab8ff')
      b(0, 9, 0, 8, 6, 8, '#8cd9ff')
      b(0, 15, 0, 6, 6, 6, '#c6a0ff')
      b(0, 21, 0, 4, 5, 4, '#f2e4ff')
      b(0, 26, 0, 2, 3, 2, '#ffffff')
      b(-7, 3, 0, 3, 9, 3, '#b899ff')
      b(7, 3, 0, 3, 7, 3, '#7fe9ff')
      b(0, 3, 7, 3, 8, 3, '#8fb6ff')
      b(0, 4, -7, 3, 5, 3, '#c6a0ff')
      b(0, 12, 4, 1.5, 5, 0.8, '#edf9ff')
      break
    case 'shell':
      b(0, 0, 0, 22, 3, 16, '#3d4a53')
      b(0, 1, 0, 24, 1.5, 18, '#e3b45e')
      b(0, 3, 0, 20, 5, 15, '#7f909b')
      b(0, 8, 0, 17, 5, 13, '#aebdc7')
      b(0, 13, 0, 13, 4, 11, '#d2dde3')
      b(0, 17, 0, 8, 3, 7, '#edf3f5')
      for (const x of [-7, 0, 7]) b(x, 4, 7.6, 2, 9, 1, '#4f6470')
      b(-9.5, 8, 0, 2, 5, 11, '#6f8591')
      b(9.5, 8, 0, 2, 5, 11, '#6f8591')
      b(0, 20, 0, 4, 2, 4, '#e3b45e')
      break
    case 'moonfang':
      b(0, 0, 0, 13, 3, 13, '#1b2435')
      b(0, 3, 0, 9, 2, 9, '#e3b45e')
      b(-5, 5, 0, 4, 11, 4, '#f4ead0')
      b(-3, 15, 0, 5, 5, 4, '#fff7e4')
      b(1, 19, 0, 5, 4, 4, '#fffdf5')
      b(6, 15, 0, 3, 5, 3, '#cfefff')
      b(8, 10, 0, 3, 5, 3, '#b7e6ff')
      b(-1, 9, 3, 2.2, 6, 1.5, '#8fe1ff')
      b(4, 12, 1, 2, 3, 2.4, '#d8f6ff')
      b(-5, 5, 4.1, 1.4, 3, 0.8, '#ffffff')
      break
    case 'wardplate':
      b(0, 0, 0, 12, 3, 9, '#2e3a45')
      b(-9, 10, 0, 6, 8, 9, '#5d87a8')
      b(9, 10, 0, 6, 8, 9, '#5d87a8')
      b(0, 3, 0, 15, 11, 9, '#7ea9cc')
      b(0, 14, 0, 11, 5, 8, '#a9c9e2')
      b(0, 6, 4.8, 2, 10, 1, '#ffe7a8')
      b(0, 15, 4.6, 9, 1.5, 1, '#ffe7a8')
      b(-5, 13, 4.6, 1.6, 1.6, 1, '#fff0cd')
      b(5, 13, 4.6, 1.6, 1.6, 1, '#fff0cd')
      b(0, 3, 4.8, 8, 1.5, 1, '#476a88')
      b(0, 19, 0, 7, 2, 6, '#d6e4ef')
      break
    case 'salve':
      b(0, 0, 0, 10, 2, 10, '#1d3027')
      b(0, 2, 0, 8, 11, 8, '#2f8b58')
      b(0, 13, 0, 5, 3, 5, '#58c47a')
      b(0, 16, 0, 4, 3, 4, '#8a5a32')
      b(0, 17, 0, 5, 1, 5, '#e3b45e')
      b(0, 5, 4.4, 2, 6, 1, '#eafff0')
      b(0, 7, 4.6, 5, 2, 1, '#eafff0')
      b(7, 6, 1, 4, 6, 3, '#62c97e')
      b(9, 10, 1.5, 4, 4, 3, '#a7f3c5')
      b(-5, 4, 2, 3, 4, 4, '#4aa66b')
      break
    case 'horn':
      b(0, 0, 0, 18, 3, 11, '#33251a')
      b(-6, 3, 0, 2, 5, 8, '#6b3e1f')
      b(5, 4, 0, 6, 8, 7, '#b97b32')
      b(1, 11, 0, 6, 6, 7, '#dda044')
      b(-5, 15, 0, 7, 6, 7, '#f4c367')
      b(-10, 13, 0, 7, 10, 9, '#ffdb82')
      b(-12, 11, 0, 3, 14, 11, '#fff0bb')
      b(7, 6, 0, 3, 4, 3.5, '#6b3e1f')
      b(-2, 17, 3.8, 2, 2, 1.2, '#9fe8ff')
      b(-6, 19, 0, 4, 2, 4, '#ffe7a8')
      break
    default:
      b(0, 0, 0, 12, 3, 10, '#3b2b20')
      b(0, 3, 0, 10, 10, 8, '#6b4f37')
      b(0, 13, 0, 12, 4, 9, glowColor)
      b(0, 17, 0, 7, 3, 6, '#e3b45e')
      b(0, 3, 4.2, 3, 5, 1.2, '#ffe7a8')
  }
}

// Characters face local +Z. Limbs rotate independently around hip and shoulder pivots.
function rookBody(b) {
  const black = '#12141a', plate = '#222733', edge = '#3b4352', spike = '#0b0c10'
  const red = '#ff2a39', glowRed = '#ff6b62', steel = '#5b6678'
  // Heavy jagged cuirass, layered plates and a narrow red visor.
  b(0, 6, 0, 17, 15, 11, black)
  b(0, 6, 0, 19, 2, 12, edge)
  b(0, 11, 0, 15, 3, 12, plate)
  b(0, 16, 0, 20, 4, 12, edge)
  b(0, 20, 0, 18, 3, 12, plate)
  b(0, 8, 5, 13, 8, 2, plate)
  b(0, 12, 6, 5, 5, 1, glowRed)
  for (const side of [-1, 1]) {
    // Upturned jagged shoulder pauldrons and chest spikes.
    b(side * 10, 17, 0, 4, 9, 11, plate)
    b(side * 12, 25, 0, 4, 7, 7, edge)
    b(side * 14, 31, 1, 3, 6, 4, spike)
    b(side * 17, 28, 2, 2, 8, 3, spike)
    b(side * 7, 21, 6, 3, 6, 2, spike)
    b(side * 9, 7, 2, 4, 10, 5, black)
    b(side * 9, 8, 5, 3, 3, 2, steel)
  }
  // Helm: deep black casque with a slit visor and crest.
  b(0, 22, 0, 13, 10, 11, black)
  b(0, 25, 5, 12, 5, 4, plate)
  b(0, 27, 8, 9, 2, 1.5, red)
  b(0, 28, 8, 7, 1, 1.5, glowRed)
  b(0, 32, 0, 9, 3, 9, edge)
  b(0, 35, 2, 4, 6, 3, spike)
  b(-4, 34, -2, 3, 8, 3, spike)
  b(4, 34, -2, 3, 8, 3, spike)
  b(0, 22, -2, 16, 13, 3, '#1a1d26')
  b(0, 23, -3, 17, 2, 2, edge)
  for (const side of [-1, 1]) b(side * 7, 29, -1, 2, 7, 4, spike)
}

function rookLimb(b, side, arm) {
  const black = '#12141a', plate = '#222733', edge = '#3b4352', spike = '#0b0c10'
  const red = '#ff2a39', steel = '#6a7588', bone = '#c9d0da'
  if (!arm) {
    b(0, -6, 0, 6, 8, 7, black)
    b(0, -10, 1, 7, 5, 8, plate)
    b(side * 2, -7, 4, 3, 8, 3, edge)
    b(side * 2, -12, 4, 2, 6, 2, spike)
    b(0, -5, 2, 6, 2, 6, steel)
    return
  }
  if (side === -1) {
    b(0, -6, 0, 5, 8, 6, black)
    b(0, -9, 1, 7, 5, 8, plate)
    b(-2, -12, 3, 3, 6, 3, spike)
    b(0, -4, 3, 5, 2, 5, edge)
    return
  }
  // Oversized jagged cleaver held in the right gauntlet.
  b(0, -6, 0, 5, 8, 6, black)
  b(0, -9, 1, 7, 5, 8, plate)
  b(0, -14, 4, 3, 34, 3, '#3d2a20')
  b(0, -12, 5, 4, 3, 4, steel)
  b(2, 5, 5, 17, 18, 3, '#262b36')
  b(5, 8, 6, 11, 12, 2, '#3a4250')
  b(10, 6, 6, 3, 17, 2, red)
  b(2, 20, 5, 8, 5, 3, bone)
  for (let i = 0; i < 4; i++) b(11 + i * 2, 15 - i * 4, 5, 3, 4, 2, spike)
  b(-4, 13, 5, 7, 5, 2, spike)
  b(0, 23, 5, 4, 6, 2, edge)
  b(0, 27, 5, 2, 4, 2, red)
}

export function body(b, color, style, ally, skinId = 'classic') {
  const look = SKIN_LOOKS[skinId] ?? null
  if (style === 'rook' && !ally && !look) return rookBody(b)
  const santa = skinId === 'santa'
  const guard = !look && style === 'guard'
  const crown = (!look && style === 'crown') || skinId === 'royal'
  const hair = look?.hair ?? (guard ? '#894129' : style === 'mage' ? '#e5c494' : '#804329')
  const skin = look?.skin ?? (ally ? '#ecab75' : '#493535')
  const coat = look?.coat ?? color
  const trim = look?.trim ?? (ally ? bone : beam)
  const leather = look?.leather ?? wood
  const metal = look?.metal ?? gold
  const dark = look?.darkLeather ?? charcoal
  // Tunic, linen collar, satchel strap and brass clasp.
  b(0, 7, 0, 11, 11, 8, coat)
  b(0, 7, 0, 12, 1, 9, trim)
  b(0, 9, 0, 12, 2, 9, look ? (santa ? leather : trim) : beam)
  b(0, 9, 5, 3, 2, 1, metal)
  if (look) {
    if (santa) {
      b(0, 10, 0, 13, 3, 9, leather)
      b(0, 10, 5, 4, 3, 1, metal)
      b(0, 11, 6, 11, 6, 3, look.beard)
      b(0, 9, 6, 7, 4, 2, trim)
    } else for (let i = 0; i < 4; i++) b(0, 11 + i, 4, 2, 2, 1, metal)
  } else for (let i = 0; i < 4; i++) b(i * 2 - 3, 11 + i, 4, 2, 2, 1, wood)
  b(0, 15, 0, 12, 2, 10, trim)
  b(0, 17, 0, 13, 11, 11, look ? look.hair : (ally ? hair : color), 0.72)
  b(0, 18, 5, 11, 7, 3, skin)
  b(0, 19, 7, 2, 2, 2, look ? (look.nose ?? '#cc7953') : (ally ? '#cc7953' : slate))
  for (const s of signs) {
    b(s * 3, 21, 6.6, 2, 2, 1, look ? look.eye : (ally ? charcoal : '#fff29d'))
    b(s * 3, 23, 6.6, 3, 1, 1, look ? look.hair : (ally ? hair : beam))
    b(s * 6, 18, 5, 2, 6, 3, look ? (santa ? trim : look.hair) : (ally ? hair : color))
    b(s * 7, 14, 0, 5, 4, 10, look ? (skinId === 'royal' ? trim : coat) : (guard ? '#aabaca' : color), 1.22)
    b(s * 7, 14, 5, 4, 1, 1, metal)
    if (crown && !look) b(s * 6, 28, 5, 3, 6, 4, gold)
  }
  if (skinId === 'santa') {
    b(0, 25, 0, 16, 2, 15, trim)
    b(0, 27, 0, 14, 5, 13, look.hat)
    b(0, 31, 0, 9, 4, 8, look.coatDark)
    b(0, 34, 0, 4, 4, 4, trim)
    b(0, 11, -9, 10, 12, 4, '#8b5a2b')
    b(0, 21, -9, 3, 4, 4, trim)
  } else if (skinId === 'royal') {
    b(0, 25, 0, 15, 2, 14, trim)
    b(0, 27, 0, 13, 4, 12, look.hat)
    for (const s of signs) b(s * 5, 31, 4, 2, 4, 2, metal)
    b(0, 30, 6, 3, 3, 2, '#c52c4a')
  } else if (skinId === 'frost') {
    b(0, 24, 0, 15, 2, 14, trim)
    b(0, 26, 0, 13, 4, 12, look.hat)
    for (const s of signs) {
      b(s * 5, 30, 4, 2, 5, 2, trim)
      b(s * 2.5, 30, 6, 2, 3, 2, look.hat)
    }
    b(0, 31, 6, 2, 3, 2, '#ffffff')
  } else if (skinId === 'ember') {
    b(0, 24, 0, 15, 2, 14, look.darkLeather)
    b(0, 26, 0, 13, 4, 12, look.hat)
    for (const s of signs) b(s * 6, 30, 4, 2, 4, 2, metal)
    b(0, 31, 5, 6, 2, 2, trim)
  } else if (crown) {
    b(0, 25, 0, 14, 6, 12, '#943638')
    b(0, 26, 0, 16, 3, 14, gold)
    b(0, 29, 6, 3, 7, 3, gold)
    b(0, 27, 7, 3, 3, 2, '#ca3942')
    b(0, 6, -6, 14, 13, 2, '#943638')
    b(0, 6, -6, 15, 2, 3, bone)
  } else if (style === 'mage') {
    b(0, 25, 0, 19, 2, 18, color, 0.68)
    b(0, 27, 0, 14, 2, 13, gold)
    for (let i = 0; i < 4; i++) b(i, 29 + i * 2, -i, 12 - i * 3, 2, 12 - i * 3, color)
    b(5, 34, -4, 2, 2, 2, gold)
  } else if (guard) {
    b(0, 24, 0, 16, 2, 15, charcoal)
    b(0, 26, 0, 15, 3, 14, '#839299')
    b(0, 29, 0, 11, 2, 11, '#abb8ba')
    b(0, 20, 7, 2, 7, 2, '#b4bec2')
    b(0, 30, 0, 4, 4, 12, color)
    b(0, 27, -6, 4, 6, 3, color, 0.74)
    if (ally) {
      b(0, 16, 6, 10, 3, 4, hair)
      b(0, 14, 6, 6, 3, 3, hair)
    }
  } else {
    b(0, 24, 0, 15, 2, 14, beam)
    b(0, 26, 0, 14, 3, 13, color)
    b(0, 29, -1, 10, 2, 9, color, 1.25)
    if (style === 'swift') {
      b(0, 25, 6, 16, 1, 6, color)
      for (let i = 0; i < 4; i++) b(-6, 27 + i * 2, -i * 2, 2, 3, 4, ally ? bone : tileRed)
    } else {
      b(0, 25, -7, 4, 3, 4, beam)
      b(2, 21, -8, 3, 5, 2, color)
    }
  }
  if (ally) {
    b(0, 6, -5, 12, 13, 2, look ? look.coatDark : color, 0.68)
    b(0, 6, -5, 12, 1, 3, metal)
    b(0, 11, -6, 4, 4, 1, trim)
    b(0, 10, -6, 2, 6, 1.2, trim)
  }
}
export function limb(b, color, style, side, arm, skinId = 'classic') {
  const look = SKIN_LOOKS[skinId] ?? null
  if (style === 'rook' && !look) return rookLimb(b, side, arm)
  const santa = skinId === 'santa'
  const coat = look?.coat ?? color
  const trim = look?.trim ?? bone
  const leather = look?.leather ?? wood
  const metal = look?.metal ?? gold
  const dark = look?.darkLeather ?? charcoal
  b(0, -6, 0, 4, 6, 5, arm ? coat : (look ? dark : charcoal))
  b(0, -9, 1, 5, 4, 6, arm ? trim : (look ? leather : wood))
  b(0, -6, 0, 5, 2, 6, arm ? (look ? (santa ? trim : metal) : wood) : (look ? trim : beam))
  if (!arm) return
  if (side === 1 && style === 'guard' && !look) {
    b(0, -8, 6, 12, 15, 3, gold)
    b(0, -8, 8, 10, 13, 2, color)
    b(0, -5, 9, 2, 8, 1, bone)
    b(0, -3, 9, 6, 3, 1.2, bone)
  } else if (side === -1) {
    if (style === 'mage' && !look) {
      b(0, -14, 5, 2, 23, 2, wood)
      b(0, 8, 5, 5, 6, 5, gold)
    } else if (look) {
      if (santa) {
        b(0, -7, 4, 8, 2, 3, metal)
        b(0, -5, 4, 5, 8, 5, metal)
        b(0, -11, 4, 3, 3, 3, trim)
      } else {
        b(0, -7, 4, 8, 2, 3, metal)
        b(0, -5, 4, 4, 10, 3, look.hat)
        if (skinId === 'royal') b(0, -10, 4, 3, 3, 3, trim)
      }
    } else {
      b(0, -7, 4, 8, 2, 3, gold)
      b(0, -5, 4, 3, 12, 2, '#c7e9fa')
    }
  }
}
