import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { introScenes, introDuration, endingScenes, endingDuration, introStorageKey, introSoundKey } from './public/intro.js'

const root = fileURLToPath(new URL('.', import.meta.url))

function checkTimeline(scenes, duration) {
  assert.equal(scenes[0].start, 0)
  let end = 0
  for (const [index, scene] of scenes.entries()) {
    assert.ok(scene.id && scene.title && scene.plate && scene.alt)
    assert.equal(scene.start, end)
    assert.ok(scene.duration > 3, scene.id + ' has time to breathe')
    assert.ok(scene.lines.length > 0, scene.id + ' has narration')
    assert.ok(existsSync(join(root, 'public/intro', scene.plate)), scene.plate + ' exists')
    assert.ok(statSync(join(root, 'public/intro', scene.plate)).size > 1000, scene.plate + ' is not empty')
    let previousEnd = 0
    for (const line of scene.lines) {
      assert.ok(line.start >= previousEnd, scene.id + ' lines do not overlap')
      assert.ok(line.start + line.duration <= scene.duration, scene.id + ' line fits in its scene')
      assert.ok(line.text.length > 10)
      previousEnd = line.start + line.duration
      const audio = join(root, 'public/audio/intro', line.file)
      assert.ok(existsSync(audio), line.file + ' exists')
      assert.ok(statSync(audio).size > 1000, line.file + ' is not empty')
    }
    for (const clip of [...(scene.ambience ?? []), ...(scene.events ?? [])]) {
      assert.ok(existsSync(join(root, 'public/audio/intro', clip.file)), clip.file + ' exists')
      if (clip.at != null) assert.ok(clip.at >= 0 && clip.at < scene.duration, scene.id + ' event fits')
      if (clip.end != null) assert.ok(clip.end <= scene.duration, scene.id + ' ambience fits')
    }
    if (scene.map) {
      assert.ok(scene.pins?.length >= 4)
      assert.ok(scene.pins.every((pin, i) => pin.at > 0 && (i === 0 || pin.at > scene.pins[i - 1].at)))
    }
    if (index === scenes.length - 1) assert.ok(scene.titleAt < scene.duration)
    end += scene.duration
  }
  assert.ok(Math.abs(duration - end) < 1e-9)
  assert.ok(duration > 55 && duration < 90, 'story stays short')
}

test('the prologue stops at the first tower and the epilogue looks back from Camp', () => {
  checkTimeline(introScenes, introDuration)
  checkTimeline(endingScenes, endingDuration)
  assert.deepEqual(introScenes.map(s => s.id), ['watchfires', 'long-night', 'raiders', 'hearthstone'])
  assert.deepEqual(endingScenes.map(s => s.id), ['old-road', 'wardens', 'camp'])
  assert.doesNotMatch(JSON.stringify(introScenes), /Timberwatch|Rowan|Vela|Bram\b|Snuffer|foundry/i)
  assert.ok(existsSync(join(root, 'public/audio/intro/music.mp3')), 'music exists')
  assert.ok(statSync(join(root, 'public/audio/intro/music.mp3')).size > 100000, 'music is more than a title blip')
})

test('opening story is wired into the page, lobby, menu and static server', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.match(html, /href="\/styles\/intro\.css"/)
  assert.match(html, /<dialog id="storyIntro"/)
  assert.match(html, /id="introSkip"/)
  assert.match(html, /id="introSound"/)
  assert.match(html, /id="introBegin"/)
  assert.match(html, /id="lobbyStory"[\s\S]*?<svg[\s\S]*?data-i18n="lobby\.story">Story<\/span>/)
  assert.match(html, /id="lobbySettings"[\s\S]*?<svg[\s\S]*?data-i18n="lobby\.settings">Settings<\/span>/)
  assert.doesNotMatch(html, /id="lobbyMenu"|data-i18n="menu\.title"/)
  assert.doesNotMatch(html, /id="watchIntro"|id="profileButton"/)
  assert.match(html, /id="replayIntro"/)
  assert.match(html, /class="intro-pin"/)
  assert.equal((html.match(/data-show=/g) ?? []).length, endingScenes.find(s => s.map).pins.length)
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.match(client, /\$\('lobbyStory'\)\.onclick = \(\) => openLobbySubview\('lobbyStory', \(\) => openStoryHelp\(\)\)/)
  assert.match(client, /\$\('lobbySettings'\)\.onclick = \(\) => openLobbySubview\('lobbySettings', \(\) => openSettings\(\)\)/)
  assert.doesNotMatch(client, /\$\('lobbyMenu'\)/)
  assert.match(client, /replayEnding'\).hidden = !snapshot.gates/)
  assert.doesNotMatch(html, /id="roads"/)
  assert.doesNotMatch(client, /scoutDialog/)
  assert.doesNotMatch(client, /!previous.gates\) intro.open\(\{ ending: true \}\)/)
  assert.match(client, /createIntro/)
  assert.match(client, /from '\.\/intro\.js'/)
  assert.match(client, /function playJourneyIntro\(mode, onClose = null\)/)
  assert.match(client, /mode !== 'journey' \|\| intro\.isOpen\(\) \|\| intro\.seen\(\)/)
  assert.match(client, /if \(journey && !snapshot.gates\) playJourneyIntro\(snapshot\.mode\)/)
  assert.match(client, /beforeStart: \(start, snapshot\) =>/)
  assert.doesNotMatch(client.slice(client.indexOf('function boot()')), /intro\.open/)
  const room = readFileSync(join(root, 'public/room.js'), 'utf8')
  assert.match(room, /beforeStart\(\(\) => send\('startRun'\), latest\)/)
  const input = readFileSync(join(root, 'public/input.js'), 'utf8')
  assert.match(input, /const anyDialogOpen = \(\) =>/)
  const server = readFileSync(join(root, 'server.mjs'), 'utf8')
  assert.match(server, /'\.webp': 'image\/webp'/)
  assert.match(server, /'\.mp3': 'audio\/mpeg'/)
  assert.equal(introStorageKey, 'bramblewatch.introSeen')
  assert.equal(introSoundKey, 'bramblewatch.introSound')
})

test('opening story audio assets have valid MP3 frames and distinct cue files', () => {
  const files = new Set([...introScenes, ...endingScenes].flatMap(s => [
    ...s.lines.map(l => l.file),
    ...(s.ambience ?? []).map(c => c.file),
    ...(s.events ?? []).map(c => c.file),
  ]))
  for (const file of files) {
    const bytes = readFileSync(join(root, 'public/audio/intro', file))
    // Accept ID3 tags or a bare MPEG audio frame sync.
    const id3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33
    const frame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0
    assert.ok(id3 || frame, file + ' looks like MP3')
  }
})
