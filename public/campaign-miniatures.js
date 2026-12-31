import { gate, tower, random } from './voxel-models.js'
import { pine } from './land-models.js'
import { lampTower } from './watchfire-models.js'

const timber = '#76402a',
  brass = '#ffc04e',
  iron = '#344153',
  stone = '#b7b6a3'
const sides = [-1, 1]

// Local voxels around the road junction. Keep silhouettes readable even at minimum zoom.
export function miniature(b, id, completed) {
  const size = id === 'timberwatch' ? 144 : 88
  b(0, 0, 0, size, 10, size, '#78533d')
  b(0, 10, 0, size + 2, 4, size + 2, completed ? brass : '#d4af76')
  b(0, 14, 0, size - 6, 3, size - 6, '#958859')
  const at = (x, z, s) => (a, y, c, w, h, d, color, shade, meta) =>
    b(x + a * s, 17 + y * s, z + c * s, w * s, h * s, d * s, color, shade, meta)
  const watch = (x, z, s, color = '#b24429') => tower(at(x, z, s), { structure: 'deck', color }, 1)
  const tree = (x, z, s) => pine(at(x, z, s), random(43 + x))
  switch (id) {
    case 'timberwatch':
      gate(at(0, -6, 2.2), true)
      for (const sign of sides) {
        watch(-44, sign * 47, 1.15)
        for (let i = -3; i <= 3; i++) {
          b(i * 13, 17, sign * 64, 11, 25, 8, timber)
          b(i * 13, 42, sign * 64, 7, 5, 6, '#c2894b')
        }
      }
      break
    case 'ravine':
    case 'rime-cut': {
      const ice = id === 'rime-cut'
      for (const sign of sides)
        for (let i = -1; i <= 1; i++) {
          const h = [76, 61, 43][i + 1]
          b(sign * 32, 17, i * 26, 29, h, 26, ice ? '#579dbe' : '#ab5234')
          b(sign * 32, 17 + h, i * 26, 31, 7, 27, ice ? '#f6ffff' : '#ffb064')
          b(sign * 32, h, i * 26, 30, 5, 27, ice ? '#93d6ee' : '#de7941')
        }
      if (ice) {
        for (const sign of sides) b(sign * 17, 17, 26, 6, 43, 6, timber)
        b(0, 57, 26, 50, 9, 9, iron)
        b(0, 52, 26, 25, 20, 20, brass)
        break
      }
      for (let i = -3; i <= 3; i++) b(i * 7, 62 + i * i, 1, 6, 6, 19, '#ffce80')
      break
    }
    case 'old-foundry':
      for (const s of sides) {
        b(s * 18, 17, -19, 19, 80 + s * 9, 19, '#903b29')
        b(s * 18, 90 + s * 9, -19, 24, 8, 24, iron)
        b(s * 18, 98 + s * 9, -19, 15, 2, 15, '#ff8322')
      }
      b(0, 17, 8, 65, 36, 44, iron)
      b(0, 52, 8, 70, 5, 49, '#a35f37')
      b(0, 17, 31, 32, 24, 4, '#fa5216')
      b(0, 17, 34, 21, 17, 3, '#ffe456')
      break
    case 'sunken-road':
    case 'ferry-bell':
      b(0, 17, 0, 82, 4, 82, '#258e9c')
      for (let i = -4; i <= 4; i++) b(i * 10, 24, 0, 9, 6, 40, '#db9252')
      for (const x of sides) for (const z of sides) b(x * 31, 17, z * 23, 8, 26, 8, timber)
      if (id === 'sunken-road') break
      // A brass bell hangs off the ferry's bow.
      b(-22, 43, 22, 6, 39, 6, timber)
      b(-9, 79, 22, 32, 5, 6, timber)
      b(0, 56, 22, 16, 23, 16, brass)
      b(0, 50, 22, 25, 6, 25, '#e4872a')
      b(0, 17, 0, 12, 72, 10, timber)
      b(15, 65, 0, 31, 24, 6, '#ffefab')
      b(29, 65, 0, 5, 24, 7, '#c94e27')
      break
    case 'halyards':
      for (const s of sides) b(s * 31, 17, -15, 9, 79, 10, timber)
      b(0, 96, -15, 84, 9, 12, timber)
      for (const sign of sides) {
        b(sign * 20, 52, -15, 4, 45, 4, brass)
        b(sign * 14, 53 + sign * 12, -9, 25, 19, 5, sign < 0 ? '#de492c' : '#35cfba')
      }
      b(0, 17, 16, 64, 18, 12, iron)
      break
    case 'lamp-house':
      lampTower(at(0, 0, 1))
      b(0, 70, 0, 24, 26, 24, '#ffed85')
      break
    case 'blind-end':
      tower(at(0, 0, 1.7), { structure: 'spire', color: '#503865' }, 2)
      break
    case 'maul':
      watch(-20, -18, 1.25, '#237bd5')
      watch(20, 18, 1.25, '#da3528')
      break
    case 'three-watches':
      watch(0, -23, 1.3)
      for (const s of sides) watch(s * 25, 16, 0.9)
      break
    case 'endless':
      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI) / 24
        b(36 * Math.sin(a), 43 + 24 * Math.sin(2 * a), 12 * Math.cos(a), 9, 10, 10, brass)
      }
      break
    case 'sprengplatz':
      b(0, 17, 0, 49, 42, 49, '#c13420')
      for (const y of [21, 49]) b(0, y, 0, 51, 6, 51, iron)
      b(0, 59, 0, 6, 22, 6, timber)
      b(0, 80, 0, 15, 15, 15, brass)
      break
    case 'feldstellung':
      for (const z of [-25, 5, 35])
        for (let i = -2; i <= 2; i++) {
          b(i * 16, 17, z - Math.abs(i) * 6, 16, 22, 14, timber)
          b(i * 16, 39, z - Math.abs(i) * 6, 15, 8, 16, '#dbb571')
        }
      break
    default:
      for (const s of sides) tree(28 * s, -18, 0.65)
      if (id === 'mosswood-pass') gate(at(-6, 12, 1.05), true)
      if (id === 'greatwood') tree(0, 11, 1.05)
      if (id === 'ironwood') tower(at(0, 15, 1.3), { structure: 'spire', color: stone }, 1)
      if (id === 'gathering-storm') {
        tree(0, 18, 0.65)
        for (const s of [-1, 0, 1]) b(s * 23, 105, 0, 25, s ? 18 : 32, 31, '#665d86')
        for (let i = 0; i < 5; i++) b((i % 3) * 6, 58 + i * 10, 22, 11, 11, 9, brass)
      }
      if (id === 'forked-path') {
        b(0, 17, 16, 7, 67, 7, timber)
        for (const s of sides) b(10 * s, 56 + 9 * s, 16, 42, 13, 9, brass)
      }
  }
  if (completed) {
    const x = size / 2 - 7
    b(x, 17, 25, 4, 89, 4, timber)
    b(x + 15, 82, 25, 30, 23, 4, '#148260')
    for (let i = -1; i <= 2; i++) b(x + 13 + i * 5, 87 + Math.abs(i) * 5, 28, 6, 6, 3, '#fffbd6')
  }
}
