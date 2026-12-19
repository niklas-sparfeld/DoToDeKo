// Headless AI players for balance runs. Bots only observe game state and issue
// ordinary validated `act` commands (never mutate `g` directly), so they play
// through the same rules as browser clients and the server.
import {
  rules, skill, skillDef, skillRank, skillRankLimit, towerStats, currentWave, waveScale,
} from '../public/config.js'
import { act, preview, towerTotals } from '../public/actions.js'
import { buildingCap, builtBuilds } from '../public/state.js'
import { isAct1, act1TowerActive, act1HasSlot, act1LocalTowers, act1TeamUsage } from '../public/act1.js'
import { availableCharacters, pending, ruinTile, towerLimit } from '../public/expedition.js'
import {
  W, H, x, y, cell, buildableAt, specialAt, sectorStart, sectorEnd, sectorOf, position, globalTile,
} from '../public/world.js'
import { botMove } from '../public/camp-ai.js'

const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const distance = (a, b, c, d) => Math.hypot(a - c, b - d)

const DEFAULT_SKILL_ORDER = [3, 0, 1, 2]

export function defaultPolicy(overrides = {}) {
  return {
    name: 'balanced',
    towerWeights: [1, 1, 1],
    upgradeBias: 1,
    hero: 0,
    skillOrder: DEFAULT_SKILL_ORDER,
    items: null,
    buildDuringCombat: true,
    castOrder: [3, 2, 1, 0],
    defenseMargin: 2.2,
    bankCap: Infinity,
    liquidateOld: true,
    diversity: 0,
    ...overrides,
  }
}

// Pick an item matching the hero's main damage channel. Fang boosts physical,
// Prism boosts magic.
export function itemForHero(type, policy) {
  if (policy.items && policy.items[type] != null) return policy.items[type]
  const base = rules.loadouts.heroes[type]
  if (!base || !rules.loadouts.items.length) return 0
  if ((base.magic ?? 0) > (base.attack ?? 0))
    return rules.loadouts.items.findIndex((it) => it.magic > 0)
  return rules.loadouts.items.findIndex((it) => it.attack > 0)
}

function pathTiles(g, next = g.next) {
  const area = g.area
  if (area === 'ruins') {
    const depth = g.mode === 'journey' ? g.frontier : 1
    const path = []
    for (let col = 1; col < W - 1; col++) path.push(globalTile(g, 10 * W + col, depth))
    return path
  }
  const start = sectorStart(g), end = sectorEnd(g)
  const path = []
  const seen = new Set()
  let at = start
  while (at >= 0 && at < next.length && !seen.has(at)) {
    seen.add(at)
    if (at === end) break // reaching the keep removes raiders before towers fire
    path.push(at)
    at = next[at]
  }
  return path
}

function waveProfile(g) {
  if (g.area === 'ruins') {
    const e = rules.wave.enemies
    const parts = [e.raider, e.guard].filter(Boolean)
    const count = parts.length || 1
    const armor = parts.reduce((sum, v) => sum + (v.armor ?? 0), 0) / count
    const resist = parts.reduce((sum, v) => sum + (v.resist ?? 0), 0) / count
    const speed = parts.reduce((sum, v) => sum + v.speed, 0) / count
    return {
      armor, resist, speed: speed || 0.07,
      interval: rules.wave.lane.interval, count: 12,
    }
  }
  const wave = currentWave(g)
  let count = 0, armor = 0, resist = 0, speed = 0
  for (const id of wave.pattern) {
    const stats = rules.wave.enemies[id]
    if (!stats) continue
    count++
    armor += stats.armor ?? 0
    resist += stats.resist ?? 0
    speed += stats.speed
  }
  count ||= 1
  return {
    armor: armor / count, resist: resist / count,
    speed: (speed / count) || 0.075, interval: wave.interval,
    count: wave.pattern.length * wave.repeats,
  }
}

// Total raw HP the next/current wave sends at the keep, using the same scaling
// formula as the simulation so economy decisions track catalog changes.
function waveThreat(g) {
  if (g.area === 'ruins') return 0
  const wave = currentWave(g)
  const count = wave.pattern.length * wave.repeats
  const scaling = waveScale(g, wave)
  let total = 0
  for (let n = 0; n < count; n++) {
    const id = wave.pattern[n % wave.pattern.length]
    const stats = rules.wave.enemies[id]
    if (!stats) continue
    const hp = stats.hp + Math.floor(n / wave.pattern.length) * wave.growth
    total += Math.max(1, Math.round(hp * scaling.healthScale))
  }
  return total
}

