import { rules, waves, currentWave } from './config.js'
import { rimeBriefing } from './objectives.js'
import {
  winchTicks, lightReady, crankHeld, shutterGoal, yardTarget, poweredSignals, waveStep,
  lampShutter, pinPhase, rimeBank,
} from './light.js'
import { roadRoute } from './pathing.js'
import { regionX, x, y, position, elevationAt, cell, yardBarricades } from './world.js'
import { radius, capture } from './camp-map.js'
import { chip } from './labels.js'
import { isGreatwood, greatwoodWaves } from './greatwood.js'
import { isHidden, isVisible } from './explore.js'
import { isRookArena, rookBriefing, ROOK_BRIEFING } from './rook.js'
import { rookHudState, drawRookFloor } from './rook-ui.js'

const seconds = ticks => Math.max(0, Math.ceil(ticks / 20)) + 's'
const roads = {
  west: ['Glasswright’s Row', 'A short rescue through enclosed yards. Raised towers will see farther.'],
  east: ['The Reed Beds', 'A longer ferry escort through the flood. Crews will learn to repair allied structures.'],
}

function startLabel(start, text) {
  const label = start.querySelector?.('.btn-label')
  if (label) label.textContent = text
  else start.textContent = text
}

export function lightHud(g, start, phase, count, threats) {
  if (isGreatwood(g)) return greatwoodHud(g, start, phase, count, threats)
  const l = g.light, plan = g.phase === 'plan', t = plan ? 0 : g.tick - g.waveStart, w = waveStep(g)
  const reason = lightReady(g)
  start.hidden = !plan
  start.disabled ||= !!reason && !g.gates
  startLabel(start, 'Ready')
  start.title = reason || 'Start when the party is ready'
  phase.textContent = rules.journal[g.depth - 1].title
  count.textContent = plan ? 'Plan · Use deployment to switch' : currentWave(g).name
  let hint = rules.journal[g.depth - 1].hint
  if (isRookArena(g) && !g.gates) {
    const state = rookHudState(g)
    const done = !!g.rook?.defeated || !state
    start.hidden = !plan || done
    start.disabled ||= !!reason || done
    startLabel(start, 'Ready')
    start.title = reason || (done ? 'Rook is down' : 'Start the fight when the party is ready')
    phase.textContent = rules.journal[g.depth - 1].title
    if (done) {
      count.textContent = 'Rook is down'
      hint = rookBriefing(g)
    } else if (plan) {
      count.textContent = 'Plan · Build before the fight'
      hint = ROOK_BRIEFING
    } else {
      count.textContent = state.phaseLabel + ' · ' + Math.round(state.ratio * 100) + '%'
      hint = rookBriefing(g)
    }
  } else if (g.gates) {
    const home = g.depth === 5
    startLabel(start, home && !g.outing ? 'Scout roads' : 'Return to Timberwatch')
    start.title = start.textContent.trim() || (home && !g.outing ? 'Scout roads' : 'Return to Timberwatch')
    count.textContent = g.outing ? roads[g.outing][0] : 'Both gates open'
    hint = g.outing ? roads[g.outing][1] + ' · Expedition preview' : home ? 'Scout both roads before setting out.' : 'Both refuge roads are open · Read the final page in the journal'
  } else if (g.depth === 6) {
    hint = rimeBriefing(g).detail
  } else if (g.depth === 7) {
    if (plan) count.textContent = [
      '8 guards', '16 runners', 'Mixed column', 'Two columns',
      'Mixed yard', 'Runner relay', 'Guard line', 'Last haul',
    ][w]
    const target = plan ? yardTarget(l)?.name : l.target
    const held = poweredSignals(g)
    const signals = held ? 'Barricades ' + held + '/3 up · Raider shortcuts closed'
      : 'Raise a flag in a camp to lift its barricade'
    hint = l.breach ? 'No road open · Raiders are smashing the blocking tower'
      : target && t <= 160 ? signals + ' · Red Rifleman → ' + target + ' in ' + seconds(160 - t)
      : signals + ' · Only Riflemen raise flags · Lose all three and the yard falls'
  } else if (g.depth === 8) {
    const wave = plan || l.nextCreep != null ? 'Wave ' + (w + 1) + '/' + waves(g).length + ' · ' : ''
    count.textContent = wave + 'Crew at flag in ' + crewTime(t)
    hint = 'Stop red taking the ferry flag · Destroy the red nexus'
  } else if (g.depth === 9) {
    const shutter = lampShutter(g)
    const goal = shutterGoal(shutter)
    const guard = crankHeld(g) ? 'Crank braced · ' + (2 - (l.braced || 0)) + ' saves left' : 'Hero at crank saves two'
    count.textContent = 'Wave ' + (g.wave + 1) + '/' + waves(g).length + ' · Shutter ' + (shutter + 1) + '/3'
    hint = plan ? (l.notice ? l.notice + ' · ' : '') + 'Stop ' + goal + ' of 8 before gold · ' + guard
      : l.open ? 'Fire lit · Finish the wave' : (l.lift || 0) + '/' + goal + ' stopped · ' + guard
  } else {
    const pin = pinPhase(g)
    const pips = l.pins.map(n => '◆'.repeat(n) + '◇'.repeat(3 - n)).join('  ')
    count.textContent = 'Wave ' + (g.wave + 1) + '/' + waves(g).length + ' · ' + pips
    if (pin < 0) {
      hint = plan ? 'The Snuffer approaches · Prepare the road' : 'Hold the road · The Snuffer nears the pins'
    } else {
      const site = l.sites[pin]
      const danger = ['', ' · Red at start', ' · Red at start · Officer at 10s'][pin]
      hint = plan ? (l.repeat ? '−1 heart · Hits saved · ' : '') +
        (site.powered ? 'Ready · Guard ' + site.name : 'Start, then hold ' + site.name) + danger :
        l.resolved ? 'Clear the road' : l.clamp ? 'Right-click the pin · ' + seconds(l.clamp - g.tick) :
        'Keep ' + site.name + ' teal at the bell · ' + seconds(400 - t)
    }
  }
  threats.textContent = g.paused ? 'Paused · Open Menu to resume' : hint
}


