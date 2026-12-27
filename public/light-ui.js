import { rules, waves, currentWave } from './config.js'
import {
  winchTicks, lightReady, crankHeld, shutterGoal, yardTarget, poweredSignals, waveStep,
  lampShutter, rimeBank,
} from './light.js'
import { roadRoute } from './pathing.js'
import { regionX, x, y, position, elevationAt, cell, yardBarricades, mapAt } from './world.js'
import { radius, capture } from './camp-map.js'
import { chip } from './labels.js'
import {
  isGreatwood, greatwoodPhase, greatwoodOpeningStatus, greatwoodSiegeState,
} from './greatwood.js'
import { isThreeWatches, THREE_WATCHES_ROADS } from './three-watches-map.js'
import {
  threeWatchesNextTwo, threeWatchesNextGrant, threeWatchesWaves,
} from './three-watches.js'
import { isForkedPath, FORKED_PATH_ROADS } from './forked-path-map.js'
import { isIronwood, IRONWOOD_ROADS } from './ironwood-map.js'
import { isGatheringStorm, GATHERING_STORM_ROADS, formationPosition } from './gathering-storm-map.js'
import {
  forkedPathNextTwo, forkedPathNextGrant, forkedPathWaves,
} from './forked-path.js'
import {
  ironwoodNextTwo, ironwoodNextGrant, ironwoodWaves,
} from './ironwood.js'
import {
  gatheringStormRounds, gatheringStormRoundInfo, gatheringStormRemaining,
  gatheringStormNextRoundHasBoss, gatheringStormIsBossRound,
  isGatheringStormNewcomer,
} from './gathering-storm.js'
import { isHidden, isVisible } from './explore.js'
import { areaName } from './expedition.js'
import { isRookArena, rookBriefing, ROOK_BRIEFING } from './rook.js'
import { rookHudState, drawRookFloor } from './rook-ui.js'
import { combatAudio } from './combat-audio.js'
import { t as tr, content } from './i18n.js'
import { controllerName } from './roster.js'
import { reasonText } from './messages.js'

const seconds = ticks => Math.max(0, Math.ceil(ticks / 20)) + 's'
const roadKeys = {
  west: ['light.road.west.name', 'light.road.west.detail'],
  east: ['light.road.east.name', 'light.road.east.detail'],
}
const roads = {
  get west() { return [tr(roadKeys.west[0]), tr(roadKeys.west[1])] },
  get east() { return [tr(roadKeys.east[0]), tr(roadKeys.east[1])] },
}
function progressionText(index, field) {
  const entry = rules.progression[index]
  return entry ? content('progression', entry.id, field, entry[field]) : ''
}
function waveLabel(wave) {
  if (!wave) return ''
  if (wave.variant && wave.variant !== 'mixed' && wave.pattern?.length === 1) {
    const enemy = content('enemy', wave.pattern[0], 'name', '')
    if (enemy) return content('style', wave.variant, 'name', wave.variantName) + ' ' + enemy
  }
  if (wave.id) return content('wave', wave.id, 'name', wave.name)
  return wave.name
}
function phaseName(phase) {
  return tr('rook.phase.' + phase)
}
function briefingText(text) {
  const map = {
    'Kill Rook. Hold the road. Take the flags for covering fire.': 'rook.briefing',
    'Rook is down. Both refuge roads are open.': 'rook.briefingDown',
    'Double slam marked · wait for the second impact': 'rook.briefingDoubleSlam',
    'Dodge the charge · double slam follows': 'rook.briefingChargeDouble',
    'Dodge the charge · clear the landing circle': 'rook.briefingCharge',
    'Rook is catching his breath · strike now': 'rook.briefingBreath',
    'Rook’s weapon is stuck · strike now': 'rook.briefingStuck',
    'Sidestep the cleave · leave the slam circle, then rush in': 'rook.briefingPhase1',
    'Dodge the charge sideways · draw him toward rifle fire': 'rook.briefingPhase2',
    'Slip through the fan · dodge the charge · wait for the second slam': 'rook.briefingPhase3',
  }
  return tr(map[text] ?? 'rook.briefing', undefined, text)
}
function siteName(site) {
  if (!site?.name) return ''
  return content('site', String(site.name).toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'name', site.name)
}

function startLabel(start, text) {
  const label = start.querySelector?.('.btn-label')
  if (label) label.textContent = text
  else start.textContent = text
}

