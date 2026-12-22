import { shutterGoal, winchTicks, waveStep, lampShutter } from './light.js'
import { rules, waves, currentWave, waveComposition } from './config.js'
import { capture, contested, flagOwner, controlledFlags, ticketStart, deathTicket } from './camp-map.js'
import { isGreatwood, greatwoodMaskBit } from './greatwood-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { threeWatchesNextGrant } from './three-watches.js'
import { isRookArena, rookPhaseLabel, ROOK_BRIEFING } from './rook.js'
import { t, content } from './i18n.js'

const objectiveFallback = {
  camp: 'Outnumber rivals at A, B or C to capture it. Each flag you hold drains 1 enemy ticket per second, and each death costs ' + deathTicket + '. Empty the enemy pool of ' + ticketStart + ' tickets to win.',
  forest: 'Shape the maze. Keep a route open from the violet portal to the keep.',
  ruins: 'Escort teal creeps. Break both red towers, then the nexus. Builders have just two gold pads.',
  ravine: 'Raiders cut across the ravine floor. Build on the ridges above them.',
}
export const objectives = {}
for (const key of Object.keys(objectiveFallback)) {
  Object.defineProperty(objectives, key, {
    enumerable: true,
    get: () => key === 'camp'
      ? t('objectives.desc.camp', { death: deathTicket, tickets: ticketStart }, objectiveFallback.camp)
      : t('objectives.desc.' + key, undefined, objectiveFallback[key]),
  })
}

export const SCORE_TARGET = ticketStart

function waveInfo(g, endless = false) {
  const total = Math.max(1, waves(g).length)
  const index = Math.max(0, Math.floor(Number(g.wave) || 0))
  if (endless) {
    const cycle = Math.floor(index / total) + 1
    return {
      status: t('objectives.wave') + ' ' + t('objectives.waveNumber', { number: index + 1 }) +
        (cycle > 1 ? t('objectives.cycleSuffix', { cycle }) : ''),
      meter: { label: t('objectives.wavesThisCycle'), value: index % total, max: total },
    }
  }
  return {
    status: t('objectives.waveOf', { wave: Math.min(total, index + 1), total }),
    meter: { label: t('objectives.wavesCleared'), value: Math.min(total, index), max: total },
  }
}

function defenseObjective(g, { title, detail, icon, tone, endless = false }) {
  const wave = waveInfo(g, endless)
  return { tone, icon, title, detail, status: wave.status, meter: wave.meter }
}

function securedObjective() {
  return {
    tone: 'jade',
    icon: 'check',
    title: t('objectives.frontierSecured'),
    detail: t('objectives.frontierSecuredDetail'),
    status: t('objectives.secured'),
  }
}

function laneObjective(g) {
  const sector = g.mode === 'journey' ? g.frontier : 1
  const units = Array.isArray(g.units) ? g.units : []
  const towers = units.filter(u => u.structure === 'Tower' && u.sector === sector && (u.hp ?? 0) > 0).length
  const nexus = units.some(u => u.structure === 'Nexus' && u.sector === sector && (u.hp ?? 0) > 0)
  return {
    towers,
    nexus,
    steps: [
      {
        label: t('objectives.breakRedTowers'),
        state: towers ? 'active' : 'done',
        note: towers ? t('objectives.leftCount', { count: towers }) : t('objectives.clear'),
      },
      {
        label: t('objectives.destroyRedNexus'),
        state: !nexus ? 'done' : towers ? 'pending' : 'active',
        note: !nexus ? t('objectives.clear') : '',
      },
    ],
  }
}

function ruinsObjective(g) {
  const lane = laneObjective(g)
  return {
    tone: 'amber',
    icon: 'tower',
    title: t('objectives.breakSunkenRoad'),
    detail: objectives.ruins,
    status: !lane.nexus ? t('objectives.secured')
      : lane.towers ? t('objectives.towersLeft', { count: lane.towers })
      : t('objectives.nexusExposed'),
    steps: lane.steps,
  }
}

