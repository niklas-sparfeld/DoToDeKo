import test from 'node:test'
import assert from 'node:assert/strict'
import { IRONWOOD_PROFILES, IRONWOOD_TRADES, runIronwoodMatch, summarizeIronwood } from './balance/ironwood.mjs'

test('Normal Ironwood clears solo, duplicate and mixed trades with heart pressure and recipes', () => {
  const profiles = [
    'solo-rigger', 'solo-bowyer', 'solo-bellfounder',
    'duplicate-rigger', 'duplicate-bowyer', 'duplicate-bellfounder',
    'mixed-rigger-bowyer', 'mixed-rigger-bellfounder', 'mixed-bowyer-bellfounder',
  ]
  const results = profiles.map(profile => {
    assert.ok(IRONWOOD_PROFILES.includes(profile))
    assert.equal(IRONWOOD_TRADES[profile].length > 0, true)
    const result = runIronwoodMatch({ seed: 1, profile })
    assert.equal(result.outcome, 'win', profile + ' clears Normal')
    assert.ok(result.hearts > 0, profile + ' keeps hearts')
    assert.ok(result.weapons > 0, profile + ' forms a trade weapon')
    return result
  })
  const summary = summarizeIronwood(results)
  assert.ok(results.reduce((sum, result) => sum + result.leaks.reduce((n, leak) => n + leak.loss, 0), 0) > 0,
    'Normal runs show heart pressure')
  assert.ok(Object.keys(summary).length === profiles.length)
})