export function lightHud(g, start, phase, count, threats) {
  if (g.continuation?.approach) {
    start.hidden = start.disabled = true
    phase.textContent = areaName(g) ?? content('world', g.branch, 'name', g.branch)
    const north = g.continuation.version === 2
    count.textContent = north ? '↑' : '←'
    threats.textContent = north
      ? tr(isGreatwood(g) ? 'light.walkGreatwood' : 'light.walkWatches')
      : tr(isGreatwood(g) ? 'light.legacyWalkGreatwood' : 'light.legacyWalkWatches')
    return
  }
  if (isThreeWatches(g)) return threeWatchesHud(g, start, phase, count, threats)
  if (isForkedPath(g)) return forkedPathHud(g, start, phase, count, threats)
  if (isIronwood(g)) return ironwoodHud(g, start, phase, count, threats)
  if (isGatheringStorm(g)) return gatheringStormHud(g, start, phase, count, threats)
  if (isGreatwood(g)) return greatwoodHud(g, start, phase, count, threats)
  const l = g.light, plan = g.phase === 'plan', elapsed = plan ? 0 : g.tick - g.waveStart, w = waveStep(g)
  const reason = lightReady(g)
  start.hidden = !plan
  start.disabled ||= !!reason && !g.gates
  startLabel(start, tr('light.ready'))
  start.title = reason ? reasonText(reason) : tr('light.readyTitle')
  phase.textContent = progressionText(g.depth - 1, 'title')
  count.textContent = plan ? tr('light.planHint') : waveLabel(currentWave(g))
  let hint = progressionText(g.depth - 1, 'hint')
  if (isRookArena(g) && !g.gates) {
    const state = rookHudState(g)
    const done = !!g.rook?.defeated || !state
    start.hidden = !plan || done
    start.disabled ||= !!reason || done
    startLabel(start, tr('light.ready'))
    start.title = reason ? reasonText(reason) : (done ? tr('light.rookDown') : tr('light.rookReadyTitle'))
    phase.textContent = progressionText(g.depth - 1, 'title')
    if (done) {
      count.textContent = tr('light.rookDown')
      hint = briefingText(rookBriefing(g))
    } else if (plan) {
      count.textContent = tr('light.rookPlan')
      hint = briefingText(ROOK_BRIEFING)
    } else {
      count.textContent = phaseName(state.phase) + ' · ' + Math.round(state.ratio * 100) + '%'
      hint = briefingText(rookBriefing(g))
    }
  } else if (g.gates) {
    start.hidden = true
    count.textContent = tr('light.bothGatesOpen')
    hint = tr('light.walkGreatwood')
  } else if (g.depth === 6) {
    const officer = g.units.find(u => u.task === 'officer')
    const incoming = plan || officer?.warded || g.tick === g.waveStart && !officer && !l.notice
    hint = !w ? tr('progress.rimeDefault')
      : incoming ? tr('progress.rimeIncoming')
      : officer ? tr('progress.rimeOfficer', { seconds: seconds(winchTicks - (officer.lift ?? 0)) })
      : tr(l.notice === 'Bypass open' ? 'progress.rimeOpened' : 'progress.rimeStopped')
  } else if (g.depth === 7) {
    if (plan) count.textContent = tr('light.yardPlan.' + w)
    const target = plan ? yardTarget(l)?.name : l.target
    const held = poweredSignals(g)
    const signals = held ? tr('light.barricadesUp', { count: held })
      : tr('light.raiseFlagHint')
    hint = l.breach ? tr('light.noRoadOpen')
      : target && elapsed <= 160 ? signals + tr('light.redRiflemanTo', { target, seconds: seconds(160 - elapsed) })
      : signals + tr('light.onlyRiflemenFlags')
  } else if (g.depth === 8) {
    const wave = plan || l.nextCreep != null ? tr('light.wavePrefix', { wave: w + 1, total: waves(g).length }) : ''
    count.textContent = wave + tr('light.crewAtFlag', { seconds: crewTime(elapsed) })
    hint = tr('light.ferryHint')
  } else if (g.depth === 9) {
    const shutter = lampShutter(g)
    const goal = shutterGoal(shutter)
    const guard = crankHeld(g) ? tr('light.crankBraced', { saves: 2 - (l.braced || 0) }) : tr('light.heroAtCrank')
    count.textContent = tr('light.waveShutter', { wave: g.wave + 1, total: waves(g).length, shutter: shutter + 1 })
    hint = plan ? (l.notice ? (l.notice === 'Bypass open' ? tr('progress.bypassOpen') : l.notice === 'Forced shutter · −1 heart' ? tr('light.forcedShutter') : reasonText(l.notice, l.notice)) + ' · ' : '') + tr('light.stopBeforeGold', { goal, guard })
      : l.open ? tr('light.fireLit') : tr('light.stoppedOf', { stopped: l.lift || 0, goal, guard })
  }
  threats.textContent = g.paused ? tr('light.paused') : hint
}


