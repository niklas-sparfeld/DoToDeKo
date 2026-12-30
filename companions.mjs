import { isSprengplatz } from './public/world-policy.js'
import { createBot, greatwoodChooseSpawn } from './balance/bot.mjs'
import { act } from './public/actions.js'
import { rules } from './public/config.js'
import { availableCharacters, isHeroChoice } from './public/expedition.js'
import { depart } from './public/state.js'
import { WORKER, isBuilderType } from './public/builders.js'
import { isGreatwood } from './public/greatwood-map.js'
import { isThreeWatches } from './public/three-watches-map.js'
import { isForkedPath } from './public/forked-path-map.js'
import { isIronwood } from './public/ironwood-map.js'
import { isGatheringStorm } from './public/gathering-storm-map.js'
import { isRecipeWorld, recipeState } from './public/ironwood.js'
import { clearGatheringStormReady } from './public/gathering-storm.js'
import { tradeFor, tradeLocked, WATCH_TRADE_IDS } from './public/watch-trades.js'
import { buildingSlotUsage } from './public/building-slots.js'
import { isRookArena } from './public/rook.js'
import { cancelRangerHold } from './public/rifle-skills.js'
import { isMaulMatch } from './public/maul.js'
import {
  addPartyMember, partyMember, removePartyMember, seatColor,
} from './public/party.js'

const character = (run, seat) => run.game.party.find(h => h.player === seat)
const connected = (run, seat) => [...run.sessions].some(s => s.seat === seat)

export function initParty(run, saved) {
  run.bots = new Map()
  run.swaps = new Map()
  run.botTick = 0
  if (!run.game) return
  if (isSprengplatz(run.game)) return
  if (Array.isArray(saved)) for (const seat of saved)
    if (Number.isSafeInteger(seat) && seat > 0 && seat <= run.serial) run.bots.set(seat, null)
}

const sameSeats = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((seat, index) => seat === b[index])

// Mirror the server's connected humans and AI companion seats into the world
// so the simulation can choose the next world's scaling from the live roster.
export function syncSeats(run) {
  const game = run.game
  if (!game) return false
  const humans = [...new Set([...run.sessions].map(session => session.seat))]
    .filter(seat => Number.isInteger(seat) && seat > 0).sort((a, b) => a - b)
  const bots = [...run.bots.keys()]
    .filter(seat => Number.isInteger(seat) && seat > 0).sort((a, b) => a - b)
  if (sameSeats(game.seats?.humans, humans) && sameSeats(game.seats?.bots, bots)) return false
  game.seats = { humans, bots }
  return true
}

export function cancelSwaps(run, seat) {
  for (const [to, request] of run.swaps)
    if (to === seat || request.from === seat) run.swaps.delete(to)
}

export function requestFor(run, seat) {
  const request = run.swaps.get(seat)
  if (!request) return
  if (run.kind === 'campaign') {
    const from = partyMember(run.party, request.from)
    const to = partyMember(run.party, seat)
    if (request.expires > Date.now() && from && to && from.bot === false && to.bot === false &&
        from.rolePreference === request.first && to.rolePreference === request.second) return request.from
    run.swaps.delete(seat)
    return
  }
  const { from, a, b, expires, first, second } = request
  if (expires > Date.now() && character(run, from) === a && character(run, seat) === b &&
      a.type === first && b.type === second && run.game.phase !== 'lost') return from
  run.swaps.delete(seat)
}

