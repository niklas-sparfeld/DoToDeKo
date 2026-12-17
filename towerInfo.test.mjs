import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from './catalog.mjs'
import { configure } from './public/config.js'
import { towerInfo } from './public/towerInfo.js'

configure(readCatalog())
const watch = { type: 0, level: 0, rangeBonus: 0.6 }

test('selection and upgrade preview use effective range and seconds', () => {
  const [info] = towerInfo({}, [watch])
  assert.equal(info.name, 'Watchtower')
  assert.equal(info.level, 1)
  assert.equal(info.cost, 8)
  assert.deepEqual(info.stats, [
    { label: 'Attack', value: 3, after: 5, unit: '' },
    { label: 'Range', value: 3.8, after: 4.3, unit: '' },
    { label: 'Attack interval', value: 0.6, after: 0.55, unit: 's' },
  ])
})

test('mixed groups show changes only for eligible towers', () => {
  const ember = { ...watch, type: 1 }
  const [pair, max] = towerInfo({}, [ember, ember, { ...watch, level: 2 }])
  assert.equal(pair.count, 2)
  assert.deepEqual(pair.stats[0], { label: 'Magic', value: 8, after: 13, unit: '' })
  assert.deepEqual(pair.stats[2], { label: 'Splash radius', value: 1.6, after: 1.9, unit: '' })
  assert.equal(max.status, 'Max level')
  const [locked] = towerInfo({ discovered: 1 }, [watch])
  assert.equal(locked.status, 'Next level locked')
  for (const group of [locked, max]) assert.ok(group.stats.every(s => s.after === null))
})
