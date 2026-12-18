import test from 'node:test'
import assert from 'node:assert/strict'
import { validate } from './catalog.mjs'
import {
  rules, configure, item as itemBonus, heroAttackDamage, heroArmor, heroStats, INVENTORY_SIZE, itemKind,
} from './public/config.js'
import {
  fresh, step, snapshotState, restoreState, START, W, x, y, sectorEnd,
} from './public/game.js'
import { onward } from './public/state.js'
import { spawnGroundItem, nearbyGiveTargets, GIVE_RANGE, DROP_RANGE } from './public/inventory.js'
import { walkRoute } from './public/pathing.js'
import { treeAt } from './public/world.js'
import { act, start, heroWorld, slots } from './tests/helpers.mjs'

function packed(...items) {
  const list = slots(...items)
  for (let slot = 0; slot < list.length; slot++) if (list[slot] === null) list[slot] = 2
  return list
}

function place(g, h, preferredCol) {
  const paths = walkRoute(g)
  let col = preferredCol
  while (col > 1 && col < W - 1 && !(paths[START + col] >= 0)) col--
  const i = START + col
  Object.assign(h, {
    i, to: i, a: x(i, g.width), b: y(i, g.width),
    destination: null, target: null, moving: false, orders: [],
  })
  return h
}

function party3(seed = 6) {
  const g = heroWorld('forest', seed)
  g.countdown = 100000
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 2 }, 3), undefined)
  const [rowan, vela, bram] = [0, 1, 2].map((type) => g.party.find((p) => p.type === type))
  place(g, rowan, 8)
  place(g, vela, 9)
  place(g, bram, 18)
  return { g, rowan, vela, bram }
}

test('catalog validates item kinds, effects and hero starting items', () => {
  assert.equal(INVENTORY_SIZE, 4)
  assert.deepEqual(rules.loadouts.heroes.map((h) => h.startingItems), [[1], [2], [3]])
  assert.equal(itemKind(rules.loadouts.items[1]), 'passive')
  assert.equal(itemKind(rules.loadouts.items[6]), 'consumable')
  assert.equal(itemKind(rules.loadouts.items[7]), 'active')
  for (const change of [
    (c) => { c.loadouts.items[6].kind = 'relic' },
    (c) => { c.loadouts.items[6].heal = 0 },
    (c) => { c.loadouts.items[7].delay = 0 },
    (c) => { c.loadouts.items[7].boost = 0; c.loadouts.items[7].haste = 0 },
    (c) => { c.loadouts.items[1].delay = 100 },
    (c) => { c.loadouts.heroes[0].startingItems = [0] },
    (c) => { c.loadouts.heroes[0].startingItems = [99] },
    (c) => { c.loadouts.heroes[0].startingItems = Array(17).fill(1) },
    (c) => { c.loadouts.heroes[0].startingItems = 'Fang' },
  ]) {
    const candidate = structuredClone(rules)
    change(candidate)
    assert.throws(() => validate(candidate))
  }
})

test('each named hero starts with a matching item and a 2x2 inventory pack', () => {
  const g = heroWorld('forest', 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 2 }, 3), undefined)
  const [rowan, vela, bram] = [0, 1, 2].map((type) => g.party.find((p) => p.type === type))
  assert.deepEqual(rowan.inventory, slots(1))
  assert.deepEqual(vela.inventory, slots(2))
  assert.deepEqual(bram.inventory, slots(3))
  assert.ok(rowan.inventory.length === 4 && vela.inventory.length === 4 && bram.inventory.length === 4)
  assert.deepEqual(itemBonus(rowan), { attack: 2, magic: 0, armor: 0 })
  assert.deepEqual(itemBonus(vela), { attack: 0, magic: 5, armor: 0 })
  assert.deepEqual(itemBonus(bram), { attack: 0, magic: 0, armor: 25 })
  assert.equal(heroAttackDamage(rowan), heroStats(rowan).attack + 2)
  assert.equal(heroAttackDamage(vela), heroStats(vela).magic + 5)
  assert.equal(heroArmor(bram), heroStats(bram).armor + 25)
})

