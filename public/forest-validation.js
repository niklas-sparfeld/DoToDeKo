// Validate the authored four-way forest roads before terrain compaction.
// One flood from the keep gives both reachability and every entry distance.
export function roadDistances(map, start, allowed = null) {
  const { width, height, tree, trail } = map
  const distance = new Float64Array(width * height).fill(Infinity)
  const open = i => tree[i] === 0 && !trail[i] && (!allowed || allowed(i))
  if (!open(start)) return distance
  const queue = [start]
  distance[start] = 0
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head], a = i % width, b = Math.floor(i / width)
    for (const [da, db] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const col = a + da, row = b + db
      if (col < 0 || col >= width || row < 0 || row >= height) continue
      const next = row * width + col
      if (distance[next] !== Infinity || !open(next)) continue
      distance[next] = distance[i] + 1
      queue.push(next)
    }
  }
  return distance
}

export function shorterMiddleRoad(map, distances, roads) {
  const lengths = roads.map(({ entry }) => distances[entry.b * map.width + entry.a])
  const [left, middle, right] = lengths
  return lengths.every(Number.isFinite) && middle < left - 8 && middle < right - 8
}

export const inEllipse = (glade, a, b) => {
  const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
  return u * u + v * v <= 1
}

export function gladeTiles(map, glade) {
  const tiles = []
  for (let b = Math.max(1, Math.floor(glade.cy - glade.ry)); b <= Math.min(map.height - 2, Math.ceil(glade.cy + glade.ry)); b++) {
    for (let a = Math.max(1, Math.floor(glade.cx - glade.rx)); a <= Math.min(map.width - 2, Math.ceil(glade.cx + glade.rx)); a++) {
      if (!inEllipse(glade, a, b)) continue
      const i = b * map.width + a
      if (!map.tree[i] && !map.unbuildable[i]) tiles.push([a, b])
    }
  }
  return tiles
}

export function gladeUsable(map, glade) {
  const tiles = gladeTiles(map, glade)
  let roadReach = false
  for (const [a, b] of tiles) {
    for (let db = -4; db <= 4 && !roadReach; db++) for (let da = -4; da <= 4; da++) {
      if (da * da + db * db > 16) continue
      const na = a + da, nb = b + db
      if (na < 0 || na >= map.width || nb < 0 || nb >= map.height) continue
      if (map.pathMask[nb * map.width + na]) { roadReach = true; break }
    }
    if (roadReach) break
  }
  let auraSites = 0
  for (const [a, b] of tiles) {
    let nearby = 0
    for (const [c, d] of tiles) {
      if (a === c && b === d) continue
      if (Math.hypot(a - c, b - d) <= 3) nearby++
    }
    if (nearby >= 2) auraSites++
  }
  return { count: tiles.length, roadReach, auraSites, tiles }
}
