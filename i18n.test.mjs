import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import en from './public/locales/en.js'
import de from './public/locales/de.js'
import {
  DICTIONARIES, LANGUAGE_STORAGE, activateLanguage, changeLanguage, collectPlaceholders,
  content, getLanguage, hasTranslation, missingPlaceholders, preferredBrowserLanguage,
  readLanguagePreference, setLanguageStorageForTests, setMissingKeyReporter, t, tn,
  writeLanguagePreference, normalizeLanguage, applyTranslations,
} from './public/i18n.js'
import { reasonText, serverErrorPayload } from './public/messages.js'
import { noticeView } from './public/notice-feed.js'

const root = fileURLToPath(new URL('.', import.meta.url))

function readJson(name) {
  return JSON.parse(readFileSync(join(root, 'config', name + '.json'), 'utf8'))
}

test('English and German dictionaries have matching keys and placeholders', () => {
  const enKeys = Object.keys(en).sort()
  const deKeys = Object.keys(de).sort()
  assert.deepEqual(deKeys, enKeys)
  for (const key of enKeys) {
    const enForm = en[key]
    const deForm = de[key]
    if (enForm && typeof enForm === 'object') {
      assert.equal(typeof deForm, 'object', key)
      assert.deepEqual(Object.keys(deForm).sort(), Object.keys(enForm).sort(), key + ' plural forms')
      assert.ok(enForm.other && deForm.other, key + ' needs an other plural form')
    }
    const enPlaceholders = collectPlaceholders(enForm)
    const dePlaceholders = collectPlaceholders(deForm)
    assert.deepEqual([...dePlaceholders].sort(), [...enPlaceholders].sort(), key + ' placeholders')
  }
})

test('translations format numbers, plurals and fall back to English', () => {
  const previous = getLanguage()
  let reported = []
  setMissingKeyReporter(key => reported.push(key))
  try {
    activateLanguage('en')
    assert.equal(tn('common.players', 0), '0 players')
    assert.equal(tn('common.players', 1), '1 player')
    assert.equal(tn('common.players', 2), '2 players')
    assert.equal(t('settings.percent', { value: 1.5 }), '1.5%')
    changeLanguage('de')
    assert.equal(tn('common.players', 0), '0 Spieler')
    assert.equal(tn('common.players', 1), '1 Spieler')
    assert.equal(tn('common.players', 2), '2 Spieler')
    assert.equal(t('settings.percent', { value: 1.5 }), '1,5 %')
    assert.equal(t('settings.title'), 'Einstellungen')
    assert.equal(content('world', 'ravine', 'name', 'The Ravine'), 'Die Schlucht')
    assert.equal(normalizeLanguage('fr'), null)
    assert.equal(normalizeLanguage('de'), 'de')
    // Simulate a missing German entry: it falls back to English and reports the key.
    const saved = de['settings.language']
    delete de['settings.language']
    try {
      assert.equal(t('settings.language'), en['settings.language'])
      assert.ok(reported.includes('settings.language'))
    } finally {
      de['settings.language'] = saved
    }
  } finally {
    setMissingKeyReporter(console.warn)
    activateLanguage(previous)
  }
})

test('language preference reads and writes safely and reports blocked storage', () => {
  const values = new Map()
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
  }
  assert.equal(readLanguagePreference(storage), null)
  assert.equal(writeLanguagePreference('de', storage), true)
  assert.equal(values.get(LANGUAGE_STORAGE), 'de')
  assert.equal(readLanguagePreference(storage), 'de')
  values.set(LANGUAGE_STORAGE, 'klingon')
  assert.equal(readLanguagePreference(storage), null)
  const blocked = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  assert.equal(readLanguagePreference(blocked), null)
  assert.equal(writeLanguagePreference('de', blocked), false)
  const previous = getLanguage()
  try {
    assert.equal(changeLanguage('de', { storage: blocked }), true)
    assert.equal(getLanguage(), 'de')
  } finally {
    activateLanguage(previous)
    setLanguageStorageForTests(undefined)
  }
})

