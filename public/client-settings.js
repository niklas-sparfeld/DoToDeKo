// Settings dialog panels: keyboard binding rows, cast mode rows, pointer/audio
// values, tab visibility and profile form persistence. Client keeps menu
// orchestration, dialog opening and networking wiring.
import { graphicsSettings } from './graphics-settings.js'
import { renderSkinOptions, normalizeProfile } from './profile.js'
import { skinName } from './skins.js'
import { soundEffects } from './sound-effects.js'
import { isBlueprintType } from './builders.js'
import { t } from './i18n.js'

const $ = (id) => document.getElementById(id)

export const settingsTabs = {
  mouse: { tab: 'settingsTabMouse', panel: 'settingsPanelMouse' },
  general: { tab: 'settingsTabGeneral', panel: 'settingsPanelGeneral' },
  hero: { tab: 'settingsTabHero', panel: 'settingsPanelHero' },
  keys: { tab: 'settingsTabKeys', panel: 'settingsPanelKeys' },
  profile: { tab: 'settingsTabProfile', panel: 'settingsPanelProfile' },
}

export function createSettingsUi(app, {
  getCursor, getProfile, getNet, toast, focusableElement, focusSoon,
}) {
  let activeSettingsTab = 'mouse'

  function bindingRole() {
    const cursor = getCursor()
    return app.hero ? 'hero' : cursor && isBlueprintType(app.g?.hero?.type) ? 'blueprint' : 'builder'
  }

  function renderBindings() {
    const cursor = getCursor()
    const host = $('bindingRows')
    if (!host || !cursor) return
    const showOptional = host.querySelector('details')?.open
    const focused = host.contains(document.activeElement) ? document.activeElement : null
    const focusedRole = focused?.dataset?.role ?? null
    const focusedId = focused?.dataset?.id ?? null
    host.replaceChildren()
    const role = bindingRole()
    for (const group of cursor.bindingGroups()) {
      if (group.role !== role && group.role !== 'common') continue
      const section = document.createElement('section')
      section.className = 'binding-group'
      section.dataset.role = group.role
      const title = document.createElement('strong')
      title.className = 'binding-title'
      title.textContent = t('bindings.group.' + group.role, undefined, group.title)
      section.append(title)
      const optional = document.createElement('details')
      optional.open = !!showOptional
      const summary = document.createElement('summary')
      summary.textContent = t('keybindings.optional')
      optional.append(summary)
      for (const item of group.items) {
        const row = document.createElement('button')
        row.type = 'button'
        row.className = 'binding-row'
        row.dataset.role = group.role
        row.dataset.id = item.id
        const label = document.createElement('span')
        label.textContent = t('bindings.item.' + item.id, undefined, item.label)
        const key = document.createElement('kbd')
        key.textContent = item.keyLabel
        row.append(label, key)
        row.onclick = () => {
          key.textContent = t('keybindings.pressKey')
          cursor.beginBindingCapture(group.role, item.id)
        }
        if (item.optional) optional.append(row)
        else section.append(row)
      }
      if (optional.childElementCount > 1) section.append(optional)
      host.append(section)
    }
    if (focusedRole && focusedId) {
      const rows = [...host.querySelectorAll('.binding-row')]
      const target = rows.find(row => row.dataset.role === focusedRole && row.dataset.id === focusedId)
      target?.focus({ preventScroll: true })
    }
  }

  function renderCastModes() {
    const cursor = getCursor()
    const host = $('castModeRows')
    if (!host || !cursor) return
    const focusedIndex = host.contains(document.activeElement)
      ? [...host.children].indexOf(document.activeElement)
      : -1
    host.replaceChildren()
    for (const row of cursor.castModeRows()) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'binding-row'
      const label = document.createElement('span')
      label.textContent = t('keybindings.skillSlot', { slot: row.slot + 1, key: row.keyLabel })
      const mode = document.createElement('kbd')
      mode.textContent = t('settings.castMode.' + row.mode, undefined, row.modeLabel)
      button.append(label, mode)
      button.onclick = () => {
        cursor.cycleCastMode(row.slot)
        renderCastModes()
      }
      host.append(button)
    }
    if (focusedIndex >= 0) host.children[focusedIndex]?.focus({ preventScroll: true })
  }

  function refreshForBindingsChange() {
    if ($('settings').open) {
      renderCastModes()
      if (activeSettingsTab === 'keys') renderBindings()
    }
  }

  function refreshSettings() {
    $('clayEnabled').checked = graphicsSettings.clay()
    const cursor = getCursor()
    if (!cursor) return
    $('settingsTitle').textContent = t('settings.title')
    $('cursorSensitivity').value = String(cursor.sensitivity())
    $('cursorSensitivityValue').textContent = cursor.sensitivityLabel()
    $('edgeSensitivity').value = String(cursor.edgeSensitivity())
    $('edgeSensitivityValue').textContent = cursor.edgeSensitivityLabel()
    $('releaseKeyLabel').textContent = t('settings.releaseKeyValue', { key: cursor.releaseKeyLabel() })
    $('cursorPriorityLabel').textContent = t('settings.attackMovePriorityValue', {
      value: t(cursor.attackMovePriority() ? 'settings.cursorNearby' : 'settings.nearestToHero'),
    })
    const audio = soundEffects.settings()
    $('soundMuted').checked = audio.muted
    $('effectsVolume').value = String(audio.effects)
    $('effectsVolumeValue').textContent = t('settings.percent', { value: Math.round(audio.effects * 100) })
    $('ambienceVolume').value = String(audio.ambience)
    $('ambienceVolumeValue').textContent = t('settings.percent', { value: Math.round(audio.ambience * 100) })
  }

  function loadSettingsProfileForm() {
    const profile = getProfile()
    if (!profile) return
    const nickname = $('settingsNickname')
    if (nickname) nickname.value = profile.nickname()
    const skin = $('settingsSkin')
    if (skin) renderSkinOptions(skin, profile.skin())
  }

  function resetSettingsProfileForm() {
    const profile = getProfile()
    const nickname = $('settingsNickname')
    const skin = $('settingsSkin')
    if (!profile || !nickname || !skin) return
    const active = document.activeElement
    nickname.value = profile.nickname()
    renderSkinOptions(skin, profile.skin())
    if (active && ($('settingsPanelProfile')?.contains(active))) {
      const next = focusableElement(nickname)
      if (next) focusSoon(next)
    }
  }

  function saveSettingsProfile({ skinChanged = false, commit = true } = {}) {
    const profile = getProfile()
    if (!profile) return null
    const nickname = $('settingsNickname')
    const skin = $('settingsSkin')
    const validNickname = normalizeProfile({ nickname: nickname?.value ?? '' })?.nickname
    const saved = profile.save({
      nickname: validNickname ?? profile.nickname(),
      skin: skin?.value ?? profile.skin(),
    })
    if (!saved) return null
    if (nickname && commit) nickname.value = saved.nickname
    if (skinChanged && skin) renderSkinOptions(skin, saved.skin)
    if (skinChanged) {
      getNet().send('skin', null, { skin: profile.skin() })
      toast(t('deploy.toast.skin', { name: t('profile.skin.' + profile.skin(), undefined, skinName(profile.skin())) }))
    }
    return saved
  }

  function syncSettingsAvailability({ focusFallback = true } = {}) {
    const cursor = getCursor()
    const ranger = app.g?.hero?.type === 'ranger'
    const heroEligible = !!app.g && !!app.hero && !ranger
    const keysEligible = !ranger && !!cursor
    $('settingsTabHero').hidden = !heroEligible
    $('settingsTabKeys').hidden = !keysEligible
    $('pointerOverheadNote').hidden = !ranger
    for (const [key, def] of Object.entries(settingsTabs)) {
      if ($(def.tab).hidden) $(def.panel).hidden = true
      if (key === 'hero' && !heroEligible) $(def.panel).hidden = true
      if (key === 'keys' && !keysEligible) $(def.panel).hidden = true
    }
    const activeDef = settingsTabs[activeSettingsTab]
    if (!activeDef || $(activeDef.tab).hidden) {
      const settings = $('settings')
      const focusWasInside = settings.open && settings.contains(document.activeElement)
      if (activeSettingsTab === 'keys') cursor?.cancelBindingCapture?.()
      selectSettingsTab('mouse', { focus: focusWasInside && focusFallback })
      return true
    }
    return false
  }

  function refreshOpenSettingsForRole() {
    const cursor = getCursor()
    if (!$('settings').open) return
    cursor?.cancelBindingCapture?.()
    syncSettingsAvailability()
    refreshSettings()
    if (activeSettingsTab === 'keys') renderBindings()
    if (activeSettingsTab === 'hero') renderCastModes()
  }

  function selectSettingsTab(key, { focus = false } = {}) {
    const cursor = getCursor()
    let target = key
    if (!settingsTabs[target] || $(settingsTabs[target].tab).hidden) target = 'mouse'
    const changed = activeSettingsTab !== target
    if (changed && activeSettingsTab === 'profile') resetSettingsProfileForm()
    if (changed && activeSettingsTab === 'keys') cursor?.cancelBindingCapture?.()
    activeSettingsTab = target
    for (const [name, def] of Object.entries(settingsTabs)) {
      const selected = name === target
      const tab = $(def.tab)
      const panel = $(def.panel)
      tab.setAttribute('aria-selected', String(selected))
      tab.tabIndex = selected ? 0 : -1
      panel.hidden = !selected || tab.hidden
    }
    if (changed && target === 'keys') renderBindings()
    if (changed && target === 'hero') renderCastModes()
    if (changed && target === 'profile') loadSettingsProfileForm()
    refreshSettings()
    const body = $('settingsBody')
    if (changed && body) body.scrollTop = 0
    if (focus) focusSoon($(settingsTabs[target].tab))
  }

  return {
    activeTab: () => activeSettingsTab,
    bindingRole, renderBindings, renderCastModes, refreshForBindingsChange, refreshSettings,
    loadSettingsProfileForm, resetSettingsProfileForm, saveSettingsProfile,
    syncSettingsAvailability, refreshOpenSettingsForRole, selectSettingsTab,
  }
}
