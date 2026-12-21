import { W, START } from './world.js'
import { compile } from './voxel-grid.js'

// Centred boxes in tiles. Flames, flags and moving machinery are visual only.
const iron = '#394559', brass = '#db994a'
export const hearths = [23, 15, 7]

export function rimeSteps(block) {
  // Split brass collar above the timber steps at Rime Cut.
  for (let i = 0; i < 4; i++) block('#92603c', 12, 0.12 + i*0.12, 9.5 - i*0.38, 2, 0.14, 0.4)
  block(iron, 12, 0.73, 7.6, 1.8, 0.34, 0.38)
  for (const side of [-1, 1]) block(brass, 12 + side*0.15, 0.73, 7.6, 0.22, 0.48, 0.5)
  block('#69503a', 12, 0.55, 8, 2.4, 0.15, 1.5)
}

export function lampRoad(block, offset = 0) {
  block('#90633f', offset + 16, 0.06, 5, 25, 0.11, 1.4)
  for (const a of hearths)
    block(brass, offset+a, 0.32, 5, 0.8, 0.55, 0.8)
}

export function landing(block) {
  block('#347d91', 15, 0.03, 7, 24, 0.04, 2)
  block('#946649', 15, 0.11, 5, 3.2, 0.2, 2.4)
  block('#bc9256', 16, 0.12, 7, 0.7, 0.16, 3.6)
}

const barrel = { a: 15, b: 5, z: 0.65, height: 0.42 }
export const gunMuzzle = { a: barrel.a, b: barrel.b, z: Math.ceil((barrel.z + barrel.height/2)*32)/32 + 1/32 }

export function ferryGun(block) {
  block(iron, barrel.a, barrel.z, barrel.b, 1.6, barrel.height, 0.42)
}

export function winchModel(block, s, base) {
  for (const side of [-1,1]) block(iron,s.a+side*0.52,base+0.4,s.b,0.2,0.85,0.5)
  block(brass,s.a,base+0.62,s.b,1.3,0.46,0.46)
}

export function blindRails(block) {
  for (let k = 0; k < 15; k++)
    block(k%2 ? '#645e58' : '#736b64', -0.75, 0.4, 3+k, 1.4, 3+Math.sin(k*17), 1.15)
  for (const b of [5.5,6.5]) block(iron,15,0.62,b,20,0.18,0.16)
}

const fixtures = new WeakMap()
export function fixtureAt(g, depth, id, map) {
  const front = g.mode === 'journey' ? g.frontier : g.depth ?? 1
  if (!g.light || !g.routeVersion || (depth !== front && depth !== 9) || depth === 7) return
  let tiles = fixtures.get(map)
  if (!tiles) {
    tiles = compile(box => {
      const block = (color,a,y,b,w,h,d) => {
        // Clip the western rock face before flattening tile IDs. Otherwise
        // a negative column aliases the eastern end of the previous row.
        const left = Math.max(-0.5, a-w/2), right = a+w/2
        if (right > left) box((left+right)*16, (y-h/2)*32, b*32, (right-left)*32, h*32, d*32, color)
      }
      if (depth === 6) rimeSteps(block)
      if (depth === 8) { landing(block); ferryGun(block) }
      if (depth === 9) lampRoad(block)
      if (depth === 10 && g.light?.location === 'blind') blindRails(block)
      for (const s of g.light.sites) if (depth === front && s.name === 'Winch')
        winchModel(block, s, map.elevation[s.b * W + s.a] / 4)
    }, W)
    fixtures.set(map, tiles)
  }
  // The rock portal frames the reserved entrance.
  if (id !== START) return tiles.get(id)
}

// Decorative trim around the solid winch and spring. Coordinates in voxels.
export function rimeFrame(b) {
  for (let i = -3; i <= 3; i++) b(i*7, 0, 0, 6, 3, 26, i%2 ? '#794133' : '#99563a')
  for (const side of [-1, 1]) {
    const x = side*17
    b(x, 2, 0, 7, 34, 8, '#683332')
    for (const y of [5, 23, 33]) b(x, y, 0, 9, 4, 10, iron)
    b(x, 37, 0, 11, 3, 12, '#b67e42')
    b(x, 26, 6, 6, 6, 4, '#ffb22e')
    b(x, 27, 8, 4, 4, 2, '#fff3a7')
  }
  b(0, 31, 0, 32, 4, 6, '#803536')
  for (let x = -12; x <= 12; x += 6)
    b(x, 30, 0, 5, 6, 7, x%12 ? '#ffe89c' : '#d72f2d')
}

export function rimeGear(b) {
  for (let i = 0; i < 12; i++) {
    const angle = i*Math.PI/6
    b(0, Math.round(12*Math.cos(angle))-3, Math.round(12*Math.sin(angle)), 5, 6, 6, i%2 ? brass : '#ffda66')
  }
  b(0,-11,0,4,22,3,iron)
  b(0,-2,0,4,4,22,iron)
  b(0,-3,0,8,6,6,'#ffe79a')
  b(4,8,0,10,5,5,'#c43c2e')
}

export function woodlandSpring(b) {
  // A timber trough fed by the split pipe, with moss on the stone edging.
  b(0,20,0,52,1,39,'#397e71')
  for (const side of [-1,1]) {
    for (let i = 0; i < 5; i++) {
      const h = [19,23,21,17,13][i]
      const x = side*(31 + i%2), z = i*10 - 18
      b(x, 0, z, 12, h, 10, i%2 ? '#76684f' : '#655e50')
      b(x, h, z, 12, 3, 10, i%2 ? '#648533' : '#86a342')
      if (i === 1 || i === 3) {
        b(x, h+3, z, 3, 8, 3, '#4d7634')
        b(x+side*3, h+4, z, 4, 4, 5, '#a7bc46')
      }
    }
    b(side*18,16,-13,15,12,12,iron)
    b(side*11,14,-13,5,16,16,brass)
    b(side*13,21,side*6,10,1,2,'#76af86')
  }
  for (let i = 0; i < 4; i++) {
    const z = i*12+11, h = 16-i*4
    b(0, h, z, 62, 2, 11, i%2 ? '#a67448' : '#976239')
    b(0, h+2, z+4, 62, 1, 2, '#c69259')
    for (const side of [-1,1]) b(side*26, h+2, z, 2, 1, 2, iron)
  }
}
