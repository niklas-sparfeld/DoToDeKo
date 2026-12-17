import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from './catalog.mjs'
import { configure } from './public/config.js'
import { towerInfo } from './public/towerInfo.js'

configure(readCatalog())
const watch = { type: 0, level: 0, rangeBonus: 0.6 }

test('selection and upgrade preview use effective range and seconds', () => {
  const info = towerInfo({}, [watch])
  assert.match(info, /Watchtower · Lv 1 · Upgrade 8g/)
  assert.match(info, /Attack 3 · Range 3.8 · Interval 0.6s/)
  const preview = towerInfo({}, [watch], true)
  assert.match(preview, /Attack 3 → 5 · Range 3.8 → 4.3 · Interval 0.6 → 0.55s/)
})

test('mixed groups show changes only for eligible towers', () => {
  const ember = { ...watch, type: 1 }
  const max = { ...watch, level: 2 }
  const preview = towerInfo({}, [ember, ember, max], true)
  assert.match(preview, /2× Ember · Lv 1 → 2/)
  assert.match(preview, /Magic 8 → 13 .*Radius 1.6 → 1.9/)
  assert.match(preview, /Watchtower · Lv 3 · Max level/)
  const locked = towerInfo({ discovered: 1 }, [watch], true)
  assert.match(locked, /Next level locked/)
  assert.doesNotMatch(locked, /→/)
})
