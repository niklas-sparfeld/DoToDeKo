import { deployAt, heroWorld } from './helpers.mjs'

export function party(type = 0, offset = 6) {
  return deployAt(heroWorld('ravine'), type, offset)
}

export function enemy(i, hp = 20) {
  return { i, to: i + 1, p: 0, hp, max: hp }
}
