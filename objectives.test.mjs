import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh } from './public/game.js'
import { waves } from './public/config.js'
import { reach } from './tests/journey.mjs'
import { objectiveFor, objectiveHudFor, objectives } from './public/objectives.js'

test('early Journey obligations show the area goal and wave progress', () => {
  const g = fresh('journey', 1, 7)
  let view = objectiveFor(g)
  assert.equal(view.title, 'Hold the Ravine')
  assert.equal(view.detail, objectives.ravine)
  assert.equal(view.status, 'Wave 1 of 4')
  assert.deepEqual(view.meter, { label: 'Waves cleared', value: 0, max: 4 })

  g.wave = 2
  g.phase = 'play'
  view = objectiveFor(g)
  assert.equal(view.status, 'Wave 3 of 4')
  assert.equal(view.meter.value, 2)

  g.area = 'forest'
  view = objectiveFor(g)
  assert.equal(view.title, 'Defend the keep')
  assert.equal(view.detail, objectives.forest)
  assert.equal(view.icon, 'shield')

  g.cleared = true
  view = objectiveFor(g)
  assert.equal(view.title, 'Frontier secured')
  assert.equal(view.status, 'Secured')
  assert.equal(view.icon, 'check')
})

test('endless practice goals track the current wave and cycle', () => {
  const g = fresh('forest', 1, 7)
  g.wave = 6
  let view = objectiveFor(g)
  assert.equal(view.title, 'Shape the maze')
  assert.equal(view.status, 'Wave 7 · Cycle 2')
  assert.deepEqual(view.meter, { label: 'Waves this cycle', value: 2, max: 4 })
  const ravine = fresh('ravine', 1, 7)
  ravine.wave = 1
  view = objectiveFor(ravine)
  assert.equal(view.title, 'Hold the Ravine')
  assert.equal(view.status, 'Wave 2')
  assert.equal(view.meter.value, 1)
})

test('Timberwatch briefing shows the ticket countdown and live flag states', () => {
  const g = fresh('camp', 1, 7)
  g.phase = 'play'
  g.camp.tickets = [190, 120]
  Object.assign(g.camp.flags[0], { progress: 60, inside: [0, 0] })
  Object.assign(g.camp.flags[1], { progress: -30, inside: [0, 0] })
  Object.assign(g.camp.flags[2], { progress: 0, inside: [1, 1] })
  const view = objectiveFor(g)
  assert.equal(view.title, 'Capture the flags')
  assert.equal(view.detail, objectives.camp)
  assert.equal(view.status, 'Teal +70 · 1–0 flags')
  assert.deepEqual(view.scores, [
    { label: 'Teal', value: 190, max: 300, tone: 'teal', remaining: true },
    { label: 'Red', value: 120, max: 300, tone: 'red', remaining: true },
  ])
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [
    ['A', 'teal', 'Teal'],
    ['B', 'red', '50%'],
    ['C', 'active', 'Contested'],
  ])
  g.mode = 'journey'
  g.camp.winner = 0
  const journey = objectiveFor(g)
  assert.equal(journey.title, 'Hold the courtyard')
  assert.equal(journey.status, 'Teal victory')
})

test('Sunken Road steps advance from towers to nexus to secured', () => {
  const g = fresh('ruins', 1, 7)
  let view = objectiveFor(g)
  assert.equal(view.title, 'Break the Sunken Road')
  assert.equal(view.status, '2 towers left')
  assert.deepEqual(view.steps.map(s => [s.state, s.note]), [['active', '2 left'], ['pending', '']])

  g.units.find(u => u.structure === 'Tower').hp = 0
  g.units = g.units.filter(u => (u.hp ?? 0) > 0)
  view = objectiveFor(g)
  assert.equal(view.status, '1 tower left')
  assert.deepEqual(view.steps.map(s => [s.state, s.note]), [['active', '1 left'], ['pending', '']])

  g.units = g.units.filter(u => u.structure !== 'Tower')
  view = objectiveFor(g)
  assert.equal(view.status, 'Nexus exposed')
  assert.deepEqual(view.steps.map(s => [s.state, s.note]), [['done', 'Clear'], ['active', '']])

  g.units = g.units.filter(u => u.structure !== 'Nexus')
  view = objectiveFor(g)
  assert.equal(view.status, 'Secured')
  assert.deepEqual(view.steps.map(s => [s.state, s.note]), [['done', 'Clear'], ['done', 'Clear']])
})

