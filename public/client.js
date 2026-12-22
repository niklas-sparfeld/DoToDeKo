import { boardHeight, fieldMargin, worldCell, x, y, sectorStart, sectorEnd, regionX, sectorWidth, W, START } from './world.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { scoutDialog, bells } from './light-ui.js'
import { planningFocus } from './camera-focus.js'
import { createJournal } from './journal.js'
import { createIntro } from './intro.js'
import { areaName } from './expedition.js'
import { configure, rules } from './config.js'
import { inspectTip } from './choices.js'
import { renderInspect } from './statView.js'
import { preview, planPreview, relocatePreview } from './actions.js'
import { draw, render as renderWorld } from './art.js'
import { drawPlayerBars } from './player-bars.js'
import { combatAudio, createCombatSoundTracker, isRoundStart } from './combat-audio.js'
import { soundEffects, createSoundEffectTracker } from './sound-effects.js'
import { minimap } from './minimap.js'
import {
  applyCameraView, camera, cameraScope, captureCameraView, captureMinimapView,
  minimapFocus, readCameraView, readMinimapView, worldRegion, writeCameraView, writeMinimapView,
} from './camera.js'
import { browserStorage } from './browser-storage.js'
import { areas, createDraft, modeNames } from './draft.js'
import { createDefeat } from './defeat.js'
import { createHud } from './hud.js'
import { createInput } from './input.js'
import { createCamp } from './camp-client.js'
import { createNet } from './net.js'
import { createMotion } from './motion.js'
import { createProfile, renderSkinOptions, normalizeProfile } from './profile.js'
import { createChat } from './chat.js'
import { createLobby } from './lobby.js'
import { createOverview } from './overview.js'
import { createRoom } from './room.js'
import { createItemDrag } from './item-drag.js'
import { createNoticeFeed } from './notice-feed.js'
import { createCoach } from './coach.js'
import { createSelection, reconcileSelection, workerSelection, noneSelection, towerSelection, SELECTION } from './selection.js'
import { BLUEPRINT, WORKER, isBlueprintType, isBuilderType } from './builders.js'
import { createBlueprintLocalState, resetBlueprintLocal } from './blueprint.js'
import { blueprintPreviewFor, extendStroke } from './blueprint-ui.js'
import { skinName } from './skins.js'
import { t, changeLanguage, onLanguageChange, applyTranslations, content, localeVersion, missingPlaceholders } from './i18n.js'
import { renderLanguageButtons, setupLanguageGate, restoreLanguage } from './language-ui.js'
import { reasonText, translateServerMessage } from './messages.js'

