import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Batch, body, limb } from './public/voxels.js'
import { DEFAULT_SKIN, SKINS, normalizeSkin, skinForSeat, skinName } from './public/skins.js'

const root = fileURLToPath(new URL('.', import.meta.url))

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

  const html = readFileSync(root + 'public/index.html', 'utf8')
  assert.match(html, /<select id="skin"><\/select>/)
  const profile = readFileSync(root + 'public/profile.js', 'utf8')
  assert.match(profile, /localStorage\.setItem\(KEY, JSON\.stringify\(\{ nickname, skin \}\)\)/)
  assert.match(profile, /skin: \(\) => current\(\)\?\.skin \?\? DEFAULT_SKIN/)
  const net = readFileSync(root + 'public/net.js', 'utf8')
  assert.match(net, /query\.set\('skin', playerSkin\)/)
  const client = readFileSync(root + 'public/client.js', 'utf8')
  const settings = readFileSync(root + 'public/client-settings.js', 'utf8')
  assert.match(client, /assets, \(\) => profile\.nickname\(\), \(\) => profile\.skin\(\)\)/)
  assert.match(settings, /getNet\(\)\.send\('skin', null, \{ skin: profile\.skin\(\) \}\)/)
  assert.match(html, /id="settingsTabProfile"/)
  assert.match(html, /<select id="settingsSkin"><\/select>/)
  assert.match(client, /renderSkinOptions\(\$\('settingsSkin'\), profile\.skin\(\)\)/)
  const server = readFileSync(root + 'server.mjs', 'utf8')
  assert.match(server, /skin: bot \? '' : run\.skins\?\.get\(seat\) \?\? ''/)
  assert.match(server, /skins: Object\.fromEntries\(run\.skins \?\? \[\]\)/)
  assert.match(server, /run\.skins\.set\(seat, normalizeSkin\(url\.searchParams\.get\('skin'\) \|\| DEFAULT_SKIN\)\)/)
  assert.match(server, /if \(kind === 'skin'\)[\s\S]*?run\.skins\.set\(session\.seat, skin\)/)
  const scene = readFileSync(root + 'public/scene.js', 'utf8')
  assert.match(scene, /const skinId = ally \? skinForSeat\(g, u\.player\) : 'classic'/)
  assert.match(scene, /body\(p, color, style, ally, skinId\)/)
  assert.match(scene, /limb\(p, color, style, side, arm, skinId\)/)
  const camp = readFileSync(root + 'public/camp-scene.js', 'utf8')
  assert.match(camp, /function rifleman\(box, color, skinId = 'classic'\)/)
  assert.match(camp, /manGeometry\(f\.team, skinForSeat\(g, f\.player\)\)/)
})
