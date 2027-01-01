import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeProfile } from './public/profile.js'
import { CLAY_PREFERENCE, createGraphicsSettings } from './public/graphics-settings.js'
test('profile validation trims nicknames and normalizes skins', () => {
  assert.deepEqual(normalizeProfile({ nickname: '  Ada   Lovelace  ', skin: 'frost' }), {
    nickname: 'Ada Lovelace', skin: 'frost',
  })
  assert.equal(normalizeProfile({ nickname: '   ', skin: 'santa' }), null)
  assert.equal(normalizeProfile({ nickname: 'x'.repeat(40), skin: 'unknown' }).nickname.length, 24)
  assert.equal(normalizeProfile({ nickname: 'x'.repeat(40), skin: 'unknown' }).skin, 'classic')
})

test('clay preference is browser-local, defaults on, and keeps changes when storage is denied', t => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  t.after(() => descriptor ? Object.defineProperty(globalThis, 'localStorage', descriptor) : delete globalThis.localStorage)
  const storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  } })
  assert.equal(createGraphicsSettings().clay(), true)
  for (const invalid of ['off', 'null', '[]', '{}', '0', '"false"']) {
    storage.set(CLAY_PREFERENCE, invalid)
    assert.equal(createGraphicsSettings().clay(), true, invalid)
  }
  const settings = createGraphicsSettings()
  settings.setClay(false)
  assert.equal(storage.get(CLAY_PREFERENCE), 'false')
  assert.equal(createGraphicsSettings().clay(), false)
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('denied') } })
  const blocked = createGraphicsSettings()
  assert.equal(blocked.clay(), true)
  blocked.setClay(false)
  assert.equal(blocked.clay(), false)
  blocked.setClay(true)
  assert.equal(blocked.clay(), true)
})