test('Rime checklist splits tower and hero jobs and tracks the live bypass', () => {
  const g = reach(6)
  assert.equal(objectiveHudFor(g).items[0].note, '12')
  g.wave = 2
  assert.deepEqual(objectiveHudFor(g).items.map(i => i.label), ['Stop runners with towers', 'Send hero to winch'])
  g.phase = 'play'
  g.tick = 100
  g.units = [{ task: 'officer', warded: true, lift: 0 }]
  assert.equal(objectiveHudFor(g).items[1].note, 'Shielded')
  Object.assign(g.units[0], { warded: false, lift: 65 })
  assert.equal(objectiveHudFor(g).items[1].note, '3s')
  g.units = []
  assert.equal(objectiveHudFor(g).items[1].state, 'done')
  g.light.notice = 'Bypass open'
  assert.equal(objectiveHudFor(g).items[1].note, '+6')
})

test('Rime lists the actual late columns', () => {
  const g = reach(6)
  for (const [wave, note] of [[4, '20'], [5, '3 guards · 6 runners'], [6, '16 runners · 8 guards'], [7, '26']]) {
    g.wave = wave
    assert.equal(objectiveHudFor(g).items[0].note, note)
  }
})

test('Last Light goals follow winches, barricades, the ferry, the crank and the pins', () => {
  const rime = reach(6)
  let view = objectiveFor(rime)
  assert.equal(view.title, 'Hold the winch')
  assert.equal(view.status, 'Wave 1 of 8')
  assert.equal(view.meter.max, 8)

  const yard = reach(7)
  Object.assign(yard.light.sites[0], { powered: true, progress: 60 })
  Object.assign(yard.light.sites[1], { powered: false, progress: 30 })
  Object.assign(yard.light.sites[2], { powered: false, progress: -30 })
  view = objectiveFor(yard)
  assert.equal(view.title, 'Raise the barricades')
  assert.equal(view.status, '1/3 barricades up')
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [
    ['A', 'done', 'Up'],
    ['B', 'active', '50%'],
    ['C', 'danger', '50%'],
  ])
  for (const site of yard.light.sites) site.powered = true
  view = objectiveFor(yard)
  assert.equal(view.status, '3/3 barricades up')
  assert.equal(view.tone, 'jade')

  const ferry = reach(8)
  Object.assign(ferry.light.sites[0], { progress: -30, powered: false })
  view = objectiveFor(ferry)
  assert.equal(view.title, 'Hold the ferry flag')
  assert.equal(view.status, 'Red gaining')
  assert.equal(view.tone, 'rose')
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [['Ferry', 'danger', '50%']])
  Object.assign(ferry.light.sites[0], { progress: 60, powered: true })
  view = objectiveFor(ferry)
  assert.equal(view.status, 'Flag held')
  assert.equal(view.tone, 'teal')

  const lamp = reach(9)
  view = objectiveFor(lamp)
  assert.equal(view.title, 'Relight the Lamp House')
  assert.equal(view.status, 'Wave 1 of 8 · Shutter 1 of 3')
  assert.equal(view.meter.max, 5)
  lamp.wave = 1
  lamp.phase = 'play'
  lamp.light.lift = 3
  const hud = objectiveHudFor(lamp)
  assert.deepEqual(hud.items.map(i => [i.label,i.state,i.note]), [
    ['Near shutter','done','Lit'],
    ['Middle shutter','active','Stop 6 of 8'],
    ['Far shutter','pending','Stop 7 of 8'],
  ])
  assert.deepEqual(hud.meter, {label:'Runners stopped',value:3,max:6})

  const blind = reach(10)
  view = objectiveFor(blind)
  assert.equal(view.title, 'Kill Rook')
  assert.equal(view.detail, 'Kill Rook. Hold the road. Take the flags for covering fire.')
  assert.equal(view.status, 'Prepare the arena')
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [
    ['A', 'pending', 'Neutral'],
    ['B', 'pending', 'Neutral'],
  ])
  blind.phase = 'play'
  const boss = blind.units.find(u => u.arenaBoss)
  boss.hp = Math.round(boss.max * 0.5)
  blind.rook.phase = 1
  Object.assign(blind.light.sites[0], { progress: 60, powered: true })
  Object.assign(blind.light.sites[1], { progress: -30, powered: false })
  view = objectiveFor(blind)
  assert.equal(view.status, 'Phase II · 50%')
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [
    ['A', 'teal', 'Teal fire'],
    ['B', 'danger', '50%'],
  ])
  blind.light.sites[0].progress = blind.light.sites[1].progress = 0
  blind.rook.phase = 0

  blind.gates = { west: { scouted: true, visited: true }, east: {} }
  view = objectiveFor(blind)
  assert.equal(view.title, 'Scout the refuge roads')
  assert.equal(view.status, 'Both gates open')
  assert.deepEqual(view.marks.map(m => [m.label, m.state, m.note]), [
    ['West', 'done', 'Visited'],
    ['East', 'pending', 'Unscouted'],
  ])
  blind.outing = 'east'
  view = objectiveFor(blind)
  assert.equal(view.status, 'Exploring')
  assert.equal(view.marks[1].state, 'active')
  assert.equal(view.marks[1].note, 'Exploring')
})

