import { W, H } from './world.js'
import { campOpen, topAt } from './voxel-world.js'
import { rangerHeight, rifleRadius, flagOwner, radius, visible } from './camp-map.js'
import { ensureRangerKit, botPlaceMine, botLaunchFlare } from './rifle-skills.js'

const width = 2 * W
const distance = (a, b) => Math.hypot(a.a - b.a, a.b - b.b)
const point = i => ({ a: i % width, b: Math.floor(i / width) })

// Build the walkable graph once per battlefield. A bot can cut a corner only
// if both adjacent squares are clear. Keep the graph out of the saved game.
const maps = new WeakMap()
function navigation(g) {
  if (maps.has(g.camp)) return maps.get(g.camp)
  const open = Array.from({ length: width * H }, (_, i) => {
    const { a, b } = point(i)
    return b >= 3 && b <= 17 && campOpen(g, a, b, rifleRadius, rangerHeight)
  })
  const graph = open.map((clear, i) => {
    const edges = []
    if (!clear) return edges
    for (const x of [-1, 0, 1]) for (const y of [-width, 0, width]) {
      if (i % width + x < 0 || i % width + x >= width || (!x && !y)) continue
      if (open[i + x] && open[i + y] && open[i + x + y]) edges.push(i + x + y)
    }
    return edges
  })
  maps.set(g.camp, graph)
  return graph
}

function assignment(c, f, allies) {
  const home = f.team ? 0 : 2, away = 2 - home
  const defended = i => flagOwner(c.flags[i]) === f.team
  const threatened = i => c.flags[i].inside[1 - f.team] > 0
  // Leave one sentry at home. Split the main push from the flanking pair.
  if (f.slot === 1) return home
  if (f.slot === 2 && (!defended(home) || threatened(home))) return home
  if (f.slot === 4 && !defended(away)) return away
  if (f.slot === 3 && !defended(away) && (defended(1) ||
      allies.some(u => distance(u, c.flags[1]) <= radius))) return away
  if (threatened(home) && !threatened(1) && defended(1)) return home
  return 1
}

// Search reachable ground for a capture position or a retreat protected from
// the last threat. Prefer short routes and spread out instead of stacking.
function route(g, f, allies, flag, threat, retreat, hold) {
  const graph = navigation(g)
  let start = Math.round(f.b) * width + Math.round(f.a)
  if (!graph[start]?.length || f.a >= width) {
    let best = Infinity
    for (let i = 0; i < graph.length; i++) if (graph[i].length) {
      const d = distance(f, point(i))
      if (d < best) { start = i; best = d }
    }
  }
  // An armed enemy pan is visible to the bot from five tiles with line of
  // sight. Try a route around its trigger footprint, falling back to the
  // direct route when no safe one reaches the flag.
  const pans = (g.camp.mines ?? []).filter(m => m.team !== f.team && (m.arm ?? 0) <= 0 &&
    distance(f, m) <= 5 && visible(g, f, { a: m.a, b: m.b, z: m.z ?? 0 }))
  const panNear = p => pans.some(m => Math.hypot(p.a - m.a, p.b - m.b) < 1.05)
  function solve(avoidPans) {
    const queue = [start], parent = new Int16Array(graph.length).fill(-1)
    parent[start] = start
    let goal = start, best = Infinity, found = false
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k], p = point(i), walk = distance(f, p), range = distance(flag, p)
      if (retreat && walk > 6) continue
      if (retreat || range <= radius) {
        if (threat) p.z = topAt(g, p.a, p.b, rifleRadius, rangerHeight + 2 / 32)
        const exposed = threat && visible(g, p, threat)
        const crowded = allies.some(u => distance(p, u) < 1.15)
        const nearCover = graph[i].length < 8
        let cost = walk + (crowded ? 4 : 0) - (nearCover ? 1 : 0)
        if (retreat) {
          cost += (exposed ? 15 : 0) - distance(p, threat) * 0.75
        } else {
          const flank = f.slot % 2 ? -1 : 1
          cost += Math.abs(p.b - flag.b - flank * 1.4) * 0.65
          if (exposed && (hold || f.cooldown > 8)) cost += 4
        }
        if (cost < best) { goal = i; best = cost; found = true }
      }
      for (const next of graph[i]) {
        if (parent[next] >= 0) continue
        if (avoidPans && next !== start && panNear(point(next))) continue
        parent[next] = i
        queue.push(next)
      }
    }
    if (!found) return null
    const path = []
    for (let i = goal; i !== start; i = parent[i]) path.push(i)
    if (distance(f, point(start)) > 0.6) path.push(start)
    return path
  }
  return (pans.length && solve(true)) || solve(false) || []
}

