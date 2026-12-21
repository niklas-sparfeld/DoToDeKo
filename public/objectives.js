import { shutterGoal, winchTicks, waveStep, lampShutter, pinPhase } from './light.js'
import { rules, waves, currentWave, waveComposition } from './config.js'
import { capture, contested, flagOwner, controlledFlags, ticketStart, deathTicket } from './camp-map.js'
import { isGreatwood, greatwoodMaskBit } from './greatwood-map.js'
import { isRookArena, rookPhaseLabel, ROOK_BRIEFING } from './rook.js'

export const objectives = {
  camp: 'Outnumber rivals at A, B or C to capture it. Each flag you hold drains 1 enemy ticket per second, and each death costs ' + deathTicket + '. Empty the enemy pool of ' + ticketStart + ' tickets to win.',
  forest: 'Shape the maze. Keep a route open from the violet portal to the keep.',
  ruins: 'Escort teal creeps. Break both red towers, then the nexus. Builders have just two gold pads.',
  ravine: 'Raiders cut across the ravine floor. Build on the ridges above them.',
}

export const SCORE_TARGET = ticketStart

function waveInfo(g, endless = false) {
  const total = Math.max(1, waves(g).length)
  const index = Math.max(0, Math.floor(Number(g.wave) || 0))
  if (endless) {
    const cycle = Math.floor(index / total) + 1
    return {
      status: 'Wave ' + (index + 1) + (cycle > 1 ? ' · Cycle ' + cycle : ''),
      meter: { label: 'Waves this cycle', value: index % total, max: total },
    }
  }
  return {
    status: 'Wave ' + Math.min(total, index + 1) + ' of ' + total,
    meter: { label: 'Waves cleared', value: Math.min(total, index), max: total },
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
    title: 'Frontier secured',
    detail: 'Maintain your defenses or prepare for the road ahead.',
    status: 'Secured',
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
        label: 'Break the red towers',
        state: towers ? 'active' : 'done',
        note: towers ? towers + ' left' : 'Clear',
      },
      {
        label: 'Destroy the red nexus',
        state: !nexus ? 'done' : towers ? 'pending' : 'active',
        note: !nexus ? 'Clear' : '',
      },
    ],
  }
}

