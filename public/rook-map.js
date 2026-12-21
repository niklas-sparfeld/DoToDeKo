// Pure layout shared by the Rook simulation, terrain generation and renderers.
export const ROOK_CENTER = Object.freeze({ a: 15, b: 9 })
export const ROOK_FLAGS = Object.freeze([
  Object.freeze({ name: 'A', a: 6, b: 12 }),
  Object.freeze({ name: 'B', a: 24, b: 12 }),
])
export const ROOK_ROAD_POINTS = Object.freeze([
  [0, 10], [2, 10], [2, 16], [6, 16], [6, 19], [24, 19],
  [24, 14], [28, 14], [28, 10], [30, 10],
])
export const ROOK_ARENA = Object.freeze({ minA: 3, maxA: 27, minB: 3, maxB: 16 })
export const ROOK_CENTER_RESERVE = 4.8
export const ROOK_FLAG_RESERVE = 2.55
export const ROOK_BRIEFING = 'Kill Rook. Hold the road. Take the flags for covering fire.'

export function rookRoadTiles(width = 31) {
  const tiles = []
  let [a, b] = ROOK_ROAD_POINTS[0]
  for (const [x0, y0] of ROOK_ROAD_POINTS) {
    while (a !== x0 || b !== y0) {
      tiles.push(b * width + a)
      a += Math.sign(x0 - a)
      b += Math.sign(y0 - b)
    }
  }
  tiles.push(b * width + a)
  return tiles
}
export const ROOK_ROAD = Object.freeze(rookRoadTiles(31))
// New arena roads run along the southern row 19; legacy Blind End roads do not.
export const isRookRoad = (lane, width = 31) =>
  Array.isArray(lane) && lane.includes(19 * width + 10)
