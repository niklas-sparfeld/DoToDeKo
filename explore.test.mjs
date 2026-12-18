import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import { configure, rules, range, buffTotal } from './public/config.js'
import { fresh, step, snapshotState, restoreState, START, W } from './public/game.js'
import { onward } from './public/state.js'
import { walkRoute } from './public/pathing.js'
import { H, FIELD_H, WOODS, fieldCell, globalTile, x, y, sectorMap, buildableAt } from './public/world.js'
import { isHidden, sightRadius, revealAround } from './public/explore.js'
import { item as itemBonus } from './public/config.js'
import { act, heroWorld } from './tests/helpers.mjs'

function onlyTreasure(...ids) {
  const c = structuredClone(rules)
  c.exploration.treasures = Object.fromEntries(ids.map(id => [id, c.exploration.treasures[id]]))
  validate(c)
  return c
}

// Use the full trail only to pick test waypoints. Every actual move is
// validated against the party's current knowledge.
function walkToSite(g, site) {
  const depth = g.depth
  const target = globalTile(g, site.local, g.frontier)
  const surveyed = { ...g, exploration: { explored: { [depth]: 'f'.repeat(Math.ceil(W * FIELD_H / 4)) } } }
  const route = walkRoute(surveyed, target)
  let i = globalTile(g, site.entrance, g.frontier)
  for (let n = 0; n < 100 && !g.exploration.found.length; n++) {
    assert.equal(isHidden(g, i), false)
    assert.equal(act(g, { kind: 'move', i }), undefined)
    for (let tick = 0; tick < 1200 && g.party[0].destination; tick++) step(g)
    assert.equal(g.party[0].i, i)
    if (i === target) break
    i = route[i]
  }
  return target
}

test('forest sectors hide meandering side trails and glades in fog', () => {
  for (const seed of [1, 6, 42, 101]) {
    const map = sectorMap(seed, 'forest', 1)
    assert.equal(map.explore.sites.length, 2)
    const g = fresh('forest', 1, seed)
    assert.equal(g.reward, undefined)
    assert.equal(g.relics, undefined)
    for (let i = 0; i < W * H; i++) assert.equal(isHidden(g, i), false)
    for (const site of map.explore.sites) {
      assert.ok(site.b < -5 || site.b >= H + 5, 'treasure glade sits in the deep forest')
      assert.ok(site.a >= 2 && site.a <= W - 3, 'treasure glade stays away from the keep')
      assert.ok(Math.hypot(site.a - 30, site.b - 10) > 15, 'somewhat far from the defenses')
      assert.equal(isHidden(g, site.local), true, 'the glade starts under fog')
      assert.equal(fieldCell(site.a, site.b), site.local)
      assert.ok(g.next[site.entrance] >= 0)
      assert.equal(walkRoute(g)[site.local], -1, 'routing cannot scout through fog')
      assert.equal(map.explore.tree[site.local - W * H], 0)
      assert.equal(buildableAt(g, site.local), false)
    }
  }
})

test('Old Foundry and Sunken Road explore wooded side trails while simple and scripted sites stay clear', () => {
  for (const seed of [1,6,42,101]) {
    for (const [area, depth, routeVersion] of [
      ['ruins', 1, undefined], ['ruins', 4, 1], ['ravine', 3, 1],
    ]) {
      const map = sectorMap(seed, area, depth, undefined, routeVersion)
      assert.equal(map.explore?.sites.length, 2, `${area} depth ${depth}`)
      for (const site of map.explore.sites) {
        assert.ok(site.b < -5 || site.b >= H + 5)
        assert.ok(site.a >= 2 && site.a <= W - 3)
        assert.equal(map.explore.tree[site.local - W * H], 0)
      }
    }
    assert.equal(sectorMap(seed, 'ravine', 1).explore, null)
    assert.equal(sectorMap(seed, 'camp', 1).explore, null)
    assert.equal(sectorMap(seed, 'forest', 7, undefined, 1).explore, null)
    assert.equal(sectorMap(seed, 'ruins', 8, undefined, 1).explore, null)
  }
})

test('Sunken Road and Old Foundry glades grant caches and survive restore', () => {
  const original = rules
  configure(onlyTreasure('loose-coins'))
  try {
    for (const make of [
      () => fresh('ruins', 1, 6),
      () => {
        const g = fresh('journey', 1, 6)
        onward(g)
        onward(g)
        return g
      },
    ]) {
      const g = make()
      g.countdown = 100000
      assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
      const map = sectorMap(g.seed, g.area, g.depth, undefined, g.routeVersion)
      const site = map.explore.sites[0]
      const hidden = globalTile(g, site.local, g.frontier)
      assert.equal(isHidden(g, hidden), true)
      const target = walkToSite(g, site)
      assert.equal(g.exploration.found.length, 1)
      assert.equal(isHidden(g, target), false)
      const saved = JSON.parse(JSON.stringify(snapshotState(g)))
      const restored = fresh('ruins', 1, 7)
      assert.equal(restoreState(restored, saved), true)
      assert.deepEqual(restored.exploration.found, g.exploration.found)
      assert.equal(isHidden(restored, target), false)
    }
  } finally {
    configure(original)
  }
})