test('HUD checklist turns defense waves into checked tasks', () => {
  const g = fresh('journey', 1, 7)
  let hud = objectiveHudFor(g)
  assert.equal(hud.title, 'Hold the Ravine')
  assert.deepEqual(hud.items, [
    { label: 'Wave 1', state: 'active', note: 'Next' },
    { label: 'Wave 2', state: 'pending', note: '' },
    { label: 'Wave 3', state: 'pending', note: '' },
    { label: 'Wave 4', state: 'pending', note: '' },
  ])
  assert.equal(hud.meter, null)

  g.wave = 1
  g.phase = 'play'
  hud = objectiveHudFor(g)
  assert.deepEqual(hud.items.map(i => [i.label, i.state, i.note]), [
    ['Wave 1', 'done', 'Cleared'],
    ['Wave 2', 'active', 'In progress'],
    ['Wave 3', 'pending', ''],
    ['Wave 4', 'pending', ''],
  ])

  const endless = fresh('forest', 1, 7)
  endless.wave = 6
  hud = objectiveHudFor(endless)
  assert.deepEqual(hud.items.map(i => [i.label, i.state]), [
    ['Wave 5', 'done'],
    ['Wave 6', 'done'],
    ['Wave 7', 'active'],
    ['Wave 8', 'pending'],
  ])
})

test('HUD checklist uses flag, barricade, pin and lane tasks', () => {
  const camp = fresh('camp', 1, 7)
  camp.phase = 'play'
  camp.camp.tickets = [190, 120]
  Object.assign(camp.camp.flags[0], { progress: 60, inside: [0, 0] })
  Object.assign(camp.camp.flags[1], { progress: -30, inside: [0, 0] })
  Object.assign(camp.camp.flags[2], { progress: 10, inside: [0, 0] })
  let hud = objectiveHudFor(camp)
  assert.deepEqual(hud.items.map(i => [i.label, i.state, i.note]), [
    ['Capture flag A', 'done', 'Teal'],
    ['Capture flag B', 'danger', '50%'],
    ['Capture flag C', 'active', '17%'],
  ])
  assert.equal(hud.scores.length, 2)
  assert.equal(hud.scores[0].value, 190)

  const ruins = fresh('ruins', 1, 7)
  hud = objectiveHudFor(ruins)
  assert.deepEqual(hud.items.map(i => [i.label, i.state, i.note]), [
    ['Break the red towers', 'active', '2 left'],
    ['Destroy the red nexus', 'pending', ''],
  ])

  const yard = reach(7)
  Object.assign(yard.light.sites[0], { powered: true, progress: 60 })
  Object.assign(yard.light.sites[1], { powered: false, progress: 30 })
  Object.assign(yard.light.sites[2], { powered: false, progress: -30 })
  hud = objectiveHudFor(yard)
  assert.deepEqual(hud.items.map(i => [i.label, i.state, i.note]), [
    ['Raise barricade A', 'done', 'Up'],
    ['Raise barricade B', 'active', '50%'],
    ['Raise barricade C', 'danger', '50%'],
  ])
  assert.deepEqual(hud.meter, { label: 'Waves cleared', value: 0, max: 8 })

  const blind = reach(10)
  blind.phase = 'play'
  const boss = blind.units.find(u => u.arenaBoss)
  boss.hp = Math.round(boss.max * 0.25)
  blind.rook.phase = 2
  Object.assign(blind.light.sites[0], { progress: 60, powered: true })
  Object.assign(blind.light.sites[1], { progress: 30, powered: false })
  const blindHud = objectiveHudFor(blind)
  assert.deepEqual(blindHud.items.map(i => [i.label, i.state, i.note]), [
    ['Take flag A', 'done', 'Teal fire'],
    ['Take flag B', 'active', '50%'],
    ['Defeat Rook', 'active', 'Phase III'],
    ['Hold the road', 'active', '5 hearts'],
  ])

  const ferry = reach(8)
  Object.assign(ferry.light.sites[0], { progress: 60, powered: true })
  hud = objectiveHudFor(ferry)
  assert.deepEqual(hud.items.map(i => [i.label, i.state, i.note]), [
    ['Hold the ferry flag', 'done', 'Held'],
    ['Break the red towers', 'active', '2 left'],
    ['Destroy the red nexus', 'pending', ''],
  ])
})
