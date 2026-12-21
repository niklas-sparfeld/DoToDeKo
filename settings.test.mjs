import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = fileURLToPath(new URL('.', import.meta.url))

test('settings dialog hosts slider-based camera and cursor preferences plus hero controls', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  const menuStart = html.indexOf('<dialog id="menu"')
  const menu = html.slice(menuStart, html.indexOf('</dialog>', menuStart))
  assert.match(menu, /id="openSettings"/)
  assert.doesNotMatch(menu, /id="cursorSensitivity"/)
  assert.doesNotMatch(menu, /id="castSettings"/)

  const dialogStart = html.indexOf('<dialog id="settings"')
  assert.ok(dialogStart > 0)
  const dialog = html.slice(dialogStart, html.indexOf('</dialog>', dialogStart))
  assert.match(dialog, /<h2 id="settingsTitle">Settings<\/h2>/)
  assert.match(dialog, /<input id="cursorSensitivity" type="range" min="0\.25" max="4" step="0\.05" value="1">/)
  assert.match(dialog, /<input id="edgeSensitivity" type="range" min="0\.25" max="4" step="0\.05" value="1">/)
  assert.match(dialog, /id="cursorSensitivityValue"/)
  assert.match(dialog, /id="edgeSensitivityValue"/)
  assert.match(dialog, /id="releaseKeyButton"/)
  assert.match(dialog, /id="gameplaySettings"[^>]*hidden/)
  assert.match(dialog, /id="cursorPriority"/)
  assert.match(dialog, /id="castSettings"/)

  const css = readFileSync(join(root, 'public/styles/overlays.css'), 'utf8')
  assert.match(css, /#settings\s*\{[^}]*width:\s*min\(560px, 94vw\)/s)
  assert.match(css, /#settings\[open\]\s*\{[^}]*display:\s*flex/s)
  assert.match(css, /#settingsBody\s*\{[^}]*overflow-y:\s*auto/s)
  assert.match(css, /\.settings-group\[hidden\]\s*\{\s*display:\s*none;\s*\}/)
  assert.match(css, /\.setting-row input\[type='range'\]/)

  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.match(client, /\$\('openSettings'\)\.onclick = openSettings/)
  assert.match(client, /function openSettings\(\)/)
  assert.match(client, /\$\('openSettings'\)\.hidden = !overhead/)
  assert.match(client, /bindSettingSlider\('cursorSensitivity'/)
  assert.match(client, /bindSettingSlider\('edgeSensitivity'/)
  assert.match(client, /cursor\?\.setSensitivity\(value\)/)
  assert.match(client, /cursor\?\.setEdgeSensitivity\(value\)/)
  assert.match(client, /\$\('settings'\)\.open/)
  assert.match(client, /\$\('gameplaySettings'\)\.hidden = !app\.hero/)

  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  assert.match(input, /\$\('settings'\)\.open/)
  assert.match(input, /clampEdgeSensitivity/)
  assert.match(input, /EDGE_SENSITIVITY_STORAGE/)
  assert.match(input, /panCamera\(view, intent, dtMs, \{ sensitivity: c\.edgeSensitivity \}\)/)
  assert.match(input, /setEdgeSensitivity/)
})
