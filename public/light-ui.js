import { rules, currentWave } from './config.js'
import { lightReady, hearths, yardTarget, poweredSignals } from './light.js'
import { regionX, x, y, position, elevationAt, cell, yardBarricades } from './world.js'
import { radius, capture } from './camp-map.js'

const seconds = ticks => Math.max(0, Math.ceil(ticks / 20)) + 's'
const roads = {
  west: ['Glasswright’s Row', 'A short rescue through enclosed yards. Raised towers will see farther.'],
  east: ['The Reed Beds', 'A longer ferry escort through the flood. Crews will learn to repair allied structures.'],
}

export function lightHud(g, start, phase, count, threats) {
  const l = g.light, plan = g.phase === 'plan', t = plan ? 0 : g.tick - g.waveStart
  const reason = lightReady(g)
  start.hidden = !plan
  start.disabled ||= !!reason && !g.gates
  start.textContent = 'Ready'
  start.title = reason || 'Start when the party is ready'
  phase.textContent = rules.journal[g.depth - 1].title
  count.textContent = plan ? 'Plan · H to switch' : currentWave(g).name
  let hint = rules.journal[g.depth - 1].hint
  if (g.gates) {
    const home = g.depth === 5
    start.textContent = home && !g.outing ? 'Scout roads' : 'Return to Timberwatch'
    start.title = start.textContent
    count.textContent = g.outing ? roads[g.outing][0] : 'Both gates open'
    hint = g.outing ? roads[g.outing][1] + ' · Expedition preview' : home ? 'Scout both roads before setting out.' : 'The chains have fallen · J to read the final page'
  } else if (g.depth === 6) {
    const officer = g.units.find(u => u.task === 'officer')
    hint = officer ? 'Striped officer · ' + (officer.warded ? 'Shielded to the winch'
        : officer.lift ? 'Bypass in ' + seconds(120 - officer.lift) : 'Ping or strike at the winch')
      : plan ? ['12 runners · Frost slows groups for Ember', 'Officer only · Stun to reset the winch', '18 runners + north officer', '18 runners + south officer'][g.wave] : l.notice || hint
  } else if (g.depth === 7) {
    if (plan) count.textContent = ['8 guards', '16 runners', 'Mixed column', 'Two columns'][g.wave]
    const target = plan ? yardTarget(l)?.name : l.target
    const held = poweredSignals(g)
    const signals = held ? 'Barricades ' + held + '/3 up · Raider shortcuts closed'
      : 'Raise a flag in a camp to lift its barricade'
    hint = target && t <= 160 ? signals + ' · Red Rifleman → ' + target + ' in ' + seconds(160 - t)
      : signals + ' · Only Riflemen raise flags · Lose all three and the yard falls'
  } else if (g.depth === 8) {
    count.textContent = 'Crew at flag in ' + crewTime(t)
    hint = 'Stop red taking the ferry flag · Destroy the red nexus'
  } else if (g.depth === 9) {
    count.textContent = 'Shutter ' + (g.wave + 1) + '/3'
    hint = plan ? reason || 'Hold the crank to prevent resets · Move towers for free' : l.open ? 'Shutter open' :
      l.deadline ? 'Lift ' + (l.lift / 20).toFixed(1) + '/8s · Force in ' + seconds(l.deadline - g.tick) : 'Watch the chute'
    if (l.notice) hint += ' · ' + l.notice
  } else {
    count.textContent = l.pins.map(n => '◆'.repeat(n) + '◇'.repeat(3 - n)).join('  ')
    hint = plan ? (l.repeat ? '−1 heart · Dents saved · ' : '') + 'Light ' + 'ABC'[g.wave] +
      ['', ' · Pennant at start', ' · Pennant at start · Officer at 10s'][g.wave] :
      l.resolved ? 'Clear the road' : l.clamp ? 'Right-click the pin · ' + seconds(l.clamp - g.tick) :
      'Hold ' + 'ABC'[g.wave] + ' at the bell · ' + seconds(400 - t)
  }
  threats.textContent = g.paused ? 'Paused · Open Menu to resume' : hint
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
  button('Stay in Camp', () => dialog.close())
  if (!dialog.open) dialog.showModal()
}

