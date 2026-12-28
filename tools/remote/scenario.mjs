import assert from 'node:assert/strict'
import { fresh, act, step, snapshotState } from '../../public/game.js'
import { seededRandom, H } from '../../public/world.js'

export function fixture(world, seed, players) {
  const camp = world === 'camp'
  const g = camp ? fresh('camp', 1, seed) : fresh('endless', 1, seed, 'normal', 'forest')
  for (let seat = 1; seat <= players; seat++)
    assert.equal(act(g, { kind: 'deploy', type: camp ? 'ranger' : -1 }, undefined, seat), undefined)
  if (!camp) {
    // Skip the economy ramp. Scatter legal builds and let the simulation
    // finish construction, spawn a wave and populate the combat snapshot.
    g.gold = 2000
    g.wave = 15
    for (let n = 0; n < g.width * H && g.towers.length < 50; n++)
      act(g, { kind: 'build', i: n * 37 % (g.width * H) }, undefined, 1 + n % players)
    assert.equal(act(g, { kind: 'start' }, undefined, 1), undefined)
  }
  for (let i = 0; i < (camp ? 30 : 230); i++) step(g)
  assert.ok(camp || (g.towers.length && g.units.length), 'empty combat fixture')
  return snapshotState(g)
}

export const profiles = {
  clean: { delay: 0, jitter: 0, loss: 0, retry: 0 },
  remote: { delay: 45, jitter: 25, loss: 0.04, retry: 160 },
}

// Loss on a reliable stream holds subsequent updates behind the retry.
// Independent HTTP requests may overtake each other.
export function link(profile, seed, ordered = false) {
  const random = seededRandom(seed)
  let tail = 0, retries = 0
  return {
    get retries() { return retries },
    arrival(now) {
      const lost = random.next() < profile.loss
      if (lost) retries++
      const due = now + profile.delay + random(2 * profile.jitter + 1) - profile.jitter +
        (lost ? profile.retry : 0)
      tail = ordered ? Math.max(tail, due) : due
      return tail
    },
  }
}

export function stats(values) {
  const sorted = values.slice().sort((a, b) => a - b)
  const at = p => Number(sorted[Math.ceil(sorted.length * p) - 1]?.toFixed(2)) || 0
  return { n: sorted.length, p50: at(.5), p95: at(.95), max: at(1) }
}