test('walking into a hidden glade uncovers a surprise cache once and survives restore', () => {
  const original = rules
  configure(onlyTreasure('moonfang'))
  try {
    const map = sectorMap(6, 'forest', 1)
    const site = map.explore.sites[0]
    const g = fresh('forest', 1, 6)
    g.countdown = 100000
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    assert.equal(act(g, { kind: 'useItem', slot: 0 }), 'Heroes only')
    const target = walkToSite(g, site)
    assert.equal(g.exploration.found.length, 1)
    assert.deepEqual(g.exploration.found[0], { site: '1:N', treasure: 'moonfang' })
    assert.equal(isHidden(g, target), false, 'the glade clears as it is explored')
    assert.equal(g.gold, rules.wave.gold)
    assert.equal(g.groundItems.length, 1, 'the found item lies on the ground')
    assert.deepEqual(
      { item: g.groundItems[0].item, a: g.groundItems[0].a, b: g.groundItems[0].b },
      { item: 4, a: site.a, b: site.b },
    )
    for (let n = 0; n < 80; n++) step(g)
    assert.equal(g.exploration.found.length, 1, 'a cache is not awarded twice')
    assert.equal(g.groundItems.length, 1, 'a builder cannot carry hero items away')

    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    const restored = fresh('forest', 1, 7)
    assert.equal(restoreState(restored, saved), true)
    assert.deepEqual(restored.exploration.found, g.exploration.found)
    assert.deepEqual(restored.groundItems, g.groundItems)
    assert.equal(isHidden(restored, target), false)
  } finally {
    configure(original)
  }
})

test('found items lie on the ground until a hero walks over them and permanent buffs affect the whole run', () => {
  const original = rules
  configure(onlyTreasure('moonfang'))
  try {
    const g = heroWorld('forest', 6)
    g.countdown = 100000
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    assert.deepEqual(g.party[0].inventory, undefined)
    const map = sectorMap(6, 'forest', 1)
    const site = map.explore.sites[0]
    walkToSite(g, site)
    assert.equal(g.exploration.found[0].treasure, 'moonfang')
    assert.equal(g.groundItems.length, 1)
    assert.equal(g.groundItems[0].item, 4)
    assert.equal(rules.loadouts.items[4].secret, true)

    assert.equal(act(g, { kind: 'redeploy' }), undefined)
    assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
    const rowan = g.party.find((p) => p.type === 0)
    assert.deepEqual(rowan.inventory, [1, null, null, null])
    assert.equal(itemBonus(rowan).attack, 2)
    const target = globalTile(g, site.local, g.frontier)
    assert.equal(act(g, { kind: 'move', i: target }), undefined)
    for (let n = 0; n < 2000 && rowan.destination; n++) step(g)
    assert.equal(rowan.i, target)
    assert.deepEqual(rowan.inventory, [1, 4, null, null])
    assert.equal(g.groundItems.length, 0)
    assert.deepEqual(
      { attack: itemBonus(rowan).attack, magic: itemBonus(rowan).magic },
      { attack: 4, magic: 4 },
    )
  } finally {
    configure(original)
  }

  configure(onlyTreasure('stronghold', 'prospector'))
  try {
    const g = fresh('forest', 1, 6)
    g.countdown = 100000
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    const map = sectorMap(6, 'forest', 1)
    const towerTile = START + 12
    const beforeRange = range({ type: 0, level: 0, i: towerTile }, g)
    const beforeSight = sightRadius(g)
    const beforeGold = g.gold
    walkToSite(g, map.explore.sites[0])
    assert.equal(g.exploration.found.length, 1)
    const found = g.exploration.found[0].treasure
    if (found === 'stronghold') {
      assert.ok(Math.abs((range({ type: 0, level: 0, i: towerTile }, g) - beforeRange) - 0.35) < 1e-9)
    } else {
      assert.equal(g.gold, beforeGold + 20)
    }
    assert.ok(buffTotal(g, found === 'stronghold' ? 'range' : 'coin') > 0)
    assert.equal(sightRadius(g), beforeSight)
  } finally {
    configure(original)
  }
})

