import { cell, x, y, sectorStart, sectorEnd, regionX } from './world.js'
import {
  configure, rules, waves, currentWave, waveSize, heroStats, skill, skillDef, skillRank, levelOf,
  xpForLevel, xpScale, expectedLevel, laneGoldScale,
} from './config.js'
import { choices, towerDescription, inspect, skillLabel } from './choices.js'
import { allowance, towerTotals, preview, W, H, START, END } from './game.js'
import { draw, minimap } from './art.js'
import { camera, width, height, ground, pickEnemy, minimapTransform } from './camera.js'
const assets = new URL(import.meta.url).searchParams.get('v')
const $ = (id) => document.getElementById(id)
const map = $('map'),
  mini = $('mini'),
  strip = $('route'),
  help = document.querySelector('dialog')
const view = camera(innerWidth, innerHeight)
let type = 0
let g,
  tool = null,
  selected = [],
  timer,
  online = false,
  grid = true
let pointer,
  drag,
  reopenDraft = false,
  previous = performance.now()
const arrows = new Set()
function resize() {
  map.width = view.w = innerWidth
  map.height = view.h = innerHeight
}
resize()
window.onresize = resize
// Start 50° above the ground, 15° off a side view of the lane.
view.rotate(-Math.PI / 6, 50 * Math.PI / 180)
view.z = Math.min(2.5, Math.max(1.35, innerWidth / 565))
view.move(...view.center(START + Math.min(7, Math.floor(innerWidth / view.z / 74))))
$('help').onclick = () => {
  if (g?.paused) return
  keys.clear()
  help.showModal()
}
const modeNames = { journey: 'Journey', ravine: 'Ravine ∞', forest: 'Defense ∞', ruins: 'Ruins ∞' }
function openRuns() {
  if (g?.paused) return
  keys.clear()
  $('modes').showModal()
}
$('menuButton').onclick = () => {
  if (!g || g.paused) return
  keys.clear()
  $('menu').showModal()
}
$('restart').onclick = () => {
  if (!g) return
  $('menu').close()
  if (ended()) send('reset')
  else send('mode', null, { mode: g.mode })
}
$('newRun').onclick = () => {
  $('menu').close()
  openRuns()
}
$('howTo').onclick = () => {
  $('menu').close()
  $('help').click()
}
$('menu').addEventListener('close', () => {
  if (g && !g.paused && g.reward && !draft.open && !help.open && !$('modes').open) openDraft()
})
for (const button of $('modes').querySelectorAll('[data-mode]')) {
  button.onclick = () => {
    $('modes').close()
    send('mode', null, { mode: button.dataset.mode })
  }
}
function toast(msg) {
  clearTimeout(timer)
  $('toast').hidden = false
  $('toast').textContent = msg
  timer = setTimeout(() => ($('toast').hidden = true), 1600)
}
const ended = () => g.phase === 'lost'
function focus(i, area = g) {
  view.focus(x(i, area.width), y(i, area.width))
  view.zoom(Math.max(1.7, view.z))
}
function fit() {
  view.focus((g.width - 1) / 2, (H - 1) / 2)
  view.zoom(view.fitScale())
}
let token,
  hero = false