function defensePotential(g, profile, path) {
  let total = 0
  for (const t of g.towers) {
    if (isAct1(g) && !act1TowerActive(g, t)) continue
    total += towerValue(g, t.i, towerStats(t), path, profile)
  }
  return total
}

// Expected damage a tower deals to enemies crossing the given route. Greedy
// build/upgrade choices compare this output per gold spent.
function towerValue(g, tile, stats, path, profile) {
  const tileRange = stats.range + (specialAt(g, tile)?.range ?? 0)
  const tx = x(tile, g.width), ty = y(tile, g.width)
  let exposure = 0
  for (const pt of path) {
    const px = x(pt, g.width), py = y(pt, g.width)
    if (distance(px, py, tx, ty) > tileRange) continue
    const terrain = specialAt(g, pt)
    exposure += 1 / (profile.speed * (terrain?.speed ?? 1))
  }
  if (!(exposure > 0)) return 0
  const damage = ((stats.attack ?? 0) * (100 - profile.armor) + (stats.magic ?? 0) * (100 - profile.resist)) / 100
  if (!(damage > 0)) return 0
  let splash = 1
  if (stats.radius > 0) {
    const spacing = Math.max(0.5, profile.interval * profile.speed)
    // Overkill and spread-out formations make splash much less reliable than
    // the full radius suggests; keep the estimate conservative.
    splash = Math.min(4, 1 + (2 * stats.radius * 0.45) / spacing)
  }
  // Total time at least one wave enemy is inside the tower's range. This
  // captures both long coverage and dense spawns without double-counting.
  const occupied = Math.min(
    profile.count * exposure,
    exposure + Math.max(0, profile.count - 1) * profile.interval,
  )
  return damage * splash * (occupied / stats.delay)
}

// Candidate mazing tile: changing the route can lengthen the path and expose
// raiders to the new tower (and later towers) longer.
function candidateRoute(g, h, tile, type) {
  const current = pathTiles(g)
  if (!current.includes(tile)) return { path: current, changed: false, next: null }
  const next = preview(g, tile, type, h)
  if (typeof next === 'string') return null
  return { path: pathTiles(g, next), changed: true, next }
}

function excludedTiles(g, h) {
  const blocked = new Set()
  for (const t of g.towers) blocked.add(t.i)
  for (const h2 of g.party) {
    if (!h2.active || h2.respawn) continue
    if (h2.i != null) blocked.add(h2.i)
    if (h2.to != null) blocked.add(h2.to)
    // Queueing builders share one treasury; do not race a teammate to the same site.
    for (const order of h2.orders ?? [])
      if (order.kind === 'build' && order.i != null && h2 !== h) blocked.add(order.i)
  }
  for (const u of g.units) {
    if (!(u.hp > 0)) continue
    if (u.i != null) blocked.add(u.i)
    if (u.to != null) blocked.add(u.to)
  }
  for (const u of g.allies) {
    if (!u.structure || !(u.hp > 0)) continue
    if (u.i != null) blocked.add(u.i)
  }
  if (h?.i != null) blocked.add(h.i)
  if (h?.to != null) blocked.add(h.to)
  return blocked
}

// Prefer extending a human line in either direction, then adjacent tiles.
// Keep the original route and damage scoring within those preferences.
function wallBias(g, bots) {
  const current = g.towers.filter(t => !isAct1(g) || act1TowerActive(g, t))
  const human = current.filter(t => t.owner && !bots.has(t.owner))
  const anchors = new Set((human.length ? human : current).map(t => t.i))
  const weights = new Map()
  for (const i of anchors) for (const d of [-1, 1, -g.width, g.width]) {
    const tile = i + d
    if (Math.abs(x(tile, g.width) - x(i, g.width)) > 1) continue
    const weight = anchors.has(i - d) ? 5 : 2
    weights.set(tile, Math.max(weights.get(tile) ?? 1, weight))
  }
  return weights
}