// Seats, credentials and historical kills stay with their players. Transfer
// the characters intact, including their queued orders and building slots.
function exchange(run, from, to) {
  const a = character(run, from), b = character(run, to)
  if (a?.type === 'ranger') cancelRangerHold(a)
  if (b?.type === 'ranger') cancelRangerHold(b)
  if (a) a.player = to
  b.player = from
  for (const t of run.game.towers) {
    if (t.owner === from) t.owner = to
    else if (t.owner === to) t.owner = from
  }
  for (const job of run.game.blueprintJobs ?? []) {
    if (job?.player === from) job.player = to
    else if (job?.player === to) job.player = from
  }
  if (run.game.towerMove?.player === from) run.game.towerMove.player = to
  else if (run.game.towerMove?.player === to) run.game.towerMove.player = from
  if (isRecipeWorld(run.game)) {
    const state = recipeState(run.game)
    const swapSeat = seat => seat === from ? to : seat === to ? from : seat
    if (state) {
      for (const weapon of state.weapons ?? [])
        weapon.owners = [...new Set((weapon.owners ?? []).map(swapSeat))].sort((a, b) => a - b)
      for (const plan of state.recipePlans ?? [])
        if (plan.player === from || plan.player === to) plan.player = swapSeat(plan.player)
      for (const mark of state.marks ?? [])
        if (mark.player === from || mark.player === to) mark.player = swapSeat(mark.player)
      for (const proposal of state.proposals ?? []) {
        if (proposal.player === from || proposal.player === to) proposal.player = swapSeat(proposal.player)
        proposal.owners = [...new Set((proposal.owners ?? []).map(swapSeat))].sort((a, b) => a - b)
        proposal.approved = [...new Set((proposal.approved ?? []).map(swapSeat))].sort((a, b) => a - b)
        proposal.declined = [...new Set((proposal.declined ?? []).map(swapSeat))].sort((a, b) => a - b)
      }
    }
  }
  if (isGatheringStorm(run.game)) clearGatheringStormReady(run.game)
  cancelSwaps(run, from)
  cancelSwaps(run, to)
  if (run.bots.has(to)) run.bots.set(to, null)
  if (isGreatwood(run.game) || isThreeWatches(run.game) || isForkedPath(run.game) || isIronwood(run.game) || isGatheringStorm(run.game)) assignRoles(run)
}

function campaignPartyAction(run, seat, command) {
  const { kind, target } = command
  const party = run.party
  const actor = partyMember(party, seat)
  if (!actor || actor.bot) return 'Invalid action'
  if (kind === 'addBot') {
    if (target === undefined) {
      const reserved = run.game?.maul?.captain?.enabled
        ? run.game.maul.sides[run.game.maul.captain.side]?.seat : null
      let next = ++run.serial
      while (next === reserved) next = ++run.serial
      addPartyMember(party, {
        seat: next, bot: true, name: '', skin: '', color: seatColor(next),
        rolePreference: null, inventory: null, replacement: null,
      })
      run.bots.set(next, null)
      return
    }
    if (!Number.isInteger(target) || target < 1 || target > run.serial) return 'Choose a seat'
    if (run.bots.has(target)) return 'Seat already has AI'
    if (connected(run, target)) return 'Seat is occupied by a player'
    const member = partyMember(party, target)
    if (!member) return 'Choose a seat'
    if (member.bot) return 'Seat already has AI'
    if (party.leader === target) {
      party.leader = null
      run.leaderTimer && clearTimeout(run.leaderTimer)
      run.leaderTimer = null
    }
    removePartyMember(party, target)
    addPartyMember(party, {
      seat: target, bot: true, name: '', skin: '', color: member.color ?? seatColor(target),
      rolePreference: null, inventory: null, replacement: null,
    })
    run.bots.set(target, null)
    run.names?.delete(target)
    run.skins?.delete(target)
    return
  }
  if (kind === 'removeBot') {
    const member = partyMember(party, target)
    if (!member?.bot) return 'Choose an AI companion'
    removePartyMember(party, target)
    run.bots.delete(target)
    run.names?.delete(target)
    run.skins?.delete(target)
    if (run.game) depart(run.game, target)
    return
  }
  if (kind === 'answerSwap') {
    if (!Number.isInteger(target) || requestFor(run, seat) !== target) return 'Request expired'
    const request = run.swaps.get(seat)
    run.swaps.delete(seat)
    if (command.accept === true) {
      const from = partyMember(party, target)
      const to = partyMember(party, seat)
      if (from && to) {
        const first = from.rolePreference ?? null
        from.rolePreference = to.rolePreference ?? null
        to.rolePreference = first
        from.replacement = null
        to.replacement = null
      }
    }
    return
  }
  if (kind === 'swapRole') {
    const other = partyMember(party, target)
    if (!other || target === seat) return 'Choose another player'
    if (run.bots.has(target)) {
      const first = actor.rolePreference ?? null
      actor.rolePreference = other.rolePreference ?? null
      other.rolePreference = first
      actor.replacement = null
      other.replacement = null
      cancelSwaps(run, seat)
      cancelSwaps(run, target)
      return
    }
    if (!connected(run, target)) return 'Both players must be online'
    if (requestFor(run, target)) return 'Swap already pending'
    cancelSwaps(run, seat)
    run.swaps.set(target, {
      from: seat, first: actor.rolePreference ?? null, second: other.rolePreference ?? null,
      expires: Date.now() + 30000,
    })
    return
  }
  return 'Action unavailable'
}

