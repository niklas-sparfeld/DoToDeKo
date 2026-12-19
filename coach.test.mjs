import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fresh, step } from './public/game.js'
import { act, start } from './tests/helpers.mjs'
import { onward } from './public/state.js'
import { discover } from './tests/journey.mjs'
import {
  coachContext, coachStepFor, resolveCoachStep, coachSteps, coachStepIds,
  coachStorageKey, readCoachProgress, writeCoachProgress,
} from './public/coach.js'

const root = new URL('.', import.meta.url).pathname

function heroFor(g, seat = 1) {
  const h = g.party.find(p => p.player === seat)
  return h ?? { active: false, respawn: 0, type: 0 }
}

function current(g, options = {}) {
  const hero = options.hero ?? heroFor(g)
  const ctx = coachContext(g, { ...options, hero })
  const { step: def, done } = coachStepFor(ctx, { done: options.done ?? [], skipped: false })
  return { def, view: resolveCoachStep(def, ctx), done }
}

function advanceTo(g, depth) {
  while (g.frontier < depth) {
    delete g.camp
    onward(g)
  }
  return g
}

test('the first land teaches deployment, ruins, building and starting the wave', () => {
  const g = fresh('journey', 1, 7)
  let next = current(g, { deployOpen: true })
  assert.equal(next.def.id, 'ravine-deploy')
  assert.equal(next.view.target, '.deploy-group.crew .deploy-card')
  assert.equal(current(g, { deployOpen: false }).view.target, '#role')

  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  next = current(g)
  assert.equal(next.def.id, 'ravine-discovery')
  assert.equal(next.view.target, '#ruin')
  const dialogue = next.view.lines.map(line => line.text).join(' ')
  assert.match(dialogue, /And now what\? What do we do\?/)
  assert.match(dialogue, /explored a forest/i)
  assert.match(dialogue, /Explore/i)
  assert.match(next.view.hint, /ruin/i)
  assert.equal(current(g, { journalOpen: true }).view.target, '#journal #copyPlan')

  discover(g)
  next = current(g)
  assert.equal(next.def.id, 'ravine-build')
  assert.equal(next.view.target, '#towers')

  g.towers.push({ i: 0, type: 0, level: 0 })
  next = current(g)
  assert.equal(next.def.id, 'ravine-wave')
  assert.equal(next.view.target, '#startWave')

  start(g)
  assert.equal(current(g).def, null)
})

test('Mosswood Pass and the Old Foundry teach local gold and level II and III upgrades', () => {
  const g = fresh('journey', 1, 9)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 2)
  assert.equal(g.discovered, 1)

  let next = current(g)
  assert.equal(next.def.id, 'forest-discovery')
  assert.equal(next.view.target, '#ruin')
  assert.match(next.view.lines.map(line => line.text).join(' '), /observatory/i)
  assert.equal(current(g, { journalOpen: true }).view.target, '#journal #copyPlan')

  discover(g)
  next = current(g)
  assert.equal(next.def.id, 'forest-build')
  assert.equal(next.view.target, '#towers')

  const local = { i: 0, type: 0, level: 0 }
  g.towers.push(local)
  next = current(g)
  assert.equal(next.def.id, 'forest-upgrade')
  assert.equal(next.view.target, null)
  next = current(g, { selected: [local] })
  assert.equal(next.view.target, '#upgrade')
  local.level = 1
  assert.equal(current(g).def, null)

  onward(g)
  assert.equal(g.frontier, 3)
  assert.equal(g.discovered, 2)
  next = current(g)
  assert.equal(next.def.id, 'foundry-discovery')
  assert.equal(next.view.target, '#ruin')
  discover(g)
  next = current(g)
  assert.equal(next.def.id, 'foundry-upgrade')
  assert.equal(next.view.target, '#towers')
  const forge = { i: 0, type: 0, level: 0 }
  g.towers.push(forge)
  assert.equal(current(g, { selected: [forge] }).view.target, '#upgrade')
  forge.level = 2
  assert.equal(current(g).def, null)
})