function bestBuild(g, h, policy, profile, failed) {
  const canBuild = isAct1(g) ? act1HasSlot(g) : builtBuilds(g, h.player) < buildingCap(g, h.player)
  const limit = towerLimit(g)
  const types = rules.towers
    .map((_, index) => index)
    .filter((index) => index < limit && (policy.towerWeights[index] ?? 0) > 0)
  if (!canBuild || !types.length) return null
  const path = pathTiles(g)
  const blocked = excludedTiles(g, h)
  const bias = policy.companions && wallBias(g, policy.companions)
  const sector = g.mode === 'journey' ? g.frontier : 1
  let maxRange = 0
  for (const type of types) maxRange = Math.max(maxRange, rules.towers[type].levels[0].range)
  const nearPath = new Set()
  for (const pt of path) {
    const px = x(pt, g.width), py = y(pt, g.width)
    for (let row = 0; row < H; row++) {
      for (let col = 0; col < g.width; col++) {
        const tile = row * g.width + col
        if (sectorOf(g, tile) !== sector) continue
        if (distance(col, row, px, py) <= maxRange + 1.5) nearPath.add(tile)
      }
    }
  }
  const counts = rules.towers.map(() => 0)
  for (const t of isAct1(g) ? act1LocalTowers(g) : g.towers) counts[t.type] = (counts[t.type] ?? 0) + 1
  let best = null
  for (const type of types) {
    const base = rules.towers[type].levels[0]
    if (!base || g.gold < base.cost) continue
    const weight = (policy.towerWeights[type] ?? 1) / (1 + (policy.diversity ?? 0) * counts[type])
    for (const tile of nearPath) {
      if (blocked.has(tile) || !buildableAt(g, tile)) continue
      if (failed?.has(tile + ':' + type)) continue
      if (g.allies.some((u) => u.structure && u.i === tile)) continue
      const route = candidateRoute(g, h, tile, type)
      if (!route) continue
      const value = towerValue(g, tile, base, route.path, profile)
      if (!(value > 0)) continue
      const efficiency = (value * weight) / base.cost * (bias?.get(tile) ?? 1)
      if (!best || efficiency > best.efficiency + 1e-12) {
        best = { kind: 'build', i: tile, type, cost: base.cost, efficiency, route }
      }
    }
  }
  return best
}

function bestUpgrade(g, h, policy, profile, failed) {
  const path = pathTiles(g)
  let best = null
  for (const t of g.towers) {
    if (isAct1(g) && (!act1TowerActive(g, t) || t.fixed)) continue
    if (policy.companions && !policy.companions.has(t.owner)) continue
    if (failed?.has('up:' + t.i)) continue
    if (distance(h.a, h.b, x(t.i, g.width), y(t.i, g.width)) > rules.wave.buildRange) continue
    const totals = towerTotals(g, [t])
    const cost = totals.cost
    if (!(cost > 0) || g.gold < cost) continue
    const def = rules.towers[t.type]
    const current = towerStats(t)
    const next = def.levels[t.level + 1]
    if (!next) continue
    const now = towerValue(g, t.i, current, path, profile)
    const after = towerValue(g, t.i, next, path, profile)
    const gain = after - now
    if (!(gain > 0)) continue
    const weight = policy.towerWeights[t.type] ?? 1
    const efficiency = (gain * weight * policy.upgradeBias) / cost
    if (!best || efficiency > best.efficiency + 1e-12) {
      best = { kind: 'upgrade', i: t.i, type: t.type, level: t.level, cost, efficiency }
    }
  }
  return best
}

function learnSkills(g, seat, h, policy) {
  if (!h || h.type === -1 || h.respawn) return
  let points = h.points ?? 0
  while (points > 0) {
    let learned = false
    for (const slot of policy.skillOrder ?? DEFAULT_SKILL_ORDER) {
      const base = skillDef(h, slot)
      if (skillRank(h, slot) >= skillRankLimit(base, h.level ?? 1)) continue
      if (act(g, { kind: 'learn', slot }, undefined, seat) === undefined) {
        learned = true
        points--
        break
      }
    }
    if (!learned) break
  }
}