test('farsight widens exploration vision', () => {
  const original = rules
  configure(onlyTreasure('farsight'))
  try {
    const g = fresh('forest', 1, 6)
    g.exploration.found.push({ site: 'test:f', treasure: 'farsight' })
    assert.equal(sightRadius(g), (rules.exploration.sight ?? 3.2) + 1)
  } finally {
    configure(original)
  }
})

test('lesser treasures grant gold and the catalog validates their amounts and weights', () => {
  assert.equal(rules.exploration.treasures['loose-coins'].kind, 'gold')
  assert.ok(rules.exploration.treasures['loose-coins'].gold > 0)
  assert.ok(rules.exploration.treasures['loose-coins'].weight > 1)
  for (const change of [
    c => { c.exploration.treasures['loose-coins'].gold = 0 },
    c => { c.exploration.treasures['loose-coins'].weight = 0 },
    c => { c.exploration.treasures['loose-coins'].buff = { build: 1 } },
  ]) {
    const candidate = structuredClone(rules)
    change(candidate)
    assert.throws(() => validate(candidate))
  }

  const original = rules
  configure(onlyTreasure('loose-coins', 'wardens-purse'))
  try {
    const g = fresh('forest', 1, 6)
    g.countdown = 100000
    assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
    const before = g.gold
    const map = sectorMap(6, 'forest', 1)
    walkToSite(g, map.explore.sites[0])
    assert.equal(g.exploration.found.length, 1)
    const treasure = rules.exploration.treasures[g.exploration.found[0].treasure]
    assert.equal(treasure.kind, 'gold')
    assert.equal(g.gold, before + treasure.gold)
    for (let n = 0; n < 80; n++) step(g)
    assert.equal(g.gold, before + treasure.gold)
  } finally {
    configure(original)
  }
})

test('legacy relic saves migrate into exploration buffs', () => {
  const saved = JSON.parse(JSON.stringify(snapshotState(fresh('forest', 1, 6))))
  saved.game.relics = [1, 2, 3]
  delete saved.game.exploration
  const restored = fresh('ruins')
  assert.equal(restoreState(restored, saved), true)
  assert.equal(restored.relics, undefined)
  assert.equal(restored.reward, undefined)
  assert.equal(buffTotal(restored, 'build'), 1)
  assert.equal(buffTotal(restored, 'strike'), 2)
  assert.equal(buffTotal(restored, 'coin'), 3)
  assert.equal(restored.exploration.found.length, 6)
})

test('vision stops at the first trunk, closed corners and the sight radius', () => {
  const g = fresh('forest', 1, 42)
  const map = sectorMap(42, 'forest', 1)
  for (const { entrance, side } of map.explore.sites) {
    const sign = side === 'N' ? -1 : 1
    const at = (dx, d) => fieldCell(x(entrance) + dx, y(entrance) + d * sign)
    revealAround(g, 1, entrance, 3.2)
    for (let d = 1; d <= 3; d++) assert.equal(isHidden(g, at(0, d)), false)
    assert.equal(isHidden(g, at(0, 4)), true)
    const dx = x(entrance) < W / 2 ? 1 : -1
    assert.ok(map.explore.tree[at(dx, 1) - W * H])
    const scout = fresh('forest', 1, 42)
    revealAround(scout, 1, at(0, 1), 3.2)
    assert.equal(isHidden(scout, at(dx, 1)), false)
    assert.equal(isHidden(scout, at(dx * 2, 1)), true)
    assert.equal(isHidden(scout, at(dx, 2)), true)
  }
  for (let b = -WOODS; b < H + WOODS; b++)
    assert.equal(y(fieldCell(8, b)), b)
})

test('southern glade stays explored after Journey remapping and save restore', () => {
  const g = fresh('journey', 1, 42)
  onward(g)
  g.countdown = 100000
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  const site = sectorMap(g.seed, 'forest', 2, undefined, g.routeVersion).explore.sites[1]
  walkToSite(g, site)
  assert.equal(g.exploration.found[0].site, '2:S')
  onward(g)
  const restored = fresh()
  assert.equal(restoreState(restored, snapshotState(g)), true)
  const i = globalTile(restored, site.local, 2)
  assert.equal(isHidden(restored, i), false)
  assert.ok(walkRoute(restored)[i] >= 0)
})

test('old fog masks retire while collected treasures stay recorded', () => {
  const saved = snapshotState(fresh('forest', 1, 42))
  saved.game.exploration = {
    explored: { 1: 'f'.repeat(Math.ceil(W * H / 4)) },
    found: [{ site: '1:N', treasure: 'farsight' }],
  }
  const g = fresh()
  assert.equal(restoreState(g, saved), true)
  assert.deepEqual(g.exploration.explored, {})
  assert.deepEqual(g.exploration.found, saved.game.exploration.found)
  assert.ok(isHidden(g, sectorMap(42, 'forest').explore.sites[0].local))
})
