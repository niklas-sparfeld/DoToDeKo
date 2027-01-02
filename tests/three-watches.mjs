import assert from 'node:assert/strict'
import { act as rawAct, step, preview } from '../public/game.js'
import { rules } from '../public/config.js'
import { mapAt, buildableAt, boardTiles, x, boardRow } from '../public/world.js'

export const act = (g, command, player = 1) => rawAct(g, command, undefined, player)
export const deploy = (g, type = -1, player = 1) =>
  assert.equal(act(g, { kind: 'deploy', type }, player), undefined)

export function stand(g, player, tile) {
  const h = g.party.find(p => p.player === player)
  Object.assign(h, { i: tile, to: tile, a: x(tile, g.width), b: boardRow(g, tile), destination: null })
  return h
}

export function gladeTiles(source, id) {
  const map = source.glades ? source : mapAt(source, 0)
  const glade = map.glades.find(item => item.id === id)
  const width = map.width
  const tiles = []
  for (let b = Math.floor(glade.cy - glade.ry); b <= Math.ceil(glade.cy + glade.ry); b++)
    for (let a = Math.floor(glade.cx - glade.rx); a <= Math.ceil(glade.cx + glade.rx); a++) {
      const u = (a - glade.cx) / glade.rx, v = (b - glade.cy) / glade.ry
      if (u * u + v * v <= 1) tiles.push(b * width + a)
    }
  return tiles
}

export function findSite(g, player, type, { skip = [], kind = null, road = true } = {}) {
  const h = g.party.find(p => p.player === player)
  const map = mapAt(g, 0)
  const pathTiles = []
  for (let i = 0; i < boardTiles(g); i++) if (map.pathMask[i] && !map.tree[i]) pathTiles.push(i)
  for (const glade of map.glades) {
    if (kind && glade.kind !== kind) continue
    for (const tile of gladeTiles(g, glade.id)) {
      if (skip.includes(tile) || !buildableAt(g, tile)) continue
      if (road && !pathTiles.some(j => Math.hypot(x(tile, g.width) - x(j, g.width), boardRow(g, tile) - boardRow(g, j)) <= 4))
        continue
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const standTile = tile + db * g.width + da
        if (standTile < 0 || standTile >= boardTiles(g) || map.tree[standTile] || map.pathMask[standTile]) continue
        const saved = { a: h.a, b: h.b, i: h.i, to: h.to }
        Object.assign(h, { a: x(standTile, g.width), b: boardRow(g, standTile), i: standTile, to: standTile })
        const ok = typeof preview(g, tile, type, h) !== 'string'
        Object.assign(h, saved)
        if (ok) return tile
      }
    }
  }
  return null
}

export function nearestRoad(g, site) {
  const map = mapAt(g, 0)
  let best = null, bestD = Infinity
  for (let i = 0; i < boardTiles(g); i++) {
    if (!map.pathMask[i] || map.tree[i]) continue
    const d = Math.hypot(x(i, g.width) - x(site, g.width), boardRow(g, i) - boardRow(g, site))
    if (d < bestD) { bestD = d; best = i }
  }
  return best
}

export function findStand(g, player, tile, type) {
  const map = mapAt(g, 0)
  const h = g.party.find(p => p.player === player)
  for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
    const standTile = tile + db * g.width + da
    if (standTile < 0 || standTile >= boardTiles(g) || map.tree[standTile] || map.pathMask[standTile]) continue
    const saved = { a: h.a, b: h.b, i: h.i, to: h.to }
    Object.assign(h, { a: x(standTile, g.width), b: boardRow(g, standTile), i: standTile, to: standTile })
    const ok = typeof preview(g, tile, type, h) !== 'string'
    Object.assign(h, saved)
    if (ok) return standTile
  }
  return tile + 1
}

export function build(g, player, type, opts = {}) {
  const tile = findSite(g, player, type, opts)
  assert.notEqual(tile, null, 'legal site for tower type ' + type)
  const standTile = findStand(g, player, tile, type)
  stand(g, player, standTile)
  const error = act(g, { kind: 'build', i: tile, type }, player)
  assert.equal(error, undefined, String(error))
  return tile
}

export function finishConstruction(g) {
  for (let n = 0; n < 80; n++) step(g)
}

export function spawnEnemy(g, type, tile, extra = {}) {
  const stats = rules.wave.enemies[type]
  const u = {
    id: ++g.serial, type, i: tile, to: tile, p: 0, hp: stats.hp, max: stats.hp,
    attack: stats.attack, leak: stats.leak ?? 1, ...extra,
  }
  g.units.push(u)
  return u
}