function heroTarget(g, h, policy) {
  let alive = g.units.filter((u) => u.hp > 0 && !u.locked && !u.warded)
  if (!alive.length) return null
  if (policy.companions) {
    const ping = g.pings?.at(-1)
    if (ping) {
      const nearby = alive.find(u => {
        const [a, b] = position(u, g.width)
        return distance(a, b, ping.a, ping.b) <= 4
      })
      if (nearby) return nearby
    }
    // Companions defend the road by default. Objective patrols need a ping,
    // but a lone patrol with no raiders left is still an enemy to stop.
    const raiders = alive.filter(u => !u.task)
    if (raiders.length) alive = raiders
    const covered = new Set(g.party.filter(p => p !== h && !p.respawn).map(p => p.target))
    const free = alive.filter(u => !covered.has(u.id))
    if (free.length) alive = free
  }
  if (g.area === 'ruins') {
    // Rightmost unlocked enemy is closest to the allied base and pushes the lane.
    return alive.sort((a, b) => (b.a ?? 0) - (a.a ?? 0) || (b.id ?? 0) - (a.id ?? 0))[0]
  }
  // In defense waves, stop the raider closest to the keep.
  const end = sectorEnd(g)
  const ex = x(end, g.width), ey = y(end, g.width)
  let best = null, bestD = Infinity
  for (const u of alive) {
    const [a, b] = position(u, g.width)
    const d = distance(a, b, ex, ey)
    if (d < bestD - 1e-9 || (Math.abs(d - bestD) <= 1e-9 && (u.id ?? 0) < (best?.id ?? Infinity))) {
      best = u
      bestD = d
    }
  }
  return best
}

function tryCast(g, seat, h, target, policy) {
  if (!target || !(target.hp > 0) || g.phase !== 'play') return false
  const [ha, hb] = [h.a, h.b]
  const [ta, tb] = position(target, g.width)
  const d = distance(ha, hb, ta, tb)
  for (const slot of policy.castOrder ?? [3, 2, 1, 0]) {
    const base = skillDef(h, slot)
    if (!base) continue
    const unlock = base.unlockLevel ?? 1
    if ((h.level ?? 1) < unlock) continue
    if (skillRank(h, slot) < 1) continue
    if ((h.cool?.[slot] ?? 0) > 0) continue
    const spell = skill(h, slot)
    if (spell.shape === 'self') {
      const damaged = (spell.attack ?? 0) + (spell.magic ?? 0) > 0
      const nearby = g.units.some((u) => {
        if (!(u.hp > 0) || u.locked || u.warded) return false
        const [ua, ub] = position(u, g.width)
        return distance(ha, hb, ua, ub) <= (damaged ? spell.radius - 0.15 : spell.radius + 1.5)
      })
      if (!nearby) continue
      if (act(g, { kind: 'cast', slot, i: h.i, a: ha, b: hb, self: true }, undefined, seat) === undefined) return true
      continue
    }
    if (spell.shape === 'dash') {
      if (d > spell.range || d < 0.2) continue
      const landing = cell(ta, tb, g.width)
      if (landing == null) continue
      if (act(g, { kind: 'cast', slot, i: landing, a: ta, b: tb }, undefined, seat) === undefined) return true
      continue
    }
    if (d > spell.range) continue
    const ti = cell(ta, tb, g.width)
    if (ti == null) continue
    if (spell.shape === 'line' && d < 0.05) continue
    if (act(g, { kind: 'cast', slot, i: ti, a: ta, b: tb }, undefined, seat) === undefined) return true
  }
  return false
}

function heroAct(g, seat, h, policy) {
  if (!h || h.type < 0 || h.respawn || !h.active || !(h.hp > 0)) return
  if (g.phase !== 'play') return
  const target = heroTarget(g, h, policy)
  if (!target) return
  if (h.target !== target.id) act(g, { kind: 'attack', id: target.id }, undefined, seat)
  tryCast(g, seat, h, target, policy)
}

// Planning sales refund the full investment. Towers left in earlier Journey
// sectors cannot fire on the current frontier, so reclaim them for the new
// sector's defenses like a competent player would.
function liquidateObsolete(g, seat, policy) {
  if (policy.liquidateOld === false || g.mode !== 'journey' || g.phase !== 'plan' || g.camp) return
  if (isAct1(g)) return
  const h = g.party.find((p) => p.player === seat)
  if (!h || h.respawn) return
  const current = g.frontier
  for (const t of [...g.towers]) {
    if (sectorOf(g, t.i) === current) continue
    if (distance(h.a, h.b, x(t.i, g.width), y(t.i, g.width)) > rules.wave.buildRange) continue
    act(g, { kind: 'sell', i: t.i }, undefined, seat)
  }
}

function desiredRole(g, policy, forced) {
  if (forced !== undefined) return forced
  const area = g.area
  if (g.mode === 'ruins' || area === 'ruins') return policy.hero ?? 0
  if (area === 'camp') return 'ranger'
  return -1 // builder
}

