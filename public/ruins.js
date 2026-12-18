import * as T from './vendor/three.module.min.js'
import { seededRandom } from './world.js'
import { paint, unit, casting, vane } from './voxels.js'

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
const tau = Math.PI * 2
const iron = '#342d31', oak = '#744226', bark = '#482d21', gold = '#e5a944', linen = '#ffe6ad'
const stone = ['#b2a693', '#dfcba2', '#90887b', '#c3b598', '#a29985']
const leaves = ['#305638', '#50752c', '#749724', '#99b63a', '#b9c84e']

// One indexed mesh per site, in the same 32 units per tile as the watchtowers.
// Project grain onto each face in model space so long beams keep fine detail.
function masonry() {
  const positions = [], colors = [], uv = [], indices = []
  const v = new T.Vector3(), n = new T.Vector3(), q = new T.Quaternion()
  function add(shape, x, y, z, w, h, d, color, rotation, shade = 1) {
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

export function ruinGeometry(depth) {
  const { box, beam, rock, cylinder, geometry } = masonry()
  const r = seededRandom(8137 + depth)
  const pick = palette => palette[r(palette.length)]
  const stoneColor = () => pick(stone)

  function bush(x, y, z, size) {
    rock(x, y, z, size, size*0.8, size, leaves[0])
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, h = r(4), radius = size * (0.44 - h*0.075)
      const w = size * (0.32 + r(4)*0.07)
      rock(x + radius*Math.sin(a), y + h*size*0.13, z + radius*Math.cos(a),
        w, w*0.8, w, leaves[h+1], a)
    }
  }

  // Hanging shoots follow the wall, terminating at different heights.
  function ivy(x, y, z, length, side = false) {
    for (let i = -3; i <= 3; i++) {
      const end = length * (0.35 + r.next()*0.65)
      for (let j = 0; j < end; j += 1.6) {
        const u = i * 1.55 + Math.sin(j*0.5+i), d = r.next()*1.7
        const w = 3.8 - 1.8*j/end
        rock(x + (side ? d : u), y - j, z + (side ? u : d), w, w, w, leaves[r(4)], j)
      }
    }
    bush(x, y, z, 9)
  }

  // Broken, staggered courses of cut stone around a solid mortar core.
  function wall(x, z, count, rows, side = false) {
    const span = count * 7
    box(x, 0, z, side ? 4 : span-1, rows*4-0.4, side ? span-1 : 4, '#514941')
    for (let j = 0; j < rows; j++) {
      const shift = j % 2
      for (let i = 0; i < count + shift; i++) {
        const half = shift && (i === 0 || i === count)
        const u = (i - (count-1+shift)/2)*7 + (half ? i ? -1.75 : 1.75 : 0)
        const w = (half ? 3.5 : 7) - 0.32, d = 5 + r.next()
        box(x + (side ? 0 : u), 4*j, z + (side ? u : 0), side ? d : w, 3.73, side ? w : d,
          stoneColor())
      }
    }
  }

  function arch(x, y, z, radius) {
    for (let i = 0; i < 11; i++) {
      const a = Math.PI*(i+0.5)/11
      const at = d => [x + Math.cos(a)*d, y + Math.sin(a)*d, z]
      beam(at(radius), at(radius + (i === 5 ? 5 : 3.5)), (radius+1)*0.28, i === 5 ? linen : stoneColor(), 4)
    }
  }

  function outpost() {
    // An open-backed lookout with half its boarded parapet still standing.
    const x = -6, z = -6
    cylinder(x, 0, z, 36, 34, '#655747')
    for (let j = 0; j < 10; j++) for (let i = 0; i < 16; i++) {
      const a = (i + j%2/2)*tau/16
      if (j === 9 && (i % 2 || i < 5)) continue
      box(x + 18*Math.sin(a), j*3.8, z + 18*Math.cos(a), 6.85, 3.55, 4 + r.next(), stoneColor(), 1, a)
    }
    for (const a of [0, Math.PI/2, Math.PI, 3*Math.PI/2]) {
      const u = Math.sin(a), v = Math.cos(a)
      box(x+21*u, 18, z+21*v, 3, 10, 1.4, iron, 1, a)
      box(x+21*u, 17, z+21*v, 6, 1.6, 3, linen, 1, a)
    }
    for (let i = -4; i <= 4; i++) {
      const len = 42 - Math.abs(i)*2 - r(5)
      box(x+i*4, 38, z-1, 3.8, 2, len, '#bd8250', 0.84+r.next()*0.35)
    }
    for (const side of [-1, 1]) {
      box(x+side*14, 32, z-13, 3, 24, 3, bark)
      beam([x+side*14,40,z-13],[x,52,z-13],2.5,oak)
      beam([x+side*14,41,z-13],[x+side*14,47,z+5],2,oak)
      box(x+side*14, 39, z+5, 3, 9, 3, oak)
    }
    box(x, 52, z-13, 34, 3, 4, oak)
    for (let i = -4; i <= 4; i++)
      beam([x+i*4,56,z-19],[x+i*4,51,z-7+r(6)],3.8,pick(['#9d3629','#ba5032','#dd7641']),1.7)
    box(-16, 40, -17, 1.6, 36, 1.6, bark)
    cylinder(-16, 75, -17, 3, 3, gold)
    for (let i = 0; i < 10; i++) {
      const d = Math.sin(i*0.67)*2
      box(-15+i*2, 61 - d + (i>6 ? r(4) : 0), -17+d, 2.2, 11, 1.4, i === 3 ? linen : '#b32224')
    }
    for (const u of [-12, -3]) beam([u,0,23],[u,41,12],1.6,oak)
    for (let i = 1; i < 11; i++) box(-7.5, i*3.7, 23-i, 11, 1.3, 1.5, '#d7a665')
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + 0.73
      const u = Math.sin(a), v = Math.cos(a)
      box(x + 20*u, 25, z + 20*v, 3.8, 10, 3, bark, 1, a)
      box(x + 20*u, 31, z + 20*v, 5, 1.6, 4, gold, 1, a)
      beam([x + 20*u,26,z + 20*v],[x + 22*u,38,z + 22*v],2.6,oak)
    }
    // A few planks have fallen across the open trapdoor.
    box(-9, 40, 4, 12, 0.5, 9, iron)
    for (let i = 0; i < 3; i++) box(-13 + i*4,40.5,3,3.3,1,10,oak,1,0.12*i)
    box(-9, 41.5, 1, 12, 0.5, 1, iron)
    wall(21, -11, 3, 3, true)
    ivy(13, 35, -4, 24, true)
    ivy(8, 23, 8, 14)
    ivy(-7, 37, -26, 18)
    ivy(-18, 33, 10, 16)
    // A charcoal-black hearth with a shifted capstone.
    cylinder(12, 0, 15, 17, 3, iron)
    for (let i = 0; i < 10; i++) {
      const a = i*tau/10
      box(12+7*Math.sin(a), 2, 15+7*Math.cos(a), 4, 3, 3, stoneColor(), 1, a)
      rock(12+r(7)-3, 5, 15+r(7)-3, 4, 3+r(8), 4, i%2 ? '#ff6424' : '#ffcc42')
    }
    box(22, 1, 11, 7, 3, 12, '#d6c498', 1, -0.32)
  }

  function observatory() {
    // An oak has taken root through the collapsed west wall.
    beam([-20,0,-13],[-22,25,-14],7,bark)
    for (let i = 0; i < 6; i++) {
      const a = i*tau/6
      const x = -17+Math.sin(a)*9, z = -11+Math.cos(a)*11, y = 31+r(18)
      beam([-22,19,-14],[x,y,z],3.2,oak)
      bush(x, y, z, 16+r(6))
      beam([-20,7,-13],[x,1,z],3,bark)
    }
    wall(-21, 12, 4, 2, true)
    wall(6, -21, 5, 3)
    wall(20, -14, 3, 5, true)
    ivy(22, 20, -13, 14, true)
    // Only the rear arc of the ribbed verdigris cupola survives.
    for (let i = 0; i < 9; i++) {
      const a = (i+0.5)*Math.PI/9 + Math.PI*0.68
      const at = (radius, h) => [radius*Math.sin(a), h, radius*Math.cos(a)-1]
      const rows = i < 2 || i > 6 ? 2+r(3) : 6
      for (let j = 0; j < rows; j++) {
        const radius = 21*Math.cos(j*0.22)
        box(...at(radius, 7+j*3.8), radius*0.36, 4.2, 4.5, pick(['#25716b','#379c87','#4cafa1']), 1, a)
        beam(at(radius+2.6,7+j*3.8),at(21*Math.cos((j+1)*0.22)+2.6,11+j*3.8),1.3,gold)
      }
    }
    cylinder(0,0,0,36,7,'#837365')
    cylinder(0,7,0,33,2,gold)
    cylinder(0,9,0,27,3,iron)
    for (let i = 0; i < 7; i++) {
      const angle = i*0.24
      box(16*Math.sin(angle), 8, 16*Math.cos(angle), 1.5, 1.5, 4, linen, 1, angle)
    }
    // The brass armillary and blue lens now lean out of the broken dome.
    const center = new T.Vector3(4,26,6)
    for (const [radius, tilt, yaw, width] of [[17,0.28,0.65,2.4],[15,1.12,-0.5,1.8],[14,-0.78,1.1,1.5]]) {
      const point = a => new T.Vector3(radius*Math.cos(a),radius*Math.sin(a),0)
        .applyEuler(new T.Euler(tilt,yaw,0,'YXZ')).add(center).toArray()
      for (let i = 0; i < 24; i++) {
        beam(point(i*tau/24), point((i+1)*tau/24), width, i%3 ? gold : linen)
        if (i%6 === 0) rock(...point(i*tau/24),4,4,4,gold)
      }
    }
    rock(4,26,6,19,19,19,'#319ed4')
    rock(7,29,11,9,10,9,'#94faff')
    rock(9,31,13,4,4,4,'#ffffff')
    box(18, 8, -14, 2, 31, 2, oak)
    vane(box, 18, 38, -14)
    for (let i = 0; i < 5; i++)
      box(-12+i*7, 0, 20+r(4), 6.7, 4+r(6), 7, stoneColor(), 1, r.next()*0.4)
    ivy(-20, 9, 17, 7, true)
  }

  function foundry() {
    wall(-17,-6,5,8,true)
    wall(17,-6,5,8,true)
    wall(0,-21,5,8)
    box(0,0,10,33,32,5,iron)
    for (const side of [-1,1]) {
      wall(14*side,10,1,8)
      // Open iron doors, straps and rivets.
      box(11*side,0,18,2,20,11,'#484448')
      for (const h of [3,15]) {
        box(11*side,h,18,2.7,2,12,'#201e25')
        for (const z of [14,18,22]) box(11*side,h+0.5,z,3.2,1.1,1.1,gold)
      }
    }
    arch(0,12,14,9)
    box(0,1,13,15,12,1,'#b53919')
    for (let i = -3; i <= 3; i++) {
      const h = 12+r(6)-Math.abs(i)*2
      box(i*2,1,14,2,h,1,'#ff7322')
      box(i*2,1,15,2,h*0.6,1,'#ffdb68')
    }
    for (let i = -2; i <= 2; i++) box(i*3,0,16,1.2,8,1,iron)
    box(0,6,16,16,1.5,2,iron)
    box(0,29,0,44,3,38,bark)
    // Pegged gable and individually lapped terracotta tiles with a cave-in.
    for (const z of [-21,10]) for (let j = 0; j < 8; j++)
      box(0,32+j*2,z,34-j*4,2,6,'#dec193')
    for (const z of [-13,-6,1]) {
      box(20,14,z,1.2,9,4,iron)
      box(20.7,15,z,0.5,7,1.4,'#ffb34e')
      box(20,13,z,3,1.6,6,linen)
    }
    for (const side of [-1,1]) {
      beam([0,49,14],[side*21,30,14],3,oak)
      beam([0,31,14],[side*9,39,14],2,oak)
      for (let j = 0; j < 7; j++) for (let i = 0; i < 9; i++) {
        if (side > 0 && j > 2 && i < 3 && i+j < 8) continue
        const x = side*j*3.25, y = 50-j*2.85, z = -23+i*4.8
        beam([x,y,z],[x+side*3.9,y-3.1,z],1.9,pick(['#913624','#b44526','#c3582c','#e2793c']),4.7)
      }
    }
    box(0,31,14,2,18,2,bark)
    box(0,49,-4,4,3,44,'#813228')
    // Smoke-stained stack with projecting brick courses.
    for (let j = 0; j < 18; j++) {
      const w = j === 10 || j === 16 ? 16 : 12
      box(-10,j*4,-12,w,4,w,iron)
      for (let i = 0; i < 4; i++) {
        const a = i*tau/4
        for (const side of [-1,1]) {
          const u = side*w/4 + (j%2 ? 0.6 : -0.6)
          box(-10+Math.sin(a)*w/2+Math.cos(a)*u,j*4,-12+Math.cos(a)*w/2-Math.sin(a)*u,
            w/2-0.3,3.7,1.7,pick(['#b65739','#98452f','#c56845']),j>=16 ? 0.55 : 1,a)
        }
      }
    }
    ivy(20, 32, 6, 25, true)
    ivy(6, 30, -25, 19)
    ivy(-21, 31, -8, 24, true)
    ivy(-16, 32, 17, 21)
    box(20, 1, 17, 14, 7, 9, oak)
    box(20, 8, 17, 16, 2, 11, '#bc8753')
    casting(box, 19, 10, 17)
    box(25, 10, 17, 2, 1, 6, iron)
  }

  // Set the footings into uneven ground. Soft clusters break up the square
  // boundary without changing movement or the surrounding sector's trees.
  cylinder(0,-14,0,58,14,'#635a46')
  cylinder(0,-1,0,57,2,'#90794f')
  for (let i = 0; i < 74; i++) {
    const a = i*2.4, radius = 5+r(24)
    rock(Math.sin(a)*radius,0,Math.cos(a)*radius,5+r(6),3+r(3),5+r(4),stoneColor(),a)
  }
  if (depth === 1) outpost()
  else if (depth === 2) observatory()
  else foundry()
  for (let i = 0; i < 32; i++) {
    const a = i*tau/32, x = Math.sin(a)*26, z = Math.cos(a)*26
    if (z > 20 && x > -14 && x < 15) continue
    bush(x,2,z,7+r(6))
    for (let j = 0; j < 6; j++) {
      const u = x+r(8)-4, v = z+r(8)-4, h = 4+r(7)
      beam([u,0,v],[u+1,h,v+1],0.65,leaves[2+r(3)])
      if (!r(3)) rock(u+1,h,v+1,2.3,2,2.3,pick([linen,'#ffb938','#ee7b47']))
    }
  }
  // Scree, clumps of fern and wildflowers soften the lip of the terrace.
  for (let i = 0; i < 56; i++) {
    const a = i*tau/56, radius = 28 + r(3)
    const x = Math.sin(a)*radius, z = Math.cos(a)*radius
    rock(x, -2, z, 5+r(5), 7+r(5), 5+r(5), i%3 ? stoneColor() : leaves[1], a)
    if (i%2 === 0) continue
    for (let j = -2; j <= 2; j++) {
      const angle = a+j*0.75
      const h = 2+r(5)
      beam([x,0,z],[x+Math.sin(angle)*3,h,z+Math.cos(angle)*3],1.2,leaves[1+r(4)],0.55)
    }
  }
  return geometry()
}