export function partyAction(run, seat, command) {
  const { kind, target } = command
  if (run.kind === 'campaign') return campaignPartyAction(run, seat, command)
  const g = run.game
  if (kind === 'addBot') {
    if (isSprengplatz(g)) return 'No bots on the range'
    if (target === undefined) {
      run.bots.set(++run.serial, null)
      return
    }
    if (!Number.isInteger(target) || target < 1 || target > run.serial) return 'Choose a seat'
    if (run.bots.has(target)) return 'Seat already has AI'
    if (connected(run, target)) return 'Seat is occupied by a player'
    // Keep any waiting character and hand it to the AI; the reservation is released.
    run.bots.set(target, null)
    run.names?.delete(target)
    if (isGatheringStorm(g)) clearGatheringStormReady(g)
    return
  }
  if (kind === 'removeBot') {
    if (!run.bots.delete(target)) return 'Choose an AI companion'
    run.names?.delete(target)
    depart(g, target)
    if (isGreatwood(g) || isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) assignRoles(run)
    return
  }
  if (g.camp || g.phase === 'lost') return 'Cannot swap right now'
  if (kind === 'answerSwap') {
    if (!Number.isInteger(target) || requestFor(run, seat) !== target) return 'Request expired'
    run.swaps.delete(seat)
    if (command.accept === true) exchange(run, target, seat)
    return
  }
  const a = character(run, seat), b = character(run, target)
  if (!b || target === seat || b.type !== command.type) return 'Role changed'
  if (run.bots.has(target)) return exchange(run, seat, target)
  if (!a || !connected(run, target)) return 'Both players must be deployed and online'
  if (requestFor(run, target)) return 'Swap already pending'
  cancelSwaps(run, seat)
  run.swaps.set(target, { from: seat, a, b, first: a.type, second: b.type, expires: Date.now() + 30000 })
}

// Release a companion's old assignment state without touching characters or
// their outstanding work. Live play uses this when a seat changes place.
export function releaseCompanion(run, seat) {
  if (!run.bots.has(seat)) return false
  run.bots.set(seat, null)
  return true
}

function applyRolePlan(run, roles, g) {
  for (const [seat, type] of roles) {
    const h = character(run, seat)
    if (h?.type === type || h?.orders?.length) continue
    const previous = h?.type
    if (h && !h.respawn && act(g, { kind: 'redeploy' }, undefined, seat)) continue
    const error = act(g, { kind: 'deploy', type }, undefined, seat)
    if (error) {
      run.bots.set(seat, null)
      continue
    }
    // A new role gets a fresh decision cache; outstanding timers stay on h.
    if (previous !== undefined && previous !== type) run.bots.set(seat, null)
  }
}