function threeWatchesHud(g, start, phase, count, threats) {
  const tw = g.threeWatches ?? {}
  const plan = g.phase === 'plan'
  const total = Math.max(1, threeWatchesWaves(g).length)
  const secured = !!tw.secured
  phase.textContent = areaName(g)
  start.hidden = false
  start.disabled ||= secured || g.phase !== 'plan'
  startLabel(start, tr(secured ? 'light.secured' : 'light.startWave'))
  start.title = secured ? tr('light.patrolSecuredTitle') : tr('light.readyTitle')
  if (secured) {
    count.textContent = tr('progress.patrolSecured')
    threats.textContent = g.paused ? tr('light.paused') : tr('light.threeWatchesSecure')
    return
  }
  const grant = threeWatchesNextGrant(g)
  const grantText = grant ? tr('hud.nextGrant', {
    seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
  }) : ''
  const roads = THREE_WATCHES_ROADS.map(road => road.short).join(' · ')
  if (plan) {
    count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) +
      ' · ' + tr('light.threeWatchesPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) })
    threats.textContent = g.paused ? tr('light.paused') : roads + ' · ' + grantText
    return
  }
  const upcoming = threeWatchesNextTwo(g)
  const current = (upcoming.current?.packets ?? []).map(packet =>
    (THREE_WATCHES_ROADS.find(road => road.id === packet.road)?.short ?? packet.road) + ' ' + packet.count)
  const next = (upcoming.next?.packets ?? []).map(packet =>
    (THREE_WATCHES_ROADS.find(road => road.id === packet.road)?.short ?? packet.road) + ' ' + packet.count)
  count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) + ' · ' + grantText
  threats.textContent = g.paused ? tr('light.paused')
    : tr('light.threeWatchesScripts', {
      current: current.join(', ') || '—', next: next.join(', ') || '—',
    })
}


function forkedPathHud(g, start, phase, count, threats) {
  const state = g.forkedPath ?? {}
  const plan = g.phase === 'plan'
  const total = Math.max(1, forkedPathWaves(g).length)
  const secured = !!state.secured
  phase.textContent = areaName(g)
  start.hidden = false
  start.disabled ||= secured || g.phase !== 'plan'
  startLabel(start, tr(secured ? 'light.secured' : 'light.startWave'))
  start.title = secured ? tr('light.patrolSecuredTitle') : tr('light.readyTitle')
  if (secured) {
    count.textContent = tr('progress.patrolSecured')
    threats.textContent = g.paused ? tr('light.paused') : tr('light.forkedPathSecure')
    return
  }
  const grant = forkedPathNextGrant(g)
  const grantText = grant ? tr('hud.nextGrant', {
    seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
  }) : ''
  const roads = FORKED_PATH_ROADS.map(road => tr('light.forkedRoad.' + road.id, undefined, road.short)).join(' · ')
  if (plan) {
    const upcoming = forkedPathNextTwo(g)
    const next = upcoming.current?.packets ?? []
    const summary = next.map(packet =>
      tr('light.forkedRoad.' + packet.road, undefined, packet.road) + ' ' + packet.count + ' ' +
      content('enemy', packet.type, 'name', rules.wave.enemies?.[packet.type]?.name ?? packet.type))
    count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) +
      ' · ' + tr('light.forkedPathPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) })
    threats.textContent = g.paused ? tr('light.paused') : roads + ' · ' + summary.join(', ') + ' · ' + grantText
    return
  }
  const upcoming = forkedPathNextTwo(g)
  const describe = list => (list ?? []).map(packet =>
    tr('light.forkedRoad.' + packet.road, undefined, packet.road) + ' ' + packet.count + ' ' +
    content('enemy', packet.type, 'name', rules.wave.enemies?.[packet.type]?.name ?? packet.type)).join(', ') || '—'
  count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) + ' · ' + grantText
  threats.textContent = g.paused ? tr('light.paused')
    : tr('light.forkedPathScripts', {
      current: describe(upcoming.current?.packets), next: describe(upcoming.next?.packets),
    })
}