const assets = new URL(import.meta.url).searchParams.get('v')
const $ = (id) => document.getElementById(id)
let languageReady = false
let languageGate = null
function blockWhileChoosingLanguage(event) {
  if (languageReady) return
  const gate = $('languageChooser')
  if (gate?.contains(event.target)) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
window.addEventListener('keydown', blockWhileChoosingLanguage, true)
window.addEventListener('pointerdown', blockWhileChoosingLanguage, true)
window.addEventListener('click', blockWhileChoosingLanguage, true)
const map = $('map'),
  mini = $('mini'),
  strategicCanvas = $('overview'),
  worldCanvas = $('world'),
  campOverlay = $('campOverlay'),
  mapHover = $('mapHover'),
  help = $('howToPlay')
const view = camera(innerWidth, innerHeight)
const cameraStorage = browserStorage()
const storedCamera = readCameraView(cameraStorage)
const storedMinimapView = readMinimapView(cameraStorage)
const app = {
  get guiding() { return view.isGuiding() },
  g: undefined,
  hero: false,
  seat: undefined,
  type: 0,
  tool: null,
  selection: createSelection(),
  get selected() { return this.selection.towers },
  enemyId: null,
  menu: null,
  subgroupType: null,
  marquee: null,
  localOrder: null,
  onBindingsChanged: null,
  suspend: false,
  statsHeld: false,
  basicStatsPage: 0,
  online: false,
  grid: true,
  pointer: null,
  drag: null,
  keys: new Set(),
  arrows: new Set(),
  miniView: storedMinimapView,
  blueprint: createBlueprintLocalState(),
  rushArmed: false,
  relocateTowerId: null,
  relocatePreview: null,
}
const motion = createMotion()
let lobby = null
let room = null
let overview = null
let defeat = null
let notices = null
let coach = null
let cursor = null
let timer
let menuReturnDefeat = false
let menuReturnLobby = false
let menuLaunchFocus = null
let destinationOrigin = null
let activeSettingsTab = 'mouse'
let restartPending = null
function toast(msg) {
  clearTimeout(timer)
  $('toast').hidden = false
  $('toast').textContent = reasonText(msg, msg)
  timer = setTimeout(() => ($('toast').hidden = true), 1600)
}
const ended = () => app.g.phase === 'lost'
function focus(i, area = app.g) {
  view.focus(x(i, area.width), y(i, area.width))
  view.zoom(Math.max(1.7, view.z))
}
function fit() {
  view.focus((app.g.width - 1) / 2, (boardHeight(app.g) - 1) / 2)
  view.zoom(view.fitScale())
}
let cached, blueprintCache, relocateCache, lastFrame, campMinimapAt = 0
const combatSounds = createCombatSoundTracker(combatAudio, view)
const soundTracker = createSoundEffectTracker({ sink: soundEffects, view, clock: () => performance.now() / 1000 })
function rejectAudio(message, detail = {}) {
  return soundTracker.actionRejected(detail?.kind ?? 'local', detail, message)
}
window.addEventListener('pointerdown', () => soundEffects.arm(), { capture: true, passive: true })
window.addEventListener('keydown', () => soundEffects.arm(), { capture: true })
document.addEventListener('visibilitychange', () => {
  soundEffects.setHidden(document.hidden)
  combatSounds.reset()
  soundTracker.reset()
})
function resetView() {
  view.cancelGuide()
  app.keys.clear()
  app.selection = createSelection()
  app.enemyId = null
  app.menu = null
  app.marquee = null
  app.localOrder = null
  app.suspend = false
  app.basicStatsPage = 0
  app.rushArmed = false
  app.relocateTowerId = null
  app.relocatePreview = null
  motion.reset()
  resetBlueprintLocal(app.blueprint)
  $('tooltip').hidden = true
  $('inspect').hidden = true
  $('enemyInfo').hidden = true
  delete $('enemyInfo').dataset.enemyKey
  app.arrows.clear()
  app.pointer = app.drag = null
  app.pointerOverWorld = false
  app.minimapDrag = false
  strategicCanvas.hidden = true
  worldCanvas.style.opacity = ''
  mapHover.hidden = true
  lastFrame = null
}
function homeTile(g) {
  return sectorEnd(g) - 2
}
function recenter() {
  if (app.g.mode === 'journey' && app.g.frontier <= 4 && !app.g.hero.respawn) {
    return view.guideTo(app.g.hero.a, app.g.hero.b, Math.max(view.z, 2.4))
  }
  if (app.g.hero.respawn) return focus(homeTile(app.g))
  view.focus(app.g.hero.a, app.g.hero.b)
  view.zoom(Math.max(view.z, 2.4))
}
function resize() {
  map.width = strategicCanvas.width = view.w = innerWidth
  map.height = strategicCanvas.height = view.h = innerHeight
}
resize()
window.addEventListener('resize', resize)
// Start 50° above the ground, 15° off a side view of the lane.
view.rotate(-Math.PI / 6, 50 * Math.PI / 180)
view.z = Math.min(2.5, Math.max(1.35, innerWidth / 565))
view.move(...view.center(START + Math.min(7, Math.floor(innerWidth / view.z / 74))))
let savedCamera = storedCamera
let savedCameraKey = savedCamera ? JSON.stringify(savedCamera) : ''
let savedMinimapKey = JSON.stringify(storedMinimapView)
let lastCameraSave = -Infinity
const CAMERA_SAVE_INTERVAL = 200
function persistCamera(now = performance.now(), force = false) {
  if (!force && now - lastCameraSave < CAMERA_SAVE_INTERVAL) return
  lastCameraSave = now
  if (app.g) {
    const pose = captureCameraView(view, cameraScope(app.g))
    const key = pose ? JSON.stringify(pose) : ''
    if (pose && key !== savedCameraKey) {
      savedCamera = pose
      savedCameraKey = key
      writeCameraView(cameraStorage, pose)
    }
  }
  const minimapView = captureMinimapView(app.miniView)
  const minimapKey = JSON.stringify(minimapView)
  if (minimapKey !== savedMinimapKey) {
    savedMinimapKey = minimapKey
    writeMinimapView(cameraStorage, minimapView)
  }
}
function restoreCamera(pose) {
  if (!pose) return false
  const applied = applyCameraView(view, pose)
  if (applied) view.cancelGuide()
  return applied
}
window.addEventListener('pagehide', () => persistCamera(performance.now(), true))
document.addEventListener('visibilitychange', () => {
  if (document.hidden) persistCamera(performance.now(), true)
})
function clearRunState() {
  persistCamera(performance.now(), true)
  cursor?.clearTransient('reset')
  cursor?.cancelBindingCapture?.()
  resetRestartConfirm({ focus: false })
  destinationOrigin = null
  menuReturnDefeat = false
  menuReturnLobby = false
  menuLaunchFocus = null
  document.body.classList.remove('lobby-subview')
  resetView()
  defeat?.reset()
  notices?.reset()
  app.g = undefined
  app.hero = false
  app.seat = undefined
  app.online = false
  app.type = 0
  app.tool = null
  app.selection = noneSelection()
  $('paused').hidden = true
  overview?.hide()
  room?.close()
  $('rosterPanel').hidden = true
  $('camp').hidden = true
  $('camp').classList.remove('playing')
  $('campCard').hidden = true
  $('ticketBoard').hidden = true
  $('rookBar').hidden = true
  $('builderHealth').hidden = true
  $('vitals').hidden = true
  $('fullscreen').hidden = true
  $('workerCommands').hidden = true
  $('tradeTowers').hidden = true
  $('blueprintBar').hidden = true
  $('blueprintQuickbar').hidden = true
  $('towers').hidden = true
  $('tools').hidden = true
  $('actions').hidden = true
  $('selection').hidden = true
  $('journalButton').hidden = true
  combatSounds.reset()
  soundTracker.reset()
  soundEffects.resetPlayback()
  soundEffects.setAmbience(null)
  intro?.close()
  coach?.reset()
  for (const id of ['deploy', 'journal', 'menu', 'roads', 'settings', 'storyHelp']) {
    const dialog = $(id)
    if (dialog?.open) dialog.close()
  }
  if (help.open) help.close()
  try {
    if (document.pointerLockElement) document.exitPointerLock()
    if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {})
    navigator.keyboard?.unlock?.()
  } catch {}
}
function leaveToLobby(message = '') {
  net.disconnect({ forget: true })
  clearRunState()
  lobby?.open({ message })
}
function openRuns() {
  app.keys.clear()
  leaveToLobby()
}
function bindingRole() {
  return app.hero ? 'hero' : isBlueprintType(app.g?.hero?.type) ? 'blueprint' : 'builder'
}
function renderBindings() {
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
app.onBindingsChanged = () => {
  hud?.refreshKeyLabels?.()
  coach?.update(true)
  if ($('settings').open) {
    renderCastModes()
    if (activeSettingsTab === 'keys') renderBindings()
  }
}
const settingsTabs = {
  mouse: { tab: 'settingsTabMouse', panel: 'settingsPanelMouse' },
  general: { tab: 'settingsTabGeneral', panel: 'settingsPanelGeneral' },
  hero: { tab: 'settingsTabHero', panel: 'settingsPanelHero' },
  keys: { tab: 'settingsTabKeys', panel: 'settingsPanelKeys' },
  profile: { tab: 'settingsTabProfile', panel: 'settingsPanelProfile' },
}

function refreshSettings() {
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
function focusableElement(id) {
  if (typeof id !== 'string' && !(id instanceof HTMLElement)) return null
  const element = typeof id === 'string' ? $(id) : id
  if (!(element instanceof HTMLElement)) return null
  if (element.hidden || element.disabled || element.closest('[hidden]')) return null
  if (!element.getClientRects?.().length) return null
  return element
}
function firstFocusable(...ids) {
  for (const id of ids) {
    const element = focusableElement(id)
    if (element) return element
  }
  return null
}
function focusSoon(element) {
  if (!element || typeof element.focus !== 'function') return
  try { element.focus({ preventScroll: true }) } catch { try { element.focus() } catch {} }
}
function releaseGameplayInput() {
  app.keys.clear()
  app.arrows.clear()
  app.pointer = null
  try {
    if (document.pointerLockElement) document.exitPointerLock()
  } catch {}
}

function loadSettingsProfileForm() {
  if (!profile) return
  const nickname = $('settingsNickname')
  if (nickname) nickname.value = profile.nickname()
  const skin = $('settingsSkin')
  if (skin) renderSkinOptions(skin, profile.skin())
}
function resetSettingsProfileForm() {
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
    net.send('skin', null, { skin: profile.skin() })
    toast(t('deploy.toast.skin', { name: t('profile.skin.' + profile.skin(), undefined, skinName(profile.skin())) }))
  }
  return saved
}
function syncSettingsAvailability({ focusFallback = true } = {}) {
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
  if (!$('settings').open) return
  cursor?.cancelBindingCapture?.()
  syncSettingsAvailability()
  refreshSettings()
  if (activeSettingsTab === 'keys') renderBindings()
  if (activeSettingsTab === 'hero') renderCastModes()
}
function selectSettingsTab(key, { focus = false } = {}) {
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

function showMenuDialog(focusId = 'openStoryHelp') {
  hud?.refreshMenu?.()
  const menu = $('menu')
  if (!menu.open) menu.showModal()
  focusSoon(firstFocusable(focusId, 'menuClose'))
}
function openLobbySubview(launcherId, open) {
  if (!lobby?.isOpen()) return
  releaseGameplayInput()
  menuReturnLobby = true
  menuLaunchFocus = launcherId
  document.body.classList.add('lobby-subview')
  lobby.close()
  open()
}
function openStoryHelp(focusId = null) {
  if (!app.g && !menuReturnLobby) return
  releaseGameplayInput()
  resetRestartConfirm({ focus: false })
  if ($('menu').open) $('menu').close()
  const dialog = $('storyHelp')
  if (!dialog.open) dialog.showModal()
  focusSoon(firstFocusable(focusId, 'openBook', 'howTo', 'replayIntro', 'replayEnding', 'storyHelpBack'))
}
function backToMenu(focusId = 'openStoryHelp') {
  if ($('storyHelp').open) $('storyHelp').close()
  if ($('settings').open) {
    cursor?.cancelBindingCapture?.()
    $('settings').close()
  }
  if (!app.g) {
    if (menuReturnLobby) closeMenuStack()
    return
  }
  showMenuDialog(focusId)
}
function closeMenuStack({ focusReturn = true, reopenDefeat = true } = {}) {
  cursor?.cancelBindingCapture?.()
  resetRestartConfirm({ focus: false })
  destinationOrigin = null
  for (const id of ['storyHelp', 'settings', 'menu']) {
    const dialog = $(id)
    if (dialog.open) dialog.close()
  }
  const returnLobby = menuReturnLobby
  const launchFocus = menuLaunchFocus
  menuReturnLobby = false
  menuReturnDefeat = false
  document.body.classList.remove('lobby-subview')
  menuLaunchFocus = null
  if (returnLobby && !app.g) {
    if (reopenDefeat) {
      lobby?.open()
      if (focusReturn) focusSoon(focusableElement(launchFocus) ?? focusableElement('lobbyStory'))
    }
    return
  }
  if (reopenDefeat && app.g) defeat?.update()
  const modalOpen = !!document.querySelector('dialog[open]')
  if (focusReturn && !modalOpen) {
    const target = focusableElement(launchFocus) ?? focusableElement('menuButton')
    if (target) focusSoon(target)
    else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
  }
}
function openMenu() {
  if (!app.g) return
  releaseGameplayInput()
  if ($('menu').open) {
    focusSoon(firstFocusable('openStoryHelp', 'menuClose'))
    return
  }
  const fromDefeat = $('defeat').open
  menuLaunchFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement : $('menuButton')
  menuReturnDefeat = fromDefeat
  menuReturnLobby = false
  document.body.classList.remove('lobby-subview')
  if (fromDefeat) $('defeat').close()
  for (const id of ['storyHelp', 'settings']) {
    const dialog = $(id)
    if (dialog.open) dialog.close()
  }
  destinationOrigin = null
  resetRestartConfirm({ focus: false })
  showMenuDialog('openStoryHelp')
}
function openSettings() {
  if (!cursor) return
  releaseGameplayInput()
  if ($('menu').open) $('menu').close()
  if ($('storyHelp').open) $('storyHelp').close()
  destinationOrigin = null
  resetRestartConfirm({ focus: false })
  syncSettingsAvailability({ focusFallback: false })
  selectSettingsTab('mouse')
  renderCastModes()
  const skin = $('settingsSkin')
  if (skin) renderSkinOptions(skin, profile.skin())
  const dialog = $('settings')
  if (!dialog.open) dialog.showModal()
  focusSoon($('settingsTabMouse'))
}
function handleDestinationClosed() {
  const origin = destinationOrigin
  destinationOrigin = null
  if (!origin) return
  if (origin.view === 'storyHelp') {
    if (app.g?.phase === 'lost') {
      defeat?.update()
      return
    }
    if (!app.g && !menuReturnLobby) return
    if (document.querySelector('dialog[open]')) return
    openStoryHelp(origin.focus)
    return
  }
  if (!app.g) return
  if (app.g.phase === 'lost') {
    defeat?.update()
    return
  }
  const target = origin.focus ? focusableElement(origin.focus) : null
  if (target) focusSoon(target)
  else if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur()
}
function openHowTo(origin = { view: 'play' }) {
  releaseGameplayInput()
  if ($('storyHelp').open) $('storyHelp').close()
  if ($('menu').open) $('menu').close()
  destinationOrigin = origin
  const dialog = $('howToPlay')
  if (!dialog.open) dialog.showModal()
  focusSoon(dialog.querySelector('form button'))
}
function openStoryFromChooser({ ending = false, focusId }) {
  releaseGameplayInput()
  if ($('storyHelp').open) $('storyHelp').close()
  if ($('menu').open) $('menu').close()
  destinationOrigin = null
  app.keys.clear()
  intro.open({
    ending,
    onClose: () => {
      if (app.g?.phase === 'lost') {
        defeat?.update()
        return
      }
      if (!app.g && !menuReturnLobby) return
      if (document.querySelector('dialog[open]')) return
      openStoryHelp(focusId)
    },
  })
}

function restartRunIdentity(g) {
  if (!g) return ''
  return [
    g.run?.id ?? '', g.seed ?? '', g.mode ?? '', g.area ?? '', g.world ?? '',
    g.frontier ?? '', g.depth ?? '', g.branch ?? '', g.outing ?? '',
    g.phase ?? '', g.wave ?? '', g.discovered ?? '', g.cleared ? 1 : 0,
  ].join('|')
}
function restartPayload(g) {
  return {
    mode: g.mode,
    ...(g.mode === 'endless' || isGreatwood(g) || isThreeWatches(g)
      ? { world: isThreeWatches(g) ? 'three-watches' : isGreatwood(g) ? 'greatwood' : g.world ?? g.area } : {}),
  }
}
function resetRestartConfirm({ focus = true } = {}) {
  restartPending = null
  const confirm = $('restartConfirm')
  const restart = $('restart')
  if (confirm) confirm.hidden = true
  if (restart) restart.hidden = false
  if (focus && $('menu').open) focusSoon(restart)
}
function showRestartConfirm() {
  if (!app.g || !app.online || ended() || restartPending) return
  restartPending = { key: restartRunIdentity(app.g) }
  $('restart').hidden = true
  $('restartConfirm').hidden = false
  focusSoon($('restartCancel'))
}
function cancelRestartIfChanged(snapshot) {
  if (!restartPending) return
  if (!snapshot || snapshot.phase === 'lost' ||
      restartRunIdentity(snapshot) !== restartPending.key) {
    resetRestartConfirm()
  }
}
function confirmRestart() {
  if (!app.g || !app.online || !restartPending || ended() ||
      restartRunIdentity(app.g) !== restartPending.key) {
    resetRestartConfirm()
    return
  }
  const payload = restartPayload(app.g)
  restartPending = null
  $('restartConfirm').hidden = true
  $('restart').hidden = false
  closeMenuStack()
  net.send('mode', null, payload)
}

function bindSettingSlider(id, outputId, apply, label) {
  const input = $(id), output = $(outputId)
  const sync = () => {
    apply(input.value)
    output.textContent = label()
  }
  input.addEventListener('input', sync)
  input.addEventListener('change', sync)
}
$('menuButton').onclick = openMenu
$('lobbyStory').onclick = () => openLobbySubview('lobbyStory', () => openStoryHelp())
$('lobbySettings').onclick = () => openLobbySubview('lobbySettings', () => openSettings())
$('menuClose').onclick = () => closeMenuStack()
$('openStoryHelp').onclick = () => openStoryHelp()
$('openSettings').onclick = openSettings
$('storyHelpBack').onclick = () => backToMenu('openStoryHelp')
$('storyHelpClose').onclick = () => closeMenuStack()
$('settingsBack').onclick = () => backToMenu('openSettings')
$('settingsClose').onclick = () => closeMenuStack()
$('menu').addEventListener('cancel', event => {
  event.preventDefault()
  if (restartPending) {
    resetRestartConfirm()
    return
  }
  closeMenuStack()
})
$('storyHelp').addEventListener('cancel', event => {
  event.preventDefault()
  backToMenu('openStoryHelp')
})
$('settings').addEventListener('cancel', event => {
  event.preventDefault()
  backToMenu('openSettings')
})
$('settings').addEventListener('close', () => {
  cursor?.cancelBindingCapture?.()
  resetSettingsProfileForm()
  const active = document.activeElement
  if (active instanceof HTMLElement && $('settings').contains(active)) active.blur()
})
for (const [key, def] of Object.entries(settingsTabs)) {
  const tab = $(def.tab)
  tab.addEventListener('click', () => {
    if (!tab.hidden) selectSettingsTab(key)
  })
}
$('settingsTabs').addEventListener('keydown', event => {
  const tab = event.target instanceof Element ? event.target.closest('[role="tab"]') : null
  if (!tab) return
  const visible = Object.entries(settingsTabs)
    .filter(([, def]) => !$(def.tab).hidden)
    .map(([key]) => key)
  const index = visible.indexOf(tab.dataset.settingsTab)
  if (index < 0) return
  let next = null
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % visible.length
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + visible.length) % visible.length
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = visible.length - 1
  else return
  event.preventDefault()
  event.stopPropagation()
  selectSettingsTab(visible[next], { focus: true })
})
$('howTo').onclick = () => openHowTo({ view: 'storyHelp', focus: 'howTo' })
$('help').onclick = () => openHowTo({ view: 'play', focus: 'help' })
help.addEventListener('close', () => handleDestinationClosed())
$('replayIntro').onclick = () => openStoryFromChooser({ focusId: 'replayIntro' })
$('replayEnding').onclick = () => openStoryFromChooser({ ending: true, focusId: 'replayEnding' })
$('replayGuide').onclick = () => {
  if (!app.g) return
  closeMenuStack()
  coach?.replay()
  toast(t('deploy.toast.guidedReset'))
}
$('journalButton').onclick = () => {
  if ($('journalButton').hidden || $('openBook').hidden) return
  $('openBook').click()
}
$('settingsNickname').addEventListener('input', () => {
  saveSettingsProfile({ commit: false })
})
$('settingsNickname').addEventListener('change', () => {
  saveSettingsProfile()
})
$('settingsNickname').addEventListener('keydown', event => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  saveSettingsProfile()
})
$('settingsSkin').addEventListener('change', () => {
  saveSettingsProfile({ skinChanged: true })
})
$('settingsProfileForm').addEventListener('submit', event => {
  event.preventDefault()
  saveSettingsProfile()
})
bindSettingSlider('cursorSensitivity', 'cursorSensitivityValue',
  value => cursor?.setSensitivity(value),
  () => cursor?.sensitivityLabel() ?? '')