function greatwoodHud(g, start, phase, count, threats) {
  const plan = g.phase === 'plan'
  const current = currentWave(g)
  const total = Math.max(1, waves(g).length)
  const bands = [...new Set((current?.groups ?? []).map(group => group.band))]
  const names = { north: 'North', centre: 'Centre', south: 'South' }
  const directions = bands.map(band => names[band] ?? band).join(' + ') || 'North'
  phase.textContent = 'The Greatwood'
  start.hidden = false
  start.disabled ||= !!g.greatwood?.secured || g.phase !== 'plan'
  startLabel(start, g.greatwood?.secured ? 'Secured' : 'Start wave')
  start.title = g.greatwood?.secured ? 'The patrol is secured' : 'Start when the party is ready'
  count.textContent = g.greatwood?.secured ? 'Patrol secured'
    : plan ? 'Wave ' + (g.wave + 1) + ' of ' + total + ' · Next: ' + directions
    : 'Wave ' + (g.wave + 1) + ' of ' + total + ' · ' + directions
  const held = g.greatwood?.rings?.filter(ring => ring.progress === 60 && !(ring.inside?.[1] > 0)).length ?? 0
  const lost = g.greatwood?.rings?.filter(ring => ring.progress === -60).length ?? 0
  threats.textContent = g.paused ? 'Paused · Open Menu to resume'
    : g.greatwood?.secured ? 'All ' + total + ' waves held. The Greatwood is secure.'
    : plan ? 'Scout with heroes and a Rifleman · Capture rings during waves · ' + held + ' held · ' + lost + ' red'
    : 'Hold the rings with Riflemen · Stop red bearers · ' + held + ' held · ' + lost + ' red'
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

export function scoutDialog(g, send) {
  const dialog = document.getElementById('roads')
  dialog.replaceChildren()
  const title = document.createElement('h2')
  title.textContent = 'The refuge roads'
  dialog.append(title)
  function button(label, action) {
    const el = document.createElement('button')
    el.textContent = label
    el.onclick = action
    dialog.append(el)
  }
  for (const [id, [name, detail]] of Object.entries(roads)) {
    const known = g.gates[id].scouted
    button((known ? 'Visit ' : 'Scout ') + name, () => {
      send(known ? 'departGate' : 'scout', null, { type: id })
    })
    const p = document.createElement('p')
    p.textContent = known ? detail + ' Visit the gate together for a preview.' : id === 'west' ? 'West · Grandmother’s street' : 'East · The flooded road'
    dialog.append(p)
  }
  const parked = g.greatwood?.parked
  button(parked?.secured ? 'Revisit the Greatwood' : parked ? 'Resume the Greatwood' : 'Forest patrol · The Greatwood', () => {
    send('departGreatwood')
  })
  const greatwoodNote = document.createElement('p')
  greatwoodNote.textContent = parked?.secured
    ? 'The secured field remains open for inspection.'
    : parked ? 'Return to the unfinished patrol with its field and discoveries.'
      : 'A single forest battlefield with three rings, shared fog and ' + greatwoodWaves(g).length + ' waves.'
  dialog.append(greatwoodNote)
  button('Stay in Camp', () => dialog.close())
  if (!dialog.open) dialog.showModal()
}

export function drawLight(c, g, view, ring, z) {
  if (isGreatwood(g)) return drawGreatwoodRings(c, g, view, ring, z)
  const l = g.light
  if (!l) return
  const w = waveStep(g)
  const shutter = g.depth === 9 ? lampShutter(g) : -1
  const pin = g.depth === 10 ? pinPhase(g) : -1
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
      label(s.a,s.b,'Hero → winch',gold,2.1)
    } else if (officer) {
      rope(s.a,s.b,22,10,red,true)
      label(officer.a,officer.b,'Officer · ' + seconds(winchTicks-officer.lift),red,3.1)
      label(22,10,'+6 runners',red,0.8)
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
    if (l.pins && i < 3 && pin >= 0 && i !== pin || g.depth === 9 && i !== shutter) continue
    const held = g.depth === 9 && crankHeld(g)
    const color = s.powered || held ? teal : s.progress < 0 ? red : gold
    if (s.progress != null || g.depth === 9) {
      ring([s.a,s.b],radius,color + '10',floor(s.a,s.b))
      c.strokeStyle = color + '66'
      c.lineWidth = 1 / z
      c.stroke()
    }
    if (g.phase === 'plan' && (g.depth === 7 && s === yardTarget(l) || l.pins && pin > 0 && s === l.sites[pin])) {
      const [a,b] = l.pins ? [1,5] : [0,10]
      label(a,b,l.pins ? 'Pennant · Start' : 'Rifleman · 8s',red)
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
        label(s.a,row,l.open ? 'Lit' : 'Stop ' + shutterGoal(shutter) + ' of 8',gold,0.8)
      }
      label(s.a,s.b,held ? 'Braced · ' + (2 - (l.braced || 0)) : 'Hero → crank',color,4.15)
      continue
    }
    if (l.pins && i < 3 && l.clamp && !l.resolved) continue
    if (s.name === 'Winch') {
      if (l.pins && pin !== 2 || !l.pins && !g.wave) continue
      if (g.phase === 'plan') {
        const [a,b] = l.pins ? [17,8] : [1, rimeBank(w)]
        label(a,b,l.pins ? 'Officer · 10s' : 'Officer + 2 guards',red)
      }
    }
    if (g.depth === 6) continue
    let suffix = s.progress == null ? '' : ' · ' + Math.round(Math.abs(s.progress)*100/capture) + '%'
    if (g.depth === 7 && s.powered) suffix += ' · barricade up'
    if (g.depth === 8) suffix += ' · ' + crewTime(g.phase === 'plan' ? 0 : g.tick - g.waveStart)
    label(s.a,s.b,s.name + suffix,color)
  }
  for (const u of [...g.units,...g.allies]) {
    const [a,b] = position(u,g.width)
    if (u.task === 'officer' && g.depth !== 6) label(a,b,u.warded ? 'Shielded officer' : u.lift ? seconds(winchTicks-u.lift) : 'Officer',red)
    if (g.depth === 6 && u.task === 'officer' && u.warded && a < 15) label(a,b,'Shielded',red)
    if (u.task === 'bearer') label(a,b,'→ '+u.goal,red)
    if (u.task === 'pin') label(a,b,'Right-click · ' + '◆'.repeat(u.hp),gold,2.85)
    if (u.crew) label(a,b,'Gun crew',teal)
  }
  drawRookFloor(c, g, view, z, point, label)
  c.restore()
}

let audio
export const bells = {
  arm() {
    if (!window.AudioContext) return
    audio ??= new AudioContext()
    audio.resume()
  },
  stroke(delay = 0, pan = 0, pitch = 523) {
    if (!audio || audio.state !== 'running') return
    const at = audio.currentTime + delay
    const channel = audio.createStereoPanner()
    channel.pan.value = pan
    channel.connect(audio.destination)
    for (const ratio of [1, 2.01, 2.98]) {
      const tone = audio.createOscillator(), gain = audio.createGain()
      tone.frequency.value = pitch * ratio
      gain.gain.setValueAtTime(0.055 / ratio, at)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.6)
      tone.connect(gain).connect(channel)
      tone.start(at)
      tone.stop(at + 1.65)
    }
  },
  answer() {
    for (const delay of [0, 0.22, 0.44]) this.stroke(delay)
    this.stroke(1.3, -0.85, 392)
    this.stroke(1.65, 0.85, 659)
  },
}