export function drawLight(c, g, view, ring, z) {
  const l = g.light
  if (!l) return
  const gold = '#ffdb83', teal = '#69ffe0', red = '#ff806d'
  const floor = (a,b) => elevationAt(g, cell(a,b,g.width))
  const point = (a,b,h = 0) => view.project(a,b,floor(a,b) + h)
  function label(a,b,text,color = gold) {
    const [u,v] = point(a,b,1.35)
    c.save()
    c.translate(u,v)
    const scale = Math.min(2, 1 / z)
    c.scale(scale,scale)
    c.font = 'bold 12px system-ui'
    c.textAlign = 'center'
    const w = c.measureText(text).width + 12
    c.fillStyle = '#12202cea'
    c.fillRect(-w / 2,-14,w,19)
    c.fillStyle = color
    c.fillText(text,0,0)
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
  const lamp = regionX(9,g.frontier,g)
  if (g.frontier >= 9) for (const [i,a] of hearths.entries())
    if (g.frontier > 9 || i < g.wave || i === g.wave && l.open) ring([lamp+a,5],0.6,gold)
  if (g.gates) {
    const camp = regionX(5,g.frontier,g) + 31
    for (const [id,b] of [['west',3],['east',17]]) label(camp,b,roads[id][0],teal)
    c.restore()
    return
  }
  if (g.depth === 7) for (const bar of yardBarricades) {
    const site = l.sites.find(s => s.name === bar.flag)
    const raised = !!site?.powered
    const color = raised ? teal : gold
    const vertical = bar.tiles[0][0] === bar.tiles.at(-1)[0]
    let ma = 0, mb = 0
    for (const [a, b] of bar.tiles) { ma += a; mb += b }
    ma /= bar.tiles.length
    mb /= bar.tiles.length
    if (site) rope(site.a, site.b, ma, mb, color, raised)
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
    c.strokeStyle = raised ? teal : '#c89a63cc'
    c.globalAlpha = raised ? 0.95 : 0.6
    c.lineWidth = (raised ? 5 : 3) / z
    c.setLineDash(raised ? [] : [4 / z, 4 / z])
    c.stroke()
    c.setLineDash([])
    c.globalAlpha = 1
    c.lineCap = 'butt'
    if (g.phase === 'plan') label(ma + (vertical ? 1.25 : 0), mb, bar.name, color)
  }
  for (const [i,s] of l.sites.entries()) {
    if (l.pins && i < 3 && i !== g.wave || g.depth === 9 && i !== g.wave) continue
    const color = s.powered ? teal : s.progress < 0 ? red : gold
    if (s.progress != null || g.depth === 9) {
      ring([s.a,s.b],radius,color + '3d',floor(s.a,s.b))
      c.strokeStyle = color
      c.lineWidth = 1.5 / z
      c.stroke()
    }
    if (g.phase === 'plan' && (g.depth === 7 && s === yardTarget(l) || l.pins && g.wave && s === l.sites[g.wave])) {
      const [a,b] = l.pins ? [1,5] : [0,10]
      label(a,b,l.pins ? 'Pennant · Start' : 'Rifleman · 8s',red)
    }
    const device = g.towers.find(t => t.signal === s.name)
    if (device) {
      const a = x(device.i,g.width), b = y(device.i,g.width)
      rope(s.a,s.b,a,b,color,s.powered)
      if (g.phase === 'plan') ring([a,b],rules.towers[device.type].levels[device.level].range,color+'26')
      label(a,b,s.name + ' · ' + rules.towers[device.type].name,color)
    }
    if (g.depth === 9 && !l.open) rope(s.a,s.b,s.a,20,gold,true)
    if (s.name === 'Winch') {
      if (l.pins && g.wave !== 2 || !l.pins && !g.wave) continue
      if (g.phase === 'plan') {
        const [a,b] = l.pins ? [17,8] : [1,g.wave === 3 ? 15 : 5]
        label(a,b,l.pins ? 'Officer · 10s' : 'Officer · Start',red)
      }
    }
    let suffix = s.progress == null ? '' : ' · ' + Math.round(Math.abs(s.progress)*100/capture) + '%'
    if (g.depth === 7 && s.powered) suffix += ' · barricade up'
    if (g.depth === 8) suffix += ' · ' + crewTime(g.phase === 'plan' ? 0 : g.tick - g.waveStart)
    label(s.a,s.b,s.name + suffix,color)
  }
  for (const u of [...g.units,...g.allies]) {
    const [a,b] = position(u,g.width)
    if (u.task === 'officer') label(a,b,u.warded ? 'Shielded officer' : u.lift ? seconds(120-u.lift) : 'Officer',red)
    if (u.task === 'bearer') label(a,b,'→ '+u.goal,red)
    if (u.task === 'pin') label(a,b,'◆'.repeat(u.hp))
    if (u.crew) label(a,b,'Gun crew',teal)
  }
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
