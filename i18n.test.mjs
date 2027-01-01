import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CAMPAIGN_MAIN_DESTINATIONS } from './public/campaign.js'
import de from './public/locales/de.js'
import {
  LANGUAGE, collectPlaceholders, content, formatNumberFor, hasTranslation, missingPlaceholders,
  setMissingKeyReporter, t, tn,
} from './public/i18n.js'
import { reasonText, serverErrorPayload } from './public/messages.js'
import { noticeView } from './public/notice-feed.js'

const root = fileURLToPath(new URL('.', import.meta.url))

function readJson(name) {
  return JSON.parse(readFileSync(join(root, 'config', name + '.json'), 'utf8'))
}

test('the German dictionary keeps well-formed entries and plural forms', () => {
  assert.equal(LANGUAGE, 'de')
  for (const [key, entry] of Object.entries(de)) {
    if (entry && typeof entry === 'object') {
      assert.equal(typeof entry.other, 'string', key + ' needs an other plural form')
      for (const value of Object.values(entry)) assert.equal(typeof value, 'string', key + ' plural form')
    } else {
      assert.equal(typeof entry, 'string', key)
    }
  }
})

test('campaign, lobby and combat use the same gameplay names', () => {
  for (const id of [...CAMPAIGN_MAIN_DESTINATIONS, 'sprengplatz', 'feldstellung']) {
    const world = id === 'feldstellung' ? 'trenchworks' : id
    assert.equal(de['party.destination.' + id], content('world', world, 'name'), id)
  }
  for (const id of ['rigger', 'bowyer', 'bellfounder']) {
    assert.equal(t('commands.tradeMark.' + id), content('trade', id, 'name'))
  }
  assert.equal(content('hero', 'vela', 'name'), 'Mage')
  assert.equal(content('hero', 'bram', 'name'), 'Tank')
  assert.equal(content('recipe', 'earthshaker', 'name'), 'Stun-Turm')
})

test('German text formats numbers, plurals and substitutions', () => {
  assert.equal(tn('common.players', 0), '0 Spieler')
  assert.equal(tn('common.players', 1), '1 Spieler')
  assert.equal(tn('common.players', 2), '2 Spieler')
  assert.equal(t('settings.percent', { value: 1.5 }), '1,5 %')
  assert.equal(t('settings.title'), 'Einstellungen')
  assert.equal(formatNumberFor(1234.5), '1.234,5')
  assert.equal(content('world', 'ravine', 'name', 'The Ravine'), 'Schlucht-TD')
  assert.equal(content('tower', 'watchtower', 'name'), 'Basis-Turm')
  assert.equal(collectPlaceholders(de['settings.percent']).has('value'), true)
})

test('missing German keys report and use an explicit fallback', () => {
  let reported = []
  setMissingKeyReporter(key => reported.push(key))
  try {
    assert.equal(t('missing.key'), 'missing.key')
    assert.deepEqual(reported, ['missing.key'])
    assert.equal(t('missing.fallback', undefined, 'Fallback'), 'Fallback')
    assert.equal(hasTranslation('missing.key'), false)
  } finally {
    setMissingKeyReporter(console.warn)
  }
})

test('static markup is German from first paint without a language chooser or registration attributes', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.match(html, /<html lang="de">/)
  assert.doesNotMatch(html, /language-pending|languageChooser|language\.css|data-i18n|languageSettings|settingsLanguage|Language \/ Sprache/)
  assert.match(html, /id="menu" aria-label="Menü"/)
  assert.match(html, /id="help"[^>]*aria-label="So wird gespielt"/)
  assert.match(html, /id="openHowTo"[^>]*>[\s\S]*?So wird gespielt<\/span>/)
  assert.match(html, /id="pointerSettings"/)
  assert.ok(html.indexOf('id="pointerSettings"') < html.indexOf('id="soundSettings"'))
  assert.doesNotMatch(html, /<link[^>]+language\.css/)
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.doesNotMatch(client, /restoreLanguage|setupLanguageGate|onLanguageChange|changeLanguage|languageChooser|settingsLanguage/)
  assert.match(client, /requestAnimationFrame\(render\)\s*boot\(\)/)
  const i18n = readFileSync(join(root, 'public/i18n.js'), 'utf8')
  assert.doesNotMatch(i18n, /locales\/en|bramblewatch\.language|LANGUAGE_STORAGE|DICTIONARIES|changeLanguage|activateLanguage|readLanguagePreference|writeLanguagePreference|preferredBrowserLanguage|onLanguageChange|localeVersion/)
})

