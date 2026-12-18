import { ruinModel } from './ruin-model.js'
import { compile } from './voxel-grid.js'
import { W } from './world.js'

const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2]
const sub = (a, b) => a.map((v, i) => v - b[i])
const cross = ([x,y,z], [a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a]
const axes = [[1,0,0], [0,1,0], [0,0,1]]
const cube = [], drum = [], crag = []
const phi = (1 + Math.sqrt(5)) / 2, radius = 0.5 / Math.hypot(1, phi)
for (const x of [-0.5, 0.5]) {
  for (const z of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) cube.push([x, y, z])
    const a = 2*x*radius, b = 2*z*phi*radius
    crag.push([a,b,0], [0,a,b], [b,0,a])
  }
  for (let i = 0; i < 16; i++) drum.push([Math.sin(i*Math.PI/8)/2, x, Math.cos(i*Math.PI/8)/2])
}

// Find face normals and edges once on the three unscaled convex meshes.
function hull(points) {
  const faces = [], edges = []
  for (let i = 0; i < points.length; i++) for (let j = 0; j < i; j++) {
    const edge = sub(points[i], points[j])
    let boundary = false
    for (let k = 0; k < points.length; k++) {
      const n = cross(edge, sub(points[k], points[j]))
      if (dot(n,n) < 1e-12) continue
      const d = dot(n, points[j])
      if (points.some(p => dot(n,p) > d + 1e-9) && points.some(p => dot(n,p) < d - 1e-9)) continue
      if (k < j) faces.push(n)
      boundary = true
    }
    if (boundary) edges.push(edge)
  }
  return { points, faces, edges }
}

const stone = hull(crag)
// The drum and box are prisms. Only distinct edge/face directions matter.
const ring = drum.slice(0, 8).map((p, i) => sub(drum[i+1], p))
const pillar = { points: drum, edges: [axes[1], ...ring], faces: [axes[1], ...ring.map(e => cross(e, axes[1]))] }
const block = { points: cube, edges: axes, faces: axes }

// Separating axes for convex mesh vs unit cube. Expand the projection by
// half a voxel on each axis, then intersect the allowed y spans per column.
function raster(box, shape, center, size, rotate, color) {
  const source = { shape: shape === stone ? 'rock' : shape === pillar ? 'drum' : 'box',
    center, size, axes: axes.map(rotate), color }
  const vector = p => rotate(p.map((v,i) => v * size[i]))
  const points = shape.points.map(vector)
  const planes = []
  function plane(n) {
    if (dot(n,n) < 1e-14) return
    let extent = 0
    for (const p of points) extent = Math.max(extent, dot(n,p))
    planes.push([...n, extent + (Math.abs(n[0])+Math.abs(n[1])+Math.abs(n[2]))/2])
  }
  for (const axis of axes) plane(axis)
  for (const normal of shape.faces) plane(rotate(normal.map((v,i) => v / size[i])))
  for (const edge of shape.edges) {
    const e = vector(edge)
    for (const axis of axes) plane(cross(e, axis))
  }
  const [a,b,c] = center, dx = planes[0][3], dz = planes[2][3]
  for (let x = Math.ceil(a-dx-0.5)+0.5; x < a+dx; x++) {
    columns: for (let z = Math.ceil(c-dz-0.5)+0.5; z < c+dz; z++) {
      let lo = -Infinity, hi = Infinity
      for (let m = 0; m < planes.length; m++) {
        const plane = planes[m]
        const i = plane[0], j = plane[1], k = plane[2], r = plane[3]
        const d = i*(x-a) + k*(z-c)
        if (Math.abs(j) < 1e-10) {
          if (Math.abs(d) >= r-1e-9) continue columns
        } else {
          const y = b - d/j, half = r/Math.abs(j)
          lo = Math.max(lo, y-half)
          hi = Math.min(hi, y+half)
          if (lo >= hi) continue columns
        }
      }
      const bottom = Math.max(0, Math.floor(lo+0.5+1e-9))
      const top = Math.ceil(hi-0.5-1e-9)
      if (top > bottom) box(x, bottom, z, 1, top-bottom, 1, color, undefined, source)
    }
  }
}

function yaw(angle) {
  const c = Math.cos(angle), s = Math.sin(angle)
  return ([x,y,z]) => [x*c+z*s, y, z*c-x*s]
}

// Match the renderer's shortest rotation from the up axis to the beam.
function along(dir, length) {
  const [x,y,z] = dir.map(v => v/length)
  if (1+y < Number.EPSILON) return ([a,b,c]) => [-a,-b,c]
  return ([a,b,c]) => {
    const t = (x*a+z*c)/(1+y)
    return [a+x*(b-t), y*b-x*a-z*c, c+z*(b-t)]
  }
}

// Six meshes across all seeds. Compile with one spare storey below the
// foundation, then shift the occupancy words to each site's actual bank.
const volumes = new Map()
function sourceVolume(depth, full) {
  const key = depth*2 + Number(full), base = 32
  if (volumes.has(key)) return volumes.get(key)
  const scale = full ? 1 : 0.5, offset = full ? -16 : 0
  const tiles = compile(emit => {
    function add(shape, x, y, z, w, h, d, color, rotate) {
      const center = [offset+x*scale, base+y*scale, offset+z*scale]
      raster(emit, shape, center, [w*scale,h*scale,d*scale], rotate, color)
    }
    ruinModel(depth, {
      box(x,y,z,w,h,d,color,shade,angle = 0) {
        if (angle) add(block,x,y+h/2,z,w,h,d,color,yaw(angle))
        else emit(offset+x*scale,base+y*scale,offset+z*scale,w*scale,h*scale,d*scale,color)
      },
      beam(a,b,w,color,d = w) {
        const dir = sub(b,a), length = Math.hypot(...dir)
        if (length) add(block,...a.map((v,i) => (v+b[i])/2),w,length,d,color,along(dir,length))
      },
      rock(x,y,z,w,h,d,color,angle = 0) {
        add(stone,x,y,z,w,h,d,color,yaw(angle))
      },
      cylinder(x,y,z,w,h,color) {
        add(pillar,x,y+h/2,z,w,h,w,color,yaw(0))
      },
    })
  }, W)
  volumes.set(key, tiles)
  return tiles
}

export function ruinVolume(depth, full, base) {
  const result = new Map()
  for (const [id, source] of sourceVolume(depth, full)) {
    const layers = []
    for (let k = 0; k < source.layers.length; k++) {
      const current = source.layers[k], next = source.layers[k+1]
      if ((!base || !current) && !next) continue
      const layer = layers[k] = new Uint32Array(1024)
      for (let i = 0; i < 1024; i++)
        layer[i] = (base ? current?.[i] >>> (32-base) : 0) | (next?.[i] << base)
    }
    result.set(id, { layers, boxes: source.boxes, offsetY: base-32 })
  }
  return result
}
