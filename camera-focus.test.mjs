import test from 'node:test'
import assert from 'node:assert/strict'
import { reach } from './tests/journey.mjs'
import { planningFocus, baseStops, createAlertHistory, ownHeroPoint, pickFocus, recentPingAlerts, resolveFocusTarget, scopeAlerts, teammateTargets, trackPingAlerts } from './public/camera-focus.js'
import { fresh } from './public/game.js'
import { sectorEnd } from './public/world.js'

function area() {
  return {
    hero: { player: 1, active: true, respawn: 0, hp: 100, a: 10, b: 20 },
    party: [
      { player: 1, active: true, respawn: 0, hp: 100, a: 10, b: 20 },
      { player: 2, active: true, respawn: 0, hp: 100, a: 4, b: 5 },
      { player: 3, active: true, respawn: 5, hp: 0, a: 6, b: 7 },
      { player: 4, active: true, respawn: 0, hp: 50, a: 8, b: 9 },
    ],
    run: { roster: [{ seat: 4 }, { seat: 1 }, { seat: 2 }, { seat: 3 }] },
  }
}

test('teammate targets follow scoreboard order and skip absent allies', () => {
  const g = area()
  const targets = teammateTargets(g, 1)
  assert.deepEqual(targets.map(t => t.seat), [4, 2])
  assert.deepEqual(targets[0], { seat: 4, a: 8, b: 9 })
  assert.equal(ownHeroPoint(g).a, 10)
  const noHero = { ...g, hero: { active: false } }
  assert.equal(ownHeroPoint(noHero), null)
})

test('focus priority prefers peek, then center, then follow lock', () => {
  const g = area()
  assert.equal(resolveFocusTarget(g, 1), null)
  const follow = resolveFocusTarget(g, 1, { follow: true })
  assert.equal(follow.kind, 'follow')
  const center = resolveFocusTarget(g, 1, { follow: true, center: true })
  assert.equal(center.kind, 'center')
  const peek = resolveFocusTarget(g, 1, { follow: true, center: true, peeks: [0] })
  assert.deepEqual(peek, { kind: 'peek', seat: 4, a: 8, b: 9 })
  const missingPeek = resolveFocusTarget(g, 1, { follow: true, peeks: [3] })
  assert.equal(missingPeek.kind, 'follow', 'a missing peek keeps the current follow control')
  const freeMissing = resolveFocusTarget(g, 1, { peeks: [3] })
  assert.equal(freeMissing, null, 'a missing peek in free camera changes nothing')
})

test('pickFocus ignores incomplete points', () => {
  assert.equal(pickFocus({ peek: { a: undefined, b: 1 }, center: { a: 2, b: 3 } }).kind, 'center')
  assert.equal(pickFocus({ follow: null }), null)
})


test('recent ping alerts keep only active located pings and cap at eight', () => {
  const pings = Array.from({ length: 10 }, (_, i) => ({ a: i, b: i + 1, ttl: 100 - i }))
  pings.push({ a: NaN, b: 2, ttl: 10 }, { a: 3, b: 4, ttl: 0 })
  const alerts = recentPingAlerts(pings)
  assert.equal(alerts.length, 8)
  assert.equal(alerts[0].a, 9, 'newest active ping comes first')
  assert.equal(alerts.at(-1).a, 2)
  assert.deepEqual(recentPingAlerts(null), [])
})

test('base stops follow revealed sector keeps', () => {
  const g = fresh('journey', 1, 7)
  g.frontier = 3
  const stops = baseStops(g)
  assert.deepEqual(stops.map(stop => stop.depth), [1, 2, 3])
  assert.equal(stops[2].tile, sectorEnd(g, 3))
  const endless = { ...g, mode: 'endless' }
  assert.deepEqual(baseStops(endless).map(stop => stop.depth), [1])
  assert.deepEqual(baseStops(null), [])
})


test('alert history keeps recent pings per scope and skips expired scopes', () => {
  const history = createAlertHistory()
  trackPingAlerts(history, [{ player: 1, a: 4, b: 6, ttl: 100 }], 'world-1')
  trackPingAlerts(history, [{ player: 1, a: 4, b: 6, ttl: 99 }], 'world-1')
  assert.equal(scopeAlerts(history, 'world-1').length, 1, 'same ping aging is not a new alert')
  trackPingAlerts(history, [], 'world-1')
  assert.equal(scopeAlerts(history, 'world-1').length, 1, 'expired ping remains in recent history')
  trackPingAlerts(history, [{ player: 2, a: 7, b: 8, ttl: 100 }], 'world-1')
  assert.deepEqual(scopeAlerts(history, 'world-1').map(p => p.player), [2, 1])
  trackPingAlerts(history, [{ player: 3, a: 9, b: 10, ttl: 100 }], 'world-2')
  assert.deepEqual(scopeAlerts(history, 'world-1').map(p => p.player), [2, 1])
  assert.deepEqual(scopeAlerts(history, 'world-2').map(p => p.player), [3])
  for (let i = 0; i < 10; i++)
    trackPingAlerts(history, [{ player: 4, a: 10 + i, b: 10, ttl: 100 }], 'world-2')
  assert.equal(scopeAlerts(history, 'world-2').length, 8)
  assert.equal(scopeAlerts(history, 'world-2')[0].a, 19)
  assert.deepEqual(scopeAlerts(history, 'missing'), [])
})

test('planning camera follows the active shutter and frames the Rook arena', () => {
  const g = reach(9)
  for (const [wave, index] of [0, 1, 2, 0, 1, 2, 1, 2].entries()) {
    g.wave = wave
    const site = g.light.sites[index]
    assert.deepEqual(planningFocus(g, { depth: 9, wave: wave - 1 }),
      { a: site.a, b: site.b + 2 })
    assert.equal(planningFocus(g, { depth: 9, wave }), null)
  }
  const rook = reach(10)
  assert.deepEqual(planningFocus(rook, { depth: 9, wave: 7 }), { a: 15, b: 9 })
  assert.equal(planningFocus(rook, { depth: 10, wave: 0 }), null)
})