bindSettingSlider('edgeSensitivity', 'edgeSensitivityValue',
  value => cursor?.setEdgeSensitivity(value),
  () => cursor?.edgeSensitivityLabel() ?? '')
bindSettingSlider('effectsVolume', 'effectsVolumeValue',
  value => soundEffects.setEffectsLevel(Number(value)),
  () => t('settings.percent', { value: Math.round(soundEffects.settings().effects * 100) }))
bindSettingSlider('ambienceVolume', 'ambienceVolumeValue',
  value => soundEffects.setAmbienceLevel(Number(value)),
  () => t('settings.percent', { value: Math.round(soundEffects.settings().ambience * 100) }))
$('soundMuted').onchange = (event) => {
  soundEffects.setMuted(event.target.checked)
}
$('releaseKeyButton').onclick = () => {
  if (!cursor) return
  cursor.cancelBindingCapture?.()
  closeMenuStack()
  cursor.bindNextReleaseKey()
}
$('cursorPriority').onclick = () => {
  cursor?.cycleAttackMovePriority()
  refreshSettings()
}
$('resetBindings').onclick = () => {
  cursor?.resetBindings(bindingRole())
  renderBindings()
}
$('restart').onclick = () => {
  if (!app.g || !app.online) return
  if (ended()) {
    closeMenuStack()
    net.send('reset')
    return
  }
  showRestartConfirm()
}
$('restartCancel').onclick = () => resetRestartConfirm()
$('restartConfirmButton').onclick = confirmRestart
$('newRun').onclick = () => {
  closeMenuStack({ focusReturn: false, reopenDefeat: false })
  openRuns()
}
$('runs').onclick = openRuns
$('pauseGame').onclick = () => {
  if (!app.g || !app.online || ended()) return
  net.send('pause', null, { paused: !app.g.paused })
}
$('returnPatrol').onclick = () => {
  if (!app.g || !app.online) return
  closeMenuStack()
  net.send('returnCamp')
}
$('startWave').onclick = () => {
  if (!app.g || !app.online) return
  if (app.g.gates && !isGreatwood(app.g) && !isThreeWatches(app.g)) {
    if (app.g.depth === 5 && !app.g.outing) return scoutDialog(app.g, net.send)
    return net.send('returnCamp')
  }
  if (app.g.light && app.g.light.location !== 'rook') bells.arm()
  net.send(ended() ? 'reset' : 'start')
}

