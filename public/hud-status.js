import { nextForest, atForestCamp, deepWood } from './deep-wood.js'
// World status panels: Rook phase bar, wave enemy composition, keep/phase
// status, threats, wave countdown and start button labels. createHud keeps the
// overall update order and shared panel visibility.
import {
  rules, waves, currentWave, waveSize, waveComposition, laneGoldScale,
} from './config.js'
import { lightHud } from './light-ui.js'
import { areaName, pending } from './expedition.js'
import { statGrid } from './statView.js'
import { isAct1 } from './act1.js'
import { isForestBoard } from './world.js'
import { isGreatwood } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { threeWatchesNextGrant, threeWatchesRemaining } from './three-watches.js'
import { forkedPathNextGrant, forkedPathRemaining } from './forked-path.js'
import { ironwoodNextGrant, ironwoodRemaining } from './ironwood.js'
import { gatheringStormRoundInfo, gatheringStormIsBossRound } from './gathering-storm.js'
import { rookHudState } from './rook-ui.js'
import { t as tr, content } from './i18n.js'
import { isSprengplatz } from './world-policy.js'

const $ = (id) => document.getElementById(id)

export function enemyStats(u) {
  return [
    { icon: 'hp', label: tr('stats.baseHealth'), value: u.hp },
    { icon: 'attack', label: tr('stats.attack'), value: u.attack },
    { icon: 'armor', label: tr('stats.armor'), value: u.armor ?? 0, unit: '%' },
    { icon: 'resist', label: tr('stats.resistance'), value: u.resist ?? 0, unit: '%' },
    { icon: 'gold', label: tr('stats.reward'), value: u.reward },
    { icon: 'xp', label: tr('stats.xp'), value: u.xp },
  ]
}