// Greatwood reserves the party's missing jobs before filling spare seats:
// keep a Rifleman, provide construction when absent, cover a ring, then add
// an interceptor. Scarce vacancies prefer construction so a human hero can
// still intercept. Existing characters and queued human work are preserved.
function assignGreatwoodRoles(run, choices) {
  const g = run.game
  const humans = g.party.filter(h => !run.bots.has(h.player))
  const botSeats = [...run.bots.keys()].sort((a, b) => a - b)
  const builderTypes = choices.filter(type => isBuilderType(type))
  const builder = builderTypes.includes(WORKER) ? WORKER : builderTypes[0]
  const rangerAllowed = choices.includes('ranger')
  const field = g.greatwood.phase === 'field'
  const heroChoices = choices.filter(type => isHeroChoice(type) && rules.loadouts.heroes[type])
  const roles = new Map()
  const usedHeroes = new Set()
  for (const h of humans) if (isHeroChoice(h.type)) usedHeroes.add(h.type)

  // Preserve characters already in a bot seat, including swapped human work.
  // Seats with queued work are locked; duplicate/inherited roles stay
  // candidates until missing jobs are reserved.
  for (const seat of botSeats) {
    const h = character(run, seat)
    const type = h?.type
    if (type === undefined) continue
    if (h.orders?.length) {
      roles.set(seat, type)
      if (isHeroChoice(type)) usedHeroes.add(type)
      continue
    }
    if (type === 'ranger' && rangerAllowed) { roles.set(seat, 'ranger'); continue }
    if (builder !== undefined && isBuilderType(type)) { roles.set(seat, builder); continue }
    if (isHeroChoice(type) && choices.includes(type) && !usedHeroes.has(type)) {
      roles.set(seat, type)
      usedHeroes.add(type)
    }
  }

  const roleOf = seat => roles.get(seat)
  const countBot = type => botSeats.filter(seat => {
    if (type === 'ranger') return roleOf(seat) === 'ranger'
    if (type === 'hero') return isHeroChoice(roleOf(seat))
    return roleOf(seat) === type
  }).length
  const hasHuman = pred => humans.some(pred)
  const hasBuilder = () => hasHuman(h => isBuilderType(h.type)) || botSeats.some(seat => isBuilderType(roleOf(seat)))
  const hasRanger = () => hasHuman(h => h.type === 'ranger') || botSeats.some(seat => roleOf(seat) === 'ranger')
  const hasHero = () => hasHuman(h => isHeroChoice(h.type)) || botSeats.some(seat => isHeroChoice(roleOf(seat)))
  const vacant = () => botSeats.filter(seat => !roles.has(seat))
  const reserve = (type) => {
    const seat = vacant()[0]
    if (seat === undefined) return false
    roles.set(seat, type)
    if (isHeroChoice(type)) usedHeroes.add(type)
    return true
  }
  const canConvert = (seat) => {
    const h = character(run, seat)
    if (h?.orders?.length) return false
    if (h?.respawn > 0) return false
    return g.phase === 'plan'
  }
  // Reassign a redundant bot seat only at a safe planning boundary, never a
  // queued worker or the last interceptor/constructor, and never a human seat.
  const convert = (fromPredicate, toType) => {
    if (g.phase !== 'plan') return false
    const seat = botSeats.find(seat => roles.has(seat) && fromPredicate(roles.get(seat)) && canConvert(seat))
    if (seat === undefined) return false
    const previous = roles.get(seat)
    if (isHeroChoice(previous)) usedHeroes.delete(previous)
    roles.set(seat, toType)
    if (isHeroChoice(toType)) usedHeroes.add(toType)
    return true
  }
  const total = type => {
    if (type === 'hero') return (hasHuman(h => isHeroChoice(h.type)) ? 1 : 0) + countBot('hero')
    if (type === 'ranger') return (hasHuman(h => h.type === 'ranger') ? 1 : 0) + countBot('ranger')
    return (hasHuman(h => isBuilderType(h.type)) ? 1 : 0) + countBot(type)
  }

  const fill = (type) => {
    if (reserve(type)) return true
    if (type === builder) {
      if (total('hero') > 1) return convert(isHeroChoice, builder)
      if (!hasRanger() || hasHuman(h => h.type === 'ranger')) return convert(isHeroChoice, builder)
      return false
    }
    if (type === 'ranger') {
      if (total('hero') > 1) return convert(isHeroChoice, 'ranger')
      if (total(builder) > 1) return convert(value => value === builder, 'ranger')
      return false
    }
    if (type === 'hero') {
      if (total(builder) > 1) return convert(value => value === builder, heroChoices.find(t => !usedHeroes.has(t)) ?? heroChoices[0])
      return false
    }
    return false
  }

  if (builder !== undefined && !hasBuilder()) fill(builder)
  if (!field && rangerAllowed && !hasRanger()) fill('ranger')
  if (!hasHero()) {
    const freeHero = heroChoices.find(type => !usedHeroes.has(type)) ?? heroChoices[0]
    if (freeHero !== undefined && !hasHero()) fill(freeHero)
  }

  // Fill remaining seats with unique spare heroes, then builders. A seat with
  // an inherited duplicate hero is reassigned to an unused hero first.
  for (const seat of botSeats) {
    if (roles.has(seat)) continue
    const h = character(run, seat)
    if (h?.orders?.length) { roles.set(seat, h.type); continue }
    const type = heroChoices.find(type => !usedHeroes.has(type)) ?? builder
    if (type === undefined) continue
    if (isHeroChoice(type)) usedHeroes.add(type)
    roles.set(seat, type)
  }

  // Budget four placements per wave until the next construction break.
  // Exchange jobs only if the incoming seat has more free slots, so repeated
  // role checks during the same window cannot undo the rotation.
  if (field && g.phase === 'plan' && !g.greatwood.secured && builder !== undefined) {
    const usage = buildingSlotUsage(g)
    const free = seat => usage?.bySeat.get(seat)?.free ?? 0
    const effective = seat => roles.get(seat) ?? character(run, seat)?.type
    const builders = g.party.filter(h => isBuilderType(effective(h.player)))
    const remaining = builders.reduce((sum, h) => sum + free(h.player), 0)
    const next = g.greatwood.tuning.windows.find(w => w > g.wave)
    const needed = next ? 4 * (next - g.wave) : 0
    if (g.wave + 1 >= g.greatwood.tuning.siegeWave && builders.length > 1 && rangerAllowed && !hasRanger()) {
      // A spare Builder can join the assault once the roads are established.
      const seat = botSeats.find(seat => isBuilderType(effective(seat)) && canConvert(seat) &&
        !usage?.bySeat.get(seat)?.reserved)
      if (seat) roles.set(seat, 'ranger')
    } else if (usage?.team.free && remaining < needed) {
      const idle = botSeats.filter(seat => canConvert(seat) &&
        character(run, seat)?.type === effective(seat) && !usage.bySeat.get(seat)?.reserved)
      const outgoing = idle.filter(seat => isBuilderType(effective(seat)))
        .sort((a, b) => free(a) - free(b))[0]
      const incoming = idle.filter(seat => !isBuilderType(effective(seat)))
        .sort((a, b) => free(b) - free(a))[0]
      if (free(incoming) > free(outgoing) && (outgoing || g.party.length - builders.length > 1)) {
        const previous = effective(incoming)
        roles.set(incoming, builder)
        // Release a unique hero before the outgoing Builder takes that role.
        if (outgoing) {
          roles.delete(outgoing)
          roles.set(outgoing, previous)
        }
      }
    }
  }
  // A human role left missing by a scarce seat is covered by the human job
  // itself (a human hero intercepts when only construction could be added).
  applyRolePlan(run, roles, g)
}

