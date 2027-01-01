import { fileURLToPath } from 'node:url'
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fresh } from './public/game.js'
import { rules } from './public/config.js'
import { onward, checkpoints } from './public/state.js'
import { availableCharacters, ruinTile, levelLimit, towerLimit } from './public/expedition.js'
import { worldProgressionIndex } from './public/modes.js'
import { act, start } from './tests/helpers.mjs'
import { discover } from './tests/journey.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8')

function station(g, type = -1, player = 1) {
  assert.equal(act(g, { kind: 'deploy', type }, player), undefined)
  return g.party.find(h => h.player === player)
}

test('progression keeps the ordered campaign fields and world picker indexes', () => {
  const expected = [
    ['ravine', 'The Ravine', ['builder'], 2, 1, 0.1],
    ['mosswood-pass', 'Mosswood Pass', ['builder'], 3, 2, 0.18],
    ['old-foundry', 'The Old Foundry', ['builder'], 3, 3, 0.24],
    ['sunken-road', 'The Sunken Road', ['builder', 'heroes']],
    ['timberwatch', 'Timberwatch', ['ranger']],
    ['rime-cut', 'Rime Cut', ['builder', 'heroes']],
    ['halyards', 'The Halyards', ['builder', 'heroes', 'ranger']],
    ['ferry-bell', 'The Ferry Bell', ['builder', 'heroes', 'ranger']],
    ['lamp-house', 'The Lamp House', ['builder', 'heroes']],
    ['blind-end', 'Rook', ['builder', 'heroes', 'ranger']],
    ['timberwatch-roads', 'Timberwatch', ['builder', 'heroes']],
    ['greatwood', 'The Greatwood', ['builder', 'heroes', 'ranger']],
    ['three-watches', 'The Three Watches', ['builder']],
    ['forked-path', 'The Forked Path', ['builder']],
    ['ironwood', 'The Ironwood', ['builder']],
    ['gathering-storm', 'The Gathering Storm', ['builder']],
  ]
  assert.equal(rules.progression.length, 16)
  for (const [index, [id, title, characters, towers, levels, scale]] of expected.entries()) {
    const entry = rules.progression[index]
    assert.equal(entry.id, id)
    assert.equal(entry.title, title)
    assert.deepEqual(entry.characters, characters)
    assert.equal(entry.day, undefined)
    assert.equal(entry.text, undefined)
    if (index < 3) {
      assert.equal(entry.towers, towers)
      assert.equal(entry.levels, levels)
      assert.equal(entry.scale, scale)
    } else {
      assert.equal(entry.towers, undefined)
      assert.equal(entry.levels, undefined)
      assert.equal(entry.scale, undefined)
    }
    if (index < 3) assert.ok(entry.site)
    else assert.equal(entry.site, undefined)
    if (index < 4) assert.ok(entry.reward)
    else assert.equal(entry.reward, undefined)
    assert.ok(entry.hint)
  }
  assert.deepEqual(
    rules.worlds.map(world => [world.id, world.progressionIndex]),
    [
      ['ravine', 0], ['mosswood-pass', 1], ['old-foundry', 2], ['sunken-road', 3],
      ['timberwatch', 4], ['rime-cut', 5], ['halyards', 6], ['ferry-bell', 7],
      ['lamp-house', 8], ['blind-end', 9], ['greatwood', 11], ['three-watches', 12],
      ['forked-path', 13], ['ironwood', 14], ['gathering-storm', 15],
    ],
  )
  assert.equal(rules.worlds.length, 15)
  assert.equal(rules.worlds.find(world => world.id === 'blind-end').progressionIndex, 9)
  assert.equal(rules.worlds.find(world => world.id === 'blind-end').world, 10)
  assert.equal(rules.worlds.some(world => world.id === 'timberwatch-roads'), false)
})

test('world progression lookup keeps branch worlds and legacy practice rows aligned', () => {
  for (const id of ['greatwood', 'three-watches', 'forked-path', 'ironwood', 'gathering-storm']) {
    const world = rules.worlds.find(entry => entry.id === id)
    const g = fresh('endless', 1, 7, 'normal', undefined, id)
    assert.equal(worldProgressionIndex(g), world.progressionIndex)
  }
  for (const [area, index] of [['ravine', 0], ['forest', 1], ['ruins', 3], ['camp', 4]]) {
    const g = fresh(area, 1, 7)
    assert.equal(worldProgressionIndex(g), index, area + ' practice row')
  }
  const journey = fresh('journey', 1, 7)
  assert.equal(worldProgressionIndex(journey), 0)
  journey.frontier = 3
  assert.equal(worldProgressionIndex(journey), 2)
  journey.frontier = 10
  journey.gates = true
  assert.equal(worldProgressionIndex(journey), 9)
})

