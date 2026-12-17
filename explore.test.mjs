import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import { configure, rules, range, buffTotal } from './public/config.js'
import { fresh, step, snapshotState, restoreState, START, W } from './public/game.js'
import { onward } from './public/state.js'
import { sectorMap, buildableAt } from './public/world.js'
import { isHidden, availableItems, sightRadius } from './public/explore.js'
import { act, heroWorld } from './tests/helpers.mjs'

function onlyTreasure(...ids) {
  const c = structuredClone(rules)
  c.exploration.treasures = Object.fromEntries(ids.map(id => [id, c.exploration.treasures[id]]))
  validate(c)
  return c
}

function walkToSite(g, site, limit = 600) {
  const local = site.local
  const width = g.width
  const target = Math.floor(local / W) * width + (local % W)
  assert.equal(act(g, { kind: 'move', i: target }), undefined)
  for (let n = 0; n < limit && !g.exploration.found.length; n++) step(g)
  return target
}

test('forest sectors hide meandering side trails and glades in fog', () => {
  for (const seed of [1, 6, 42, 101]) {
    const map = sectorMap(seed, 'forest', 1)
    assert.equal(map.explore.sites.length, 2)
    const g = fresh('forest', 1, seed)
    assert.equal(g.reward, undefined)
    assert.equal(g.relics, undefined)
    assert.equal(isHidden(g, START + 1), false, 'the lane stays visible')
    for (const site of map.explore.sites) {
      assert.ok(site.b <= 3 || site.b >= 17, 'treasure glade sits in the deep forest')
      assert.ok(site.a >= 2 && site.a <= 8, 'treasure glade stays away from the keep')
      assert.ok(Math.hypot(site.a - 30, site.b - 10) > 15, 'somewhat far from the defenses')
      assert.equal(isHidden(g, site.local), true, 'the glade starts under fog')
      const route = g.next[site.local]
      assert.ok(route >= 0, 'trail connects the glade to the keep')
      assert.equal(map.tree[site.local], 0)
      assert.equal(buildableAt(g, site.local), true)
    }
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
    assert.equal(act(g, { kind: 'equip', type: 4 }), 'Heroes only')
    const target = walkToSite(g, site)
    assert.equal(g.exploration.found.length, 1)
    assert.deepEqual(g.exploration.found[0], { site: '1:N', treasure: 'moonfang' })
    assert.equal(isHidden(g, target), false, 'the glade clears as it is explored')
    assert.equal(g.gold, rules.wave.gold)
    for (let n = 0; n < 80; n++) step(g)
    assert.equal(g.exploration.found.length, 1, 'a cache is not awarded twice')

    const saved = JSON.parse(JSON.stringify(snapshotState(g)))
    const restored = fresh('forest', 1, 7)
    assert.equal(restoreState(restored, saved), true)
    assert.deepEqual(restored.exploration.found, g.exploration.found)
    assert.equal(isHidden(restored, target), false)
  } finally {
    configure(original)
  }
})

test('found items unlock only for equipment and permanent buffs affect the whole run', () => {
  const original = rules
  configure(onlyTreasure('moonfang'))
  try {
    const g = heroWorld('forest', 6)
    g.countdown = 100000
    assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
    assert.equal(act(g, { kind: 'equip', type: 4 }), 'Item not found yet')
    assert.deepEqual(availableItems(g), [0, 1, 2, 3])
    const map = sectorMap(6, 'forest', 1)
    walkToSite(g, map.explore.sites[0], 800)
    assert.equal(g.exploration.found[0].treasure, 'moonfang')
    assert.ok(availableItems(g).includes(4))
    assert.equal(act(g, { kind: 'equip', type: 4 }), undefined)
    assert.equal(g.party[0].item, 4)
    assert.equal(rules.loadouts.items[4].secret, true)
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
