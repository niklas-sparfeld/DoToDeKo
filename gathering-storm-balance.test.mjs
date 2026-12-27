import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GATHERING_STORM_PROFILES, GATHERING_STORM_TRADES,
  runGatheringStormMatch, summarizeGatheringStorm,
} from './balance/gathering-storm.mjs'

test('Normal Gathering Storm clears solo, duplicate and mixed trades with heart pressure and combined weapons', () => {
  const profiles = [
    'solo-rigger', 'solo-bowyer', 'solo-bellfounder',
    'duplicate-rigger', 'duplicate-bowyer', 'duplicate-bellfounder',
    'mixed-rigger-bowyer', 'mixed-rigger-bellfounder', 'mixed-bowyer-bellfounder',
  ]
  const results = profiles.map(profile => {
    assert.ok(GATHERING_STORM_PROFILES.includes(profile))
    assert.equal(GATHERING_STORM_TRADES[profile].length > 0, true)
    const result = runGatheringStormMatch({ seed: 1, profile })
    assert.equal(result.outcome, 'win', profile + ' clears Normal')
    assert.ok(result.hearts > 0, profile + ' keeps hearts')
    assert.ok(result.weapons > 0, profile + ' forms a trade weapon')
    assert.equal(result.round, 10, profile + ' reaches the final round')
    return result
  })
  const summary = summarizeGatheringStorm(results)
  assert.ok(results.reduce((sum, result) => sum + result.leaks.reduce((n, leak) => n + leak.loss, 0), 0) > 0,
    'Normal runs show heart pressure')
  assert.equal(Object.keys(summary).length, profiles.length)
})
