// Pure layout shared by the Rook simulation, terrain generation and renderers.
export const ROOK_CENTER = Object.freeze({ a: 15, b: 9 })
export const ROOK_FLAGS = Object.freeze([
  Object.freeze({ name: 'A', a: 10, b: 12 }),
  Object.freeze({ name: 'B', a: 20, b: 12 }),
])
export const ROOK_ROAD_POINTS = Object.freeze([
  [0, 10], [2, 10], [2, 16], [6, 16], [6, 19], [24, 19],
  [24, 14], [28, 14], [28, 10], [30, 10],
])
export const ROOK_ARENA = Object.freeze({ minA: 3, maxA: 27, minB: 3, maxB: 16 })
export const ROOK_CENTER_RESERVE = 4.8
export const ROOK_FLAG_RESERVE = 2.55
export const ROOK_BRIEFING = 'Kill Rook. Hold the road. Take the flags for covering fire.'

// Wooded flanks frame the open central arena while leaving the road, spawns,
// flag rings and firing lanes clear. Rows run north to south; '#' marks a tree.
const ROOK_FOREST_ROWS = Object.freeze([
  '..#.##.#...............#.##.#..',
  '...#####...............#####...',
  '..###.#.................#.###..',
  '.#####.##.............##.#####.',
  '.#.##...##...........##...##.#.',
  '.##..##.##...........##.##..##.',
  '.##.#.##...............##.#.##.',
  '.#.#.#.#.#...........#.#.#.#.#.',
  '...#.###.#...........#.###.#...',
  '...##.##.#...........#.##.##...',
  '.....###...............###.....',
  '....#.....................#....',
  '...#..##...............##..#...',
  '##...###...............###...##',
  '##.#####...............#.....##',
  '##.###...................###.##',
  '#.............................#',
  '######...................######',
  '###.........................###',
  '.#...........................#.',
  '..###.#.#.#.#######.#.#.#.###..',
])
export const ROOK_TREES = Object.freeze(ROOK_FOREST_ROWS.flatMap((row, b) => {
  const tiles = []
  for (let a = 0; a < row.length; a++) if (row[a] === '#') tiles.push(b * 31 + a)
  return tiles
}))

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
// The arena road runs along the southern row 19.
export const isRookRoad = (lane, width = 31) =>
  Array.isArray(lane) && lane.includes(19 * width + 10)
