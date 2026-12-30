// Deterministic pigment variation for the excavated ground. Both the voxel
// and clay renderers sample these fields so style switches and chunk seams
// keep the same surface.
import { valueNoise2 } from './noise.js'
import { MAX_SOIL_DEPTH } from './soil-ground.js'

const GRASS = 0x67726173
const EARTH = 0x65617274

export function grassShade(u, v) {
  const broad = valueNoise2(GRASS, u * 0.31 + 12.7, v * 0.31 - 4.2) * 2 - 1
  const fine = valueNoise2(GRASS ^ 0x51ed270b, u * 1.47 - 3.6, v * 1.47 + 8.1) * 2 - 1
  return 0.9 + 0.11 * broad + 0.045 * fine
}

export function earthTone(u, v) {
  const broad = valueNoise2(EARTH, u * 0.43 - 21.3, v * 0.43 + 7.6) * 2 - 1
  const fine = valueNoise2(EARTH ^ 0x27d4eb2d, u * 2.15 + 5.7, v * 2.15 - 14.2) * 2 - 1
  return 1 + 0.14 * broad + 0.055 * fine
}

export function earthShade(u, v, cut = 0) {
  const depth = Math.max(0, Math.min(MAX_SOIL_DEPTH, cut))
  const deepestLayer = Math.max(0, depth - (MAX_SOIL_DEPTH - 1))
  return (0.96 - depth * 0.012 - deepestLayer * 0.29) * earthTone(u, v)
}