export function createStatusHud(app) {
  const ended = () => app.g.phase === 'lost'
  let rookPhaseSeen = null

  function updateRookBar(g) {
    const bar = $('rookBar')
    if (!bar) return
    const state = rookHudState(g)
    if (!state?.active) {
      bar.hidden = true
      rookPhaseSeen = null
      return
    }
    bar.hidden = false
    bar.dataset.phase = String(state.phase)
    $('rookPhase').textContent = tr('rook.phase.' + Math.min(2, state.phase))
    const fill = $('rookFill'), track = $('rookTrack')
    fill.style.width = (state.ratio * 100).toFixed(1) + '%'
    track.setAttribute('aria-valuenow', String(Math.round(state.ratio * 100)))
    track.setAttribute('aria-valuetext', tr('hud.rookAria', { hp: Math.round(state.hp), max: state.max, phase: tr('rook.phase.' + Math.min(2, state.phase)) }))
    if (rookPhaseSeen != null && state.phase > rookPhaseSeen) {
      for (let phase = rookPhaseSeen; phase < state.phase; phase++) {
        // The bar drains from full at the right: Phase I -> II breaks the ⅔
        // divider, Phase II -> III breaks the ⅓ divider.
        const divider = $(phase === 0 ? 'rookDivider2' : 'rookDivider1')
        if (!divider) continue
        divider.classList.remove('flash')
        void divider.offsetWidth
        divider.classList.add('flash')
      }
    }
    rookPhaseSeen = state.phase
  }

  let compositionKey
  function showWaveEnemies(wave) {
    const entries = wave ? waveComposition(wave) : []
    const key = JSON.stringify([wave?.variant, entries])
    if (key === compositionKey) return
    compositionKey = key
    const row = $('waveEnemies')
    row.replaceChildren()
    if (wave?.variantName && entries.length) row.append(content('style', wave.variant, 'name', wave.variantName))
    for (const { type, name, count } of entries) {
      const enemy = rules.wave.enemies[type]
      const chip = document.createElement('span')
      chip.className = 'wave-enemy'
      chip.tabIndex = 0
      chip.textContent = count + ' ' + content('enemy', type, 'name', name)
      row.append(chip)
      if (!enemy) continue
      const tip = document.createElement('span')
      tip.className = 'wave-tip'
      tip.setAttribute('role', 'tooltip')
      const heading = document.createElement('strong')
      heading.textContent = chip.textContent
      tip.append(heading, statGrid(enemyStats(enemy), { compact: true, focusable: false }))
      chip.append(tip)
    }
  }

  function updateBattle(g) {
    const playing = g.phase === 'play'
    const range = isSprengplatz(g)
    $('resourcePanel').hidden = range
    $('wavePanel').hidden = range
    const lane = g.area === 'ruins'
    const maxHealth = lane ? rules.wave.lane.nexusHP
      : isThreeWatches(g) ? g.threeWatches.tuning.hearts
        : isForkedPath(g) ? g.forkedPath.tuning.hearts
          : isIronwood(g) ? g.ironwood.tuning.hearts
            : isGatheringStorm(g) ? g.gatheringStorm.tuning.hearts : rules.wave.hearts
    $('hearts').textContent = '/' + maxHealth
    $('hp').parentElement.title = tr(lane ? 'hud.alliedNexus' : 'hud.keepHealth')
    const bounty = g.area === 'ruins' ? laneGoldScale(g) : 1
    const goldHint = g.camp ? tr('hud.sharedGold') : [
      tr('hud.goldSplit'),
      isAct1(g) && tr('hud.goldLand'),
      bounty < 1 && tr('hud.goldBounty', { percent: Math.round(bounty * 100) }),
    ].filter(Boolean).join('\n')
    $('goldSplit').title = $('gold').parentElement.title = goldHint
    const sector = Number.isInteger(g.frontier) ? g.frontier : 1
    const nexus = g.allies.find(u => u.structure === 'Nexus' && u.sector === sector)
    $('hp').textContent = lane ? nexus?.hp ?? 0 : g.hp
    const wave = currentWave(g)
    $('phase').textContent = ended() ? tr('defeat.title')
      : range ? areaName(g)
      : isForestBoard(g) ? areaName(g)
      : lane ? (g.light ? areaName(g) ?? tr('hud.sunkenRoad') : tr('hud.sunkenRoad'))
        : g.area === 'ravine' && g.wave === 0 ? areaName(g) ?? tr('hud.theRavine')
        : (wave.id ? tr('content.wave.' + wave.id + '.name', undefined, wave.name) : wave.name)
    if (g.camp) $('phase').textContent = content('world', 'timberwatch', 'name', 'Timberwatch')
    const threats = []
    const rook = g.units.find(u => u.type === 'champion' && u.hp > 0)
    if (g.paused) threats.push(tr('light.paused'))
    else if (lane && !ended()) {
      if (!g.party.length && !g.hero.active) threats.push(tr('hud.waitingDeploy'))
      else if (!playing) threats.push(tr('hud.escortHint'))
      else if (rook?.state === 'recall') threats.push(tr('hud.rookRecalling'))
      else if (rook?.state === 'retreat') threats.push(tr('hud.rookRetreating'))
      else if (g.units.some(u => u.type === 'guard')) threats.push(tr('hud.armoredVanguard'))
      else if (g.reviveAt > g.tick) threats.push(tr('hud.rookReturns', { seconds: Math.ceil((g.reviveAt - g.tick) / 20) }))
    } else if (g.area === 'ravine' && !playing && !ended()) {
      threats.push(tr('hud.defendRavine'))
    } else if (isThreeWatches(g) && !ended()) {
      if (g.threeWatches?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') threats.push(tr('light.threeWatchesPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) }))
      else {
        const grant = threeWatchesNextGrant(g)
        if (grant) threats.push(tr('hud.nextGrant', {
          seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
        }))
      }
    } else if (isForkedPath(g) && !ended()) {
      if (g.forkedPath?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') threats.push(tr('light.forkedPathPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) }))
      else {
        const grant = forkedPathNextGrant(g)
        if (grant) threats.push(tr('hud.nextGrant', {
          seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
        }))
      }
    } else if (isIronwood(g) && !ended()) {
      if (g.ironwood?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') threats.push(tr('light.ironwoodPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) }))
      else {
        const grant = ironwoodNextGrant(g)
        if (grant) threats.push(tr('hud.nextGrant', {
          seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
        }))
      }
    } else if (isGatheringStorm(g) && !ended()) {
      const info = gatheringStormRoundInfo(g)
      if (g.gatheringStorm?.secured) threats.push(tr('hud.allWavesHeld', { count: info?.total ?? 0 }))
      else if (info?.phase === 'plan') threats.push(tr('gs.round', { round: info.round, total: info.total }))
      else if (info?.phase === 'reveal') threats.push(tr('gs.reveal', { seconds: Math.ceil((g.gatheringStorm.revealTicks ?? 0) / 20) }))
      else if (info?.phase === 'fight') threats.push(gatheringStormIsBossRound(g) ? tr('gs.bossRound') : tr('gs.fightHint'))
    } else if (isGreatwood(g) && !ended()) {
      if (g.greatwood?.secured) threats.push(tr('hud.allWavesHeld', { count: waves(g).length }))
      else if (g.phase === 'plan') {
        const bands = [...new Set((wave.groups ?? []).map(group => group.band))]
        const names = { north: tr('progress.direction.north'), centre: tr('progress.direction.centre'), south: tr('progress.direction.south') }
        threats.push(tr('hud.planFreeNext', { directions: bands.map(b => names[b] ?? b).join(' + ') }))
      } else {
        const held = g.greatwood?.rings?.filter(ring => ring.progress === 60 && !(ring.inside?.[1] > 0)).length ?? 0
        threats.push(tr('hud.holdRingsRiflemen', { count: held }))
      }
    } else if (g.area === 'forest' && !playing && !ended()) {
      threats.push(g.mode === 'journey' ? tr('hud.defendKeepPortal', { count: waves(g).length }) : tr('hud.endlessPath'))
    }
    if (range) $('threats').textContent = g.hero.active ? '' : tr('deploy.rangeHint')
    else if (g.camp) {
      if (g.camp.winner != null) $('threats').textContent = ''
      else if (g.hero.type === 'ranger') {
        $('threats').textContent = g.hero.respawn
          ? tr('hud.respawningIn', { seconds: Math.ceil(g.hero.respawn / 20) })
          : tr('hud.holdFlagsHint')
      } else $('threats').textContent = tr('hud.deployRiflemanFlags')
    } else $('threats').textContent = [...new Set(threats)].join('    /    ')
    const towersLeft = g.units.filter(u => u.structure === 'Tower').length
    const planning = g.phase === 'plan' && !g.cleared && !ended()
    const timer = Math.max(0, Math.ceil((g.countdown ?? 0) / 20))
    const endlessWaves = g.mode === 'endless' && (g.area === 'forest' || g.area === 'ravine')
    const count = $('count')
    count.removeAttribute('title')
    if (lane) {
      const structures = towersLeft ? tr('progress.towersLeft', { count: towersLeft }) : tr('progress.nexusExposed')
      const cue = pending(g) ? tr(g.hero.active ? (g.frontier <= 3 ? 'hud.openDiscovery' : 'discovery.unlockHeroes') : 'hud.openDeployment') : ''
      count.textContent = (planning ? tr('hud.siegeStartsIn', { seconds: timer, cue: cue ? ' · ' + cue : '' }) + ' · ' : '') + structures
    } else if (range) {
      count.textContent = ''
    } else if (!g.light && !g.camp && !isForestBoard(g)) {
      const left = waveSize(g) - g.spawned + g.units.length
      count.textContent = '⚑ ' + (g.wave + 1) + (endlessWaves ? '' : '/' + waves(g).length) +
        (planning ? '   ◷ ' + timer + 's' : '   ⚔ ' + left)
      count.title = tr('progress.wave') + ' ' + (g.wave + 1) + ' · ' +
        (planning ? tr('common.seconds', { count: timer }) : tr('progress.leftCount', { count: left }))
    } else count.textContent = ''
    const showComposition = !range && !g.camp && !g.gates && g.light?.location !== 'rook' &&
      (!lane || g.depth === 8) && !g.greatwood?.secured && !g.threeWatches?.secured && !g.forkedPath?.secured && !g.ironwood?.secured && !g.gatheringStorm?.secured
    showWaveEnemies(showComposition ? wave : null)
    const start = $('startWave')
    const greatwood = isGreatwood(g)
    const threeWatches = isThreeWatches(g)
    const forkedPath = isForkedPath(g)
    const ironwood = isIronwood(g)
    const gatheringStorm = isGatheringStorm(g)
    start.hidden = lane || !!g.camp || range
    const canStart = app.online && g.phase === 'plan' &&
      !((greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured) ||
        (forkedPath && g.forkedPath?.secured) || (ironwood && g.ironwood?.secured) ||
        (gatheringStorm && g.gatheringStorm?.secured)) && !(gatheringStorm && g.gatheringStorm?.phase !== 'plan')
    start.disabled = !app.online || (!ended() && !canStart)
    start.title = ended()
      ? g.mode === 'journey' || isForestBoard(g) ? tr('hud.retryWave') : tr('hud.startFreshRun')
      : (greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured) ||
        (forkedPath && g.forkedPath?.secured) || (ironwood && g.ironwood?.secured) ||
        (gatheringStorm && g.gatheringStorm?.secured) ? tr('light.patrolSecuredTitle')
      : gatheringStorm ? tr('gs.readyTitle')
      : g.phase === 'play' ? tr('hud.waveInProgress')
      : greatwood || threeWatches || forkedPath || ironwood ? tr('light.readyTitle')
      : tr('hud.skipCountdown')
    const startLabel = start.querySelector('.btn-label')
    const secured = (greatwood && g.greatwood?.secured) || (threeWatches && g.threeWatches?.secured) ||
      (forkedPath && g.forkedPath?.secured) || (ironwood && g.ironwood?.secured) ||
      (gatheringStorm && g.gatheringStorm?.secured)
    const startText = ended() ? tr('camp.playAgain')
      : gatheringStorm ? tr(secured ? 'light.secured' : 'gs.ready')
      : greatwood || threeWatches || forkedPath || ironwood ? tr(secured ? 'light.secured' : 'light.startWave') : tr('hud.startNextWave')
    startLabel.textContent = startText
    if ((g.light || greatwood || threeWatches || forkedPath || ironwood || gatheringStorm) && !ended()) lightHud(g, start, $('phase'), count, $('threats'))
    const destination = $('forestDestination')
    const camp = atForestCamp(g)
    destination.hidden = !camp
    $('waveSummary').hidden = !!camp || range
    if (camp) {
      const options = deepWood.filter(world => world.unlocked(g))
      const labels = options.map(({ id, key }) =>
        (g[key]?.completed ? '✓ ' : g[key]?.parked ? '↻ ' : '') + content('world', id, 'name', id))
      const signature = JSON.stringify(labels)
      if (destination.dataset.options !== signature) {
        destination.dataset.options = signature
        destination.replaceChildren(...options.map(({ id }, index) => new Option(labels[index], id)))
        destination.selectedIndex = options.length - 1
      }
      $('threats').textContent = tr('light.chooseForest')
      start.hidden = false
      start.disabled = !app.online
      start.title = startLabel.textContent = tr('light.departForest')
    } else {
      if (destination.dataset.options) delete destination.dataset.options
      if (secured && g.mode === 'journey') {
        start.disabled = !app.online
        const next = nextForest(g)
        const label = next ? tr('light.nextForest', { name: content('world', next.id, 'name', next.id) })
          : tr('light.returnForest')
        start.title = startLabel.textContent = label
        $('threats').textContent = label
      }
    }
    start.setAttribute('aria-label', startLabel.textContent)
    if (threeWatches && playing) count.append(' · ⚔ ' + threeWatchesRemaining(g))
    if (forkedPath && playing) count.append(' · ⚔ ' + forkedPathRemaining(g))
    if (ironwood && playing) count.append(' · ⚔ ' + ironwoodRemaining(g))
    if (playing) start.hidden = true
    const target = playing && (lane || g.greatwood?.siege?.active)
      ? g.units.find(u => u.structure === 'Nexus' && !u.locked && !u.warded && u.hp > 0)
      : null
    const health = $('nexusHealth')
    health.hidden = !target
    if (target) {
      health.max = target.max
      health.value = target.hp
      count.textContent = tr('progress.nexusExposed') + ' · ' + Math.ceil(target.hp) + '/' + target.max
      $('waveEnemies').hidden = true
    } else $('waveEnemies').hidden = false
  }

  return { updateRookBar, showWaveEnemies, updateBattle }
}
