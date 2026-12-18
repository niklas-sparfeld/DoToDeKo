import { W, START } from './world.js'
import { compile } from './voxel-grid.js'

// Centred boxes in tiles. Flames, flags and moving machinery are visual only.
const iron = '#394559', brass = '#db994a'
export const hearths = [23, 15, 7]

export function rimeSteps(block) {
  // Split brass collar above the frozen steps at Rime Cut.
  for (let i = 0; i < 4; i++) block('#a1e5ef', 12, 0.12 + i*0.12, 9.5 - i*0.38, 2, 0.14, 0.4)
  block(iron, 12, 0.73, 7.6, 1.8, 0.34, 0.38)
  for (const side of [-1, 1]) block(brass, 12 + side*0.15, 0.73, 7.6, 0.22, 0.48, 0.5)
  block('#75cdec', 12, 0.55, 8, 2.4, 0.15, 1.5)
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
  if (!g.light || !g.routeVersion || (depth !== g.frontier && depth !== 9) || depth === 7) return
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
      if (depth === 10) blindRails(block)
      for (const s of g.light.sites) if (depth === g.frontier && s.name === 'Winch')
        winchModel(block, s, map.elevation[s.b * W + s.a] / 4)
    }, W)
    fixtures.set(map, tiles)
  }
  // The rock portal frames the reserved entrance.
  if (id !== START) return tiles.get(id)
}