test('browser language matching focuses only supported locales', () => {
  assert.equal(preferredBrowserLanguage({ language: 'de-DE', languages: ['de-DE', 'en-US'] }), 'de')
  assert.equal(preferredBrowserLanguage({ language: 'en-GB', languages: ['en-GB'] }), 'en')
  assert.equal(preferredBrowserLanguage({ language: 'fr-FR', languages: ['fr-FR'] }), null)
})

test('the first-run chooser is static, native-language and gated before boot', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  assert.match(html, /<html lang="en" class="language-pending">/)
  assert.match(html, /<dialog id="languageChooser"[^>]*aria-labelledby="languageChooserTitle"/)
  assert.match(html, /<h2 id="languageChooserTitle">Language \/ Sprache<\/h2>/)
  assert.match(html, /data-language="en" lang="en">English<\/button>/)
  assert.match(html, /data-language="de" lang="de">Deutsch<\/button>/)
  const settings = html.slice(html.indexOf('<dialog id="settings"'), html.indexOf('</dialog>', html.indexOf('<dialog id="settings"')))
  assert.ok(settings.indexOf('id="pointerSettings"') < settings.indexOf('id="languageSettings"'))
  assert.match(settings, /id="settingsTabMouse"[^>]*aria-selected="true"/)
  assert.doesNotMatch(html, /id="lobbyLanguage"/)
  const css = readFileSync(join(root, 'public/styles/language.css'), 'utf8')
  assert.match(css, /html\.language-pending body > :not\(#languageChooser\)/)
  const client = readFileSync(join(root, 'public/client.js'), 'utf8')
  assert.match(client, /restoreLanguage\(\)/)
  assert.match(client, /setupLanguageGate\(\$\('languageChooser'\)/)
  assert.match(client, /function blockWhileChoosingLanguage/)
  const ui = readFileSync(join(root, 'public/language-ui.js'), 'utf8')
  assert.match(ui, /dialog\.addEventListener\('cancel', \(event\) => \{\s*if \(pending\) event\.preventDefault\(\)/)
})

test('the English and German dictionaries cover every authored catalog field', () => {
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
  for (const [id, treasure] of Object.entries(exploration.treasures)) {
    expected.push(`content.exploration.${id}.name`, `content.exploration.${id}.text`)
  }
  for (const style of wave.styles) {
    expected.push(`content.style.${style.id}.name`)
    if (style.hint !== undefined) expected.push(`content.style.${style.id}.hint`)
  }
  for (const entry of wave.forest) expected.push(`content.wave.${entry.id}.name`)
  for (const entry of wave.greatwood.waves) expected.push(`content.wave.${entry.id}.name`)
  for (const id of Object.keys(wave.enemies)) expected.push(`content.enemy.${id}.name`)
  for (const id of ['ravine', 'mosswood-pass', 'old-foundry', 'sunken-road', 'timberwatch', 'rime-cut', 'halyards', 'ferry-bell', 'lamp-house', 'blind-end', 'greatwood']) {
    expected.push(`content.world.${id}.name`)
  }
  for (const key of expected) {
    assert.ok(hasTranslation(key, 'en'), 'missing English catalog field ' + key)
    assert.ok(hasTranslation(key, 'de'), 'missing German catalog field ' + key)
  }
})

test('retired story, journal and intro keys are absent from both dictionaries', () => {
  const retired = /^(journal\.|intro\.|content\.journal\.|content\.story\.|content\.storyLine\.)/
  for (const dict of [en, de]) {
    assert.deepEqual(Object.keys(dict).filter(key => retired.test(key)), [])
  }
  for (const key of ['menu.storyHelp', 'menu.journal', 'menu.replayIntro', 'menu.replayEnding',
    'hud.journal', 'hud.openJournal', 'bindings.journal', 'lobby.story', 'lobby.openStory']) {
    assert.equal(Object.hasOwn(en, key), false, 'retired English key ' + key)
    assert.equal(Object.hasOwn(de, key), false, 'retired German key ' + key)
  }
})

test('static markup translation keys all exist in both languages', () => {
  const html = readFileSync(join(root, 'public/index.html'), 'utf8')
  const keys = new Set()
  for (const match of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/g)) keys.add(match[1])
  const source = ['client.js', 'lobby.js', 'room.js', 'draft.js', 'hud.js', 'camp-client.js', 'light-ui.js', 'input.js', 'roster.js', 'choices.js', 'discovery.js', 'coach.js']
    .map(file => readFileSync(join(root, 'public', file), 'utf8')).join('\n')
  for (const match of source.matchAll(/(?:^|[^\w$])(?:t|tr)\('((?:settings|hud|menu|help|keybindings|commands|deploy|draft|roster|lobby|room|difficulty|defeat|discovery|camp|common|chat|enemy|rook|overview|coach|notices|progress|light|input|choices|tower|stats|heroStats|art|minimap|scene|itemDrag|character|bindings|error)\.[^']+)'/g)) {
    keys.add(match[1])
  }
  for (const key of keys) {
    if (key.endsWith('.')) continue
    assert.ok(hasTranslation(key, 'en'), 'missing English key ' + key)
    assert.ok(hasTranslation(key, 'de'), 'missing German key ' + key)
  }
})

test('placeholders are substituted safely and missing params stay visible', () => {
  const previous = getLanguage()
  try {
    activateLanguage('en')
    assert.equal(t('hud.slots', { count: 3 }), 'Slots 3')
    assert.equal(t('hud.slots', {}), 'Slots {count}')
    assert.equal(missingPlaceholders('{a} {b}').size, 2)
  } finally {
    activateLanguage(previous)
  }
})

test('shared server errors keep legacy English and add stable codes for local display', () => {
  const previous = getLanguage()
  try {
    activateLanguage('en')
    const payload = serverErrorPayload('Keep Winch reachable')
    assert.equal(payload.error, 'Keep Winch reachable')
    assert.equal(payload.code, 'keepReachable')
    assert.deepEqual(payload.params, { name: 'Winch' })
    assert.equal(reasonText(payload), 'Keep Winch reachable')
    changeLanguage('de')
    assert.equal(reasonText(payload), 'Halte Winde erreichbar')
    const legacy = noticeView({ kind: 'breach', text: 'Legacy warning from an old save' }, { roster: [], seat: 1 })
    assert.equal(legacy.text, 'Legacy warning from an old save')
    const coded = noticeView({ kind: 'buy', code: 'buy', params: { itemId: 'awp', amount: 90 }, text: 'legacy' }, { roster: [], seat: 1 })
    assert.equal(coded.text, 'Schütze kaufte AWP · −90G')
  } finally {
    activateLanguage(previous)
  }
})

test('blocked localStorage getter keeps language and profile usable for the page', async () => {
  const { createProfile } = await import('./public/profile.js')
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const previous = getLanguage()
  const form = new EventTarget()
  const fields = {
    profileForm: form, profile: Object.assign(new EventTarget(), { close() {} }),
    nickname: { value: 'Hans' }, profileCancel: new EventTarget(),
  }
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true, get() { throw new Error('Storage disabled') },
    })
    assert.equal(readLanguagePreference(), null)
    changeLanguage('de')
    assert.equal(getLanguage(), 'de')
    globalThis.document = { getElementById: id => fields[id] }
    const profile = createProfile()
    form.dispatchEvent(new Event('submit'))
    assert.equal(profile.nickname(), 'Hans')
    assert.equal(profile.skin(), 'classic')
  } finally {
    delete globalThis.document
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
    activateLanguage(previous)
  }
})