function roleForWorld(g, policy, forced) {
  const choices = availableCharacters(g)
  const wanted = desiredRole(g, policy, forced)
  if (choices.includes(wanted)) return wanted
  if (choices.includes(-1)) return -1
  return choices[0]
}

function handleDefenseOrRuins(g, seat, policy, bot, forcedRole) {
  const role = roleForWorld(g, policy, forcedRole)
  const choices = availableCharacters(g)
  let h = g.party.find((p) => p.player === seat)
  if (!policy.companions && g.phase === 'plan') {
    if (!h && role !== 'ranger') {
      // A character must exist to discover a site. Deploy the builder when a
      // hero is not unlocked yet (opening Journey, or the ruins reveal).
      const initial = pending(g) && role !== -1 && choices.includes(-1) ? -1 : role
      if (choices.includes(initial)) act(g, { kind: 'deploy', type: initial }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    }
    if (pending(g) && h) {
      const command = { kind: 'discover', slot: g.frontier }
      if (g.frontier <= 3) command.i = ruinTile(g, g.frontier)
      act(g, command, undefined, seat)
      return
    }
    if (h && h.type !== role) {
      if (!choices.includes(role)) return
      if (!h.respawn) act(g, { kind: 'redeploy' }, undefined, seat)
      act(g, { kind: 'deploy', type: role }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    } else if (h && h.respawn) {
      act(g, { kind: 'deploy', type: role }, undefined, seat)
      h = g.party.find((p) => p.player === seat)
    }
  } else if (!h) return
  if (!policy.companions && g.phase === 'plan') liquidateObsolete(g, seat, policy)
  if (h && h.type >= 0) {
    learnSkills(g, seat, h, policy)
    heroAct(g, seat, h, policy)
  }
  if (h && h.type === -1 && !h.respawn) {
    // Builders act during planning and let in-flight orders resolve; combat
    // spending is optional because some waves bank gold for the next plan.
    const canAct = g.phase === 'plan' || (policy.buildDuringCombat && g.phase === 'play')
    if (!canAct) return
    if ((h.orders?.length ?? 0) > 0 || h.destination) return
    let reserve = 0
    if (policy.companions && g.party.some(p => p.type === -1 && !policy.companions.has(p.player))) {
      // Wait for a human layout and keep enough gold for their next tower.
      if (!g.towers.some(t => t.owner && !policy.companions.has(t.owner) &&
          sectorOf(g, t.i) === (g.mode === 'journey' ? g.frontier : 1))) return
      reserve = rules.towers[0].levels[0].cost
    }
    // Repair damaged lane structures when standing in reach (Sunken Road).
    if (g.area === 'ruins' && g.gold >= 5 + reserve) {
      const damaged = g.allies
        .filter((u) => u.structure && u.hp > 0 && u.hp < u.max &&
          (!isAct1(g) || Number.isInteger(u.i) && sectorOf(g, u.i) === g.frontier) &&
          distance(h.a, h.b, u.a, u.b) <= rules.wave.buildRange)
        .sort((a, b) => a.hp / a.max - b.hp / b.max || b.id - a.id)[0]
      if (damaged) {
        const error = act(g, { kind: 'repair', id: damaged.id }, undefined, seat)
        if (!error) return
      }
    }
    const usage = isAct1(g) ? act1TeamUsage(g) : null
    const stateKey = [
      g.phase, g.wave, g.epoch, g.frontier, g.discovered, g.area, g.gold,
      h.player, builtBuilds(g, h.player), buildingCap(g, h.player), sectorEnd(g),
      usage ? [usage.used, usage.queued, usage.cap].join(':') : '',
      g.towers.map((t) => t.i + ':' + t.type + ':' + t.level).join(','),
      g.units.length, g.party.length,
    ].join('|')
    if (bot.macroKey === stateKey) return
    bot.failed ??= new Set()
    const profile = waveProfile(g)
    const path = pathTiles(g)
    const potential = defensePotential(g, profile, path)
    const threat = waveThreat(g)
    const comfortable = threat > 0 && potential >= threat * (policy.defenseMargin ?? 2.2)
    const bankCap = policy.bankCap ?? Infinity
    // bankCap lets a spend-all profile keep investing surplus gold after the
    // safety margin is met; the default (Infinity) preserves disciplined saving.
    if (comfortable && !(g.gold > bankCap)) {
      bot.macroKey = stateKey
      return
    }
    const budget = reserve ? { ...g, gold: g.gold - reserve } : g
    const build = bestBuild(budget, h, policy, profile, bot.failed)
    const upgrade = bestUpgrade(budget, h, policy, profile, bot.failed)
    let choice = null
    if (build && upgrade) choice = upgrade.efficiency > build.efficiency + 1e-12 ? upgrade : build
    else choice = build ?? upgrade
    if (!choice) {
      bot.macroKey = stateKey
      return
    }
    if (choice.kind === 'build') {
      const next = choice.route?.changed ? choice.route.next : preview(g, choice.i, choice.type, h)
      if (typeof next === 'string') {
        bot.failed.add(choice.i + ':' + choice.type)
        bot.macroKey = null
        return
      }
      const error = act(g, { kind: 'build', i: choice.i, type: choice.type }, undefined, seat)
      if (error && error !== 'Building limit reached') bot.failed.add(choice.i + ':' + choice.type)
      bot.macroKey = null
    } else {
      const error = act(g, { kind: 'upgrade', i: choice.i }, undefined, seat)
      if (error) bot.failed.add('up:' + choice.i)
      bot.macroKey = null
    }
  }
}

function handleCamp(g, seat, policy, bot) {
  if (g.camp.winner !== null) {
    if (g.mode === 'journey' && g.camp.winner === 0) act(g, { kind: 'finishCamp' }, undefined, seat)
    return
  }
  let f = g.party.find((p) => p.player === seat)
  if (!f) {
    act(g, { kind: 'deploy', type: 'ranger' }, undefined, seat)
    f = g.party.find((p) => p.player === seat)
    if (!f) return
  }
  const fighters = [...g.party, ...g.camp.bots]
  const order = botMove(g, fighters, f)
  const yaw = clamp(f.yaw, -Math.PI, Math.PI)
  const pitch = clamp(f.pitch, -1.4, 1.4)
  const speed = 0.15
  const forward = (order.da * Math.sin(yaw) - order.db * Math.cos(yaw)) / speed
  const right = (order.da * Math.cos(yaw) + order.db * Math.sin(yaw)) / speed
  // Fire controlled bursts and crouch while fighting, letting recoil settle.
  let fire = false
  if (order.fire) {
    if (bot.campPause > 0) bot.campPause--
    else {
      fire = true
      if (++bot.campTicks >= 6) { bot.campTicks = 0; bot.campPause = 18 }
    }
  } else {
    bot.campPause = bot.campTicks = 0
  }
  act(g, {
    kind: 'campInput',
    input: {
      yaw, pitch, forward: clamp(forward, -1, 1), right: clamp(right, -1, 1),
      fire, jump: false, crouch: !!order.fire, slow: false,
    },
  }, undefined, seat)
}

export function createBot(policyOverrides = {}, options = {}) {
  const policy = defaultPolicy(policyOverrides)
  const seat = options.seat ?? 1
  const forcedRole = options.role
  const idle = !!options.idle
  const bot = {
    policy, seat,
    failed: new Set(), macroKey: null, campPause: 0, campTicks: 0,
    act(g) {
      const scope = g.frontier + ':' + g.epoch + ':' + g.discovered
      if (bot.failedScope !== scope) {
        bot.failed.clear()
        bot.failedScope = scope
      }
      if (g.paused || g.phase === 'lost') return
      if (idle) {
        // A present but inactive player still deploys (and can draw bites),
        // but issues no movement, shopping, skill or attack commands.
        if (!g.party.some((p) => p.player === seat) && !g.camp) {
          const choices = availableCharacters(g)
          const wanted = desiredRole(g, policy, forcedRole)
          const role = choices.includes(wanted) ? wanted : choices.includes(-1) ? -1 : choices[0]
          if (role !== undefined && role !== 'ranger')
            act(g, { kind: 'deploy', type: role }, undefined, seat)
        }
        return
      }
      if (policy.companions) {
        if (!g.camp) handleDefenseOrRuins(g, seat, policy, bot, forcedRole)
        return
      }
      if (g.camp) {
        handleCamp(g, seat, policy, bot)
        return
      }
      handleDefenseOrRuins(g, seat, policy, bot, forcedRole)
    },
  }
  return bot
}
