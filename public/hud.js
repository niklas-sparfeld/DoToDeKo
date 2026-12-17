import {
  rules, waves, currentWave, waveSize, waveSummary, heroStats, heroAttackDamage, heroAttackSpeed, heroArmor,
  skillDef, skillRank, skillRankLevel, levelOf, xpForLevel, xpScale, expectedLevel, laneGoldScale,
} from './config.js'
import { lightHud } from './light-ui.js'
import { areaName, pending, towerLimit } from './expedition.js'
import { choices, towerDescription, skillLabel } from './choices.js'
import { towerInfo, renderTowerInfo } from './towerInfo.js'
import { towerTotals } from './actions.js'
import { buildingCap, builtBuilds } from './state.js'
import { near } from './combat.js'
import { x, y } from './world.js'
import { modeNames, areas } from './draft.js'
import { foundTreasures, nextAvailableItem } from './explore.js'
import { pingColor } from './ping.js'

const $ = (id) => document.getElementById(id)

export const actionKeys = 'qwer'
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
const towerIcons = {
  deck: '<path fill="#815332" d="M3 8h18v14h-4V12H7v10H3z"/><path fill="currentColor" d="M1 7l11-6 11 6v3H1z"/><path stroke="#ffda91" stroke-width="2" d="M8 14h8m-8 4h8m-8 4h8"/>',
  rune: '<path fill="currentColor" d="M13 1Q15 7 19 10L20 6Q26 23 12 23Q0 22 5 10L8 13Q13 8 13 1"/><path fill="#fff2a1" d="M13 11Q23 22 12 22Q6 21 13 11"/>',
  solid:
    '<path fill="currentColor" d="M12 0l8 9-8 12L4 9z"/><path fill="#dcffff" d="M12 0v9H4z"/><path fill="#32516b" d="M20 9h-8v12z"/><path fill="#d2a266" d="M4 20h16v3H4z"/>',
}