test('old language preferences are ignored without clearing profile or storage', async () => {
  const values = new Map([
    ['bramblewatch.language', 'en'],
    ['bramblewatch.profile', JSON.stringify({ nickname: 'Ada', skin: 'frost' })],
  ])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: key => values.get(key) ?? null,
        setItem: (key, value) => values.set(key, value),
        removeItem: key => values.delete(key),
      },
    })
    assert.equal(t('settings.title'), 'Einstellungen')
    assert.equal(tn('common.players', 2), '2 Spieler')
    assert.equal(values.get('bramblewatch.language'), 'en')
    assert.equal(values.get('bramblewatch.profile'), JSON.stringify({ nickname: 'Ada', skin: 'frost' }))
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})

test('the German dictionary covers every authored catalog field', () => {
  const worlds = readJson('worlds')
  const towers = readJson('towers')
  const loadouts = readJson('loadouts')
  const progression = readJson('progression')
  const exploration = readJson('exploration')
  const wave = readJson('wave')
  const expected = []
  for (const world of worlds) {
    expected.push(`content.world.${world.id}.name`, `content.world.${world.id}.description`)
  }
  for (const tower of towers) {
    expected.push(`content.tower.${tower.id}.name`)
    if (tower.description !== undefined) expected.push(`content.tower.${tower.id}.description`)
  }
  expected.push('content.builder.builder.name')
  if (loadouts.builder.description !== undefined) expected.push('content.builder.builder.description')
  for (const hero of loadouts.heroes) {
    expected.push(`content.hero.${hero.id}.name`)
    if (hero.description !== undefined) expected.push(`content.hero.${hero.id}.description`)
  }
  for (const [id, skill] of Object.entries(loadouts.skills)) {
    expected.push(`content.skill.${id}.name`)
    if (skill.description !== undefined) expected.push(`content.skill.${id}.description`)
  }
  for (const item of loadouts.items) {
    expected.push(`content.item.${item.id}.name`)
    if (item.description !== undefined) expected.push(`content.item.${item.id}.description`)
  }
  for (const [index, entry] of progression.entries()) {
    const fields = ['title', 'hint']
    if (index < 3) fields.push('site')
    if (index < 4) fields.push('reward')
    for (const field of fields) expected.push(`content.progression.${entry.id}.${field}`)
  }
  for (const [id] of Object.entries(exploration.treasures)) {
    expected.push(`content.exploration.${id}.name`, `content.exploration.${id}.text`)
  }
  for (const style of wave.styles) {
    expected.push(`content.style.${style.id}.name`)
    if (style.hint !== undefined) expected.push(`content.style.${style.id}.hint`)
  }
  for (const forest of Object.values(wave.forestRebalance)) {
    for (const entry of forest.waves ?? []) expected.push(`content.wave.${entry.id}.name`)
    for (const entry of forest.rounds ?? []) expected.push(`content.round.${entry.id}.name`)
  }
  for (const entry of wave.forest) expected.push(`content.wave.${entry.id}.name`)
  for (const entry of wave.greatwood.waves) expected.push(`content.wave.${entry.id}.name`)
  for (const id of Object.keys(wave.enemies)) expected.push(`content.enemy.${id}.name`)
  for (const id of ['ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch', 'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end', 'greatwood']) {
    expected.push(`content.world.${id}.name`)
  }
  for (const key of expected) {
    assert.ok(hasTranslation(key), 'missing German catalog field ' + key)
  }
})