test('the 2x2 pack uses all four slots and ignores extra saved cells', () => {
  const { g, rowan } = party3()
  rowan.inventory = slots()
  rowan.inventory[3] = 7
  assert.equal(act(g, { kind: 'drop', slot: 3 }, 1), undefined)
  assert.equal(g.groundItems[0].item, 7)
  assert.equal(act(g, { kind: 'drop', slot: 4 }, 1), 'Invalid item slot')
  g.groundItems.length = 0
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  saved.game.party = []
  saved.game.heroProgress[0].inventory = [1, 4, null, null, 5]
  const restored = heroWorld('forest', 9)
  assert.equal(restoreState(restored, saved), true)
  assert.equal(act(restored, { kind: 'deploy', type: 0 }, 2), undefined)
  const carried = restored.party.find((p) => p.type === 0)
  assert.deepEqual(carried.inventory, slots(1, 4))
  assert.equal(carried.inventory.length, 4)
  assert.equal(carried.itemCool.length, 4)
})

test('ground items follow the party through journey remaps, saves and validation', () => {
  const g = fresh('journey', 1, 6)
  g.countdown = 100000
  const pile = spawnGroundItem(g, 4, 12, 10)
  assert.ok(pile.id > 0)
  onward(g)
  assert.equal(g.frontier, 2)
  assert.equal(g.groundItems.length, 1)
  assert.deepEqual(
    { id: g.groundItems[0].id, item: g.groundItems[0].item, a: g.groundItems[0].a, b: g.groundItems[0].b },
    { id: pile.id, item: 4, a: 12 + W, b: 10 },
  )
  const saved = JSON.parse(JSON.stringify(snapshotState(g)))
  const restored = fresh('journey', 1, 99)
  assert.equal(restoreState(restored, saved), true)
  assert.deepEqual(restored.groundItems, g.groundItems)
  assert.equal(restored.itemSerial, g.itemSerial)
  const bad = structuredClone(saved)
  bad.game.groundItems[0].a = 'far'
  assert.equal(restoreState(fresh('journey'), bad), false)
})

test('old saves keep equipped items and place unlocked unequipped finds near the keep', () => {
  const g = heroWorld('forest', 6)
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  const rowan = g.party[0]
  Object.assign(rowan, { level: 3, xp: 10, learned: { pin: 1 }, item: 4 })
  delete rowan.inventory
  delete rowan.itemCool
  g.heroProgress[0] = { level: 3, xp: 10, points: 1, learned: { pin: 1 }, item: 4 }
  g.heroProgress[1] = { level: 1, xp: 0, points: 1, learned: {}, item: 0 }
  g.exploration.found = [
    { site: '1:N', treasure: 'moonfang' },
    { site: '1:S', treasure: 'wardplate' },
    { site: '2:N', treasure: 'rally-horn' },
  ]
  delete g.groundItems
  delete g.itemSerial
  const restored = heroWorld('forest', 7)
  assert.equal(restoreState(restored, { game: structuredClone(g), checkpoint: null }), true)
  const carried = restored.party.find((p) => p.type === 0)
  assert.deepEqual(carried.inventory, slots(4))
  assert.equal(carried.level, 3)
  assert.equal(act(restored, { kind: 'deploy', type: 1 }, 3), undefined)
  assert.deepEqual(restored.party.find((p) => p.type === 1).inventory, slots(2))
  assert.deepEqual(restored.groundItems.map((entry) => entry.item).sort((a, b) => a - b), [5, 7])
  const end = sectorEnd(restored)
  for (const entry of restored.groundItems) {
    assert.equal(entry.a, x(end, restored.width))
    assert.equal(entry.b, y(end, restored.width))
  }
})