const keys = new Set()
function resetView() {
  keys.clear()
  selected = []
  $('tooltip').hidden = true
  $('inspect').hidden = true
  arrows.clear()
  pointer = drag = null
  lastFrame = null
}
function homeTile(g) {
  return sectorEnd(g) - 2
}
function recenter() {
  if (g.hero.respawn) return focus(homeTile(g))
  view.focus(g.hero.a, g.hero.b)
  view.zoom(Math.max(view.z, 2.4))
}
let seat, draftKey
const draft = $('deploy')
const areas = { forest: 'Mosswood Pass', ruins: 'The Sunken Road', ravine: 'The Ravine' }
const objectives = {
  forest: 'Shape the maze. Keep a route open from the violet portal to the keep.',
  ruins: 'Escort teal creeps. Break both red towers, then the nexus. Builders have just two gold pads.',
  ravine: 'Raiders stay on the road. Build on the grassy ridges on either side.',
}
const relics = [
  ['Clockwork', 'Construction speed +50%'],
  ['Quickdraw', 'Basic attacks take one tick less'],
  ['Treasury', '+20 gold now and each new frontier'],
]
function drafting() {
  if (!draft.open) return
  const h = g.hero, wait = Math.ceil(h.respawn / 20)
  $('chapter').textContent = modeNames[g.mode] + (g.mode === 'journey' ? '  /  Frontier ' + g.frontier : '') + '  /  ' +
    (g.reward ? 'Team relic' : wait ? 'Returning in ' + wait + 's' : 'Deployment')
  $('zone').textContent = g.reward ? 'Choose a relic' : areas[g.area]
  $('objective').textContent = g.reward ? 'The first choice applies to everyone for the rest of the run.'
    : g.cleared ? 'Frontier secured. Maintain your defenses or prepare for the road ahead.' : objectives[g.area]
  $('deployHint').textContent = g.reward ? 'Bonuses stack across the whole map.' : wait
    ? heroStats(h).name + ' reserved · Pick another role or wait to return.'
    : 'One of each hero · Unlimited builders · Shared gold'
  $('watch').textContent = h.active || g.reward ? 'Close' : 'Watch'
  $('watch').hidden = g.reward
  const key = JSON.stringify([seat, g.reward, g.relics, g.party.map(p => [p.player, p.type]), rules.loadouts.heroes])
  if (draftKey === key) return
  draftKey = key
  const list = $('roster')
  list.replaceChildren()
  function card(name, detail, color, label, action) {
    const button = document.createElement('button')
    button.disabled = !action || g.paused
    button.style.setProperty('--accent', color)
    for (const [tag, value] of [['strong', name], ['span', label], ['small', detail]]) {
      const el = document.createElement(tag)
      el.textContent = value
      button.append(el)
    }
    button.onclick = action
    list.append(button)
  }
  if (g.reward) {
    relics.forEach(([name, desc], slot) => card(name, desc, '#ffce80', '×' + g.relics[slot],
      () => send('relic', null, { slot })))
    return
  }
  for (const [index, stats] of [rules.loadouts.builder, ...rules.loadouts.heroes].entries()) {
    const type = index - 1
    const mine = h.active && type === h.type
    const taken = type !== -1 && g.party.some(p => p.type === type && p.player !== seat)
    const detail = stats.hp + ' HP · ' + (type === -1 ? 'Build, upgrade and repair' :
      stats.range + ' range · ' + stats.skills.slice(0, 2).map(id => rules.loadouts.skills[id].name).join(' / '))
    card(stats.name, detail, stats.color, taken ? 'Taken' : mine ? 'Yours' : type === -1 ? '∞' : 'Open',
      taken ? null : () => {
        if (mine) draft.close()
        else send('deploy', null, { type })
      })
  }
}
function openDraft() {
  if (g?.paused) return
  if (!draft.open) draft.showModal()
  drafting()
}
$('watch').onclick = () => {
  if (!g?.reward) draft.close()
}
draft.addEventListener('cancel', (e) => {
  if (g?.reward) e.preventDefault()
})
$('runs').onclick = openRuns
$('role').onclick = () => {
  if (g?.paused || g?.reward) return
  if (g.hero.active && !g.hero.respawn) return send('redeploy')
  openDraft()
}
const skillIcons = {
  bolt: '<path fill="#80ffeb" d="M1 22L14 7l-4-1L23 1l-5 13-1-5z"/><path fill="#fff" d="M3 19L21 3 6 19z"/>',
  burst: '<circle cx="12" cy="12" r="9" stroke="#ad8cff" stroke-width="2" fill="#573e94"/><path fill="#ffe5ff" d="M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/>',
  slam: '<path fill="#ff9858" d="M1 20l5-12 3 7 4-13 3 12 4-6 3 12z"/><path fill="#fff5aa" d="M7 20l6-9 4 9z"/>',
  eclipse: '<circle cx="12" cy="12" r="10" fill="#ffd47a"/><circle cx="15" cy="9" r="8" fill="#543362"/>',
  dash: '<path fill="#7fe9ff" d="M2 4l8 8-8 8v-5l4-3-4-3z"/><path fill="#fff" d="M12 4l8 8-8 8v-5l4-3-4-3z"/>',
  well: '<circle cx="12" cy="12" r="10" fill="#2c1d46" stroke="#b58cff" stroke-width="2"/><path fill="none" stroke="#e8d0ff" stroke-width="2.2" d="M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4"/><circle cx="12" cy="12" r="2.2" fill="#fff"/>',
  hex: '<path fill="#6a3ca6" d="M12 1l10 11-10 11L2 12z"/><path fill="#ffe5ff" d="M12 6l5 6-5 6-5-6z"/><circle cx="12" cy="12" r="2" fill="#4a2178"/>',
  storm: '<path fill="#ffb86b" d="M5 1l3 5H6l1 7-4-9h2zM12 0l3 5h-2l1 9-4-10h2zM19 1l3 5h-2l1 7-4-9h2z"/><path fill="#fff3b0" d="M4 18h16l-2 5H6z"/>',
  hook: '<path fill="none" stroke="#a9ffb8" stroke-width="3" stroke-linecap="round" d="M6 3v9a6 6 0 0 0 12 0v-2"/><path fill="#e6ffe8" d="M10 3h8l-4 6z"/>',
  shield: '<path fill="#9ad7ff" stroke="#fff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#2f5f8c" d="M12 5l5 2v4c0 3-2 5-5 7z"/>',
  star: '<circle cx="12" cy="12" r="9" fill="#1d1533" stroke="#c7a5ff" stroke-width="2"/><path fill="#fff" d="M12 5l1.8 5.2L19 12l-5.2 1.8L12 19l-1.8-5.2L5 12l5.2-1.8z"/>',
  shatter: '<circle cx="12" cy="12" r="3.4" fill="#fff3b0"/><path fill="#ff9858" d="M12 0l3 7-3-2-3 2zM12 24l3-7-3 2-3-2zM0 12l7-3-2 3 2 3zM24 12l-7-3 2 3-2 3z"/>',
}
const actionKeys = 'qwer'
const heroShortcuts = {
  s: () => focus(sectorStart(g) + 15),
  d: () => focus(sectorEnd(g)),
  f: fit,
  y: () => view.zoom(view.z / 1.25),
  x: () => view.zoom(view.z * 1.25),
  c: () => (grid = !grid),
  v: deselect,
}
for (const [slot, key] of [...actionKeys].entries()) {
  const wrap = document.createElement('div')
  wrap.className = 'skill-slot'
  const button = document.createElement('button')
  button.id = 'cast' + slot
  button.className = 'cast'
  button.innerHTML =
    '<svg viewBox="0 0 24 24">' +
    skillIcons.bolt +
    '</svg><kbd>' +
    key.toUpperCase() +
    '</kbd><span class="rank"></span><span class="charge"></span>'
  button.onclick = () => {
    if (button.disabled) return
    tool = slot
    update()
  }
  const showTip = () => {
    if (!g?.hero) return
    $('tooltip').hidden = false
    $('tooltip').textContent = skillLabel(g.hero, slot)
  }
  wrap.onpointerenter = showTip
  wrap.onpointerleave = () => ($('tooltip').hidden = true)
  const learn = document.createElement('button')
  learn.id = 'learn' + slot
  learn.className = 'learn'
  learn.hidden = true
  learn.textContent = '+'
  learn.onclick = () => send('learn', null, { slot })
  wrap.append(button, learn)
  $('tools').append(wrap)
}
const towerIcons = {
  deck: '<path fill="#815332" d="M3 8h18v14h-4V12H7v10H3z"/><path fill="currentColor" d="M1 7l11-6 11 6v3H1z"/><path stroke="#ffda91" stroke-width="2" d="M8 14h8m-8 4h8m-8 4h8"/>',
  rune: '<path fill="currentColor" d="M13 1Q15 7 19 10L20 6Q26 23 12 23Q0 22 5 10L8 13Q13 8 13 1"/><path fill="#fff2a1" d="M13 11Q23 22 12 22Q6 21 13 11"/>',
  solid:
    '<path fill="currentColor" d="M12 0l8 9-8 12L4 9z"/><path fill="#dcffff" d="M12 0v9H4z"/><path fill="#32516b" d="M20 9h-8v12z"/><path fill="#d2a266" d="M4 20h16v3H4z"/>',
}
function towerButtons() {
  $('towers').replaceChildren()
  Array.from(actionKeys).forEach((letter, index) => {
    const tower = rules.towers[index]
    const button = document.createElement('button')
    const key = letter.toUpperCase()
    if (!tower) {
      button.disabled = true
      button.className = 'empty'
      button.innerHTML = '<kbd>' + key + '</kbd>'
      $('towers').append(button)
      return
    }
    button.setAttribute('aria-label', towerDescription(index) + ' (' + key + ')')
    button.innerHTML =
      '<svg viewBox="0 0 24 24">' +
      towerIcons[tower.structure] +
      '</svg><kbd>' +
      key +
      '</kbd><small>' +
      tower.levels[0].cost +
      'g</small>'
    button.style.color = tower.color
    button.onclick = () => select(index)
    button.onpointerenter = () => {
      $('tooltip').textContent = towerDescription(index)
      $('tooltip').hidden = false
    }
    button.onpointerleave = () => ($('tooltip').hidden = true)
    $('towers').append(button)
  })
}
function deselect() {
  selected = []
  tool = hero ? 'move' : null
  update()
}
for (const kind of ['upgrade', 'sell']) {
  $(kind).onclick = () => send(kind, null, { selection: selected.map((t) => [t.i, t.type, t.level]) })
}
function select(index) {
  if (!g || ended() || g.paused || hero) return
  if (rules.towers[index]) {
    type = index
    tool = 'build'
    selected = []
  }
  update()
}
function equip() {
  if (!g || !hero || g.paused) return
  if (g.phase !== 'plan') return toast('Choose item before combat')
  send('equip', null, { type: (g.hero.item + 1) % rules.loadouts.items.length })
}
function updateBattle(g) {
  const playing = g.phase === 'play'
  const lane = g.area === 'ruins'
  $('hearts').textContent = '/' + (lane ? rules.wave.lane.nexusHP : rules.wave.hearts)
  $('hp').parentElement.title = lane ? 'Allied nexus' : 'Keep health'
  const bounty = g.area === 'ruins' ? laneGoldScale(g) : 1
  $('gold').parentElement.title = bounty < 1
    ? 'Shared gold · Ruins kill bounty is at ' + Math.round(bounty * 100) + '%'
    : 'Shared gold'
  $('players').textContent = online
    ? g.players + ' player' + (g.players === 1 ? '' : 's')
    : 'Reconnecting…'
  const sector = g.mode === 'journey' ? g.frontier : 1
  const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
  $('hp').textContent = lane ? nexus?.hp ?? 0 : g.hp
  const wave = currentWave(g)
  $('phase').textContent = ended() ? 'Defeat' : lane ? 'Sunken Road' : g.area === 'ravine' && wave === waves(g)[0] ? 'The Ravine' : wave.name
  const threats = []
  const rook = g.units.find(u => u.type === 'champion' && u.hp > 0)
  if (g.paused) threats.push('Paused · Resume to continue')
  else if (lane && !ended()) {
    if (!g.party.length && !g.hero.active) threats.push('Paused · H to deploy')
    else if (!playing) threats.push('Escort teal creeps · Right-click red towers, then the nexus')
    else if (rook?.state === 'recall') threats.push('Rook is recalling · Push the lane')
    else if (rook?.state === 'retreat') threats.push('Rook is retreating · Siege the tower')
    else if (g.units.some(u => u.type === 'guard')) threats.push('Armored vanguard · Stop the push')
    else if (g.reviveAt > g.tick) threats.push('Rook returns in ' + Math.ceil((g.reviveAt - g.tick) / 20) + 's')
  } else if (g.area === 'ravine' && !playing && !ended()) {
    threats.push('Fixed road · Build on the ridges')
  } else if (g.area === 'forest' && !playing && !ended()) {
    threats.push(g.mode === 'journey' ? 'Defend the keep · The portal opens after wave ' + waves(g).length : 'Endless defense · Keep a path open')
  }
  $('threats').textContent = [...new Set(threats)].join('    /    ')
  const left = waveSize(g) - g.spawned + g.units.length
  const towersLeft = g.units.filter(u => u.structure === 'Tower').length
  const planning = g.phase === 'plan' && !g.cleared && !ended()
  const timer = Math.max(0, Math.ceil((g.countdown ?? 0) / 20))
  const label = 'Wave ' + (g.wave + 1) + (['forest', 'ravine'].includes(g.mode) ? '' : '/' + waves(g).length)
  if (g.reward) $('count').textContent = 'Choose a relic'
  else if (lane) {
    const structures = towersLeft ? towersLeft + (towersLeft === 1 ? ' tower left' : ' towers left') : 'Nexus exposed'
    $('count').textContent = (planning ? 'Siege starts in ' + timer + 's · ' : '') + structures
  } else $('count').textContent = planning ? label + ' · starts in ' + timer + 's' : label + ' · ' + left + ' left'
  $('pause').disabled = !online
  $('pause').title = ended()
    ? g.mode === 'journey' ? 'Retry from the last revealed area' : 'Start a fresh run'
    : g.paused ? 'Resume the game for everyone' : 'Pause the game for everyone'
  $('pause').textContent = ended() ? 'Play again' : g.paused ? 'Resume' : 'Pause'
}
function update() {
  if (!g) return
  choices(g, hero, equip)
  const playing = g.phase === 'play'
  drafting()
  if (g.paused) {
    if (draft.open) {
      reopenDraft = true
      draft.close()
    }
    if ($('modes').open) $('modes').close()
    if ($('menu').open) $('menu').close()
    if (help.open) help.close()
  } else if (reopenDraft) {
    reopenDraft = false
    if (!ended() && (!g.hero.active || g.hero.respawn || g.reward)) openDraft()
  }
  $('paused').hidden = !g.paused
  if (g.reward && !g.paused && !draft.open && !help.open && !$('modes').open && !$('menu').open) openDraft()
  $('menuButton').disabled = !online || g.paused
  $('help').disabled = g.paused
  $('menuButton').title = g.relics.map((n, i) => n ? relics[i][0] + ' ×' + n : '').filter(Boolean).join(' · ')
  $('runInfo').textContent = modeNames[g.mode] + (g.mode === 'journey' ? ' · Frontier ' + g.frontier : '') + ' · ' +
    (areas[g.area] ?? 'Mosswood Pass')
  $('restart').disabled = !online || g.paused
  const retry = ended() && g.mode === 'journey'
  $('restart').firstChild.textContent = retry ? 'Retry from last reveal' : 'Restart run'
  $('restart').querySelector('small').textContent = retry
    ? 'Return to ' + (areas[g.area] ?? 'Mosswood Pass') + ' with its saved progress.'
    : 'Start this run over for everyone.'
  $('newRun').disabled = !online || g.paused
  $('area').textContent = areas[g.area] ?? 'Mosswood Pass'
  strip.hidden = g.mode !== 'journey'
  $('gold').textContent = g.gold
  updateBattle(g)
  if (ended()) tool = null
  if (ended()) selected = []
  const [placed] = selected
  $('tools').hidden = !hero
  $('towers').hidden = (!g.hero.active) || hero || !!placed
  $('actions').hidden = !placed
  if (placed) {
    const { cost, sale } = towerTotals(g, selected)
    $('upgrade').disabled = !cost || !online || g.paused || g.gold < cost
    $('price').textContent = cost ? cost + 'g' : 'Max'
    $('sell').disabled = !online || g.paused
    $('refund').textContent = '+' + sale + 'g'
    $('upgrade').title = cost ? 'Upgrade eligible towers · ' + cost + ' gold' : 'Maximum level'
    $('sell').title = 'Sell ' + selected.length + ' for ' + sale + ' gold'
  }
  for (const [index, button] of Array.from($('towers').children).entries()) {
    button.disabled = ended() || g.paused || !rules.towers[index]
    button.setAttribute('aria-pressed', tool === 'build' && type === index)
  }
  const h = g.hero
  const name = heroStats(h).name
  const totalBuilds = allowance(g)
  const built = Math.max(0, h.used ?? 0)
  $('builds').hidden = h.type !== -1 || ended()
  $('charges').textContent = built + '/' + totalBuilds
  const maxHp = heroStats(h).hp
  const hp = h.active ? Math.max(0, Math.min(maxHp, h.hp ?? 0)) : 0
  const hpPercent = maxHp ? Math.round((hp / maxHp) * 100) : 0
  $('vitals').hidden = !h.active
  $('hpText').textContent = hp + ' / ' + maxHp + ' HP'
  $('hpFill').style.width = hpPercent + '%'
  $('hpFill').classList.toggle('low', hpPercent <= 30)
  $('healthBar').setAttribute('aria-valuenow', hpPercent)
  $('healthBar').setAttribute('aria-valuetext', hp + ' of ' + maxHp + ' HP')
  const isHero = h.type !== -1
  const level = levelOf(h)
  $('level').textContent = isHero ? 'Lv ' + level : 'Builder'
  $('points').textContent = isHero && (h.points ?? 0) > 0
    ? h.points + ' skill point' + (h.points === 1 ? '' : 's') : ''
  $('xpTrack').hidden = !isHero
  $('xpLabel').hidden = !isHero
  if (isHero) {
    const need = xpForLevel(level)
    const xp = h.xp ?? 0
    const percent = Math.min(100, Math.round((xp / need) * 100))
    const scale = xpScale(g, h)
    const scaleText = scale < 1 ? ' · ' + Math.round(scale * 100) + '% gain' : ''
    $('xpFill').style.width = percent + '%'
    $('xpText').textContent = Math.floor(xp) + ' / ' + need + ' XP' + scaleText
    $('xpTrack').setAttribute('aria-valuenow', percent)
    $('xpTrack').setAttribute('aria-valuetext', Math.floor(xp) + ' of ' + need + ' XP')
    $('xpTrack').title = scale < 1
      ? 'Ahead of this area (level ' + expectedLevel(g) + '): XP gain is ' + Math.round(scale * 100) + '%'
      : 'XP from nearby enemy deaths'
  }
  const effects = []
  if (isHero && h.active && !h.respawn) {
    const secs = ticks => Math.ceil(ticks / 20) + 's'
    if ((h.shield ?? 0) > 0) effects.push('Shield ' + Math.round(h.shield) + (h.shieldTicks ? ' · ' + secs(h.shieldTicks) : ''))
    if ((h.boost ?? 0) > 0 && (h.boostTicks ?? 0) > 0) effects.push('+' + h.boost + ' attack · ' + secs(h.boostTicks))
    if ((h.haste ?? 0) > 0 && (h.hasteTicks ?? 0) > 0) effects.push('+' + h.haste + '% speed · ' + secs(h.hasteTicks))
  }
  $('buffs').hidden = !effects.length
  $('buffs').textContent = effects.join('  ·  ')
  if (hero) for (const [slot, key] of [...'QWER'].entries()) {
    const button = $('cast' + slot)
    const base = skillDef(h, slot)
    const rank = skillRank(h, slot)
    const maxRank = base.maxRank ?? 4
    const unlock = base.unlockLevel ?? 1
    const locked = level < unlock
    const learned = rank > 0
    const fallback = slot === 3 ? 'eclipse' : { line: 'bolt', circle: 'burst', self: 'slam', dash: 'dash' }[base.shape]
    const icon = skillIcons[base.icon] ? base.icon : fallback
    if (button.dataset.icon !== icon) {
      button.querySelector('svg').innerHTML = skillIcons[icon] ?? skillIcons.burst
      button.dataset.icon = icon
    }
    button.setAttribute('aria-label', skillLabel(h, slot) + ' (' + key + ')')
    button.disabled = !playing || g.paused || !!h.cool[slot] || !!h.respawn || locked || !learned
    button.querySelector('.rank').textContent = locked ? 'Lv' + unlock : rank + '/' + maxRank
    button.querySelector('.charge').textContent = h.cool[slot] ? Math.ceil(h.cool[slot] / 20) : ''
    button.classList.toggle('locked', locked)
    button.classList.toggle('unlearned', !locked && !learned)
    if (tool === slot && button.disabled) tool = 'move'
    button.setAttribute('aria-pressed', tool === slot)
    const learn = $('learn' + slot)
    const canLearn = online && !g.paused && !ended() && !g.reward &&
      (h.points ?? 0) > 0 && !locked && rank < maxRank
    learn.hidden = !canLearn
    learn.disabled = !canLearn
    learn.title = (rank ? 'Upgrade ' : 'Learn ') + base.name + ' · Ctrl+' + key
    learn.setAttribute('aria-label', (rank ? 'Upgrade ' : 'Learn ') + base.name + ' (' + key + ')')
  }
  $('tools').setAttribute('aria-label', name + ' commands')
  $('role').disabled = !online || ended() || g.paused || g.reward
  $('role').textContent = !h.active ? 'H · Deploy' : h.respawn ? 'H · Returning ' + Math.ceil(h.respawn / 20) + 's'
    : playing ? 'H · Redeploy (' + rules.wave.respawn / 20 + 's)' : 'H · Redeploy'
}
let events
let centerOnJoin = false
const seatKey = 'bramblewatch.seat'
function savedSeat() {
  try {
    const n = Number(sessionStorage.getItem(seatKey))
    return Number.isInteger(n) && n > 0 ? n : null
  } catch {
    return null
  }
}
function rememberSeat(n) {
  try {
    sessionStorage.setItem(seatKey, String(n))
  } catch {}
}
function bind(source) {
  source.addEventListener('reload', () => location.reload())
  source.addEventListener('warning', (e) => toast(e.data))
  source.addEventListener('catalog', (e) => {
    configure(JSON.parse(e.data))
    type = 0
    cached = null
    towerButtons()
    $('hearts').textContent = '/' + rules.wave.hearts
    $('guide').replaceChildren()
    for (const entry of rules.loadouts.items) {
      const p = document.createElement('p')
      p.textContent = [
        entry.name,
        entry.attack && '+' + entry.attack + ' physical damage',
        entry.magic && '+' + entry.magic + ' magic damage',
        entry.armor && '+' + entry.armor + '% armor',
      ]
        .filter(Boolean)
        .join(' · ')
      if (entry.attack || entry.magic || entry.armor) $('guide').append(p)
    }
    for (const u of Object.values(rules.wave.enemies)) {
      const p = document.createElement('p')
      p.textContent =
        u.name +
        ' · ' +
        u.hp +
        ' base HP · ' +
        u.attack +
        ' attack · ' +
        u.armor +
        '% armor · ' +
        u.resist +
        '% resist · ' +
        u.reward +
        'g · ' +
        u.xp +
        ' XP'
      $('guide').append(p)
    }
  })
  source.addEventListener('seat', (e) => {
    seat = Number(e.data)
    rememberSeat(seat)
    if (new URL(source.url).searchParams.get('seat') !== String(seat)) connect()
  })
  source.addEventListener('session', (e) => {
    token = e.data
    resetView()
    hero = centerOnJoin = false
    tool = null
  })
  source.onmessage = (e) => {
    online = true
    const snapshot = JSON.parse(e.data)
    const journey = snapshot.mode === 'journey'
    const continuing = journey && g?.mode === 'journey' && !ended()
    view.setFrontier(journey ? snapshot.frontier : 1)
    const mine = snapshot.party.find(p => p.player === seat)
    if (mine?.skipped && mine.skipped !== g?.hero.skipped) toast('Order skipped · ' + mine.reason)
    snapshot.hero = mine ?? { active: false, respawn: 0, type: 0 }
    const previous = g
    const changed = !previous || previous.mode !== snapshot.mode || previous.frontier !== snapshot.frontier ||
      previous.hero.player !== mine?.player || previous.hero.type !== snapshot.hero.type ||
      previous.reward !== snapshot.reward || (ended() && snapshot.phase === 'plan')
    hero = !!mine && mine.type !== -1
    if (changed || (!previous?.hero.respawn && mine?.respawn)) {
      selected = []
      tool = hero ? 'move' : null
      centerOnJoin = !!mine && (!previous || previous.hero.player !== mine.player || previous.hero.type !== mine.type)
      if (mine && !mine.respawn && !snapshot.reward) draft.close()
      else if (snapshot.phase !== 'lost' && !snapshot.paused && !draft.open) draft.showModal()
    }
    if (previous?.hero.respawn && mine && !mine.respawn && !snapshot.reward) {
      draft.close()
      centerOnJoin = !!mine
    }
    if (snapshot.phase === 'lost') draft.close()
    if (selected.length) {
      const byTile = new Map(snapshot.towers.map((t) => [t.i, t]))
      selected = selected
        .map((t) => {
          const current = byTile.get(t.i)
          return current?.type === t.type ? current : null
        })
        .filter(Boolean)
    }
    if (!previous) focus(sectorStart(snapshot) + 20, snapshot)
    if (previous && journey && snapshot.frontier > previous.frontier) {
      const [u, v] = view.ground(view.a, view.b)
      view.focus(u + W, v)
      toast('New land revealed · Choose a relic')
    } else if (previous && previous.phase === 'lost' && journey) {
      toast('Returned to ' + areas[snapshot.area] + ' · Frontier ' + snapshot.frontier)
    } else if (previous && previous.phase === 'play' && snapshot.phase === 'plan' && !snapshot.reward) {
      if (hero) tool = 'move'
      toast('Wave cleared · Next wave starts when the countdown ends')
    } else if (previous && previous.phase === 'plan' && snapshot.phase === 'play' && !snapshot.reward) {
      toast(snapshot.area === 'ruins' ? 'Siege started' : 'Wave started')
    }
    if (mine && previous?.hero.player === mine.player && (mine.level ?? 1) > (previous.hero.level ?? 1))
      toast('Level ' + mine.level + '! Skill point available')
    g = snapshot
    if (centerOnJoin) {
      if (g.hero.active) recenter()
      centerOnJoin = false
    }
    update()
  }
  source.onerror = () => {
    online = false
    keys.clear()
    update()
  }
}
function connect() {
  events?.close()
  const id = savedSeat()
  const query = new URLSearchParams()
  if (id) query.set('seat', id)
  if (assets) query.set('v', assets)
  const suffix = query.toString()
  const source = new EventSource('/events' + (suffix ? '?' + suffix : ''))
  events = source
  bind(source)
}
connect()
async function send(kind, i, data = {}) {
  if (!online) return
  if (g?.paused && kind !== 'pause') return toast('Game paused')
  try {
    const r = await fetch('/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, i, token, ...data }),
    })
    if (!r.ok) toast(await r.text())
  } catch {
    toast('Connection interrupted')
  }
}
$('pause').onclick = () => send(ended() ? 'reset' : 'pause', null, ended() ? {} : { paused: !g.paused })
function heroPoint() {
  const i = cell(g.hero.a, g.hero.b, g.width)
  return { i, a: g.hero.a, b: g.hero.b }
}
function smartCast(slot) {
  if (!g || !hero || g.paused || ended() || !online) return
  if (skill(g.hero, slot).shape === 'self') {
    const point = heroPoint()
    if (point.i != null) send('cast', point.i, { a: point.a, b: point.b, slot })
    return
  }
  if (!pointer) return toast('Point at the map to cast')
  const point = view.surfacePoint(...view.world(pointer.clientX, pointer.clientY), g)
  const i = cell(point[0], point[1], g.width)
  if (i == null) return toast('Point at the map to cast')
  send('cast', i, { a: point[0], b: point[1], slot })
}
function selfCast(slot) {
  if (!g || !hero || g.paused || ended() || !online) return
  const point = heroPoint()
  if (point.i == null) return
  send('cast', point.i, { a: point.a, b: point.b, slot, self: true })
}
let focusOnRelease = false
document.onkeydown = (e) => {
  if (!g || help.open || draft.open || $('modes').open || $('menu').open) return
  const raw = e.key.toLowerCase()
  const code = /^Key([A-Z])$/.exec(e.code)?.[1]?.toLowerCase()
  const k = actionKeys.includes(raw) ? raw : actionKeys.includes(code) ? code : raw
  const slot = actionKeys.indexOf(k)
  if (hero && slot >= 0 && e.ctrlKey && !e.altKey && !e.metaKey) {
    e.preventDefault()
    if (g.paused) return
    if (!e.repeat) send('learn', null, { slot })
    return
  }
  if (hero && slot >= 0 && e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    if (g.paused) return
    if (!e.repeat) selfCast(slot)
    return
  }
  if (hero && slot >= 0 && e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
    e.preventDefault()
    if (g.paused) return
    if (!e.repeat) smartCast(slot)
    return
  }
  if (e.altKey || e.ctrlKey || e.metaKey) return
  if (g.paused) return
  if (hero && k === 'i') {
    if (!e.repeat) equip()
    return
  }
  if (k === 'h') {
    if (!e.repeat) $('role').click()
    return
  }
  if ((hero || g.hero.player) && k === 'a') {
    if (!e.repeat) focusOnRelease = hero
    keys.add(k)
    return
  }
  if ((hero || g?.hero.player) && k === ' ') {
    e.preventDefault()
    keys.add(k)
    return
  }
  if (e.key.startsWith('Arrow')) {
    arrows.add(e.key)
    e.preventDefault()
  }
  if (e.repeat) return
  if (k === 'escape') return deselect()
  if (slot >= 0) {
    if (hero) $('cast' + slot).click()
    else {
      const row = selected.length ? 'actions' : 'towers'
      $(row).children[slot]?.click()
    }
  } else if (hero && Object.hasOwn(heroShortcuts, k)) heroShortcuts[k]()
}
document.onkeyup = (e) => {
  if (e.key.toLowerCase() === 'a' && focusOnRelease) {
    if (hero && keys.has('a')) focus(sectorStart(g))
    focusOnRelease = false
  }
  arrows.delete(e.key)
  keys.delete(e.key.toLowerCase())
}
window.onblur = () => {
  keys.clear()
  arrows.clear()
  pointer = drag = null
}
map.onwheel = (e) => {
  e.preventDefault()
  view.zoom(view.z * Math.exp(-Math.max(-180, Math.min(180, e.deltaY)) * 0.0018), e.clientX, e.clientY)
}
// Firefox can bypass contextmenu handlers on Shift-right-click.
function queueOrder(e) {
  if (keys.has('a')) focusOnRelease = false
  return e.shiftKey || keys.has('a')
}
map.onpointerdown = (e) => {
  if (g?.paused) return
  if (e.button === 2) e.preventDefault()
  if (drag) return
  if ((hero || g?.hero.player) && g && !ended() && e.button === 2) {
    const world = view.world(e.clientX, e.clientY)
    const unit = pickEnemy(g.units, world, view.z, g.party, g, view)
    const point = view.surfacePoint(...world, g)
    const i = cell(point[0], point[1], g.width)
    const queue = queueOrder(e)
    if (hero || !queue) tool = hero ? 'move' : null
    selected = []
    if (unit) send('attack', null, { id: unit.id, queue })
    else send('move', i, { a: point[0], b: point[1], nearest: true, queue })
    update()
    return
  }
  if (e.button === 1) e.preventDefault()
  map.setPointerCapture(e.pointerId)
  drag = { angle: e.button === 1 ? view.angle : null, id: e.pointerId, x: e.clientX, y: e.clientY, point: view.ground(...view.world(e.clientX, e.clientY)), moved: false }
}
map.onpointermove = (e) => {
  pointer = e
  if (drag?.id !== e.pointerId) return
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  if (drag.angle != null) {
    view.rotate(drag.angle - dx * Math.PI / 600, view.tilt + dy * Math.PI / 900)
    drag.y = e.clientY
    return
  }
  if (Math.hypot(dx, dy) > 5) drag.moved = true
  if (drag.moved) view.anchor(drag.point, e.clientX, e.clientY)
}
map.onpointerup = (e) => {
  if (drag?.id !== e.pointerId) return
  const { moved, angle } = drag
  drag = null
  if (angle != null || moved || !g || g.paused || ended()) return
  const world = view.world(e.clientX, e.clientY)
  const point = view.surfacePoint(...world, g)
  const i = cell(point[0], point[1], g.width)
  if (hero) {
    if (e.button !== 0 || i == null || !Number.isInteger(tool)) return
    send('cast', i, { a: point[0], b: point[1], slot: tool, queue: queueOrder(e) })
    tool = 'move'
    update()
  } else if (e.button === 0) {
    const ally = g.allies.find(u => u.structure && u.i === i)
    if (ally && g.hero.type === -1) return send('repair', null, { id: ally.id })
    const tower = g.towers.find((t) => t.i === i)
    if (tower) {
      if (!e.shiftKey) selected = [tower]
      else if (selected.includes(tower)) selected = selected.filter((t) => t !== tower)
      else selected = [...selected, tower]
      tool = null
      update()
    } else if (selected.length) {
      if (!e.shiftKey) deselect()
    } else if (i != null && tool === 'build') send('build', i, { type, queue: queueOrder(e) })
  }
}
map.ondblclick = (e) => {
  if (!g || hero || ended() || g.paused || tool === 'build') return
  const point = view.surfacePoint(...view.world(e.clientX, e.clientY), g)
  const i = cell(point[0], point[1], g.width)
  const tower = g.towers.find((t) => t.i === i)
  if (!tower) return
  const others = e.shiftKey ? selected.filter((t) => t.type !== tower.type) : []
  selected = others.concat(g.towers.filter((t) => t.type === tower.type))
  update()
}
map.onlostpointercapture = () => (drag = null)
map.onpointerleave = () => (pointer = null)
mini.onpointerdown = (e) => {
  mini.setPointerCapture(e.pointerId)
  navigate(e)
}
mini.onpointermove = (e) => {
  if (mini.hasPointerCapture(e.pointerId)) navigate(e)
}
function navigate(e) {
  if (!g) return
  const r = mini.getBoundingClientRect()
  const mx = ((e.clientX - r.left) * mini.width) / r.width
  const my = ((e.clientY - r.top) * mini.height) / r.height
  const t = minimapTransform(g, mini.width, mini.height)
  const [u, v] = ground((mx - t.ox) / t.scale, (my - t.oy) / t.scale)
  view.focus(u, v)
}
function panJourney(e) {
  if (!g) return
  const rect = strip.getBoundingClientRect()
  const fraction = (e.clientX - rect.left) / rect.width
  view.focus(fraction * (g.width - 1), 10)
}
strip.onpointerdown = e => {
  strip.setPointerCapture(e.pointerId)
  panJourney(e)
}
strip.onpointermove = e => {
  if (strip.hasPointerCapture(e.pointerId)) panJourney(e)
}
function journeyView() {
  const c = strip.getContext('2d')
  const span = strip.width / g.width
  c.fillStyle = '#12232c'
  c.fillRect(0, 0, strip.width, strip.height)
  c.fillStyle = '#b58d50'
  c.fillRect(0, 23, strip.width, 4)
  for (let d = 1; d <= g.frontier; d++) {
    c.fillStyle = d === g.frontier ? '#ffda83' : '#a5b88a'
    c.fillRect(regionX(d, g.frontier) * span + W * span / 2 - 4, 17, 8, 16)
  }
  let uMin = Infinity, uMax = -Infinity
  for (const [px, py] of [[0, 0], [view.w, 0], [view.w, view.h], [0, view.h]]) {
    const [u] = view.ground(...view.world(px, py))
    uMin = Math.min(uMin, u)
    uMax = Math.max(uMax, u)
  }
  const px = a => (a + 0.5) * span
  const left = Math.max(0, px(uMin)), right = Math.min(strip.width, px(uMax))
  c.strokeStyle = '#fff0cd'
  c.lineWidth = 3
  c.strokeRect(left, 5, Math.max(12, right - left), 40)
  if (g.hero.active) {
    c.fillStyle = '#49fbd3'
    c.beginPath()
    c.arc(px(g.hero.a), 25, 9, 0, 2 * Math.PI)
    c.fill()
  }
}
function edge(n, max) {
  return n < 10 ? -1 : n > max - 10 ? 1 : 0
}
let cached, lastFrame
function render(now) {
  const speed = (Math.min(50, now - previous) * 0.62) / view.z
  previous = now
  if ((hero || g?.hero.player) && keys.has(' ') && !help.open && !ended()) {
    view.focus(g.hero.a, g.hero.b)
  } else if (!drag && !help.open) {
    const mouse = pointer?.pointerType === 'mouse'
    const dx =
      arrows.has('ArrowRight') - arrows.has('ArrowLeft') || (mouse ? edge(pointer.clientX, view.w) : 0)
    const dy =
      arrows.has('ArrowDown') - arrows.has('ArrowUp') || (mouse ? edge(pointer.clientY, view.h) : 0)
    if (dx || dy) view.move(view.a + dx * speed, view.b + dy * speed)
  }
  if (g) {
    const i =
      pointer && !drag && !help.open && !ended() && !g.paused
        ? view.tile(...view.world(pointer.clientX, pointer.clientY), g)
        : null
    if (!cached || cached.i !== i || cached.g !== g || cached.tool !== tool || cached.type !== type) {
      const next = tool === 'build' && i != null ? preview(g, i, type, g.hero) : null
      const info = typeof next === 'string' ? next : i != null && !hero && g.area !== 'ruins' ? inspect(g, i) : null
      $('inspect').hidden = !info
      if (info) $('inspect').textContent = info
      cached = { g, i, tool, type, next: Array.isArray(next) ? next : g.next }
    }
    // Throttle ambient animation while the overhead camera is still.
    const frame = [
      cached,
      hero && pointer,
      selected,
      hero && grid,
      view.a,
      view.b,
      view.angle,
      view.tilt,
      view.z,
      view.w,
      view.h,
      Math.floor(now / 60),
    ]
    if (frame.some((value, j) => value !== lastFrame?.[j])) {
      draw(
        map,
        g,
        i,
        tool,
        cached.next,
        view,
        (!hero || grid),
        type,
        selected,
        hero && pointer ? view.world(pointer.clientX, pointer.clientY) : null,
      )
      minimap(mini, g)
      if (!strip.hidden) journeyView()
      lastFrame = frame
    }
  }
  requestAnimationFrame(render)
}
requestAnimationFrame(render)