let centerOnJoin = false
let previous = performance.now()
let doorsFlashUntil = 0
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
function builderCommandFocusSelection(selection) {
  return selection?.kind === SELECTION.WORKER
}
function render(now) {
  const dt = Math.max(0, Math.min(50, now - previous))
  previous = now
  view.advanceGuide(now, reducedMotion.matches)
  persistCamera(now)
  coach?.tick(now)
  const g = app.g, hero = app.hero, pointer = app.pointer, drag = app.drag
  const motionFrame = g ? motion.frame(now) : null
  const viewG = motionFrame?.game ?? g
  if (g) combatSounds.update(g, app.seat)
  if (g?.hero.type === 'ranger') {
    const pov = camp.controls(now, viewG?.hero)
    strategicCanvas.hidden = true
    worldCanvas.style.opacity = ''
    mapHover.hidden = true
    $('inspect').hidden = true
    if (campOverlay) campOverlay.hidden = false
    const bars = renderWorld(viewG, view, now / 1000, null, false, pov)
    if (campOverlay) drawPlayerBars(campOverlay, bars, view.w, view.h)
    if (!g.camp && now - campMinimapAt > 100) {
      campMinimapAt = now
      if (mini.width !== 480 || mini.height !== 240) {
        mini.width = 480
        mini.height = 240
      }
      minimap(mini, g, minimapFocus(g, view), app.miniView)
    }
    requestAnimationFrame(render)
    return
  }
  if (campOverlay && !campOverlay.hidden) {
    campOverlay.hidden = true
    drawPlayerBars(campOverlay, [], view.w, view.h)
  }
  const modalOpen = !!document.querySelector('dialog[open]')
  const buildingsOpen = app.menu === 'buildings'
  const activeElement = document.activeElement
  const textEntry = activeElement instanceof Element &&
    activeElement.matches('input, textarea, select, [contenteditable]')
  const focus = g && !ended() ? cursor?.focusTarget?.(app.seat, viewG) : null
  const temporaryFocus = focus?.kind === 'peek' || focus?.kind === 'center'
  const persistentFocus = focus?.kind === 'follow'
  if (focus && !modalOpen && !drag && !app.minimapDrag)
    view.focus(focus.a, focus.b)
  cursor?.frame(dt, {
    blocked: modalOpen || textEntry || buildingsOpen,
    focus: temporaryFocus,
    lock: persistentFocus,
    arrows: {
      x: (app.arrows.has('ArrowRight') ? 1 : 0) - (app.arrows.has('ArrowLeft') ? 1 : 0),
      y: (app.arrows.has('ArrowDown') ? 1 : 0) - (app.arrows.has('ArrowUp') ? 1 : 0),
    },
  })
  const overWorld = !!pointer && (!cursor || cursor.overWorld())
  if (g) {
    const pointerTile = pointer && overWorld && !modalOpen && !buildingsOpen && !ended()
      ? view.tile(...view.world(pointer.clientX, pointer.clientY), g)
      : null
    const i = drag ? null : pointerTile
    const queueHeld = app.keys.has('shift') || !!pointer?.shiftKey
    const queueHover = !app.hero && builderCommandFocusSelection(app.selection) && queueHeld
    let blueprintPreview = null
    if (isBlueprintType(g.hero?.type) && !ended() && !buildingsOpen && app.blueprint) {
      const state = app.blueprint
      const { hand, drag, copyBox, planner } = state
      // Re-pick the moving corner after camera motion.
      const tile = app.tool === 'ping' ? null : pointerTile
      extendStroke(drag, tile, g.width)
      const size = drag?.tiles?.size
      const dragEnd = drag?.endI
      // Snapshots also change moving destinations and teammates' queued plans.
      if (blueprintCache?.g !== g || blueprintCache.hand !== hand || blueprintCache.drag !== drag ||
          blueprintCache.dragEnd !== dragEnd || blueprintCache.size !== size || blueprintCache.tile !== tile ||
          blueprintCache.copyBox !== copyBox || blueprintCache.planner !== planner ||
          blueprintCache.preview !== state.preview) {
        state.preview = tile == null ? null : blueprintPreviewFor(g, state, tile)
        blueprintCache = {
          g, hand, drag, dragEnd, size, tile, copyBox,
          planner, preview: state.preview,
        }
      }
      blueprintPreview = state.preview
    } else if (blueprintCache) {
      blueprintCache = null
      app.blueprint.preview = null
    }
    let relocatePreviewState = null
    if (!app.hero && g.hero?.type === WORKER && app.tool === 'relocate' &&
        Number.isInteger(app.relocateTowerId) && !ended() && !buildingsOpen) {
      const tile = pointerTile
      if (relocateCache?.g !== g || relocateCache.tower !== app.relocateTowerId ||
          relocateCache.tile !== tile || relocateCache.phase !== g.phase ||
          relocateCache.used !== g.combatMoveUsed || relocateCache.move !== g.towerMove) {
        app.relocatePreview = tile == null ? null
          : relocatePreview(g, g.hero, app.relocateTowerId, tile)
        relocateCache = {
          g, tower: app.relocateTowerId, tile, phase: g.phase,
          used: g.combatMoveUsed, move: g.towerMove,
        }
      }
      relocatePreviewState = app.relocatePreview
    } else if (relocateCache || app.relocatePreview) {
      relocateCache = null
      app.relocatePreview = null
    }
    if (!cached || cached.i !== i || cached.g !== g || cached.tool !== app.tool || cached.type !== app.type || cached.queueHover !== queueHover || cached.version !== localeVersion()) {
      const next = app.tool === 'build' && i != null
        ? (queueHover ? planPreview(g, i, app.type, g.hero) : preview(g, i, app.type, g.hero))
        : null
      const info = typeof next === 'string' ? reasonText(next, next)
        : next?.warning ? reasonText(next.warning, next.warning)
        : i != null && !hero && g.area !== 'ruins' ? inspectTip(g, i) : null
      $('inspect').hidden = !info
      if (info) renderInspect($('inspect'), info)
      cached = { g, i, tool: app.tool, type: app.type, queueHover, version: localeVersion(), next: Array.isArray(next) ? next : g.next }
    }
    // Throttle ambient animation while the overhead camera is still.
    const frame = [
      localeVersion(),
      cached,
      hero && pointer && overWorld,
      app.selection.kind,
      app.selected,
      app.menu,
      app.marquee,
      app.localOrder,
      app.enemyId,
      app.grid,
      blueprintPreview,
      relocatePreviewState,
      view.a,
      view.b,
      view.angle,
      view.tilt,
      view.z,
      view.w,
      view.h,
      app.miniView.angle,
      app.miniView.tilt,
      app.miniView.zoom,
      app.miniView.panX,
      app.miniView.panY,
      motionFrame?.active ? now : null,
      Math.floor(now / 60),
    ]
    if (frame.some((value, j) => value !== lastFrame?.[j])) {
      draw(
        map,
        viewG,
        i,
        app.tool,
        cached.next,
        view,
        (!hero || app.grid),
        app.type,
        app.selected,
        app.enemyId,
        hero && pointer && overWorld ? view.world(pointer.clientX, pointer.clientY) : null,
        app.selection,
        app.marquee,
        app.localOrder,
        blueprintPreview ??
          (relocatePreviewState ? { kind: 'relocate', relocate: relocatePreviewState } : null),
      )
      journal.position()
      if (mini.width !== 480 || mini.height !== 240) {
        mini.width = 480
        mini.height = 240
      }
      minimap(mini, viewG, minimapFocus(viewG, view), app.miniView)
      lastFrame = frame
    }
  }
  updateMapHover()
  requestAnimationFrame(render)
}
function updateMapHover() {
  const g = app.g, pointer = app.pointer
  if (!g || !pointer || (cursor && !cursor.overWorld()) || g.hero.type === 'ranger' ||
      document.querySelector('dialog[open]') || view.overviewMix() < 1) {
    mapHover.hidden = true
    return
  }
  const point = view.surfacePoint(...view.world(pointer.clientX, pointer.clientY), g)
  const [u, v] = point
  if (worldCell(g, u, v) == null) {
    mapHover.hidden = true
    return
  }
  const region = worldRegion(g, [u, v])
  const entry = g.routeVersion ? rules.journal[region.depth - 1] : null
  const name = entry ? content('journal', entry.id, 'title', entry.title) : areas[region.area] ?? region.area
  const text = g.mode === 'journey'
    ? t('deploy.mapHover.journey', { depth: region.depth, name })
    : g.mode === 'endless' && g.area
      ? t('deploy.mapHover.endless', { name })
      : t('deploy.mapHover.other', { mode: modeNames[g.mode] ?? g.mode, name })
  if (mapHover.textContent !== text) mapHover.textContent = text
  mapHover.hidden = false
  const w = mapHover.offsetWidth, h = mapHover.offsetHeight
  mapHover.style.left = Math.max(8, Math.min(innerWidth - w - 8, pointer.clientX + 16)) + 'px'
  mapHover.style.top = Math.max(8, Math.min(innerHeight - h - 8, pointer.clientY + 16)) + 'px'
}