test('walking over ground items picks them up; drops stay until someone claims them', () => {
  const { g, rowan, vela } = party3()
  const startA = rowan.a, startB = rowan.b
  let pile = spawnGroundItem(g, 4, startA, startB)
  step(g)
  assert.deepEqual(rowan.inventory, slots(1, 4))
  assert.equal(g.groundItems.length, 0)

  assert.equal(act(g, { kind: 'drop', slot: 1 }, 1), undefined)
  assert.deepEqual(rowan.inventory, slots(1))
  pile = g.groundItems[0]
  assert.deepEqual({ item: pile.item, source: pile.source }, { item: 4, source: 1 })
  step(g)
  assert.equal(g.groundItems.length, 1, 'the dropper does not instantly pick it back up')
  assert.deepEqual(rowan.inventory, slots(1))

  Object.assign(vela, { a: pile.a, b: pile.b })
  step(g)
  assert.deepEqual(vela.inventory, slots(2, 4))
  assert.equal(g.groundItems.length, 0)
  place(g, vela, 9)

  rowan.inventory = packed(1, 2, 3, 5)
  const extra = spawnGroundItem(g, 6, startA, startB)
  step(g)
  assert.equal(g.groundItems.length, 1)
  assert.equal(g.groundItems[0].id, extra.id)
  assert.equal(act(g, { kind: 'pickup', id: extra.id }, 1), 'Inventory full')
  assert.equal(act(g, { kind: 'drop', slot: 0 }, 1), undefined)
  step(g)
  assert.deepEqual(rowan.inventory, packed(6, 2, 3, 5), 'the unclaimed pile fills the freed slot first')
  assert.equal(g.groundItems.length, 1)
  assert.equal(g.groundItems[0].item, 1)

  Object.assign(rowan, { a: startA - 3, b: startB })
  step(g)
  assert.equal(g.groundItems[0].source, undefined, 'walking away unlocks the dropped item')
  const droppedA = rowan.a
  assert.equal(act(g, { kind: 'drop', slot: 0 }, 1), undefined)
  Object.assign(rowan, { a: startA, b: startB })
  step(g)
  assert.equal(rowan.inventory[0], 1)
  assert.equal(g.groundItems.length, 1)
  assert.deepEqual(
    { item: g.groundItems[0].item, a: g.groundItems[0].a },
    { item: 6, a: droppedA },
  )
})

test('dropping on the ground lands at the cursor and walks into range when needed', () => {
  const { g, rowan } = party3()
  const width = g.width
  const paths = walkRoute(g)
  const freeCol = (from, to) => {
    for (let col = from; col <= to; col++) {
      if (!(paths[START + col] >= 0)) continue
      if (g.party.some((p) => Math.hypot(p.a - col, p.b - 10) <= 0.9)) continue
      return col
    }
    return null
  }
  const nearCol = freeCol(10, 12)
  assert.ok(nearCol != null)
  const near = [x(START + nearCol, width) + 0.18, 10.18]
  rowan.inventory = slots(4)
  assert.equal(act(g, {
    kind: 'drop', slot: 0, i: START + nearCol, a: near[0], b: near[1],
  }, 1), undefined)
  assert.equal(g.groundItems.length, 1)
  assert.deepEqual(
    { item: g.groundItems[0].item, a: g.groundItems[0].a, b: g.groundItems[0].b },
    { item: 4, a: near[0], b: near[1] },
  )
  assert.equal(rowan.inventory[0], null)
  g.groundItems.length = 0

  const farCol = freeCol(14, 19)
  assert.ok(farCol != null)
  const far = [x(START + farCol, width) + 0.22, 10.22]
  rowan.inventory = slots(7)
  assert.equal(act(g, {
    kind: 'drop', slot: 0, i: START + farCol, a: far[0], b: far[1],
  }, 1), undefined)
  assert.equal(rowan.orders.length, 1)
  assert.equal(rowan.orders[0].kind, 'drop')
  assert.equal(rowan.inventory[0], 7)
  for (let n = 0; n < 3000 && rowan.orders.length; n++) step(g)
  assert.equal(rowan.orders.length, 0)
  assert.equal(rowan.inventory[0], null)
  assert.equal(g.groundItems.length, 1)
  assert.deepEqual(
    { item: g.groundItems[0].item, a: g.groundItems[0].a, b: g.groundItems[0].b },
    { item: 7, a: far[0], b: far[1] },
  )
  assert.ok(Math.hypot(rowan.a - far[0], rowan.b - far[1]) <= DROP_RANGE + 1e-6)
  g.groundItems.length = 0

  rowan.inventory = slots(1)
  const tree = [...Array(W * 21).keys()].find((i) => treeAt(g, i))
  assert.ok(tree != null)
  assert.equal(act(g, {
    kind: 'drop', slot: 0, i: tree, a: x(tree, width), b: y(tree, width),
  }, 1), 'Choose open ground')
  assert.equal(rowan.inventory[0], 1)
})

test('pickup reach and explicit drop errors are validated', () => {
  const { g, rowan } = party3()
  const far = spawnGroundItem(g, 4, rowan.a - 5, rowan.b)
  assert.equal(act(g, { kind: 'pickup', id: far.id }, 1), 'Move closer to pick it up')
  assert.equal(act(g, { kind: 'pickup', id: 99999 }, 1), 'No item there')
  assert.equal(act(g, { kind: 'drop', slot: 2 }, 1), 'No item in that slot')
  assert.equal(act(g, { kind: 'drop', slot: 4 }, 1), 'Invalid item slot')
  g.groundItems.length = 0
})