// Builds and updates all in-game HUD controls from the latest snapshot.
export function createHud(app, { send, toast, help, draft, drafting, openDraft, togglePing }) {
  const ended = () => app.g.phase === 'lost'
  $('ping').onclick = () => togglePing?.()

  function setupSkillSlots() {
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
      // Disabled cooldown buttons still support pointer events on the slot.
      wrap.onpointerdown = e => {
        if (!e.altKey || e.button !== 0 || e.target.closest('.learn')) return
        e.preventDefault()
        $('tooltip').hidden = true
        send('skillInfo', null, { slot })
      }
      button.onclick = e => {
        if (e.altKey || button.disabled) return
        app.tool = slot
        update()
      }
      const showTip = () => {
        if (!app.g?.hero) return
        $('tooltip').hidden = false
        $('tooltip').textContent = skillLabel(app.g.hero, slot) + ' · Alt-click to share cooldown globally'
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
        (tower.levels[0].slow ? '<path stroke="currentColor" stroke-width="2" d="M12 1V23M2 6L22 18M2 18L22 6M8 3L12 7L16 3M8 21L12 17L16 21"/>' : towerIcons[tower.structure]) +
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

  function refreshCatalog() {
    towerButtons()
    $('hearts').textContent = '/' + rules.wave.hearts
    $('guide').replaceChildren()
    for (const entry of rules.loadouts.items) {
      if (entry.secret) continue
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
      const shown = u === rules.wave.enemies.champion
        ? { ...u, hp: rules.wave.lane.championHP, attack: rules.wave.lane.championAttack }
        : u
      p.textContent =
        shown.name +
        ' · ' +
        shown.hp +
        ' base HP · ' +
        shown.attack +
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
    for (const style of rules.wave.styles ?? []) {
      const p = document.createElement('p')
      p.textContent = style.name + ' waves · ' + (style.hint ?? '')
      $('guide').append(p)
    }
  }

  function deselect() {
    app.selected = []
    app.tool = app.hero ? 'move' : null
    update()
  }
  for (const kind of ['upgrade', 'sell']) {
    $(kind).onclick = () => send(kind, null, { selection: app.selected.map((t) => [t.i, t.type, t.level]) })
  }
  function select(index) {
    if (!app.g || ended() || app.hero) return
    if (index < towerLimit(app.g) && rules.towers[index]) {
      app.type = index
      app.tool = 'build'
      app.selected = []
    }
    update()
  }
  function equip() {
    if (!app.g || !app.hero) return
    if (app.g.phase !== 'plan') return toast('Choose item before combat')
    send('equip', null, { type: nextAvailableItem(app.g, app.g.hero.item) })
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
    const bots = g.run?.roster.filter(p => p.bot).length ?? 0
    $('players').textContent = app.online
      ? g.players + ' player' + (g.players === 1 ? '' : 's') + (bots ? ' + ' + bots + ' AI' : '')
      : 'Reconnecting…'
    const sector = g.mode === 'journey' ? g.frontier : 1
    const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
    $('hp').textContent = lane ? nexus?.hp ?? 0 : g.hp
    const wave = currentWave(g)
    const incoming = waveSummary(wave)
    $('phase').textContent = ended() ? 'Defeat' : lane ? 'Sunken Road' : g.area === 'ravine' && g.wave === 0 ? areaName(g) ?? 'The Ravine' : wave.name
    if (g.camp) $('phase').textContent = 'Timberwatch'
    const threats = []
    const rook = g.units.find(u => u.type === 'champion' && u.hp > 0)
    if (g.paused) threats.push('Paused · Open Menu to resume')
    else if (lane && !ended()) {
      if (!g.party.length && !g.hero.active) threats.push('Waiting · H to deploy')
      else if (!playing) threats.push('Escort teal creeps · Right-click red towers, then the nexus')
      else if (rook?.state === 'recall') threats.push('Rook is recalling · Push the lane')
      else if (rook?.state === 'retreat') threats.push('Rook is retreating · Siege the tower')
      else if (g.units.some(u => u.type === 'guard')) threats.push('Armored vanguard · Stop the push')
      else if (g.reviveAt > g.tick) threats.push('Rook returns in ' + Math.ceil((g.reviveAt - g.tick) / 20) + 's')
    } else if (g.area === 'ravine' && !playing && !ended()) {
      threats.push('Defend the ravine · Build on the ridges')
    } else if (g.area === 'forest' && !playing && !ended()) {
      threats.push(g.mode === 'journey' ? 'Defend the keep · The portal opens after wave ' + waves(g).length : 'Endless defense · Keep a path open')
    }
    $('threats').textContent = g.camp ? 'H · Deploy as Rifleman to fight for the flags' : [...new Set(threats)].join('    /    ')
    const left = waveSize(g) - g.spawned + g.units.length
    const towersLeft = g.units.filter(u => u.structure === 'Tower').length
    const planning = g.phase === 'plan' && !g.cleared && !ended()
    const timer = Math.max(0, Math.ceil((g.countdown ?? 0) / 20))
    const label = 'Wave ' + (g.wave + 1) + (['forest', 'ravine'].includes(g.mode) ? '' : '/' + waves(g).length)
    const cue = pending(g) ? (g.hero.active ? 'Open journal · J' : 'H to deploy') : ''
    if (g.camp) $('count').textContent = 'Teal ' + Math.floor(g.camp.score[0] / 20) + ' · Red ' + Math.floor(g.camp.score[1] / 20)
    else if (lane) {
      const structures = towersLeft ? towersLeft + (towersLeft === 1 ? ' tower left' : ' towers left') : 'Nexus exposed'
      $('count').textContent =
        (planning ? 'Siege starts in ' + timer + 's' + (cue ? ' · ' + cue : '') + ' · ' : '') + structures
    } else if (planning) {
      $('count').textContent = (cue ? cue + ' · ' : '') + label + ' · Next wave: ' + incoming + ' · starts in ' + timer + 's'
    } else $('count').textContent = label + ' · ' + left + ' left · ' + incoming
    const start = $('startWave')
    start.hidden = lane || !!g.camp
    const canStart = app.online && g.phase === 'plan'
    start.disabled = !app.online || (!ended() && !canStart)
    start.title = ended()
      ? g.mode === 'journey' ? 'Retry from the last revealed area' : 'Start a fresh run'
      : g.phase === 'play' ? 'A wave is already in progress'
      : 'Skip the countdown and start the next wave now'
    start.textContent = ended() ? 'Play again' : 'Start next wave now'
    if (g.light && !ended()) lightHud(g, start, $('phase'), $('count'), $('threats'))
  }

  function refreshMenu() {
    if (!app.g) return
    const g = app.g, online = app.online
    $('paused').hidden = !g.paused
    $('menuButton').disabled = !online
    $('campMenu').disabled = !online
    $('menuButton').title = foundTreasures(g).map(t => t.name).join(' · ')
    $('runInfo').textContent = (g.run?.name ? g.run.name + ' · ' : '') +
      modeNames[g.mode] + (g.mode === 'journey' ? ' · Frontier ' + g.frontier : '') + ' · ' +
      (areaName(g) ?? areas[g.area] ?? 'Mosswood Pass')
    $('restart').disabled = !online
    const retry = ended() && g.mode === 'journey'
    $('restart').firstChild.textContent = retry ? 'Retry from last reveal' : 'Restart run'
    $('restart').querySelector('small').textContent = retry
      ? 'Return to ' + (areaName(g) ?? areas[g.area] ?? 'Mosswood Pass') + ' with its saved progress.'
      : 'Start this run over for everyone.'
    $('newRun').disabled = !online
    const pause = $('pauseGame')
    pause.disabled = !online || ended()
    pause.firstChild.textContent = g.paused ? 'Resume' : 'Pause'
    pause.querySelector('small').textContent = g.paused
      ? 'Unfreeze the countdown and combat for everyone.'
      : 'Freeze the countdown and combat for everyone.'
  }

  function update() {
    if (!app.g) return
    const g = app.g, hero = app.hero, online = app.online
    choices(g, hero, equip)
    const playing = g.phase === 'play'
    drafting()
    refreshMenu()
    $('area').textContent = areaName(g) ?? areas[g.area] ?? 'Mosswood Pass'
    $('route').hidden = g.mode !== 'journey'
    $('gold').textContent = g.gold
    updateBattle(g)
    if (ended()) app.tool = null
    if (ended()) app.selected = []
    const [placed] = app.selected
    $('tools').hidden = !hero
    $('towers').hidden = (!g.hero.active) || hero || !!placed
    $('selection').hidden = !placed
    $('actions').hidden = !placed
    const ping = $('ping')
    ping.disabled = !online || ended()
    ping.setAttribute('aria-pressed', app.tool === 'ping')
    ping.style.setProperty('--ping-color', pingColor(app.seat))
    if (placed) {
      const { cost, sale } = towerTotals(g, app.selected)
      const inRange = app.selected.every(({ i: tile }) =>
        near(g.hero, x(tile, g.width), y(tile, g.width), rules.wave.buildRange, g.width))
      const fixed = app.selected.some(t => t.fixed)
      $('upgrade').disabled = fixed || !cost || !online || g.gold < cost || !inRange
      const capped = app.selected.every(t => !rules.towers[t.type].levels[t.level + 1])
      const price = cost ? cost + 'g' : capped ? 'Max' : 'Locked'
      $('price').textContent = price
      $('upgrade').setAttribute('aria-label', 'Upgrade (Q) · ' + price)
      $('sell').disabled = fixed || !online || !inRange
      $('refund').textContent = '+' + sale + 'g'
      renderTowerInfo($('towerInfo'), towerInfo(g, app.selected), towerIcons)
      const hint = !cost ? '' : !inRange ? 'Move closer to upgrade'
        : g.gold < cost ? 'Need ' + (cost - g.gold) + ' more gold' : ''
      $('upgradeHint').textContent = fixed ? 'Fixed device' : hint
      $('sell').title = inRange
        ? 'Sell ' + app.selected.length + ' for ' + sale + ' gold'
        : 'Move a builder within ' + rules.wave.buildRange + ' tiles to sell'
    }
    for (const [index, button] of Array.from($('towers').children).entries()) {
      button.hidden = index >= towerLimit(g)
      button.disabled = button.hidden || ended() || !rules.towers[index]
      button.setAttribute('aria-pressed', app.tool === 'build' && app.type === index)
    }
    const h = g.hero
    const name = heroStats(h).name
    const maxBuildings = buildingCap(g)
    const built = builtBuilds(g, h.player)
    $('builds').hidden = h.type !== -1 || ended()
    $('charges').textContent = built + '/' + maxBuildings
    $('builds').title = 'Personal building slots · ' + built + '/' + maxBuildings +
      ' used · unused slots carry over · selling frees a slot'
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
    const showCombat = isHero && !!rules.loadouts.heroes[h.type]
    $('combatStats').hidden = !showCombat
    if (showCombat) {
      const stats = heroStats(h)
      const magic = (stats.magic ?? 0) > (stats.attack ?? 0)
      $('damageLabel').textContent = magic ? 'Magic' : 'Physical'
      $('damageStat').title = magic
        ? 'Magic damage per hit — reduced by resistance'
        : 'Physical damage per hit — reduced by armor'
      $('attackDamage').textContent = heroAttackDamage(h)
      $('attackSpeed').textContent = heroAttackSpeed(h, g).toFixed(2) + '/s'
      $('attackRange').textContent = stats.range
      $('attackArmor').textContent = heroArmor(h) + '%'
    }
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
      button.disabled = !playing || !!h.cool[slot] || !!h.respawn || locked || !learned
      button.querySelector('.rank').textContent = locked ? 'Lv' + unlock : rank + '/' + maxRank
      button.querySelector('.charge').textContent = h.cool[slot] ? Math.ceil(h.cool[slot] / 20) : ''
      button.classList.toggle('locked', locked)
      button.classList.toggle('unlearned', !locked && !learned)
      if (app.tool === slot && button.disabled) app.tool = 'move'
      button.setAttribute('aria-pressed', app.tool === slot)
      const learn = $('learn' + slot)
      const canLearn = online && !ended() &&
        (h.points ?? 0) > 0 && !locked && rank < maxRank &&
        level >= skillRankLevel(base, rank + 1)
      learn.hidden = !canLearn
      learn.disabled = !canLearn
      learn.title = (rank ? 'Upgrade ' : 'Learn ') + base.name + ' · Ctrl+' + key
      learn.setAttribute('aria-label', (rank ? 'Upgrade ' : 'Learn ') + base.name + ' (' + key + ')')
    }
    $('tools').setAttribute('aria-label', name + ' commands')
    $('role').disabled = !online || ended()
    $('role').textContent = !h.active ? 'H · Deploy' : h.respawn ? 'H · Returning ' + Math.ceil(h.respawn / 20) + 's'
      : playing ? 'H · Redeploy (' + rules.wave.respawn / 20 + 's)' : 'H · Redeploy'
  }

  return { setupSkillSlots, refreshCatalog, refreshMenu, select, deselect, equip, update }
}
