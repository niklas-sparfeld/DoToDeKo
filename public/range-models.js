// Fixed Sprengplatz layout and its pure voxel box emitter. Coordinates are
// tile-centred tile units; every consumer (collision and scene) compiles the
// same boxes so the rendered silhouette matches the authoritative grid.
import { W, H } from './world.js'
import { SPRENGLPATZ_VERSION } from './world-policy.js'
import { STRUCTURE_META } from './structure-material.js'

export const RANGE_LAYOUT_VERSION = SPRENGLPATZ_VERSION
export const RANGE_WIDTH = W
export const RANGE_HEIGHT = H

export const RANGE_SPAWN_A = 3.5
export const RANGE_SPAWN_B = 10
export const RANGE_SPAWN_POINTS = Object.freeze([
  Object.freeze([3.5, 10]),
  Object.freeze([3.5, 9]),
  Object.freeze([3.5, 11]),
  Object.freeze([3.5, 8.5]),
  Object.freeze([3.5, 11.5]),
  Object.freeze([2.8, 10]),
  Object.freeze([4.2, 10]),
  Object.freeze([2.8, 9]),
  Object.freeze([2.8, 11]),
  Object.freeze([4.2, 9]),
  Object.freeze([4.2, 11]),
])

// Immutable edit boundaries and protected ground for later structural and
// excavation consumers. The spawn strip and map rim are never editable.
function tileSet(predicate) {
  const out = new Set()
  for (let row = 0; row < H; row++)
    for (let col = 0; col < W; col++)
      if (predicate(col, row)) out.add(row * W + col)
  return out
}
export const RANGE_PROTECTED_TILES = tileSet((col, row) =>
  (col >= 2 && col <= 5 && row >= 8 && row <= 12) ||
  // Protected throat of the front and control wall lanes keeps breaches
  // walkable while leaving the open ground around them excavatable.
  (col >= 11 && col <= 14 && (row === 10 || row === 16)) ||
  col <= 1 || col >= W - 2 || row <= 1 || row >= H - 2)

// Authored one-tile staircase on the protected northern rim. Each 4-voxel
// rise is within the Rifleman profile, so movement profiles can be exercised
// without turning on ground excavation.
export const RANGE_AUTHORED_STEPS = Object.freeze(
  [4, 8, 12, 16, 12, 8, 4].map((height, index) =>
    Object.freeze({ col: 9 + index, row: 1, heightVoxels: height })),
)

let foundationTiles = null
export function rangeFoundationTiles() {
  if (foundationTiles) return foundationTiles
  foundationTiles = new Set()
  for (const object of rangeObjects()) {
    // Keep the whole footprint of every authored solid intact so excavation
    // can never undermine a wall, support, target or trunk/crown anchor.
    for (const box of object.boxes) {
      const [x, , z, w, , d] = box
      const left = Math.floor(x - w / 2 + 0.5)
      const right = Math.floor(x + w / 2 + 0.5 - 1e-6)
      const near = Math.floor(z - d / 2 + 0.5)
      const far = Math.floor(z + d / 2 + 0.5 - 1e-6)
      for (let row = near; row <= far; row++)
        for (let col = left; col <= right; col++)
          if (col >= 0 && col < W && row >= 0 && row < H) foundationTiles.add(row * W + col)
    }
  }
  return foundationTiles
}

export function rangeProtectedTile(col, row) {
  if (col < 0 || col >= W || row < 0 || row >= H) return true
  if (RANGE_PROTECTED_TILES.has(row * W + col)) return true
  return rangeFoundationTiles().has(row * W + col)
}

const timber = 0x825032, timberLight = 0x995f39, timberDark = 0x593528, timberCap = 0xd59f63
const stone = 0x89857e, stoneDark = 0x6d6862, stoneLight = 0xaaa59d, slate = 0x5f5a56
const leafA = 0x476b3b, leafB = 0x567b42, leafC = 0x3b5c35, trunk = 0x65452e
const targetCream = 0xe8d6a8, targetRed = 0xc94c3b, targetDark = 0x39322d

