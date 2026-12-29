import { W } from './world.js'
import { paint, unit } from './voxels.js'
import { RANGE_DEPTH_BOTTOM_VOXELS } from './range-ground.js'
import { rangeBuildingFoundations } from './range-structure.js'

const stone = [0x818893, 0x92979e, 0x777e89, 0x8c9197, 0x858d94]
const mortar = 0x5c6169
const courseHeight = 4
const blockLength = 6
const joint = 0.35
const edges = [[-1, 0, 0, 0], [1, 0, 1, 1], [0, -1, 1, 0], [0, 1, 0, 1]]

function quad(batch, points, nx, ny, nz, color) {
  const offset = batch.vertexCount
  const { r, g, b } = paint(color)
  for (const [x, y, z] of points)
    batch.addVertex(x / unit - 0.5, y / unit, z / unit - 0.5, nx, ny, nz, r, g, b)
  batch.addTriangle(offset, offset + 1, offset + 2)
  batch.addTriangle(offset, offset + 2, offset + 3)
}

function stoneSide(batch, x, z, nx, nz) {
  const face = (from, to, bottom, top, color) => {
    const ax = x + nz * from, az = z - nx * from
    const bx = x + nz * to, bz = z - nx * to
    quad(batch, [[ax, bottom, az], [bx, bottom, bz], [bx, top, bz], [ax, top, az]],
      nx, 0, nz, color)
  }
  const forward = nz > 0 || nx < 0
  const column = (nz ? x : z) - Number(!forward)
  const cross = nz ? z : x
  for (let course = 0, top = 0; top > RANGE_DEPTH_BOTTOM_VOXELS; course++, top -= courseHeight) {
    const bottom = Math.max(RANGE_DEPTH_BOTTOM_VOXELS, top - courseHeight)
    const shifted = column + (course % 2) * (blockLength / 2)
    const color = stone[(Math.floor(shifted / blockLength) + cross * 3 + course * 2) % stone.length]
    face(0, 1, bottom, bottom + joint, mortar)
    const seam = shifted % blockLength === 0 ? joint : 0
    if (seam) face(forward ? 0 : 1 - seam, forward ? seam : 1, bottom + joint, top, mortar)
    face(forward ? seam : 0, forward ? 1 : 1 - seam, bottom + joint, top, color)
  }
}

export function appendRangeFoundations(batch) {
  const foundations = rangeBuildingFoundations()
  for (const [id, mask] of foundations) {
    const col = id % W, row = Math.floor(id / W)
    for (let i = 0; i < mask.length; i++) {
      if (!mask[i]) continue
      const x = col * unit + i % unit, z = row * unit + Math.floor(i / unit)
      const color = stone[(Math.floor(x / 4) + Math.floor(z / 4) * 3) % stone.length]
      quad(batch, [[x, 0, z], [x, 0, z + 1], [x + 1, 0, z + 1], [x + 1, 0, z]],
        0, 1, 0, color)
      for (const [dx, dz, sx, sz] of edges) {
        const a = x + dx, b = z + dz
        const adjacent = Math.floor(b / unit) * W + Math.floor(a / unit)
        if (foundations.get(adjacent)?.[(b % unit) * unit + a % unit]) continue
        stoneSide(batch, x + sx, z + sz, dx, dz)
      }
    }
  }
}