function ironwoodHud(g, start, phase, count, threats) {
  const state = g.ironwood ?? {}
  const plan = g.phase === 'plan'
  const total = Math.max(1, ironwoodWaves(g).length)
  const secured = !!state.secured
  phase.textContent = areaName(g)
  start.hidden = false
  start.disabled ||= secured || g.phase !== 'plan'
  startLabel(start, tr(secured ? 'light.secured' : 'light.startWave'))
  start.title = secured ? tr('light.patrolSecuredTitle') : tr('light.readyTitle')
  if (secured) {
    count.textContent = tr('progress.patrolSecured')
    threats.textContent = g.paused ? tr('light.paused') : tr('light.ironwoodSecure')
    return
  }
  const grant = ironwoodNextGrant(g)
  const grantText = grant ? tr('hud.nextGrant', {
    seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots,
  }) : ''
  const roads = IRONWOOD_ROADS.map(road => tr('light.ironwoodRoad.' + road.id, undefined, road.short)).join(' · ')
  const describe = list => (list ?? []).map(packet =>
    tr('light.ironwoodRoad.' + packet.road, undefined, packet.road) + ' ' + packet.count + ' ' +
    content('enemy', packet.type, 'name', rules.wave.enemies?.[packet.type]?.name ?? packet.type)).join(', ') || '—'
  if (plan) {
    const upcoming = ironwoodNextTwo(g)
    count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) +
      ' · ' + tr('light.ironwoodPlan', { seconds: Math.ceil((g.countdown ?? 0) / 20) })
    threats.textContent = g.paused ? tr('light.paused')
      : roads + ' · ' + describe(upcoming.current?.packets) + ' · ' + grantText
    return
  }
  const upcoming = ironwoodNextTwo(g)
  count.textContent = tr('hud.waveHold', { wave: g.wave + 1, total }) + ' · ' + grantText
  threats.textContent = g.paused ? tr('light.paused')
    : tr('light.ironwoodScripts', {
      current: describe(upcoming.current?.packets), next: describe(upcoming.next?.packets),
    })
}

function gatheringStormHud(g, start, phase, count, threats) {
  const info = gatheringStormRoundInfo(g)
  const state = g.gatheringStorm ?? {}
  const secured = !!state.secured
  const plan = state.phase === 'plan'
  phase.textContent = areaName(g)
  start.hidden = false
  if (secured) {
    start.disabled = true
    startLabel(start, tr('light.secured'))
    start.title = tr('light.patrolSecuredTitle')
    count.textContent = tr('progress.patrolSecured')
    threats.textContent = g.paused ? tr('light.paused') : tr('light.gatheringStormSecure')
    return
  }
  const roundText = tr('gs.round', { round: info.round, total: info.total })
  const roundName = info.name ? tr('content.round.' + info.id + '.name', undefined, info.name) : ''
  const readyCount = info.readySeats.length
  const activeCount = info.activeSeats.length
  if (plan) {
    const mine = g.hero?.player
    const mineReady = mine != null && state.ready?.[String(mine)] === true
    const bossWarn = info.final ? ' · ' + tr('gs.bossRound') : ''
    start.hidden = false
    start.disabled ||= g.hero?.respawn || !g.hero?.active
    startLabel(start, tr(mineReady ? 'gs.unready' : 'gs.ready'))
    start.title = tr(mineReady ? 'gs.unreadyTitle' : 'gs.readyTitle')
    count.textContent = roundText + (roundName ? ' · ' + roundName : '') + ' · ' +
      tr('gs.readyCount', { ready: readyCount, total: activeCount }) + bossWarn
    const roads = GATHERING_STORM_ROADS.map(road =>
      tr('light.gatheringRoad.' + road.id, undefined, road.short)).join(' · ')
    const known = info.knownArmy.reduce((sum, group) => sum + group.count, 0)
    const hint = bossWarn
      ? tr('gs.finalHint')
      : gatheringStormNextRoundHasBoss(g)
        ? tr('gs.nextBoss')
        : tr('gs.finalAnnounced', { round: info.total }) + ' · ' + tr('gs.planHint')
    const seats = info.activeSeats.map(seat => tr('gs.seat', {
      name: controllerName(g.run?.roster, seat),
      state: info.readySeats.includes(seat) ? tr('gs.readyShort') : tr('gs.waitingShort'),
    })).join(' · ')
    threats.textContent = g.paused ? tr('light.paused')
      : roads + ' · ' + tr('gs.knownCount', { count: known }) + ' · ' + seats + ' · ' + hint
    return
  }
  start.hidden = true
  if (state.phase === 'reveal') {
    count.textContent = roundText + ' · ' + tr('gs.reveal', { seconds: Math.ceil((state.revealTicks ?? 0) / 20) })
    threats.textContent = g.paused ? tr('light.paused')
      : tr('gs.revealHint', { count: state.newcomerIds?.length ?? 0 }) +
        (gatheringStormIsBossRound(g) ? ' · ' + tr('gs.bossRound') : '')
    return
  }
  if (state.phase === 'fight') {
    count.textContent = roundText + ' · ⚔ ' + gatheringStormRemaining(g)
    threats.textContent = g.paused ? tr('light.paused')
      : (gatheringStormIsBossRound(g) ? tr('gs.finalFight') : tr('gs.fightHint'))
    return
  }
  count.textContent = roundText
  threats.textContent = g.paused ? tr('light.paused') : tr('gs.planHint')
}