const timberMeta = STRUCTURE_META.timber
const trimMeta = STRUCTURE_META.trim
const stoneMeta = STRUCTURE_META.stone
const stoneTrimMeta = STRUCTURE_META.stoneTrim
const leafMeta = STRUCTURE_META.foliage
const rootMeta = { ...STRUCTURE_META.timber, anchor: 'base' }
const trunkMeta = { ...STRUCTURE_META.timber, durability: 20 }

function timberWall(box, a, bCenter, span, height = 2) {
  const half = span / 2
  const count = Math.max(1, Math.round(span * 2))
  const thickness = 0.0625
  for (let i = 0; i < count; i++) {
    const b = bCenter - half + (i + 0.5) * (span / count)
    box(a, 0, b, thickness, height, span / count * 0.98, i % 2 ? timber : timberLight, undefined, timberMeta)
    box(a, height, b, thickness + 0.08, 0.06, span / count * 0.9, timberCap, undefined, trimMeta)
  }
  for (const y of [0.35, height * 0.62])
    box(a, y, bCenter, thickness + 0.04, 0.08, span, timberDark, undefined, timberMeta)
  for (const end of [-1, 1])
    box(a, 0, bCenter + end * half, thickness + 0.06, height + 0.1, 0.2, timberDark, undefined, timberMeta)
}

function stoneWall(box, a, b, w, d, height = 2) {
  box(a, 0, b, w, height, d, stone, undefined, stoneMeta)
  if (w > d) {
    for (let x = -Math.floor(w * 2); x <= Math.floor(w * 2); x++) {
      const px = a + x * 0.24
      if (Math.abs(px - a) > w / 2 - 0.05) continue
      box(px, 0.02 + (Math.abs(x) % 2) * 0.32, b - d / 2 - 0.01, 0.06, 0.26, 0.05,
        x % 2 ? stoneDark : stoneLight, undefined, stoneTrimMeta)
    }
  } else {
    for (let z = -Math.floor(d * 2); z <= Math.floor(d * 2); z++) {
      const pz = b + z * 0.24
      if (Math.abs(pz - b) > d / 2 - 0.05) continue
      box(a - w / 2 - 0.01, 0.02 + (Math.abs(z) % 2) * 0.32, pz, 0.05, 0.26, 0.06,
        z % 2 ? stoneDark : stoneLight, undefined, stoneTrimMeta)
    }
  }
  box(a, height, b, w + 0.08, 0.1, d + 0.08, stoneLight, undefined, stoneTrimMeta)
}

function support(box, a, b, height = 2) {
  box(a, 0, b, 0.34, 0.18, 0.34, stoneDark, undefined, stoneMeta)
  box(a, 0.18, b, 0.28, height - 0.36, 0.28, stone, undefined, stoneMeta)
  box(a, height - 0.18, b, 0.44, 0.18, 0.44, stoneLight, undefined, stoneMeta)
}

function tree(box, a, b, scale = 1, scaleY = 1) {
  box(a, 0, b, 0.2 * scale, 2 * scaleY, 0.2 * scale, trunk, undefined, trunkMeta)
  box(a, 0, b, 0.3 * scale, 0.14, 0.3 * scale, trunk, undefined, rootMeta)
  const crowns = [
    [0, 1.55, 0, 0.88, 0.44, 0.82, leafA],
    [0.22, 1.98, -0.12, 0.64, 0.36, 0.58, leafB],
    [-0.18, 2.32, 0.16, 0.5, 0.3, 0.46, leafC],
    [0.04, 2.58, -0.03, 0.34, 0.22, 0.32, leafB],
  ]
  for (const [da, y, db, w, h, d, color] of crowns)
    box(a + da * scale, y * scaleY, b + db * scale, w * scale, h * scaleY, d * scale, color, undefined, leafMeta)
}