test('retired story, journal and intro keys are absent from the dictionary', () => {
  const retired = /^(journal\.|intro\.|content\.journal\.|content\.story\.|content\.storyLine\.)/
  assert.deepEqual(Object.keys(de).filter(key => retired.test(key)), [])
  for (const key of ['menu.storyHelp', 'menu.journal', 'menu.replayIntro', 'menu.replayEnding',
    'hud.journal', 'hud.openJournal', 'hud.investigateOutpost', 'hud.noPlansUnlocked',
    'bindings.journal', 'lobby.story', 'lobby.openStory', 'settings.language',
    'settings.languageAria', 'language.title']) {
    assert.equal(Object.hasOwn(de, key), false, 'retired German key ' + key)
  }
})

test('dynamic UI source keys exist in the German dictionary', () => {
  const files = ['client.js', 'lobby.js', 'draft.js', 'hud.js', 'blueprint-ui.js', 'camp-client.js', 'light-ui.js', 'input.js', 'roster.js', 'party-map.js', 'choices.js', 'coach.js', 'notices.js']
  const source = files.map(file => readFileSync(join(root, 'public', file), 'utf8')).join('\n')
  const keys = new Set()
  for (const match of source.matchAll(/(?:^|[^\w$])(?:t|tr)\(\s*'([^']+)'/g)) keys.add(match[1])
  for (const match of source.matchAll(/(?:^|[^\w$])(?:t|tr)\(\s*"([^"]+)"/g)) keys.add(match[1])
  for (const key of keys) {
    if (key.endsWith('.') || key.includes('${')) continue
    assert.ok(hasTranslation(key), 'missing German key ' + key)
  }
})

test('placeholders are substituted safely and missing params stay visible', () => {
  assert.equal(t('common.hp', { hp: 3, max: 5 }), '3 / 5 HP')
  assert.equal(t('common.hp', {}), '{hp} / {max} HP')
  assert.equal(missingPlaceholders('{a} {b}').size, 2)
})

test('shared server errors keep legacy English and render German codes at the display boundary', () => {
  const payload = serverErrorPayload('Keep Winch reachable')
  assert.equal(payload.error, 'Keep Winch reachable')
  assert.equal(payload.code, 'keepReachable')
  assert.deepEqual(payload.params, { name: 'Winch' })
  assert.equal(reasonText(payload), 'Halte Winde erreichbar')
  assert.equal(reasonText('Keep Winch reachable'), 'Halte Winde erreichbar')
  const legacy = noticeView({ kind: 'breach', text: 'Legacy warning from an old save' }, { roster: [], seat: 1 })
  assert.equal(legacy.text, 'Legacy warning from an old save')
  const coded = noticeView({ kind: 'buy', code: 'buy', params: { itemId: 'awp', amount: 90 }, text: 'legacy' }, { roster: [], seat: 1 })
  assert.equal(coded.text, 'Schütze kaufte AWP · −90G')
})

test('blocked localStorage getter keeps German text and profile usable for the page', async () => {
  const { createProfile } = await import('./public/profile.js')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const form = new EventTarget()
  const fields = {
    profileForm: form, profile: Object.assign(new EventTarget(), { close() {} }),
    nickname: { value: 'Hans' }, profileCancel: new EventTarget(),
  }
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, get() { throw new Error('Storage disabled') },
    })
    globalThis.document = { getElementById: id => fields[id] }
    const profile = createProfile()
    form.dispatchEvent(new Event('submit'))
    assert.equal(profile.nickname(), 'Hans')
    assert.equal(profile.skin(), 'classic')
    assert.equal(t('settings.title'), 'Einstellungen')
  } finally {
    delete globalThis.document
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})