function greatwoodHud(g, start, phase, count, threats) {
  const plan = g.phase === 'plan'
  const current = currentWave(g)
  const total = Math.max(1, waves(g).length)
  const bands = [...new Set((current?.groups ?? []).map(group => group.band))]
  const names = { north: tr('progress.direction.north'), centre: tr('progress.direction.centre'), south: tr('progress.direction.south') }
  const directions = bands.map(band => names[band] ?? band).join(' + ') || tr('progress.direction.centre')
  const stage = greatwoodPhase(g)
  const held = g.greatwood?.rings?.filter(ring => ring.progress === 60 && !(ring.inside?.[1] > 0)).length ?? 0
  const lost = g.greatwood?.rings?.filter(ring => ring.progress === -60).length ?? 0
  phase.textContent = areaName(g)
  start.hidden = false
  const reveal = stage === 'reveal' && (g.greatwood?.revealTicks ?? 0) > 0
  start.disabled ||= !!g.greatwood?.secured || g.phase !== 'plan' || reveal
  startLabel(start, tr(g.greatwood?.secured ? 'light.secured' : reveal ? 'light.muster' : 'light.startWave'))
  start.title = g.greatwood?.secured ? tr('light.patrolSecuredTitle')
    : reveal ? tr('light.watchWesternMuster')
      : tr('light.readyTitle')
  if (g.greatwood?.secured) {
    count.textContent = tr('progress.patrolSecured')
    threats.textContent = g.paused ? tr('light.paused') : tr('light.greatwoodSecure')
    return
  }
  if (stage === 'reveal') {
    count.textContent = tr('light.westernMuster', { seconds: Math.ceil((g.greatwood.revealTicks ?? 0) / 20) })
    threats.textContent = g.paused ? tr('light.paused')
      : tr('light.westernMusterHint')
    return
  }
  if (stage === 'opening') {
    const status = greatwoodOpeningStatus(g) ?? {}
    count.textContent = tr('light.waveHoldRings', { wave: g.wave + 1, total })
    const hold = ((status.holdTicks ?? 0) / 20).toFixed(1)
    threats.textContent = g.paused ? tr('light.paused')
      : plan ? tr('light.openingHint', { held, lost })
        : (status.intercept ? tr('light.openingIntercept', { count: status.bearersLeft ?? 0, held: status.held })
          : tr('light.riflemenHold')) + tr('light.holdSeconds', { hold })
  } else {
    const siege = greatwoodSiegeState(g)
    const siegeText = siege?.started
      ? tr('light.siegeText', { towers: siege.aliveTowers, state: tr(siege.shielded ? 'light.shieldUp' : 'progress.nexusExposedShort') })
      : ''
    const windowText = g.greatwood?.windowTicks > 0
      ? tr('light.windowText', { seconds: Math.ceil(g.greatwood.windowTicks / 20) }) : ''
    count.textContent = tr('light.waveDirections', { wave: g.wave + 1, total, directions }) + siegeText + windowText
    threats.textContent = g.paused ? tr('light.paused')
      : plan ? tr('light.planNext', { directions }) + siegeText
        : tr('light.holdThreeMazes', { held }) + siegeText
  }
}

