import test from 'node:test'
import assert from 'node:assert/strict'
import { FORKED_PATH_PROFILES, runForkedPathMatch, summarizeForkedPath } from './balance/forked-path.mjs'

test('Normal Forked Path clears solo, duplicate and mixed trades with heart pressure', () => {
  const singles = ['solo-rigger', 'solo-bowyer', 'solo-bellfounder']
  const duplicates = ['duplicate-rigger', 'duplicate-bowyer', 'duplicate-bellfounder']
  const mixed = ['mixed-rigger-bowyer', 'mixed-rigger-bellfounder', 'mixed-bowyer-bellfounder']
  const results = [...singles, ...duplicates, ...mixed].map(profile => {
    assert.ok(FORKED_PATH_PROFILES.includes(profile))
    const result = runForkedPathMatch({ seed: 1, profile })
    assert.equal(result.outcome, 'win', profile + ' clears Normal')
    assert.ok(result.hearts > 0, profile + ' keeps hearts')
    return result
  })
  const summary = summarizeForkedPath(results)
  const mean = keys => keys.reduce((sum, key) => sum + summary['normal:' + key].meanHearts, 0) / keys.length
  assert.ok(results.reduce((sum, result) => sum + (24 - result.hearts), 0) > 0,
    'Normal runs show heart pressure')
  assert.ok(mean(mixed) >= mean(duplicates), 'mixed pairs save hearts over duplicate pairs')
})