let pendingCatalog = null
function applyCatalog(data) {
  configure(data)
  app.type = 0
  cached = null
  hud.refreshCatalog()
}
function handleCatalog(data) {
  pendingCatalog = data
}
function handleSession() {
  motion.reset()
  resetView()
  cursor?.clearTransient('session')
  combatSounds.reset()
  soundTracker.reset()
  soundEffects.resetPlayback()
  app.hero = centerOnJoin = false
  app.tool = null
  app.selection = noneSelection()
}
function handleSnapshot(snapshot) {
  if (snapshot.run?.active === false) {
    motion.reset()
    cancelRestartIfChanged(snapshot)
    if (lobby?.isOpen()) lobby.close()
    room.update(snapshot)
    return
  }
  cancelRestartIfChanged(snapshot)
  room?.close()
  if (lobby?.isOpen()) lobby.close()
  if (pendingCatalog) {
    const data = pendingCatalog
    pendingCatalog = null
    applyCatalog(data)
  }
  const journey = snapshot.mode === 'journey'
  if ((isGreatwood(snapshot) || isThreeWatches(snapshot)) && $('roads').open) $('roads').close()
  $('returnPatrol').hidden = !(isGreatwood(snapshot) || isThreeWatches(snapshot)) || snapshot.mode !== 'journey'
  $('replayEnding').hidden = !snapshot.gates || isGreatwood(snapshot) || isThreeWatches(snapshot)
  view.setFrontier(snapshot.width / W, fieldMargin(snapshot), boardHeight(snapshot))
  const mine = snapshot.party.find(p => p.player === app.seat)
  if (mine?.skipped && mine.skipped !== app.g?.hero.skipped) {
    toast(t('deploy.toast.skipped', { reason: reasonText(mine.reasonCode ?? mine.reason, mine.reason) }))
    soundTracker.actionRejected('order', {}, mine.reason)
  }
  snapshot.hero = mine ?? { active: false, respawn: 0, type: 0 }
  motion.push(snapshot, performance.now())
  soundTracker.update(snapshot, { seat: app.seat })
  const previous = app.g
  const restored = !previous && savedCamera?.scope === cameraScope(snapshot) ? savedCamera : null
  if (isRoundStart(previous, snapshot)) combatAudio.roundStart()
  if (!previous || previous.hero.type !== snapshot.hero.type || previous.area !== snapshot.area) {
    soundEffects.loadForRole(snapshot.hero.type === 'ranger' ? 'ranger'
      : isBuilderType(snapshot.hero.type) ? 'builder' : 'hero')
    soundEffects.loadForArea(snapshot.area)
  }
  const ambience = snapshot.phase === 'play' ? null
    : (snapshot.area === 'camp' || snapshot.camp || snapshot.mode === 'camp') ? 'camp' : 'wind'
  soundEffects.setAmbience(ambience)
  if (snapshot.camp || previous?.camp || mine?.type === 'ranger' || previous?.hero.type === 'ranger') {
    if (!!previous?.camp !== !!snapshot.camp) resetView()
    app.g = snapshot
    if (mine?.type === 'ranger') cursor?.release('ranger')
    if (previous && previous.hero.type !== snapshot.hero.type) cursor?.clearTransient('role')
    notices.update()
    camp.update()
    overview?.update()
    if (mine?.type === 'ranger' || (snapshot.camp && snapshot.camp.winner !== null)) {
      const wasRanger = previous?.hero.type === 'ranger'
      const keepDraft = !snapshot.camp && snapshot.phase !== 'lost' &&
        (mine?.respawn || (draft.open && wasRanger && !previous?.hero.respawn))
      if (keepDraft) {
        if (!draft.open && !previous?.hero.respawn) draft.showModal()
        drafting()
      } else draft.close()
      defeat?.update()
      if (mine?.type === 'ranger') {
        strategicCanvas.hidden = true
        worldCanvas.style.opacity = ''
        mapHover.hidden = true
      }
      app.hero = false
      app.tool = null
      if (mine?.type === 'ranger') {
        app.selection = noneSelection()
        app.enemyId = null
      }
      if ($('settings').open && (!previous || previous.hero.type !== snapshot.hero.type ||
          previous.hero.player !== mine?.player)) refreshOpenSettingsForRole()
      hud.update()
      restoreCamera(restored)
      if (journey && !snapshot.gates) playJourneyIntro(snapshot.mode)
      return
    }
  }
  const changed = !!previous?.camp !== !!snapshot.camp || previous?.camp?.winner != null || !previous || previous.seed !== snapshot.seed || previous.mode !== snapshot.mode || previous.area !== snapshot.area || previous.world !== snapshot.world || previous.frontier !== snapshot.frontier || previous.branch !== snapshot.branch ||
    previous.hero.player !== mine?.player || previous.hero.type !== snapshot.hero.type || (ended() && snapshot.phase === 'plan')
  const roleChanged = !!previous && (previous.hero.player !== mine?.player || previous.hero.type !== snapshot.hero.type)
  if (roleChanged) cursor?.clearTransient('role')
  app.hero = !!mine && !isBuilderType(mine.type)
  app.selection = reconcileSelection(app.selection, snapshot, app.seat)
  if (roleChanged || !previous) {
    if (mine?.type === WORKER) app.selection = workerSelection(app.seat)
    else if (mine?.type === BLUEPRINT) app.selection = noneSelection()
    else if (roleChanged) app.selection = noneSelection()
  }
  if (previous && snapshot.epoch !== previous.epoch) {
    if (app.blueprint.undo) app.blueprint.undo = null
    if (app.blueprint.redo) app.blueprint.redo = null
  }
  app.enemyId = app.selection.kind === SELECTION.INSPECT ? app.selection.inspectId : null
  if (changed || (!previous?.hero.respawn && mine?.respawn)) {
    app.tool = app.hero ? 'move' : null
    app.menu = null
    centerOnJoin = !!mine && (!previous || previous.hero.player !== mine.player || previous.hero.type !== mine.type)
    if (mine && !mine.respawn) draft.close()
    else if (snapshot.phase !== 'lost' && !draft.open) draft.showModal()
  }
  if (previous?.hero.respawn && mine && !mine.respawn) {
    draft.close()
    centerOnJoin = !!mine
  }
  if (snapshot.phase === 'lost') {
    draft.close()
  }
  if (!previous || previous.branch !== snapshot.branch) {
    if (isGreatwood(snapshot)) {
      if (snapshot.greatwood?.phase === 'opening' && snapshot.hero?.i != null)
        focus(snapshot.hero.i, snapshot)
      else focus(sectorEnd(snapshot), snapshot)
    } else if (isThreeWatches(snapshot)) {
      focus(sectorEnd(snapshot), snapshot)
      view.zoom(Math.min(1.7, Math.max(0.75, view.w / 1250)))
    }
    else focus(sectorStart(snapshot, snapshot.depth) + (snapshot.gates && snapshot.depth === 5 ? 31 : 20), snapshot)
  }
  if (snapshot.gates && previous && !previous.gates) {
    bells.answer()
    doorsFlashUntil = performance.now() + 4000
  }
  if (snapshot.light && snapshot.light.location !== 'rook' && previous?.phase === 'plan' && snapshot.phase === 'play') bells.stroke()
  if ($('roads').open) {
    if (!snapshot.gates || snapshot.outing || isGreatwood(snapshot) || isThreeWatches(snapshot)) $('roads').close()
    else if (JSON.stringify(previous?.gates) !== JSON.stringify(snapshot.gates)) scoutDialog(snapshot, net.send)
  }
  if (snapshot.gates && snapshot.depth === 5 && !isGreatwood(snapshot) && !isThreeWatches(snapshot) && (snapshot.depth !== previous?.depth || snapshot.outing !== previous?.outing))
    view.focus(regionX(5, snapshot.frontier, snapshot) + 31, snapshot.outing === 'west' ? 3 : snapshot.outing ? 17 : 10)
  if (snapshot.camp) {
    if (changed) {
      view.focus((sectorWidth(snapshot) - 1) / 2, 10)
      view.zoom(Math.min(1.7, Math.max(0.75, view.w / 1250)))
    }
  } else if (previous && journey && snapshot.frontier > previous.frontier) {
    const [u, v] = view.ground(view.a, view.b)
    view.focus(u + snapshot.width - previous.width, v)
    toast(t('deploy.toast.newLand'))
  } else if (previous && previous.phase === 'lost' && journey) {
    toast(t('deploy.toast.returned', {
      area: areaName(snapshot) ?? areas[snapshot.area],
      frontier: snapshot.frontier,
    }))
  } else if (previous && previous.phase === 'play' && snapshot.phase === 'plan') {
    if (app.hero) app.tool = 'move'
    toast(isThreeWatches(snapshot)
      ? t(snapshot.threeWatches?.secured ? 'deploy.toast.threeWatchesSecured' : 'deploy.toast.greatwoodCleared')
      : isGreatwood(snapshot)
      ? t(snapshot.greatwood?.secured ? 'deploy.toast.greatwoodSecured' : 'deploy.toast.greatwoodCleared')
      : snapshot.light
        ? t(snapshot.gates ? 'deploy.toast.roadsOpen' : 'deploy.toast.lightPlan')
        : t('deploy.toast.waveCleared'))
  } else if (previous && previous.phase === 'plan' && snapshot.phase === 'play') {
    toast(t(snapshot.area === 'ruins' ? 'deploy.toast.siegeStarted' : 'deploy.toast.waveStarted'))
  }
  if (mine && previous?.hero.player === mine.player && (mine.level ?? 1) > (previous.hero.level ?? 1))
    toast(t('deploy.toast.levelUp', { level: mine.level }))
  const found = snapshot.exploration?.found ?? []
  const oldFound = previous?.exploration?.found ?? []
  if (found.length > oldFound.length && previous?.seed === snapshot.seed) {
    for (const entry of found.slice(oldFound.length)) {
      const treasure = rules.exploration?.treasures?.[entry.treasure]
      if (treasure) {
        const name = content('exploration', entry.treasure, 'name', treasure.name)
        toast(treasure.kind === 'item'
          ? t('deploy.toast.foundItem', { name })
          : t('deploy.toast.foundTreasure', { name, text: content('exploration', entry.treasure, 'text', treasure.text) }))
      }
    }
  }
  app.g = snapshot
  if ($('settings').open && (roleChanged || !previous)) refreshOpenSettingsForRole()
  notices.update()
  if (centerOnJoin) {
    if (app.g.hero.active) recenter()
    centerOnJoin = false
  }
  // Show the next machine once, then leave the camera free during play.
  const objective = planningFocus(snapshot, previous)
  if (objective) {
    view.focus(objective.a, objective.b)
    view.zoom(Math.min(view.z, view.w < 600 ? 1.4 : 1.7))
  }
  hud.update()
  overview?.update()
  journal.update(previous)
  defeat?.update()
  if (journey && snapshot.gates) {
    if (previous?.seed === snapshot.seed && !previous.gates) intro.open({ ending: true })
  } else if (journey) playJourneyIntro(snapshot.mode)
  coach?.update(true)
  restoreCamera(restored)
}
function handleError() {
  app.online = false
  app.keys.clear()
  resetRestartConfirm({ focus: false })
  cursor?.clearTransient('disconnect')
  room?.offline()
  if (!app.g) return
  overview?.update()
  if (app.g.hero.type === 'ranger') camp.update()
  hud.update()
  defeat?.update()
}
function handleDeleted(message) {
  clearRunState()
  lobby?.open({ message: message || t('deploy.toast.runDeleted') })
}