function drawGreatwoodRings(c, g, view, ring, z) {
  const gold = '#ffdb83', teal = '#69ffe0', red = '#ff806d'
  for (const site of g.greatwood?.rings ?? []) {
    const tile = site.b * g.width + site.a
    if (isHidden(g, tile)) continue
    const live = isVisible(g, tile)
    const color = site.progress === 60 ? teal : site.progress === -60 ? red : site.progress < 0 ? red : gold
    ring([site.a, site.b], radius, color + (live ? '18' : '0c'), 0)
    c.strokeStyle = color + (live ? '88' : '44')
    c.lineWidth = 1 / z
    c.stroke()
    if (live) {
      const [u, v] = view.project(site.a, site.b, 1.2)
      c.save()
      c.translate(u, v)
      const scale = Math.min(2, 1 / z)
      c.scale(scale, scale)
      chip(c, 0, -4, site.name, color)
      c.restore()
    }
  }
}

function crewTime(t) {
  const interval = rules.wave.lane.interval
  const first = interval + Math.ceil(14 / 0.065)
  return seconds(t <= first ? first - t : (2 * interval - (t - first) % (2 * interval)) % (2 * interval))
}

function drawThreeWatchesRoads(c, g, view, ring, z) {
  if (!g.threeWatches) return
  const map = mapAt(g, 0)
  const gold = '#ffdb83'
  for (const road of THREE_WATCHES_ROADS) {
    const [u, v] = view.project(map.entries.find(e => e.id === road.id).a, road.entry.b, 0.8)
    c.save()
    c.translate(u, v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, road.name, gold)
    c.restore()
  }
  for (const glade of map.glades ?? []) {
    const color = glade.kind === 'outer' ? '#ffdb83' : '#8fe6a0'
    ring([glade.cx, glade.cy], Math.min(glade.rx, glade.ry), color + '18', 0)
    c.strokeStyle = color + '66'
    c.lineWidth = 1 / z
    c.stroke()
    const [u, v] = view.project(glade.cx, glade.cy - glade.ry + 0.4, 0.7)
    c.save()
    c.translate(u, v)
    const scale = Math.min(1.7, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, glade.name, color)
    c.restore()
  }
}


function drawForkedPathRoads(c, g, view, ring, z) {
  if (!g.forkedPath) return
  const map = mapAt(g, 0)
  const gold = '#ffdb83'
  for (const road of FORKED_PATH_ROADS) {
    const [u, v] = view.project(map.entries.find(e => e.id === road.id).a, road.entry.b, 0.8)
    c.save()
    c.translate(u, v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, tr('light.forkedRoad.' + road.id, undefined, road.name), gold)
    c.restore()
  }
  for (const glade of map.glades ?? []) {
    const color = glade.kind === 'hairpin' ? '#ffdb83' : glade.kind === 'straight' ? '#8fe6a0' : '#8fd9ff'
    ring([glade.cx, glade.cy], Math.min(glade.rx, glade.ry), color + '14', 0)
    c.strokeStyle = color + '55'
    c.lineWidth = 1 / z
    c.stroke()
    const [u, v] = view.project(glade.cx, glade.cy - glade.ry + 0.4, 0.7)
    c.save()
    c.translate(u, v)
    const scale = Math.min(1.7, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, tr('light.forkedGlade.' + glade.kind, undefined, glade.kind), color)
    c.restore()
  }
}

function drawIronwoodRoads(c, g, view, ring, z) {
  if (!g.ironwood) return
  const map = mapAt(g, 0)
  const gold = '#ffdb83'
  for (const road of IRONWOOD_ROADS) {
    const [u, v] = view.project(map.entries.find(e => e.id === road.id).a, road.entry.b, 0.8)
    c.save()
    c.translate(u, v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, tr('light.ironwoodRoad.' + road.id, undefined, road.name), gold)
    c.restore()
  }
  for (const glade of map.glades ?? []) {
    const color = glade.kind === 'hairpin' ? '#ffdb83' : glade.kind === 'straight' ? '#8fe6a0' : '#8fd9ff'
    ring([glade.cx, glade.cy], Math.min(glade.rx, glade.ry), color + '14', 0)
    c.strokeStyle = color + '55'
    c.lineWidth = 1 / z
    c.stroke()
    const [u, v] = view.project(glade.cx, glade.cy - glade.ry + 0.4, 0.7)
    c.save()
    c.translate(u, v)
    const scale = Math.min(1.7, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, tr('light.forkedGlade.' + glade.kind, undefined, glade.kind), color)
    c.restore()
  }
}