test('the Sunken Road makes switching to a Warden explicit and teaches hero controls', () => {
  const g = fresh('journey', 1, 11)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 4)
  assert.equal(g.discovered, 3)

  let next = current(g, { journalOpen: true })
  assert.equal(next.def.id, 'road-meet')
  assert.equal(next.view.target, '#journal #copyPlan')
  assert.match(next.view.lines.map(line => line.text).join(' '), /Meet the Wardens/i)
  assert.match(current(g, { journalOpen: false }).view.hint, /Press J/i)

  discover(g)
  assert.equal(g.discovered, 4)
  next = current(g, { deployOpen: false })
  assert.equal(next.def.id, 'road-switch')
  assert.equal(next.view.target, '#role')
  assert.match(next.view.lines.map(line => line.text).join(' '), /Press H/i)
  next = current(g, { deployOpen: true })
  assert.equal(next.def.id, 'road-switch')
  assert.equal(next.view.target, '.deploy-group.warden')
  assert.match(next.view.lines.map(line => line.text).join(' '), /Click Deploy/i)

  assert.equal(act(g, { kind: 'deploy', type: 0 }), undefined)
  next = current(g)
  assert.equal(next.def.id, 'road-controls')
  assert.equal(next.view.target, '#tools')
  assert.match(next.view.lines.map(line => line.text).join(' '), /Right-click to move or attack/i)
  assert.match(next.view.hint, /Ctrl\+Q/i)
  g.party[0].cool[0] = 5
  assert.equal(current(g).def, null)
})

test('Timberwatch explains the Rifleman deployment and the flag-ticket rules', () => {
  const g = fresh('journey', 1, 13)
  assert.equal(act(g, { kind: 'deploy', type: -1 }), undefined)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 5)
  assert.ok(g.camp)
  assert.equal(g.party.length, 0)

  let next = current(g, { deployOpen: true })
  assert.equal(next.def.id, 'camp-pick')
  assert.equal(next.view.target, '.deploy-group.crew .deploy-card')
  assert.match(next.view.lines.map(line => line.text).join(' '), /Deploy as Rifleman/i)
  assert.match(next.view.hint, /Click fire/i)
  assert.equal(current(g, { deployOpen: false }).view.target, '#role')

  assert.equal(act(g, { kind: 'deploy', type: 'ranger' }), undefined)
  next = current(g)
  assert.equal(next.def.id, 'camp-controls')
  assert.equal(next.view.target, '#ticketBoard')
  assert.equal(next.view.dim, false)
  assert.equal(next.view.ttl, 12000)
  assert.equal(next.view.dismissOnInput, true)
  assert.match(next.view.lines.map(line => line.text).join(' '), /drains one Red ticket a second/i)
  assert.match(next.view.hint, /Q trip mine/i)
  g.camp.winner = 0
  assert.equal(current(g).def, null)
})

test('coach progress is stored per browser, filters unknown ids and respects skip', () => {
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  }
  assert.deepEqual(readCoachProgress(storage), { done: [], skipped: false })
  writeCoachProgress(storage, { done: ['ravine-deploy', 'unknown', 'raven-deploy'], skipped: true })
  assert.deepEqual(readCoachProgress(storage), { done: ['ravine-deploy'], skipped: true })
  memory.set(coachStorageKey, '{bad json')
  assert.deepEqual(readCoachProgress(storage), { done: [], skipped: false })

  const g = fresh('journey', 1, 7)
  const ctx = coachContext(g, { hero: heroFor(g), deployOpen: true })
  const skipped = coachStepFor(ctx, { done: [], skipped: true })
  assert.equal(skipped.step, null)
  const dismissed = coachStepFor(ctx, { done: ['ravine-deploy'], skipped: false })
  assert.equal(dismissed.step?.id, 'ravine-discovery')
})

test('guided tips are wired into the page, menu, client and stylesheet', () => {
  assert.equal(coachStorageKey, 'bramblewatch.coach.v1')
  assert.equal(new Set(coachStepIds).size, coachSteps.length)
  assert.ok(coachSteps.every(step => step.frontier >= 1 && step.frontier <= 5))
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.match(html, /href="\/styles\/coach\.css"/)
  assert.match(html, /id="replayGuide"/)
  assert.match(html, /Guided tips/)
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.match(client, /from '\.\/coach\.js'/)
  assert.match(client, /createCoach\(app/)
  assert.match(client, /\$\('replayGuide'\)\.onclick/)
  assert.match(client, /coach\?\.tick\(now\)/)
  assert.match(client, /coach\?\.update\(true\)/)
  const css = readFileSync(join(root, 'public/styles/coach.css'), 'utf8')
  assert.match(css, /\.coach-spot/)
  assert.match(css, /\.coach-card/)
  assert.match(css, /#journal \.coach-card/)
})
