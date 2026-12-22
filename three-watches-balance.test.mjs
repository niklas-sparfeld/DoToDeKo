import test from 'node:test'
import assert from 'node:assert/strict'
import { THREE_WATCHES_PROFILES, runThreeWatchesMatch, summarizeThreeWatches } from './balance/three-watches.mjs'

test('Normal Three Watches clears solo, duplicate and mixed trades with pressure and mixed heart savings', () => {
  const singles = ['solo-rigger', 'solo-bowyer', 'solo-bellfounder']
  const duplicates = ['duplicate-rigger', 'duplicate-bowyer', 'duplicate-bellfounder']
  const mixed = ['mixed-rigger-bowyer', 'mixed-rigger-bellfounder', 'mixed-bowyer-bellfounder']
  const results = [...singles, ...duplicates, ...mixed].map(profile => {
    assert.ok(THREE_WATCHES_PROFILES.includes(profile))
    const result = runThreeWatchesMatch({ seed: 1, profile })
    assert.equal(result.outcome, 'win', profile + ' clears Normal')
    assert.ok(result.hearts > 0, profile + ' keeps hearts')
    return result
  })
  const summary = summarizeThreeWatches(results)
  const mean = keys => keys.reduce((sum, key) => sum + summary['normal:' + key].meanHearts, 0) / keys.length
  assert.ok(results.reduce((sum, result) => sum + (24 - result.hearts), 0) > 0,
    'Normal runs show heart pressure')
  assert.ok(mean(mixed) >= mean(duplicates), 'mixed pairs save hearts over duplicate pairs')
})