function togglePing() {
  const g = app.g
  if (!g || ended() || !app.online) return
  if (g.hero.type === 'ranger') return camp.togglePing?.()
  app.tool = app.tool === 'ping' ? (app.hero ? 'move' : null) : 'ping'
  if (app.tool === 'ping') toast(t('deploy.toast.pingArmed'))
  hud.update()
}
const profile = createProfile()
renderSkinOptions($('settingsSkin'), profile.skin())
createChat(app, profile)
const net = createNet(app, {
  onWarning: (msg) => toast(translateServerMessage(msg)),
  onCatalog: handleCatalog,
  onSession: handleSession,
  onSnapshot: handleSnapshot,
  onDeleted: handleDeleted,
  onReplaced: () => leaveToLobby(t('deploy.toast.seatReplaced')),
  onError: handleError,
  onAction: result => soundTracker.handleActionResult(result),
  toast,
}, assets, () => profile.nickname(), () => profile.skin())
const intro = createIntro({
  version: assets,
  masterMuted: soundEffects.isMuted,
  unmuteMaster() {
    soundEffects.setMuted(false)
  },
})
if (typeof MutationObserver === 'function' && $('storyIntro')) {
  const storyDialog = $('storyIntro')
  const syncStoryAudio = () => soundEffects.yieldToStory(storyDialog.open)
  new MutationObserver(syncStoryAudio).observe(storyDialog, { attributes: true, attributeFilter: ['open'] })
  syncStoryAudio()
}
function playJourneyIntro(mode, onClose = null) {
  if (mode !== 'journey' || intro.isOpen() || intro.seen()) return false
  app.keys.clear()
  intro.open(onClose ? { onClose } : {})
  return true
}
overview = createOverview(app, toast)
notices = createNoticeFeed(app)
room = createRoom(app, {
  send: net.send,
  onLeave: openRuns,
  beforeStart: (start, snapshot) => {
    const go = () => { if (!app.g) start() }
    if (snapshot?.gates || !playJourneyIntro(snapshot?.mode, go)) go()
  },
})
const journal = createJournal(app, view, net.send, toast, {
  onOpen: (source) => {
    const fromStoryHelp = source !== 'auto' && $('storyHelp').open
    const launchFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement : null
    destinationOrigin = fromStoryHelp
      ? { view: 'storyHelp', focus: 'openBook' }
      : { view: 'play', focus: launchFocus }
    if (fromStoryHelp) $('storyHelp').close()
    releaseGameplayInput()
  },
  onClose: () => handleDestinationClosed(),
})
coach = createCoach(app, { toast })
const camp = createCamp(app, net.send, { toast })
const { draft, drafting, openDraft } = createDraft(app, {
  send: net.send,
  onDeploy: type => { if (type === 'ranger') camp.requestCapture() },
})
const itemDrag = createItemDrag({ app, view, send: net.send, toast })
const hud = createHud(app, { send: net.send, toast, help, draft, drafting, openDraft, togglePing, itemDrag, reject: rejectAudio })
defeat = createDefeat(app, { send: net.send, openMenu })
cursor = createInput(app, {
  view,
  hitRuin: renderWorld.hitRuin,
  send: net.send,
  update: hud.update,
  deselect: hud.deselect,
  manageTowers: hud.manageTowers,
  selectItem: hud.selectItem,
  useItem: hud.useItem,
  toast,
  reject: rejectAudio,
  focus,
  fit,
  togglePing,
  openMenu,
  openDraft,
})
app.bindingLabel = (role, id) => cursor.bindingLabel(role, id)
hud.setupSkillSlots()
lobby = createLobby({
  profile,
  onJoin: (runId) => {
    clearRunState()
    net.connect(runId)
  },
})
renderLanguageButtons($('settingsLanguage'))
function refreshLanguageUi() {
  refreshSettings()
  if ($('settings').open) {
    syncSettingsAvailability()
    if (activeSettingsTab === 'keys') renderBindings()
    if (activeSettingsTab === 'hero') renderCastModes()
  }
  const skin = $('settingsSkin')
  if (skin) {
    const hadFocus = document.activeElement === skin
    renderSkinOptions(skin, skin.value || profile.skin())
    if (hadFocus) focusSoon(skin)
  }
  lobby?.refreshLanguage?.()
  room?.refreshLanguage?.()
  profile.refreshLanguage?.()
  notices?.update()
  intro?.refreshLanguage?.()
  coach?.refreshLanguage?.()
  camp?.refreshLanguage?.()
  if (app.g) {
    hud?.refreshLanguage?.()
    journal?.refreshLanguage?.()
    defeat?.refreshLanguage?.()
    drafting()
    overview?.update()
  }
}
onLanguageChange(refreshLanguageUi)
function boot() {
  const start = () => {
    if (!net.resume()) lobby.open()
  }
  if (!profile.current()) profile.open({ optional: false, onDone: start })
  else start()
}
requestAnimationFrame(render)
if (restoreLanguage()) {
  languageReady = true
  boot()
} else {
  languageGate = setupLanguageGate($('languageChooser'), {
    onReady: () => {
      languageReady = true
      boot()
    },
  })
  languageGate.open()
}