function drawGatheringStormRoads(c, g, view, ring, z) {
  if (!g.gatheringStorm) return
  const map = mapAt(g, 0)
  const gold = '#ffdb83'
  for (const road of GATHERING_STORM_ROADS) {
    const [u, v] = view.project(road.entry.a, road.entry.b, 0.8)
    c.save()
    c.translate(u, v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -4, tr('light.gatheringRoad.' + road.id, undefined, road.name), gold)
    c.restore()
  }
  for (const glade of map.glades ?? []) {
    const color = glade.kind === 'hairpin' ? '#ffdb83' : glade.kind === 'straight' ? '#8fe6a0' : '#8fd9ff'
    ring([glade.cx, glade.cy], Math.min(glade.rx, glade.ry), color + '14', 0)
    c.strokeStyle = color + '55'
    c.lineWidth = 1 / z
    c.stroke()
  }
  // Permanent formation markers with count chips; newcomers pulse gold.
  for (const group of g.gatheringStorm.army ?? []) {
    const stats = rules.wave.enemies?.[group.type] ?? {}
    const color = stats.color ?? '#ba3941'
    const [a, b] = formationPosition(g, group, 0)
    const newcomer = isGatheringStormNewcomer(g, group)
    ring([a, b], newcomer ? 0.8 : 0.55, (newcomer ? '#ffd46b' : color) + (newcomer ? '55' : '33'), 0)
    const [u, v] = view.project(a, b, 0.5)
    c.save()
    c.translate(u, v)
    const scale = Math.min(1.5, 1 / z)
    c.scale(scale, scale)
    chip(c, 0, -3, String(group.count), newcomer ? '#ffd46b' : color)
    c.restore()
  }
}