// All Three Watches seats are builders. Existing bot seats keep their builder
// style; bots prefer missing trades and never add a seat just to fill one.
function assignThreeWatchesRoles(run, choices) {
  const g = run.game
  const builderTypes = choices.filter(type => isBuilderType(type))
  const builder = builderTypes.includes(WORKER) ? WORKER : builderTypes[0]
  if (builder === undefined) return
  const botSeats = [...run.bots.keys()].sort((a, b) => a - b)
  const roles = new Map()
  for (const seat of botSeats) {
    const h = character(run, seat)
    if (h && isBuilderType(h.type)) roles.set(seat, h.type)
    else roles.set(seat, builder)
  }
  applyRolePlan(run, roles, g)
  // Place builder bots first; preserve human choices and already locked picks.
  for (const seat of botSeats) {
    const h = character(run, seat)
    if (!h || !isBuilderType(h.type)) continue
    if (tradeLocked(g, seat)) continue
    const current = tradeFor(g, seat)
    // Keep a pick already stored on the seat (including a human's choice
    // before takeover); only choose for seats without a trade.
    if (current && WATCH_TRADE_IDS.includes(current)) continue
    const counts = new Map(WATCH_TRADE_IDS.map(id => [id, 0]))
    for (const member of g.party) {
      if (!isBuilderType(member.type)) continue
      const picked = tradeFor(g, member.player)
      if (picked) counts.set(picked, (counts.get(picked) ?? 0) + 1)
    }
    const missing = WATCH_TRADE_IDS
      .filter(id => (counts.get(id) ?? 0) === 0)
      .sort((a, b) => WATCH_TRADE_IDS.indexOf(a) - WATCH_TRADE_IDS.indexOf(b))
    let pick = missing[0]
    if (!pick) {
      const order = [...WATCH_TRADE_IDS].sort((a, b) =>
        (counts.get(a) ?? 0) - (counts.get(b) ?? 0) ||
        WATCH_TRADE_IDS.indexOf(a) - WATCH_TRADE_IDS.indexOf(b))
      pick = order[0] ?? WATCH_TRADE_IDS[0]
    }
    const error = act(g, { kind: 'trade', type: pick }, undefined, seat)
    if (error) run.bots.set(seat, null)
  }
}