// Bots use the same field kit as people, on simple visible triggers. They
// never learn about hidden mines or unseen enemies.
export function botSkills(g, fighters) {
  const c = g.camp
  if (!c || g.phase !== 'play') return
  for (const f of fighters) {
    if (f.player || f.type !== 'ranger' || !f.hp || f.respawn) continue
    ensureRangerKit(f)
    if (f.mineCharges > 0 && (c.time + f.slot * 17) % 90 === 0) {
      const held = c.flags.find(flag => distance(f, flag) <= radius && flagOwner(flag) === f.team)
      const pressed = !fighters.some(u => u.team !== f.team && u.hp && distance(f, u) < 3.5)
      if (held && pressed) botPlaceMine(g, f)
    }
    if (f.flareCool <= 0 && (c.time + f.slot * 13) % 25 === 0) {
      const targets = fighters.filter(u =>
        u.hp && u.team !== f.team && distance(f, u) <= 12 && visible(g, f, u))
      if (targets.length >= 2) {
        const target = targets.reduce((a, b) => distance(f, a) <= distance(f, b) ? a : b)
        botLaunchFlare(g, f, target.a, target.b)
      }
    }
  }
}

export function botMove(g, fighters, f) {
  const c = g.camp
  const allies = fighters.filter(u => u !== f && u.team === f.team && u.hp)
  const plan = f.plan ??= { path: [], next: 0 }
  // Stagger decisions, but check the firing line again before every shot.
  const think = c.time >= plan.next
  let enemy
  if (think || !f.cooldown) {
    let priority = Infinity, threats = 0
    for (const u of fighters) {
      if (!u.hp || u.team === f.team) continue
      const d = distance(f, u)
      if (d > 13 || !visible(g, f, u)) continue
      threats++
      const value = d + u.hp / 35
      if (value < priority) { enemy = u; priority = value }
    }
    if (enemy) {
      plan.threat = { a: enemy.a, b: enemy.b, z: enemy.z }
      plan.seen = c.time
    }
    if (think) {
      const threat = c.time - plan.seen < 45 && plan.threat
      const support = allies.filter(u => distance(f, u) < 5).length
      const outnumbered = threats > support + 1
      if (threat && (f.hp <= 40 || outnumbered)) plan.recover = c.time + (f.hp <= 40 ? 75 : 24)
      const retreat = plan.recover > c.time
      const index = assignment(c, f, allies)
      const flag = c.flags[index]
      const hold = flagOwner(flag) === f.team && !flag.inside[1 - f.team]
      const role = retreat ? 'withdraw' : hold ? 'defend' : 'capture'
      if (role !== plan.role || plan.index !== index || c.time >= plan.repath) {
        plan.index = index
        plan.role = role
        plan.path = route(g, f, allies, flag, retreat ? plan.threat : threat, retreat, hold)
        plan.repath = c.time + (retreat ? 14 : 32)
      }
      plan.next = c.time + 5 + f.slot
    }
  }
  let goal = point(plan.path.at(-1))
  while (plan.path.length && distance(f, goal) < 0.08) {
    plan.path.pop()
    goal = point(plan.path.at(-1))
  }
  const da = plan.path.length ? goal.a - f.a : 0
  const db = plan.path.length ? goal.b - f.b : 0
  const speed = Math.min(1, (plan.role === 'withdraw' ? 0.145 : 0.12) / Math.max(0.01, Math.hypot(da, db)))
  if (enemy) {
    f.yaw = Math.atan2(enemy.a - f.a, f.b - enemy.b)
    f.pitch = Math.atan2(enemy.z - f.z - 0.13, distance(f, enemy))
  } else if (da || db) f.yaw = Math.atan2(da, -db)
  return { da: da * speed, db: db * speed, fire: !!enemy }
}