function ruinsObjective(g) {
  const lane = laneObjective(g)
  return {
    tone: 'amber',
    icon: 'tower',
    title: 'Break the Sunken Road',
    detail: objectives.ruins,
    status: !lane.nexus ? 'Secured' : lane.towers ? lane.towers + ' tower' + (lane.towers === 1 ? '' : 's') + ' left' : 'Nexus exposed',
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
  const lead = diff > 0 ? 'Teal +' + diff : diff < 0 ? 'Red +' + -diff : 'Level'
  const winner = c.winner
  const marks = list.map((flag, index) => {
    const label = flag.id ?? flag.name ?? 'ABC'[index] ?? String(index + 1)
    const owner = flagOwner(flag)
    const progress = Math.round(Math.abs(flag.progress ?? 0) * 100 / Math.max(1, capture))
    const task = 'Capture flag ' + label
    if (flag.inside && contested(flag))
      return { label, task, state: 'active', taskState: 'active', note: 'Contested', title: label + ' · Contested' }
    if (owner === 0)
      return { label, task, state: 'teal', taskState: 'done', note: 'Teal', title: label + ' · Teal' }
    if (owner === 1)
      return { label, task, state: 'red', taskState: 'danger', note: 'Red', title: label + ' · Red' }
    if ((flag.progress ?? 0) > 0)
      return { label, task, state: 'teal', taskState: 'active', note: progress + '%', title: label + ' · Teal capturing ' + progress + '%' }
    if ((flag.progress ?? 0) < 0)
      return { label, task, state: 'red', taskState: 'danger', note: progress + '%', title: label + ' · Red capturing ' + progress + '%' }
    return { label, task, state: 'pending', taskState: 'pending', note: 'Neutral', title: label + ' · Neutral' }
  })
  return {
    tone: winner === 1 ? 'rose' : winner === 0 ? 'green' : 'teal',
    icon: 'flag',
    title: g.mode === 'journey' ? 'Hold the courtyard' : 'Capture the flags',
    detail: objectives.camp,
    status: winner === 0 ? 'Teal victory' : winner === 1 ? 'Red victory'
      : g.phase === 'play' ? lead + ' · ' + held[0] + '–' + held[1] + ' flags'
      : ticketStart + ' tickets each',
    scores: [
      { label: 'Teal', value: teal, max: SCORE_TARGET, tone: 'teal', remaining: true },
      { label: 'Red', value: red, max: SCORE_TARGET, tone: 'red', remaining: true },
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
    label: mixed ? 'Stop the column with towers' : 'Stop runners with towers', state: 'active',
    note: mixed ? column.map(({ count, name }) => count + ' ' + name.toLowerCase() + 's').join(' · ')
      : opened ? 'Final bend' : String(column[0].count),
  })
  let detail = 'Build Frost and Ember at the bends to stop 12 runners.'
  if (w) {
    const seconds = Math.ceil((winchTicks - (officer?.lift ?? 0)) / 20) + 's'
    steps.push({
      label: incoming ? 'Send hero to winch' : opened ? 'Bypass open' : 'Kill the officer',
      state: incoming ? 'active' : officer || opened ? 'danger' : 'done',
      note: incoming ? (plan ? 'H' : 'Shielded') : officer ? seconds : opened ? '+6' : 'Stopped',
    })
    detail = incoming ? 'Bring a hero to the winch. When all 3 shields drop, focus the officer.'
      : officer ? 'Kill the officer in ' + seconds + ' or face 6 more runners. Stun resets the timer.'
      : opened ? 'Six extra runners escaped. Defend the final bend.'
      : 'Officer down. Finish the wave.'
  }
  return { detail, steps }
}

function lightObjective(g) {
  const l = g.light
  const depth = g.depth
  const detail = rules.journal[g.gates ? 10 : depth - 1]?.hint ?? ''
  if (g.gates) {
    const roads = [['west', 'West'], ['east', 'East']].map(([id, label]) => {
      const gate = g.gates[id] ?? {}
      const state = g.outing === id ? 'active' : gate.visited ? 'done' : gate.scouted ? 'active' : 'pending'
      const note = g.outing === id ? 'Exploring' : gate.visited ? 'Visited' : gate.scouted ? 'Scouted' : 'Unscouted'
      return { label, task: label + ' road', state, note, title: label + ' road · ' + note }
    })
    return {
      tone: 'jade',
      icon: 'compass',
      title: 'Scout the refuge roads',
      detail,
      status: g.outing ? 'Exploring' : 'Both gates open',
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
      const task = 'Take flag ' + label
      if (owner === 0) return { label, task, state: 'teal', taskState: 'done', note: 'Teal fire', title: label + ' · Teal rifle post' }
      if (owner === 1) return { label, task, state: 'red', taskState: 'danger', note: 'Red fire', title: label + ' · Red rifle post' }
      if ((site.progress ?? 0) > 0) return { label, task, state: 'active', taskState: 'active', note: progress + '%', title: label + ' · Teal capturing ' + progress + '%' }
      if ((site.progress ?? 0) < 0) return { label, task, state: 'danger', taskState: 'danger', note: progress + '%', title: label + ' · Red capturing ' + progress + '%' }
      return { label, task, state: 'pending', taskState: 'pending', note: 'Neutral', title: label + ' · Neutral' }
    })
    const status = defeated ? 'Rook defeated'
      : g.phase === 'play' ? rookPhaseLabel(phase) + ' · ' + Math.round((hp / max) * 100) + '%'
      : 'Prepare the arena'
    return {
      tone: defeated ? 'jade' : marks.some(m => m.state === 'red') ? 'rose' : 'gold',
      icon: 'flag',
      title: 'Kill Rook',
      detail: rules.journal[9]?.hint ?? ROOK_BRIEFING,
      status,
      marks,
      steps: [
        { label: 'Defeat Rook', state: defeated ? 'done' : 'active',
          note: defeated ? 'Down' : rookPhaseLabel(phase) },
        { label: 'Hold the road', state: g.hp > 0 ? 'active' : 'danger',
          note: g.hp + ' heart' + (g.hp === 1 ? '' : 's') },
      ],
    }
  }
  if (l.pins) {
    const pins = Array.isArray(l.pins) ? l.pins : [3, 3, 3]
    const phase = pinPhase(g)
    const wave = phase < 0 ? 0 : phase
    const allStruck = pins.every(n => n === 0)
    const status = allStruck ? 'Pins struck'
      : phase < 0 ? 'Wave ' + (waveStep(g) + 1) + ' of ' + waves(g).length
      : 'Pin ' + 'ABC'[phase]
    return {
      tone: 'gold',
      icon: 'flame',
      title: 'Break the Snuffer’s hitch',
      detail,
      status,
      marks: pins.map((left, i) => ({
        label: 'ABC'[i],
        task: 'Strike pin ' + 'ABC'[i],
        state: left === 0 ? 'done' : phase >= 0 && i === wave ? 'active' : 'pending',
        note: left === 0 ? 'Struck' : left + ' hit' + (left === 1 ? '' : 's'),
        title: 'Pin ' + 'ABC'[i] + ' · ' + (left === 0 ? 'Struck' : left + ' remaining'),
      })),
    }
  }
  if (depth === 7 && l.location === 'yard') {
    const wave = waveInfo(g, g.mode === 'endless')
    const powered = l.sites.filter(s => s.powered).length
    const marks = l.sites.map((site, index) => {
      const label = site.name ?? 'ABC'[index] ?? String(index + 1)
      const progress = Math.round(Math.abs(site.progress ?? 0) * 100 / Math.max(1, capture))
      const task = 'Raise barricade ' + label
      if (site.powered)
        return { label, task, state: 'done', note: 'Up', title: label + ' · Barricade raised' }
      if ((site.progress ?? 0) > 0)
        return { label, task, state: 'active', note: progress + '%', title: label + ' · Teal capturing ' + progress + '%' }
      if ((site.progress ?? 0) < 0)
        return { label, task, state: 'danger', note: progress + '%', title: label + ' · Red capturing ' + progress + '%' }
      return { label, task, state: 'pending', note: 'Down', title: label + ' · Barricade down' }
    })
    return {
      tone: powered === 3 ? 'jade' : 'gold',
      icon: 'flag',
      title: 'Raise the barricades',
      detail,
      status: powered + '/3 barricades up',
      meter: wave.meter,
      marks,
    }
  }
  if (depth === 8 || l.location === 'ferry') {
    const site = l.sites?.[0]
    const progress = site?.progress ?? 0
    const powered = !!site?.powered
    const percent = Math.round(Math.abs(progress) * 100 / Math.max(1, capture))
    const flag = site ? {
      label: site.name ?? 'Ferry',
      task: 'Hold the ferry flag',
      state: powered ? 'done' : progress < 0 ? 'danger' : 'active',
      note: powered ? 'Held' : !progress ? 'Neutral' : percent + '%',
      title: (site.name ?? 'Ferry') + ' · ' + (powered ? 'Held' : progress < 0 ? 'Red capturing ' + percent + '%' : progress > 0 ? 'Teal capturing ' + percent + '%' : 'Neutral'),
    } : null
    const lane = laneObjective(g)
    return {
      tone: powered ? 'teal' : progress < 0 ? 'rose' : 'gold',
      icon: 'flag',
      title: 'Hold the ferry flag',
      detail,
      status: powered ? 'Flag held' : progress < 0 ? 'Red gaining' : 'Raise the flag',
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
      title: 'Relight the Lamp House',
      detail,
      status: 'Wave ' + (w + 1) + ' of ' + waves(g).length + ' · Shutter ' + (shutter + 1) + ' of 3',
      marks: ['Near', 'Middle', 'Far'].map((name, i) => {
        const done = i < shutter || (w > 2 && i !== shutter) ||
          (i === shutter && g.phase === 'play' && l.open)
        return {
          label: name + ' shutter',
          state: done ? 'done' : i === shutter ? 'active' : 'pending',
          note: done ? 'Lit' : 'Stop ' + shutterGoal(i) + ' of 8',
        }
      }),
      meter: { label: 'Runners stopped', value: g.phase === 'plan' ? 0 : Math.min(max, l.lift ?? 0), max },
    }
  }
  const wave = waveInfo(g, g.mode === 'endless')
  return {
    tone: 'gold',
    icon: depth === 6 ? 'shield' : 'flame',
    title: depth === 6 ? 'Hold the winch' : rules.journal[depth - 1]?.title ?? 'Hold the line',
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
  const names = { north: 'North', centre: 'Centre', south: 'South' }
  const directions = bands.map(band => names[band] ?? band).join(' + ') || 'North'
  const detail = rules.journal[11]?.hint ?? 'Capture the three rings and keep the keep standing.'
  const held = [0, 0]
  const marks = rings.map(ring => {
    const tile = ring.b * g.width + ring.a
    const known = greatwoodMaskBit(gw.explored, tile)
    const owner = ring.progress === capture ? 0 : ring.progress === -capture ? 1 : null
    if (owner !== null) held[owner]++
    const percent = Math.round(Math.abs(ring.progress ?? 0) * 100 / Math.max(1, capture))
    const active = ring.inside && ring.inside[0] > 0 && ring.inside[0] === ring.inside[1]
    const label = ring.name ?? ring.id ?? 'Ring'
    const task = 'Hold ' + label
    if (active) return { label, task, state: 'active', note: 'Contested', title: label + ' · Contested' }
    if (owner === 0) return { label, task, state: 'teal', note: 'Teal', title: label + ' · Teal' }
    if (owner === 1) return { label, task, state: 'red', note: 'Red', title: label + ' · Red' }
    if ((ring.progress ?? 0) > 0) return { label, task, state: 'teal', note: known ? percent + '%' : 'Scout', title: label + ' · Teal capturing' }
    if ((ring.progress ?? 0) < 0) return { label, task, state: 'red', note: percent + '%', title: label + ' · Red capturing' }
    return { label, task, state: 'pending', note: known ? 'Neutral' : 'Unscouted', title: label + ' · Neutral' }
  })
  const cycleLabel = g.mode === 'endless' && cycle > 0 ? 'Cycle ' + (cycle + 1) + ' · ' : ''
  const status = gw.secured ? 'Patrol secured'
    : g.phase === 'play' ? cycleLabel + directions + ' · ' + held[0] + '–' + held[1] + ' rings'
    : 'Plan · ' + cycleLabel + 'Next: ' + directions
  return {
    tone: gw.secured ? 'jade' : held[1] ? 'rose' : held[0] ? 'teal' : 'gold',
    icon: 'flag',
    title: 'The Greatwood',
    detail,
    status,
    meter: { label: 'Waves cleared', value: Math.min(total, index), max: total },
    marks,
  }
}

// Structured objective model for the deployment briefing. Pure so the client
// can render every mode consistently and tests can cover each state transition.
export function objectiveFor(g) {
  if (!g) return null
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
        title: 'Defend the keep', detail: objectives.forest, icon: 'shield', tone: 'jade',
      })
    if (area === 'ravine')
      return defenseObjective(g, {
        title: 'Hold the Ravine', detail: objectives.ravine, icon: 'path', tone: 'gold',
      })
  }
  if (endless && area === 'forest')
    return defenseObjective(g, {
      title: 'Shape the maze', detail: objectives.forest, icon: 'path', tone: 'jade', endless: true,
    })
  if (endless && area === 'ravine')
    return defenseObjective(g, {
      title: 'Hold the Ravine', detail: objectives.ravine, icon: 'path', tone: 'gold', endless: true,
    })
  if (g.cleared) return securedObjective()
  return defenseObjective(g, {
    title: 'Defend the keep', detail: objectives.forest, icon: 'shield', tone: 'jade',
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
  const endless = meter.label === 'Waves this cycle'
  const index = Math.max(0, Math.floor(Number(g.wave) || 0))
  const base = endless ? Math.floor(index / total) * total : 0
  const current = endless ? index % total : Math.min(total - 1, index)
  return Array.from({ length: total }, (_, i) => {
    const state = i < current ? 'done' : i === current ? 'active' : 'pending'
    const note = state === 'done' ? 'Cleared' : state === 'active' ? (g.phase === 'play' ? 'In progress' : 'Next') : ''
    return { label: 'Wave ' + (base + i + 1), state, note }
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
    state: view.status === 'Secured' ? 'done' : 'active',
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