// Rook's arena wants one job of each kind whenever seats allow: a Builder for
// the road, a Rifleman for the flags and a Warden for the boss.
function assignRookRoles(run, choices) {
  const g = run.game
  const humans = g.party.filter(h => !run.bots.has(h.player))
  const botSeats = [...run.bots.keys()].sort((a, b) => a - b)
  const builderTypes = choices.filter(type => isBuilderType(type))
  const builder = builderTypes.includes(WORKER) ? WORKER : builderTypes[0]
  const rangerAllowed = choices.includes('ranger')
  const heroChoices = choices.filter(type => isHeroChoice(type) && rules.loadouts.heroes[type])
  const roles = new Map()
  const usedHeroes = new Set()
  for (const h of humans) if (isHeroChoice(h.type)) usedHeroes.add(h.type)
  for (const seat of botSeats) {
    const h = character(run, seat)
    if (h?.orders?.length) {
      roles.set(seat, h.type)
      if (isHeroChoice(h.type)) usedHeroes.add(h.type)
    }
  }
  const vacant = () => botSeats.filter(seat => !roles.has(seat))
  const hasJob = pred => humans.some(h => pred(h.type)) || [...roles.values()].some(pred)
  const reserve = type => {
    const seat = vacant()[0]
    if (seat === undefined) return false
    roles.set(seat, type)
    if (isHeroChoice(type)) usedHeroes.add(type)
    return true
  }
  if (builder !== undefined && !hasJob(type => isBuilderType(type))) reserve(builder)
  if (!hasJob(type => isHeroChoice(type)) && heroChoices.length) {
    const hero = heroChoices.find(type => !usedHeroes.has(type)) ?? heroChoices[0]
    if (hero !== undefined) reserve(hero)
  }
  if (rangerAllowed && !hasJob(type => type === 'ranger')) reserve('ranger')
  for (const seat of botSeats) {
    if (roles.has(seat)) continue
    const type = heroChoices.find(type => !usedHeroes.has(type)) ??
      (rangerAllowed ? 'ranger' : builder) ?? builder
    if (type === undefined) continue
    roles.set(seat, type)
    if (isHeroChoice(type)) usedHeroes.add(type)
  }
  applyRolePlan(run, roles, g)
}

