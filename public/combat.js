import { enemy } from './config.js'
import { position, W } from './world.js'
// Armor and resistance are percentages. Equipment augments matching damage only.
export function damage(u, source, bonus, role) {
  if (u.locked) return
  const { armor, resist, heroFinish } = enemy(u)
  const attack = source.attack ? source.attack + (bonus?.attack ?? 0) : 0
  const magic = source.magic ? source.magic + (bonus?.magic ?? 0) : 0
  const raw = (attack * (100 - armor) + magic * (100 - resist)) / 100
  const floor = heroFinish && role !== 'hero' ? 1 : 0
  if (u.hp > floor) u.hp = Math.max(floor, u.hp - Math.max(1, Math.round(raw)))
}
export function impact(g, target, source, width = g.width) {
  const [a, b] = position(target, width)
  for (const u of g.units) {
    if (u === target || (source.radius && near(u, a, b, source.radius, width)))
      damage(u, source)
  }
}

export function near(u, a, b, radius, width = W) {
  const [x, y] = position(u, width)
  return Math.hypot(x - a, y - b) <= radius
}
