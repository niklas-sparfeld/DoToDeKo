import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CAST_MODES, CAST_MODE_STORAGE, castModeLabel, castPressAction, cycleCastMode, defaultCastModes,
  normalizeCastModes, readCastModes, writeCastModes,
} from './public/castmodes.js'

test('cast modes normalize, persist locally and cycle per slot', () => {
  const memory = new Map()
  const storage = {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  }
  assert.deepEqual(defaultCastModes(), { 0: 'normal', 1: 'normal', 2: 'normal', 3: 'normal' })
  const quick = cycleCastMode(defaultCastModes(), 2)
  assert.equal(quick[2], 'quick')
  assert.equal(defaultCastModes()[2], 'normal', 'cycling returns a new map')
  assert.equal(cycleCastMode({ 2: 'quickIndicator' }, 2)[2], 'normal')
  writeCastModes(storage, quick)
  assert.equal(JSON.parse(memory.get(CAST_MODE_STORAGE))[2], 'quick')
  assert.deepEqual(readCastModes(storage), quick)
  memory.set(CAST_MODE_STORAGE, '{bad')
  assert.deepEqual(readCastModes(storage), defaultCastModes())
  assert.deepEqual(normalizeCastModes({ 0: 'quick', 1: 'bogus' }), {
    0: 'quick', 1: 'normal', 2: 'normal', 3: 'normal',
  })
  assert.deepEqual(normalizeCastModes(['quick', null, 'quickIndicator']), {
    0: 'quick', 1: 'normal', 2: 'quickIndicator', 3: 'normal',
  })
  assert.equal(castModeLabel('quickIndicator'), 'Quick + indicator')
  assert.equal(CAST_MODES.length, 3)
})

test('cast press resolution preserves modifiers and self-only immediate casts', () => {
  assert.equal(castPressAction('normal'), 'aim')
  assert.equal(castPressAction('quick'), 'quick')
  assert.equal(castPressAction('quickIndicator'), 'hold')
  assert.equal(castPressAction('normal', { shape: 'self' }), 'quick')
  assert.equal(castPressAction('quickIndicator', { shape: 'self' }), 'quick')
  assert.equal(castPressAction('normal', { shift: true }), 'quick')
  assert.equal(castPressAction('normal', { alt: true }), 'self')
  assert.equal(castPressAction('quick', { ctrl: true }), 'quick', 'Ctrl stays native for browser shortcuts')
  assert.equal(castPressAction('bogus'), 'aim')
})