// Keep existing assignments wherever possible. Fill a missing builder first,
// then give spare builders unique Wardens where the current world allows them.
export function assignRoles(run) {
  const g = run.game
  if (!g) return
  if (isMaulMatch(g)) return
  if (!run.bots.size || g.camp || g.phase === 'lost') return
  const humans = g.party.filter(h => !run.bots.has(h.player))
  if (!humans.length && !isGreatwood(g) && !isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) return
  const choices = availableCharacters(g)
  if (isRookArena(g) && !isGreatwood(g) && !isThreeWatches(g) && !isForkedPath(g) && !isIronwood(g) && !isGatheringStorm(g)) return assignRookRoles(run, choices)
  if (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)) return assignThreeWatchesRoles(run, choices)
  if (isGreatwood(g)) return assignGreatwoodRoles(run, choices)
  const builderAllowed = choices.includes(WORKER)
  const free = new Set(choices.filter(type => isHeroChoice(type) && rules.loadouts.heroes[type]))
  for (const h of humans) if (choices.includes(h.type)) free.delete(h.type)
  const roles = new Map()
  if (builderAllowed && !humans.some(h => isBuilderType(h.type))) {
    const seats = [...run.bots.keys()]
    const seat = seats.find(s => isBuilderType(character(run, s)?.type)) ??
      seats.find(s => !character(run, s)) ?? seats.at(-1)
    roles.set(seat, WORKER)
  }
  for (const seat of run.bots.keys()) {
    const type = character(run, seat)?.type
    if (!roles.has(seat) && isHeroChoice(type) && choices.includes(type) && free.delete(type))
      roles.set(seat, type)
  }
  for (const seat of run.bots.keys()) {
    if (roles.has(seat)) continue
    const type = free.values().next().value ?? (builderAllowed ? WORKER : undefined)
    if (type === undefined) continue
    if (isHeroChoice(type)) free.delete(type)
    roles.set(seat, type)
  }
  for (const [seat, type] of roles) {
    const h = character(run, seat)
    if (h?.type === type || h?.orders?.length) continue
    if (h && !h.respawn && act(g, { kind: 'redeploy' }, undefined, seat)) continue
    if (!act(g, { kind: 'deploy', type }, undefined, seat)) run.bots.set(seat, null)
  }
}

export function playCompanions(run) {
  const g = run.game
  if (!g) return
  if (isMaulMatch(g)) return
  // Timberwatch already fills every vacant rifleman position with native AI.
  if (!run.bots.size || g.camp || g.paused || g.phase === 'lost') return
  const tick = run.botTick++
  if (tick % 5) return
  assignRoles(run)
  const builders = []
  for (const [seat, previous] of run.bots) {
    const h = character(run, seat)
    if (!h) continue
    if (h.respawn) {
      if (isGreatwood(g)) greatwoodChooseSpawn(g, seat, h)
      continue
    }
    const bot = previous ?? createBot({
      companions: run.bots, diversity: 0.3, autoStart: false,
      greatwoodStrategy: run.greatwoodStrategy ?? null,
    }, { seat })
    run.bots.set(seat, bot)
    if (isBuilderType(h.type)) builders.push(bot)
    else bot.act(g)
  }
  // Serialize spending and let pending human plans claim their gold first.
  if (builders.length && tick % 20 === 0 &&
      !g.party.some(h => h.orders?.some(o => o.kind === 'build')))
    builders[Math.floor(tick / 20) % builders.length].act(g)
}
