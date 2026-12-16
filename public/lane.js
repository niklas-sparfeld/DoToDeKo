import { rules, heroStats, item } from './config.js'
import { W, cell, position } from './world.js'

function fighter(g, a, b, hp, type = 'raider') {
  const i = cell(a, b, g.width)
  return { a, b, i, to: i, type, max: hp, hp, ready: 0, sector: g.mode === 'journey' ? g.frontier : 1 }
}

// Journey appends new land to the right, so its Sunken Road pushes right too.
// Practice ruins keeps the original right-to-left siege.
function laneLayout(g) {
  const offset = g.mode === 'journey' ? (g.frontier - 1) * W : 0
  const rightward = g.mode === 'journey'
  return {
    offset,
    enemyX: offset + (rightward ? W - 2 : 1),
    allyX: offset + (rightward ? 1 : W - 2),
    allyDirection: rightward ? 1 : -1,
  }
}

export function setupLane(g) {
  const l = rules.wave.lane
  const { offset } = laneLayout(g)
  const rightward = g.mode === 'journey'
  for (const side of [g.units, g.allies]) {
    for (const apart of [10, 5, 1]) {
      const local = side === g.units
        ? (rightward ? W - 1 - apart : apart)
        : (rightward ? apart : W - 1 - apart)
      const tower = apart !== 1
      side.push({
        ...fighter(g, offset + local, 10, tower ? l.towerHP : l.nexusHP),
        id: ++g.serial, structure: tower ? 'Tower' : 'Nexus', locked: apart !== 10,
      })
    }
  }
}

export function cleanLane(g) {
  for (const side of [g.units, g.allies]) {
    for (let i = side.length - 1; i >= 0; i--) {
      const u = side[i]
      if (u.hp > 0) continue
      if (u.type === 'champion') g.reviveAt = g.tick + rules.wave.lane.respawn
      if (u.structure === 'Nexus') {
        if (side === g.units) g.cleared = true
        else g.phase = 'lost'
      }
      side.splice(i, 1)
      if (u.structure && side[0]?.structure) side[0].locked = false
    }
  }
  for (const h of g.party) if (!g.units.some(u => u.id === h.target)) h.target = null
}

function strike(g, u, target, attack, friendly) {
  if (u.ready > g.tick) return
  u.ready = g.tick + (u.structure ? 15 : 20)
  if (target.active) {
    attack = Math.max(1, Math.round(attack * (100 - heroStats(target).armor - item(target).armor) / 100))
    target.hp = Math.max(0, target.hp - attack)
    if (!target.hp) {
      target.orders = []
      target.respawn = rules.wave.respawn
      target.target = target.destination = null
      target.moving = false
    }
  } else target.hp -= attack
  g.shots.push({ from: position(u, g.width), target: position(target, g.width), height: u.structure ? 1 : 0.3,
    color: friendly ? '#64ffe6' : '#ff526e', siege: true, life: 4 })
}

function push(g, side, foes, direction, friendly) {
  const l = rules.wave.lane
  const offset = g.mode === 'journey' ? (g.frontier - 1) * W : 0
  const right = offset + W - 1
  for (const u of side) {
    if (u.hp <= 0 || u.structure === 'Nexus') continue
    const rook = u.type === 'champion'
    const range = u.structure ? l.towerRange : rook ? 2 : 1.15
    // Towers draw fire onto escort creeps before targeting heroes.
    let target, best = Infinity
    for (const v of foes) {
      if (v.hp <= 0 || v.locked) continue
      const d = Math.hypot(u.a - v.a, u.b - v.b)
      const score = d + (u.structure && (v.active || v.type === 'champion') ? 20 : 0)
      if (d <= (u.structure ? range : 4) && score < best) {
        target = v
        best = score
      }
    }
    const dx = target ? target.a - u.a : direction
    const dy = target ? target.b - u.b : 0
    const d = Math.hypot(dx, dy)
    u.facing = Math.atan2(dx, dy)
    u.moving = false
    if (target && d <= range) {
      strike(g, u, target, u.structure ? l.towerAttack : rook ? l.championAttack : l.creepAttack, friendly)
    } else if (!u.structure) {
      const speed = rook ? 0.1 : 0.065
      u.a = Math.max(offset, Math.min(right, u.a + speed * dx / d))
      u.b += speed * dy / d
      u.i = u.to = cell(u.a, u.b, g.width)
      u.moving = true
    }
  }
}

export function fightLane(g) {
  const l = rules.wave.lane
  const { enemyX, allyX, allyDirection } = laneLayout(g)
  if (g.tick === g.reviveAt)
    g.units.push({ ...fighter(g, enemyX, 10, l.championHP, 'champion'), id: ++g.serial })
  if (g.tick % l.interval === 0) {
    // A growing vanguard breaks the stalemate if the hero stays home.
    const wave = g.tick / l.interval
    if (wave >= 8) {
      const hp = l.creepHP * Math.min(12, wave - 5)
      g.units.push({ ...fighter(g, enemyX, 10, hp, 'guard'), id: ++g.serial })
    }
    for (const b of [9.4, 10, 10.6]) {
      g.units.push({ ...fighter(g, enemyX, b, l.creepHP), id: ++g.serial })
      g.allies.push({ ...fighter(g, allyX, b, l.creepHP), id: ++g.serial })
    }
  }
  push(g, g.allies, g.units, allyDirection, true)
  push(g, g.units, [...g.allies, ...g.party.filter(h => !h.respawn)], -allyDirection, false)
  cleanLane(g)
  g.tick++
}
