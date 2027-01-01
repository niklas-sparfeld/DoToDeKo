import test from 'node:test'
import assert from 'node:assert/strict'
import { Batch, body, limb } from './public/voxels.js'
import { DEFAULT_SKIN, SKINS, normalizeSkin, skinForSeat, skinName } from './public/skins.js'

function signature(skin) {
  const batch = new Batch()
  body(batch.at(0, 0), '#e6aa36', 'plain', true, skin)
  for (const side of [-1, 1]) for (const arm of [true, false])
    limb(batch.at(0, 0), '#e6aa36', 'plain', side, arm, skin)
  return batch.geometry().attributes.position.count
}

test('player skins include Santa and build distinct overhead models', () => {
  assert.equal(DEFAULT_SKIN, 'classic')
  assert.ok(SKINS.some(skin => skin.id === 'santa' && skin.name === 'Santa'))
  assert.ok(SKINS.length >= 4, 'players have several skins to choose from')
  assert.equal(normalizeSkin('santa'), 'santa')
  assert.equal(normalizeSkin('unknown-skin'), 'classic')
  assert.equal(skinName('santa'), 'Santa')
  assert.equal(skinForSeat({ run: { roster: [{ seat: 2, skin: 'santa' }] } }, 2), 'santa')
  assert.equal(skinForSeat({ run: { roster: [{ seat: 1, skin: 'frost' }] } }, 9), 'classic')
  const counts = Object.fromEntries(SKINS.map(skin => [skin.id, signature(skin.id)]))
  assert.ok(counts.santa > counts.classic, 'Santa adds a hat, beard and belt geometry')
  assert.ok(new Set(Object.values(counts)).size >= 3, 'skin variants have different silhouettes')
})