// Immutable range furniture: ground decals, protected spawn markers and the
// boundary rim. These are never part of structural edit state.
export function rangeStaticModels(box) {
  // Spawn decals are zero-height details; compile ignores them for collision.
  for (let a = 2; a <= 5; a++) for (let b = 8; b <= 12; b++) {
    const edge = a === 2 || a === 5 || b === 8 || b === 12
    box(a, 0.012, b, 0.96, 0, 0.96, edge ? 0xd8b36a : ((a + b) % 2 ? 0x31514d : 0x27433f))
  }
  // Protected spawn strip markers.
  for (const [a, b] of [[2, 7.6], [5, 7.6], [2, 12.4], [5, 12.4]])
    box(a, 0, b, 0.42, 0.7, 0.42, 0x805a38)

  // Building floor tiles (zero-height details).
  for (let a = 21; a <= 24; a++) for (let b = 4; b <= 7; b++)
    box(a, 0.011, b, 0.94, 0, 0.94, (a + b) % 2 ? 0x6b655c : 0x625c54)

  // Immutable boundary posts around the range rim.
  for (let a = 1; a < W - 1; a += 3) {
    for (const b of [0.4, H - 1.4]) box(a, 0, b, 0.38, 0.62, 0.38, stoneDark)
  }
  for (let b = 2; b < H - 1; b += 3) {
    for (const a of [0.4, W - 1.4]) box(a, 0, b, 0.38, 0.62, 0.38, stoneDark)
  }

  // Authored steps for movement-profile checks. These are fixed scenery, not
  // structural edits, and stand on protected rim ground.
  for (const step of RANGE_AUTHORED_STEPS) {
    box(step.col, 0, step.row, 0.94, step.heightVoxels / 32, 0.94,
      step.heightVoxels === 16 ? stoneLight : step.heightVoxels === 4 ? timberCap : stone,
      undefined, stoneTrimMeta)
  }
}

// Addressable rigid objects. Each entry carries its own anchor tile and
// absolute tile-unit boxes so a single blueprint owns all touched tiles.
export function rangeObjects() {
  const objects = []
  function object(id, kind, col, row, emit) {
    const boxes = []
    emit((...args) => boxes.push(args))
    objects.push({ id, kind, col, row, boxes })
  }
  object('wall:front', 'wall', 12, 10, box => timberWall(box, 12, 10, 5))
  object('wall:control', 'wall', 12, 16, box => timberWall(box, 12, 16, 5))
  object('target', 'target', 18, 10, box => {
    box(18, 0, 9.55, 0.16, 1.35, 0.16, targetDark, undefined, timberMeta)
    box(18, 0, 10.45, 0.16, 1.35, 0.16, targetDark, undefined, timberMeta)
    box(18, 0.36, 10, 0.14, 0.86, 0.94, targetCream, undefined, trimMeta)
    box(17.92, 0.52, 10, 0.06, 0.54, 0.62, targetRed, undefined, trimMeta)
    box(17.88, 0.66, 10, 0.06, 0.26, 0.3, targetCream, undefined, trimMeta)
    box(18, 0.2, 10, 0.56, 0.12, 1.2, targetDark, undefined, timberMeta)
  })
  object('building', 'building', 22, 5, box => {
    stoneWall(box, 22.5, 3, 5.5, 0.0625)
    stoneWall(box, 22.5, 8, 5.5, 0.0625)
    for (const a of [20, 25]) {
      stoneWall(box, a, 3.85, 0.0625, 1.7)
      stoneWall(box, a, 7.15, 0.0625, 1.7)
    }
    box(22.5, 2, 5.5, 5.2, 0.03125, 5.2, slate, undefined, stoneMeta)
    box(22.5, 2.03125, 5.5, 4.4, 0, 4.4, stoneDark, undefined, stoneMeta)
    support(box, 21.75, 4.25)
    support(box, 23.75, 6.75)
  })
  const trees = [
    [7.5, 3.5, 0.92, 0.95],
    [7.5, 17, 0.88, 0.9],
    [15.5, 18, 0.95, 1],
    [27.5, 10.5, 0.82, 0.9],
    // Crown boxes extend from tile 29 into tile 30 across the boundary.
    [29.62, 14.6, 1.05, 1.02],
  ]
  for (let i = 0; i < trees.length; i++) {
    const [a, b, scale, scaleY] = trees[i]
    object('tree:' + i, 'tree', Math.round(a), Math.round(b),
      box => tree(box, a, b, scale, scaleY))
  }
  return objects
}

// Full intact silhouette used by comparison fixtures and legacy callers.
export function rangeModels(box) {
  rangeStaticModels(box)
  for (const object of rangeObjects()) for (const args of object.boxes) box(...args)
}

// Keep the exported protected set aligned with the foundation tiles too.
for (const id of rangeFoundationTiles()) RANGE_PROTECTED_TILES.add(id)