test('heroes hand items directly to nearby heroes, with range and full-inventory checks', () => {
  const { g, rowan, vela, bram } = party3()
  assert.deepEqual(nearbyGiveTargets(g, rowan).map((p) => p.type), [1])
  assert.equal(Math.hypot(rowan.a - vela.a, rowan.b - vela.b) <= GIVE_RANGE, true)

  assert.equal(act(g, { kind: 'give', slot: 0, to: 1 }, 1), undefined)
  assert.deepEqual(rowan.inventory, slots())
  assert.deepEqual(vela.inventory, slots(2, 1))
  assert.equal(act(g, { kind: 'give', slot: 1, to: 0 }, 2), undefined)
  assert.deepEqual(rowan.inventory, slots(1))
  assert.deepEqual(vela.inventory, slots(2))

  assert.equal(act(g, { kind: 'give', slot: 0, to: 1 }, 2), 'Choose another hero')
  assert.equal(act(g, { kind: 'give', slot: 0, to: 9 }, 2), 'Invalid recipient')
  assert.equal(act(g, { kind: 'give', slot: 0, to: 2 }, 2), 'Move closer to give')
  assert.equal(act(g, { kind: 'give', slot: 1, to: 1 }, 1), 'No item in that slot')

  rowan.inventory = packed(1, 4, 5, 6)
  assert.equal(act(g, { kind: 'give', slot: 0, to: 0 }, 2), 'Inventory full')
  assert.deepEqual(vela.inventory, slots(2))
  assert.deepEqual(rowan.inventory, packed(1, 4, 5, 6))

  vela.respawn = 10
  rowan.inventory = slots(1)
  assert.equal(act(g, { kind: 'give', slot: 0, to: 1 }, 1), 'Hero unavailable')
  vela.respawn = 0

  const other = heroWorld('forest', 6)
  assert.equal(act(other, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(other, { kind: 'deploy', type: 1 }, 2), undefined)
  assert.equal(act(other, { kind: 'give', slot: 0, to: 2 }, 1), 'Hero not deployed')
  assert.equal(bram.type, 2, 'all three heroes are present in the main party')
})

test('consumables are spent and active items run a cooldown for nearby heroes', () => {
  const { g, rowan, vela, bram } = party3()
  rowan.inventory = slots(1, 6, 7)
  assert.equal(act(g, { kind: 'useItem', slot: 1 }, 1), 'Already at full health')
  assert.equal(rowan.inventory[1], 6)
  rowan.hp = 20
  assert.equal(act(g, { kind: 'useItem', slot: 1 }, 1), undefined)
  assert.equal(rowan.hp, 65)
  assert.deepEqual(rowan.inventory, slots(1, null, 7))
  assert.equal(rowan.itemCool[1], 0)

  assert.equal(act(g, { kind: 'useItem', slot: 2 }, 1), undefined)
  assert.deepEqual(rowan.inventory, slots(1, null, 7), 'active items stay in their slot')
  assert.equal(rowan.itemCool[2], 600)
  assert.deepEqual(
    { boost: rowan.boost, boostTicks: rowan.boostTicks, haste: rowan.haste, hasteTicks: rowan.hasteTicks },
    { boost: 4, boostTicks: 120, haste: 25, hasteTicks: 120 },
  )
  assert.deepEqual(
    { boost: vela.boost, boostTicks: vela.boostTicks, haste: vela.haste, hasteTicks: vela.hasteTicks },
    { boost: 4, boostTicks: 120, haste: 25, hasteTicks: 120 },
  )
  assert.deepEqual(
    { boost: bram.boost, boostTicks: bram.boostTicks, haste: bram.haste, hasteTicks: bram.hasteTicks },
    { boost: 0, boostTicks: 0, haste: 0, hasteTicks: 0 },
    'heroes outside the aura are untouched',
  )
  assert.equal(act(g, { kind: 'useItem', slot: 2 }, 1), 'Item on cooldown')
  assert.equal(act(g, { kind: 'use', slot: 2 }, 1), 'Item on cooldown')
  assert.equal(act(g, { kind: 'useItem', slot: 0 }, 1), 'Item is passive')

  start(g)
  rowan.itemCool[2] = 2
  step(g)
  assert.equal(rowan.itemCool[2], 1)
  step(g)
  assert.equal(rowan.itemCool[2], 0)
  assert.equal(act(g, { kind: 'useItem', slot: 2 }, 1), undefined)
  assert.equal(rowan.itemCool[2], 600)
})