function campObjective(g) {
  const c = g.camp ?? {}
  const list = Array.isArray(c.flags) ? c.flags : []
  const raw = Array.isArray(c.tickets) ? c.tickets : [ticketStart, ticketStart]
  const teal = Math.max(0, Math.min(ticketStart, Math.ceil(Number.isFinite(raw[0]) ? raw[0] : ticketStart)))
  const red = Math.max(0, Math.min(ticketStart, Math.ceil(Number.isFinite(raw[1]) ? raw[1] : ticketStart)))
  const held = controlledFlags(c)
  const diff = teal - red
  const lead = diff > 0 ? t('objectives.tealLead', { amount: diff })
    : diff < 0 ? t('objectives.redLead', { amount: -diff }) : t('camp.tied')
  const winner = c.winner
  const marks = list.map((flag, index) => {
    const label = flag.id ?? flag.name ?? 'ABC'[index] ?? String(index + 1)
    const owner = flagOwner(flag)
    const progress = Math.round(Math.abs(flag.progress ?? 0) * 100 / Math.max(1, capture))
    const task = t('objectives.captureFlag', { label })
    if (flag.inside && contested(flag))
      return { label, task, state: 'active', taskState: 'active', note: t('objectives.contested'), title: t('objectives.flagTitle', { label, state: t('objectives.contested') }) }
    if (owner === 0)
      return { label, task, state: 'teal', taskState: 'done', note: t('common.teal'), title: t('objectives.flagTitle', { label, state: t('common.teal') }) }
    if (owner === 1)
      return { label, task, state: 'red', taskState: 'danger', note: t('common.red'), title: t('objectives.flagTitle', { label, state: t('common.red') }) }
    if ((flag.progress ?? 0) > 0)
      return { label, task, state: 'teal', taskState: 'active', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.teal'), progress }) }
    if ((flag.progress ?? 0) < 0)
      return { label, task, state: 'red', taskState: 'danger', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.red'), progress }) }
    return { label, task, state: 'pending', taskState: 'pending', note: t('objectives.neutral'), title: t('objectives.flagTitle', { label, state: t('objectives.neutral') }) }
  })
  return {
    tone: winner === 1 ? 'rose' : winner === 0 ? 'green' : 'teal',
    icon: 'flag',
    title: t(g.mode === 'journey' ? 'objectives.holdCourtyard' : 'objectives.captureFlags'),
    detail: objectives.camp,
    status: winner === 0 ? t('objectives.tealVictory') : winner === 1 ? t('objectives.redVictory')
      : g.phase === 'play' ? t('objectives.campStatus', { lead, teal: held[0], red: held[1] })
      : t('objectives.ticketsEach', { tickets: ticketStart }),
    scores: [
      { label: t('common.teal'), value: teal, max: SCORE_TARGET, tone: 'teal', remaining: true },
      { label: t('common.red'), value: red, max: SCORE_TARGET, tone: 'red', remaining: true },
    ],
    marks,
  }
}

export function rimeBriefing(g) {
  const officer = g.units.find(u => u.task === 'officer')
  const plan = g.phase === 'plan'
  const w = waveStep(g)
  const incoming = plan || officer?.warded || g.tick === g.waveStart && !officer && !g.light.notice
  const opened = !plan && g.light.notice === 'Bypass open'
  const column = waveComposition(currentWave(g))
  const mixed = column.length > 1
  const steps = []
  if (column.length || opened) steps.push({
    label: t(mixed ? 'objectives.stopColumn' : 'objectives.stopRunners'), state: 'active',
    note: mixed ? column.map(({ count, name }) => t('objectives.enemyCount', {
      count, name: content('enemy', name.toLowerCase().replace(/s$/, ''), 'name', name).toLowerCase(),
    })).join(' · ')
      : opened ? t('objectives.finalBend') : String(column[0].count),
  })
  let detail = t('objectives.rimeDefault')
  if (w) {
    const seconds = Math.ceil((winchTicks - (officer?.lift ?? 0)) / 20) + 's'
    steps.push({
      label: t(incoming ? 'objectives.sendHeroWinch' : opened ? 'objectives.bypassOpen' : 'objectives.killOfficer'),
      state: incoming ? 'active' : officer || opened ? 'danger' : 'done',
      note: incoming ? (plan ? 'H' : t('objectives.shielded')) : officer ? seconds : opened ? '+6' : t('objectives.stopped'),
    })
    detail = incoming ? t('objectives.rimeIncoming')
      : officer ? t('objectives.rimeOfficer', { seconds })
      : opened ? t('objectives.rimeOpened')
      : t('objectives.rimeStopped')
  }
  return { detail, steps }
}

function lightObjective(g) {
  const l = g.light
  const depth = g.depth
  const journalEntry = rules.journal[g.gates ? 10 : depth - 1]
  const detail = journalEntry ? content('journal', journalEntry.id, 'hint', journalEntry.hint) : ''
  if (g.gates) {
    const roads = [['west', 'West'], ['east', 'East']].map(([id, label]) => {
      const gate = g.gates[id] ?? {}
      const state = g.outing === id ? 'active' : gate.visited ? 'done' : gate.scouted ? 'active' : 'pending'
      const note = t(g.outing === id ? 'objectives.exploring' : gate.visited ? 'objectives.visited' : gate.scouted ? 'objectives.scouted' : 'objectives.unscouted')
      const road = t('objectives.roadName', { label: t('objectives.direction.' + id) })
      return { label: t('objectives.direction.' + id), task: road, state, note, title: road + ' · ' + note }
    })
    return {
      tone: 'jade',
      icon: 'compass',
      title: t('objectives.scoutRoads'),
      detail,
      status: g.outing ? t('objectives.exploring') : t('objectives.bothGatesOpen'),
      marks: roads,
    }
  }
  if (l.location === 'rook') {
    const boss = g.units?.find(u => u.arenaBoss && u.id === g.rook?.bossId) ??
      g.units?.find(u => u.arenaBoss)
    const defeated = !!(g.gates || g.rook?.defeated || !boss || boss.hp <= 0)
    const phase = Math.max(0, Math.min(2, g.rook?.phase ?? 0))
    const hp = boss ? Math.max(0, Math.min(boss.max || 1, boss.hp || 0)) : 0
    const max = boss ? Math.max(1, boss.max || 1) : 1
    const marks = l.sites.map((site, index) => {
      const label = site.name ?? 'AB'[index] ?? String(index + 1)
      const progress = Math.round(Math.abs(site.progress ?? 0) * 100 / Math.max(1, capture))
      const owner = (site.progress ?? 0) >= capture ? 0 : (site.progress ?? 0) <= -capture ? 1 : null
      const task = t('objectives.takeFlag', { label })
      if (owner === 0) return { label, task, state: 'teal', taskState: 'done', note: t('objectives.tealFire'), title: t('objectives.riflePostTitle', { label, team: t('common.teal') }) }
      if (owner === 1) return { label, task, state: 'red', taskState: 'danger', note: t('objectives.redFire'), title: t('objectives.riflePostTitle', { label, team: t('common.red') }) }
      if ((site.progress ?? 0) > 0) return { label, task, state: 'active', taskState: 'active', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.teal'), progress }) }
      if ((site.progress ?? 0) < 0) return { label, task, state: 'danger', taskState: 'danger', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.red'), progress }) }
      return { label, task, state: 'pending', taskState: 'pending', note: t('objectives.neutral'), title: t('objectives.flagTitle', { label, state: t('objectives.neutral') }) }
    })
    const status = defeated ? t('objectives.rookDefeated')
      : g.phase === 'play' ? t('rook.phase.' + Math.min(2, phase)) + ' · ' + Math.round((hp / max) * 100) + '%'
      : t('objectives.prepareArena')
    const journal = rules.journal[9]
    return {
      tone: defeated ? 'jade' : marks.some(m => m.state === 'red') ? 'rose' : 'gold',
      icon: 'flag',
      title: t('objectives.killRook'),
      detail: journal ? content('journal', journal.id, 'hint', journal.hint) : ROOK_BRIEFING,
      status,
      marks,
      steps: [
        { label: t('objectives.defeatRook'), state: defeated ? 'done' : 'active',
          note: defeated ? t('objectives.down') : t('rook.phase.' + Math.min(2, phase)) },
        { label: t('objectives.holdRoad'), state: g.hp > 0 ? 'active' : 'danger',
          note: t(g.hp === 1 ? 'objectives.heartOne' : 'objectives.heartMany', { count: g.hp }) },
      ],
    }
  }
  if (depth === 7 && l.location === 'yard') {
    const wave = waveInfo(g, g.mode === 'endless')
    const powered = l.sites.filter(s => s.powered).length
    const marks = l.sites.map((site, index) => {
      const label = site.name ?? 'ABC'[index] ?? String(index + 1)
      const progress = Math.round(Math.abs(site.progress ?? 0) * 100 / Math.max(1, capture))
      const task = t('objectives.raiseBarricade', { label })
      if (site.powered)
        return { label, task, state: 'done', note: t('objectives.up'), title: t('objectives.barricadeTitle', { label, state: t('objectives.barricadeUp') }) }
      if ((site.progress ?? 0) > 0)
        return { label, task, state: 'active', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.teal'), progress }) }
      if ((site.progress ?? 0) < 0)
        return { label, task, state: 'danger', note: progress + '%', title: t('objectives.flagCapturing', { label, team: t('common.red'), progress }) }
      return { label, task, state: 'pending', note: t('objectives.down'), title: t('objectives.barricadeTitle', { label, state: t('objectives.barricadeDown') }) }
    })
    return {
      tone: powered === 3 ? 'jade' : 'gold',
      icon: 'flag',
      title: t('objectives.raiseBarricades'),
      detail,
      status: t('objectives.barricadesUp', { count: powered }),
      meter: wave.meter,
      marks,
    }
  }
  if (depth === 8 || l.location === 'ferry') {
    const site = l.sites?.[0]
    const progress = site?.progress ?? 0
    const powered = !!site?.powered
    const percent = Math.round(Math.abs(progress) * 100 / Math.max(1, capture))
    const ferryLabel = site?.name ?? t('objectives.ferry')
    const flag = site ? {
      label: ferryLabel,
      task: t('objectives.holdFerryFlag'),
      state: powered ? 'done' : progress < 0 ? 'danger' : 'active',
      note: powered ? t('objectives.held') : !progress ? t('objectives.neutral') : percent + '%',
      title: ferryLabel + ' · ' + (powered ? t('objectives.held') : progress < 0 ? t('objectives.flagCapturingPlain', { team: t('common.red'), progress: percent }) : progress > 0 ? t('objectives.flagCapturingPlain', { team: t('common.teal'), progress: percent }) : t('objectives.neutral')),
    } : null
    const lane = laneObjective(g)
    return {
      tone: powered ? 'teal' : progress < 0 ? 'rose' : 'gold',
      icon: 'flag',
      title: t('objectives.holdFerryFlag'),
      detail,
      status: powered ? t('objectives.flagHeld') : progress < 0 ? t('objectives.redGaining') : t('objectives.raiseFlag'),
      marks: flag ? [flag] : [],
      steps: lane.steps,
    }
  }
  if (depth === 9) {
    const w = waveStep(g)
    const shutter = lampShutter(g, w)
    const max = shutterGoal(shutter)
    return {
      tone: 'gold',
      icon: 'flame',
      title: t('objectives.relightLampHouse'),
      detail,
      status: t('objectives.lampStatus', { wave: w + 1, total: waves(g).length, shutter: shutter + 1 }),
      marks: ['near', 'middle', 'far'].map((id, i) => {
        const done = i < shutter || (w > 2 && i !== shutter) ||
          (i === shutter && g.phase === 'play' && l.open)
        return {
          label: t('objectives.shutterLabel', { name: t('objectives.shutter.' + id) }),
          state: done ? 'done' : i === shutter ? 'active' : 'pending',
          note: done ? t('objectives.lit') : t('objectives.stopCount', { count: shutterGoal(i) }),
        }
      }),
      meter: { label: t('objectives.runnersStopped'), value: g.phase === 'plan' ? 0 : Math.min(max, l.lift ?? 0), max },
    }
  }
  const wave = waveInfo(g, g.mode === 'endless')
  return {
    tone: 'gold',
    icon: depth === 6 ? 'shield' : 'flame',
    title: depth === 6 ? t('objectives.holdWinch')
      : rules.journal[depth - 1] ? content('journal', rules.journal[depth - 1].id, 'title', rules.journal[depth - 1].title) : t('objectives.holdLine'),
    ...(depth === 6 ? rimeBriefing(g) : { detail }),
    status: wave.status,
    meter: wave.meter,
  }
}


function greatwoodObjective(g) {
  const gw = g.greatwood ?? {}
  const rings = Array.isArray(gw.rings) ? gw.rings : []
  const total = Math.max(1, waves(g).length)
  const waveNumber = Math.max(0, Number(g.wave) || 0)
  const cycle = Math.floor(waveNumber / total)
  const index = waveNumber % total
  const current = currentWave(g)
  const bands = [...new Set((current?.groups ?? []).map(group => group.band))]
  const directionName = band => t('objectives.direction.' + band, undefined, band)
  const directions = bands.map(directionName).join(' + ') || t('objectives.direction.north')
  const phase = gw.phase ?? 'opening'
  const journal = rules.journal[11]
  const detail = journal ? content('journal', journal.id, 'hint', journal.hint) : t('objectives.greatwoodDetail')
  const ringMarks = () => {
    const held = [0, 0]
    const marks = rings.map(ring => {
      const tile = ring.b * g.width + ring.a
      const known = greatwoodMaskBit(gw.explored, tile)
      const owner = ring.progress === capture ? 0 : ring.progress === -capture ? 1 : null
      if (owner !== null) held[owner]++
      const percent = Math.round(Math.abs(ring.progress ?? 0) * 100 / Math.max(1, capture))
      const active = ring.inside && ring.inside[0] > 0 && ring.inside[0] === ring.inside[1]
      const label = ring.name ?? ring.id ?? t('objectives.ring')
      const task = t('objectives.holdLabel', { label })
      if (active) return { label, task, state: 'active', note: t('objectives.contested'), title: t('objectives.flagTitle', { label, state: t('objectives.contested') }) }
      if (owner === 0) return { label, task, state: 'teal', note: t('common.teal'), title: t('objectives.flagTitle', { label, state: t('common.teal') }) }
      if (owner === 1) return { label, task, state: 'red', note: t('common.red'), title: t('objectives.flagTitle', { label, state: t('common.red') }) }
      if ((ring.progress ?? 0) > 0) return { label, task, state: 'teal', note: known ? percent + '%' : t('objectives.scout'), title: t('objectives.flagCapturingPlain', { label, team: t('common.teal'), progress: percent }) }
      if ((ring.progress ?? 0) < 0) return { label, task, state: 'red', note: percent + '%', title: t('objectives.flagCapturingPlain', { label, team: t('common.red'), progress: percent }) }
      return { label, task, state: 'pending', note: known ? t('objectives.neutral') : t('objectives.unscouted'), title: t('objectives.flagTitle', { label, state: known ? t('objectives.neutral') : t('objectives.unscouted') }) }
    })
    return { marks, held }
  }
  if (phase === 'opening') {
    const { marks, held } = ringMarks()
    const target = gw.tuning?.openingHoldTicks ?? rules.wave.greatwood?.openingHoldTicks ?? 160
    const intercept = gw.openingIntercept || gw.openingRifleman === false ||
      !(g.party ?? []).some(h => h.type === 'ranger')
    const hold = Math.min(target, gw.holdTicks ?? 0)
    const seconds = Math.round(hold / 2) / 10
    const status = gw.secured ? t('objectives.patrolSecured')
      : gw.holdBanked ? t('objectives.clearingBanked')
      : t('objectives.openingStatus', { seconds, target: target / 20 }) +
        (intercept ? t('objectives.bearersLeft', { count: Math.max(0, (gw.openingBearersTotal ?? 0) - (gw.openingBearersDefeated ?? 0)) }) : '')
    return {
      tone: held[1] ? 'rose' : held[0] >= 2 ? 'teal' : 'gold',
      icon: 'flag', title: content('world', 'greatwood', 'name', 'The Greatwood'),
      detail: intercept ? t('objectives.noRiflemanDetail') : detail,
      status,
      meter: { label: t('objectives.holdTwoRings'), value: Math.floor(hold / 20), max: Math.floor(target / 20) },
      marks,
    }
  }
  if (phase === 'reveal') {
    return {
      tone: 'gold', icon: 'flag', title: content('world', 'greatwood', 'name', 'The Greatwood'),
      detail: t('objectives.revealDetail'),
      status: t('objectives.revealStatus', { seconds: Math.ceil((gw.revealTicks ?? 0) / 20) }),
      meter: { label: t('objectives.muster'), value: Math.max(0, 120 - (gw.revealTicks ?? 0)), max: 120 },
      marks: [],
    }
  }
  const marks = []
  const supplies = gw.supplies ?? {}
  const supplyDefs = {
    north: { name: t('objectives.supplyDef.north'), a: 50, b: 23 },
    south: { name: t('objectives.supplyDef.south'), a: 50, b: 43 },
  }
  for (const id of ['north', 'south']) {
    const def = supplyDefs[id]
    const claimed = supplies[id] === true
    const progress = gw.supplyProgress?.[id] ?? 0
    marks.push({
      label: def.name, task: t('objectives.scoutTask', { name: def.name }),
      state: claimed ? 'teal' : progress > 0 ? 'active' : 'pending',
      note: claimed ? t('objectives.suppliesSecuredNote') : progress > 0 ? Math.round(progress / 2) + '%' : t('objectives.optionalSupplies'),
      title: def.name + (claimed ? t('objectives.suppliesSecured') : t('objectives.suppliesHint')),
    })
  }
  const siege = gw.siege ?? {}
  const live = (g.units ?? []).filter(u => u.siege && u.hp > 0)
  const towers = live.filter(u => u.structure === 'Tower')
  const nexus = live.find(u => u.structure === 'Nexus')
  const siegeActive = !!siege.active || !!siege.started
  let shield = null, vulnerable = null
  if (siegeActive) {
    const towerDefs = [
      ['north', t('objectives.siegeTower.north')], ['centre', t('objectives.siegeTower.centre')], ['south', t('objectives.siegeTower.south')],
    ]
    for (const [id, label] of towerDefs) {
      const standing = towers.find(u => u.lane === id)
      marks.push({
        label, task: t('objectives.destroyLabel', { label }),
        state: standing ? 'red' : 'done',
        note: standing ? t('objectives.standing') : t('objectives.down'),
        title: label + (standing ? t('objectives.enemyHeroTowerHp', { hp: standing.hp }) : t('objectives.destroyedSuffix')),
      })
    }
    const shielded = !!nexus && towers.length > 1
    shield = { towers: towers.length, required: 2, dropped: !shielded }
    vulnerable = nexus && !shielded
      ? { kind: 'Nexus', id: nexus.id, a: nexus.a, b: nexus.b, label: t('content.structure.nexus.name') }
      : towers[0]
        ? { kind: 'Tower', id: towers[0].id, a: towers[0].a, b: towers[0].b, label: t('objectives.siegeTower.label') }
        : null
    marks.push({
      label: t('content.structure.nexus.name'), task: t('objectives.destroyNexus'),
      state: !nexus ? 'done' : shielded ? 'pending' : 'active',
      note: !nexus ? t('objectives.destroyed') : shielded ? t('objectives.shieldUpTowers', { count: towers.length }) : t('objectives.shieldDown'),
      title: !nexus ? t('objectives.nexusDestroyed')
        : shielded ? t('objectives.nexusShieldedDestroyTwo', { count: towers.length })
          : t('objectives.nexusExposed'),
    })
  }
  const cycleLabel = g.mode === 'endless' && cycle > 0 ? t('objectives.cyclePrefix', { cycle: cycle + 1 }) : ''
  const siegeLabel = siegeActive
    ? t('objectives.siegeSuffix', {
      count: towers.length,
      state: nexus && towers.length > 1 ? t('objectives.nexusShielded') : t('objectives.nexusExposedShort'),
    })
    : ''
  const status = gw.secured ? t('objectives.patrolSecured')
    : waveNumber < total && waveNumber === 18 ? t('objectives.siegeWarns')
      : g.phase === 'play' ? cycleLabel + directions + siegeLabel
        : t('objectives.planPrefix') + cycleLabel + t('objectives.nextPrefix') + directions + siegeLabel
  return {
    tone: gw.secured ? 'jade' : siegeActive ? (nexus ? 'rose' : 'teal') : 'gold',
    icon: 'flag', title: content('world', 'greatwood', 'name', 'The Greatwood'),
    detail: siegeActive
      ? t('objectives.greatwoodSiegeDetail')
      : t('objectives.greatwoodScoutDetail'),
    status,
    meter: { label: t('objectives.wavesCleared'), value: Math.min(total, index), max: total },
    marks,
    shield,
    vulnerable,
    shieldCount: siegeActive ? towers.length : null,
    vulnerableTarget: vulnerable,
  }
}

function threeWatchesObjective(g) {
  const tw = g.threeWatches ?? {}
  const total = Math.max(1, waves(g).length)
  const index = Math.min(total, Math.max(0, Number(g.wave) || 0) + 1)
  const journal = rules.journal?.find?.(entry => entry.id === 'three-watches')
  const grant = threeWatchesNextGrant(g)
  const roads = ['north', 'middle', 'south'].map(id => t('objectives.direction.' + id, undefined, id))
  const status = tw.secured ? t('objectives.patrolSecured')
    : g.phase === 'plan'
      ? t('objectives.planPrefix') + roads.join(' + ')
      : t('objectives.waveOf', { wave: index, total }) +
        (grant ? ' · ' + t('hud.nextGrant', { seconds: Math.ceil(grant.inTicks / 20), gold: grant.gold, slots: grant.slots }) : '')
  return {
    tone: tw.secured ? 'jade' : 'gold',
    icon: 'tower',
    title: content('world', 'three-watches', 'name', 'The Three Watches'),
    detail: journal ? content('journal', journal.id, 'hint', journal.hint) : '',
    status,
    meter: { label: t('objectives.wavesCleared'), value: tw.secured ? total : Math.min(total, Math.max(0, index - 1)), max: total },
  }
}

// Structured objective model for the deployment briefing. Pure so the client
// can render every mode consistently and tests can cover each state transition.
export function objectiveFor(g) {
  if (!g) return null
  if (isThreeWatches(g)) return threeWatchesObjective(g)
  if (isGreatwood(g)) return greatwoodObjective(g)
  if (g.light) return lightObjective(g)
  const area = ['ravine', 'forest', 'ruins', 'camp'].includes(g.mode) ? g.mode : g.area
  const endless = g.mode === 'endless' || ['ravine', 'forest', 'ruins'].includes(g.mode)
  if (g.camp || area === 'camp') return campObjective(g)
  if (area === 'ruins') return ruinsObjective(g)
  if (g.mode === 'journey') {
    if (g.cleared) return securedObjective()
    if (area === 'forest')
      return defenseObjective(g, {
        title: t('objectives.defendKeep'), detail: objectives.forest, icon: 'shield', tone: 'jade',
      })
    if (area === 'ravine')
      return defenseObjective(g, {
        title: t('objectives.holdRavine'), detail: objectives.ravine, icon: 'path', tone: 'gold',
      })
  }
  if (endless && area === 'forest')
    return defenseObjective(g, {
      title: t('objectives.shapeMaze'), detail: objectives.forest, icon: 'path', tone: 'jade', endless: true,
    })
  if (endless && area === 'ravine')
    return defenseObjective(g, {
      title: t('objectives.holdRavine'), detail: objectives.ravine, icon: 'path', tone: 'gold', endless: true,
    })
  if (g.cleared) return securedObjective()
  return defenseObjective(g, {
    title: t('objectives.defendKeep'), detail: objectives.forest, icon: 'shield', tone: 'jade',
  })
}

function checklistState(state) {
  if (state === 'done' || state === 'teal' || state === 'green') return 'done'
  if (state === 'danger' || state === 'red') return 'danger'
  if (state === 'active') return 'active'
  return 'pending'
}

function waveChecklist(g, meter) {
  const total = Math.max(1, meter.max)
  const endless = meter.label === t('objectives.wavesThisCycle')
  const index = Math.max(0, Math.floor(Number(g.wave) || 0))
  const base = endless ? Math.floor(index / total) * total : 0
  const current = endless ? index % total : Math.min(total - 1, index)
  return Array.from({ length: total }, (_, i) => {
    const state = i < current ? 'done' : i === current ? 'active' : 'pending'
    const note = state === 'done' ? t('objectives.cleared') : state === 'active' ? t(g.phase === 'play' ? 'objectives.inProgress' : 'objectives.next') : ''
    return { label: t('objectives.waveLabel', { number: base + i + 1 }), state, note }
  })
}

// Compact bottom-corner checklist: every objective becomes a short set of
// trackable tasks with live checked/current/pending states.
export function objectiveHudFor(g) {
  const view = objectiveFor(g)
  if (!view) return null
  const items = []
  if (view.marks?.length) {
    for (const mark of view.marks) items.push({
      label: mark.task ?? mark.label,
      state: checklistState(mark.taskState ?? mark.state),
      note: mark.note,
      title: mark.title,
    })
  }
  if (view.steps?.length) {
    for (const step of view.steps) items.push({
      label: step.label,
      state: checklistState(step.state),
      note: step.note,
    })
  }
  let meter = view.meter ?? null
  if (!items.length && meter) {
    for (const item of waveChecklist(g, meter)) items.push(item)
    meter = null
  }
  if (!items.length) items.push({
    label: view.title,
    state: view.status === t('objectives.secured') ? 'done' : 'active',
    note: view.status ?? '',
  })
  return {
    tone: view.tone ?? 'gold',
    icon: view.icon ?? 'flag',
    title: view.title,
    detail: view.detail,
    status: view.status,
    items,
    meter,
    scores: view.scores ?? null,
  }
}