export function drawLight(c, g, view, ring, z) {
  if (isThreeWatches(g)) return drawThreeWatchesRoads(c, g, view, ring, z)
  if (isForkedPath(g)) return drawForkedPathRoads(c, g, view, ring, z)
  if (isIronwood(g)) return drawIronwoodRoads(c, g, view, ring, z)
  if (isGatheringStorm(g)) return drawGatheringStormRoads(c, g, view, ring, z)
  if (isGreatwood(g)) return drawGreatwoodRings(c, g, view, ring, z)
  const l = g.light
  if (!l) return
  const w = waveStep(g)
  const shutter = g.depth === 9 ? lampShutter(g) : -1
  const gold = '#ffdb83', teal = '#69ffe0', red = '#ff806d'
  const floor = (a,b) => elevationAt(g, cell(a,b,g.width))
  const point = (a,b,h = 0) => view.project(a,b,floor(a,b) + h)
  function label(a,b,text,color = gold,h = 1.35) {
    const [u,v] = point(a,b,h)
    c.save()
    c.translate(u,v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale,scale)
    chip(c, 0, -4, text, color)
    c.restore()
  }
  function rope(a,b,x,y,color,taut) {
    c.beginPath()
    c.moveTo(...point(a,b,0.6))
    c.lineTo(...point(x,y,0.6))
    c.lineWidth = 2 / z
    c.strokeStyle = color
    c.setLineDash(taut ? [] : [4/z,5/z])
    c.stroke()
    c.setLineDash([])
  }
  c.save()
  if (g.gates) {
    const camp = regionX(5,g.frontier,g) + 31
    for (const [id,b] of [['west',3],['east',17]]) label(camp,b,roads[id][0],teal)
    c.restore()
    return
  }
  if (g.depth === 6 && g.wave) {
    const officer = g.units.find(u => u.task === 'officer')
    const s = l.sites[0]
    if (g.phase === 'plan' || officer?.warded) {
      const [a,b] = officer ? position(officer,g.width) : [1, rimeBank(w)]
      rope(a,b,s.a,s.b,gold,false)
      label(s.a,s.b,tr('light.canvas.heroWinch'),gold,2.1)
    } else if (officer) {
      rope(s.a,s.b,22,10,red,true)
      label(officer.a,officer.b,tr('light.canvas.officer', { seconds: seconds(winchTicks-officer.lift) }),red,3.1)
      label(22,10,tr('light.canvas.sixRunners'),red,0.8)
    }
  }
  if (g.depth === 7) for (const bar of yardBarricades) {
    const site = l.sites.find(s => s.name === bar.flag)
    if (site?.powered) continue
    const vertical = bar.tiles[0][0] === bar.tiles.at(-1)[0]
    c.beginPath()
    for (const [a, b] of bar.tiles) {
      if (vertical) {
        c.moveTo(...point(a, b - 0.44, 0.14))
        c.lineTo(...point(a, b + 0.44, 0.14))
      } else {
        c.moveTo(...point(a - 0.44, b, 0.14))
        c.lineTo(...point(a + 0.44, b, 0.14))
      }
    }
    c.lineCap = 'round'
    c.strokeStyle = '#c89a63cc'
    c.globalAlpha = 0.6
    c.lineWidth = 3 / z
    c.setLineDash([4 / z, 4 / z])
    c.stroke()
    c.setLineDash([])
    c.globalAlpha = 1
    c.lineCap = 'butt'
  }
  for (const [i,s] of l.sites.entries()) {
    if (g.depth === 9 && i !== shutter) continue
    const held = g.depth === 9 && crankHeld(g)
    const color = s.powered || held ? teal : s.progress < 0 ? red : gold
    if (s.progress != null || g.depth === 9) {
      ring([s.a,s.b],radius,color + '10',floor(s.a,s.b))
      c.strokeStyle = color + '66'
      c.lineWidth = 1 / z
      c.stroke()
    }
    if (g.phase === 'plan' && g.depth === 7 && s === yardTarget(l)) {
      label(0,10,tr('light.canvas.riflemanEight'),red)
    }
    if (g.depth === 9) {
      // Follow the live route so the marker moves when builders divert it.
      const route = roadRoute(g)
      const end = route.findIndex(tile => x(tile,g.width) === s.a)
      if (end >= 0) {
        const tile = route[end]
        c.beginPath()
        for (const id of route.slice(0,end+1)) c.lineTo(...point(x(id,g.width),y(id,g.width),0.14))
        c.lineJoin = 'round'
        c.lineWidth = 9/z
        c.strokeStyle = '#53272366'
        c.stroke()
        c.setLineDash([6/z,9/z])
        c.lineDashOffset = -g.tick % 15 / z
        c.lineWidth = 3/z
        c.strokeStyle = '#ffcb91'
        c.stroke()
        c.setLineDash([])
        const row = y(tile,g.width)
        rope(s.a,0,s.a,20,gold,false)
        rope(s.a,row-1,s.a,row+1,gold,true)
        label(s.a,row,l.open ? tr('progress.lit') : tr('progress.stopCount', { count: shutterGoal(shutter) }),gold,0.8)
      }
      label(s.a,s.b,held ? tr('light.canvas.braced', { saves: 2 - (l.braced || 0) }) : tr('light.canvas.heroCrank'),color,4.15)
      continue
    }
    if (s.name === 'Winch') {
      if (!g.wave) continue
      if (g.phase === 'plan') label(1, rimeBank(w), tr('light.canvas.officerGuards'), red)
    }
    if (g.depth === 6) continue
    let suffix = s.progress == null ? '' : ' · ' + Math.round(Math.abs(s.progress)*100/capture) + '%'
    if (g.depth === 7 && s.powered) suffix += ' · barricade up'
    if (g.depth === 8) suffix += ' · ' + crewTime(g.phase === 'plan' ? 0 : g.tick - g.waveStart)
    label(s.a,s.b,siteName(s) + suffix,color)
  }
  for (const u of [...g.units,...g.allies]) {
    const [a,b] = position(u,g.width)
    if (u.task === 'officer' && g.depth !== 6) label(a,b,u.warded ? tr('light.canvas.shieldedOfficer') : u.lift ? seconds(winchTicks-u.lift) : tr('enemy.task.officer'),red)
    if (g.depth === 6 && u.task === 'officer' && u.warded && a < 15) label(a,b,tr('light.canvas.shielded'),red)
    if (u.task === 'bearer') label(a,b,'→ '+u.goal,red)
    if (u.crew) label(a,b,tr('light.canvas.gunCrew'),teal)
  }
  drawRookFloor(c, g, view, z, point, label)
  c.restore()
}

export const bells = {
  arm() {
    combatAudio.arm()
  },
  stroke(delay = 0, pan = 0, pitch = 523) {
    return combatAudio.bell({ delay, pan, pitch })
  },
  answer() {
    combatAudio.duckEffects(2.1, 0.5)
    for (const delay of [0, 0.22, 0.44]) this.stroke(delay)
    this.stroke(1.3, -0.85, 392)
    this.stroke(1.65, 0.85, 659)
  },
}