test('discover accepts only the current slot and tile, once per frontier', () => {
  const g = fresh('journey', 1, 7)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  station(g)
  assert.equal(act(g, { kind: 'discover', slot: 2, i: ruinTile(g, 2) }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) + 1 }), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 1, i: null }), 'No discovery here')
  assert.equal(g.discovered, 0)
  g.party[0].respawn = 1
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].respawn = 0
  g.party[0].active = false
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'Deploy first')
  g.party[0].active = true
  assert.equal(g.discovered, 0)
  const before = structuredClone(g)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), undefined)
  assert.equal(g.discovered, 1)
  assert.equal(checkpoints.get(g).discovered, 1)
  assert.equal(act(g, { kind: 'discover', slot: 1, i: ruinTile(g, 1) }), 'No discovery here')
  assert.equal(g.discovered, 1, 'duplicate clicks cannot reward twice')
  assert.deepEqual({ ...g, party: before.party.map(h => ({ ...h })) }, { ...before, discovered: 1 })
  assert.equal(towerLimit(g), rules.progression[0].towers)
  assert.equal(levelLimit(g), rules.progression[0].levels)
})

test('heroes unlock on the shared Sunken Road action and a second player cannot duplicate it', () => {
  const g = fresh('journey', 1, 7)
  station(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  discover(g)
  onward(g)
  assert.equal(g.frontier, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2])
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 2), 'Unlock heroes first')
  assert.equal(act(g, { kind: 'deploy', type: -1 }, 2), undefined)
  assert.equal(act(g, { kind: 'discover', slot: 4, i: 0 }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 5, i: null }, 2), 'No discovery here')
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }, 2), undefined)
  assert.equal(g.discovered, 4)
  assert.deepEqual(availableCharacters(g), [-1, -2, 0, 1, 2])
  assert.equal(act(g, { kind: 'discover', slot: 4, i: null }), 'No discovery here')
  assert.equal(act(g, { kind: 'deploy', type: 0 }, 1), undefined)
  assert.equal(act(g, { kind: 'deploy', type: 1 }, 2), undefined)
})

test('campaign removes discovery UI and retains the general controls guide', () => {
  const html = read('public/index.html')
  assert.doesNotMatch(html, /campaignHelp|deployUnlockHeroes|id="discovery"|id="ruin"/)
  assert.match(html, /id="openHowTo"[^>]*>[\s\S]*?<span>So wird gespielt<\/span>/)
  assert.match(html, /id="lobbyHelp"/)
  assert.match(html, /id="lobbyHelp"[\s\S]*?<span>So wird gespielt<\/span>/)
  const help = html.slice(html.indexOf('<dialog id="howToPlay"'), html.indexOf('</dialog>', html.indexOf('<dialog id="howToPlay"')))
  assert.match(help, /id="replayGuide"/)
  assert.match(help, /Setzt die frühen Hinweise und Markierungen zurück\./)
  for (const stale of ['journal', 'storyIntro', 'storyHelp', 'intro.css', 'journal.css', 'openBook', 'replayIntro', 'replayEnding', 'lobby.story']) {
    assert.equal(html.includes(stale), false, 'stale markup ' + stale)
  }
  assert.match(html, /Unter „So wird gespielt“ kannst du sie mit „Tutorial-Tipps wiederholen“ zurücksetzen\./)
  assert.match(html, /Schaltet den Spielton stumm\./)

  const client = read('public/client.js')
  assert.doesNotMatch(html, /id="(?:room|defeat|campCard|enlist)"/)
  assert.doesNotMatch(client, /createRoom|createDefeat|departGate/)
  assert.match(client, /partyMap\?\.updateStage/)
  assert.match(client, /\$\('lobbyHelp'\)\.onclick = \(\) => openLobbySubview\('lobbyHelp'/)
  assert.match(client, /\$\('openHowTo'\)\.onclick = \(\) => openHowTo\(\{ view: 'menu', focus: 'openHowTo' \}\)/)
  assert.match(client, /\$\('help'\)\.onclick = \(\) => openHowTo\(\{ view: 'play', focus: 'help' \}\)/)
  for (const stale of ['createIntro', 'createJournal', 'playJourneyIntro', 'beforeStart', 'journalButton', 'storyHelp', 'lobbyStory', 'replayEnding']) {
    assert.equal(client.includes(stale), false, 'stale client hook ' + stale)
  }

  const input = read('public/input.js')
  assert.match(input, /'howToPlay', 'deploy', 'menu'/)
  assert.doesNotMatch(input, /journal|storyIntro|storyHelp/)
  const bindings = read('public/bindings.js')
  assert.doesNotMatch(bindings, /id: 'journal'/)
  const coach = read('public/coach.js')
  assert.doesNotMatch(coach, /#deployUnlockHeroes|#ruin/)
  assert.doesNotMatch(coach, /journal|Story & Help/)

  for (const retired of [
    'public/discovery.js', 'public/styles/discovery.css',
    'public/journal.js', 'public/intro.js', 'public/intro', 'public/audio/intro',
    'public/styles/intro.css', 'public/styles/journal.css', 'tools/story-voice.py',
    'docs/lore.md', 'docs/design/acts.md', 'docs/design/remove-story.md', 'config/journal.json',
  ]) assert.equal(existsSync(join(root, retired)), false, retired + ' is retired')
  const archive = read('AGENTS.md')
  assert.match(archive, /archive\/story-before-removal/)
  assert.match(archive, /ONLY on explicit user request/)
})
