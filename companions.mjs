import { createBot } from './balance/bot.mjs'
import { act } from './public/actions.js'
import { rules } from './public/config.js'
import { availableCharacters, isHeroChoice } from './public/expedition.js'
import { depart } from './public/state.js'
import { WORKER, isBuilderType } from './public/builders.js'
import { isGreatwood } from './public/greatwood-map.js'

const character = (run, seat) => run.game.party.find(h => h.player === seat)
const connected = (run, seat) => [...run.sessions].some(s => s.seat === seat)

export function initParty(run, saved) {
  run.bots = new Map()
  run.swaps = new Map()
  run.botTick = 0
  if (Array.isArray(saved)) for (const seat of saved)
    if (Number.isSafeInteger(seat) && seat > 0 && seat <= run.serial) run.bots.set(seat, null)
}

const sameSeats = (a, b) =>
  Array.isArray(a) && a.length === b.length && a.every((seat, index) => seat === b[index])

// Mirror the server's connected humans and AI companion seats into the world
// so the simulation can choose the next world's scaling from the live roster.
export function syncSeats(run) {
  const game = run.game
  const humans = [...new Set([...run.sessions].map(session => session.seat))]
    .filter(seat => Number.isInteger(seat) && seat > 0).sort((a, b) => a - b)
  const bots = [...run.bots.keys()]
    .filter(seat => Number.isInteger(seat) && seat > 0).sort((a, b) => a - b)
  if (sameSeats(game.seats?.humans, humans) && sameSeats(game.seats?.bots, bots)) return
  game.seats = { humans, bots }
}

export function cancelSwaps(run, seat) {
  for (const [to, request] of run.swaps)
    if (to === seat || request.from === seat) run.swaps.delete(to)
}

export function requestFor(run, seat) {
  const request = run.swaps.get(seat)
  if (!request) return
  const { from, a, b, expires, first, second } = request
  if (expires > Date.now() && character(run, from) === a && character(run, seat) === b &&
      a.type === first && b.type === second && run.game.phase !== 'lost') return from
  run.swaps.delete(seat)
}

// Seats, credentials and historical kills stay with their players. Transfer
// the characters intact, including their queued orders and building slots.
function exchange(run, from, to) {
  const a = character(run, from), b = character(run, to)
  if (a) a.player = to
  b.player = from
  for (const t of run.game.towers) {
    if (t.owner === from) t.owner = to
    else if (t.owner === to) t.owner = from
  }
  cancelSwaps(run, from)
  cancelSwaps(run, to)
  if (run.bots.has(to)) run.bots.set(to, null)
}

export function partyAction(run, seat, command) {
  const { kind, target } = command
  const g = run.game
  if (kind === 'addBot') {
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
    return
  }
  if (kind === 'removeBot') {
    if (!run.bots.delete(target)) return 'Choose an AI companion'
    run.names?.delete(target)
    depart(g, target)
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

// Keep existing assignments wherever possible. Fill a missing builder first,
// then give spare builders unique Wardens where the current world allows them.
export function assignRoles(run) {
  const g = run.game
  if (!run.bots.size || g.camp || g.phase === 'lost') return
  const humans = g.party.filter(h => !run.bots.has(h.player))
  if (!humans.length) return
  const choices = availableCharacters(g)
  const builderAllowed = choices.includes(WORKER)
  const needsRanger = isGreatwood(g) && choices.includes('ranger') &&
    !g.party.some(h => h.type === 'ranger')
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
  if (needsRanger) {
    const seat = [...run.bots.keys()].find(s => !roles.has(s))
    if (seat !== undefined) roles.set(seat, 'ranger')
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
  // Timberwatch already fills every vacant rifleman position with native AI.
  if (!run.bots.size || g.camp || g.paused || g.phase === 'lost') return
  const tick = run.botTick++
  if (tick % 5) return
  assignRoles(run)
  const builders = []
  for (const [seat, previous] of run.bots) {
    const h = character(run, seat)
    if (!h || h.respawn) continue
    const bot = previous ?? createBot({ companions: run.bots, diversity: 0.3 }, { seat })
    run.bots.set(seat, bot)
    if (isBuilderType(h.type)) builders.push(bot)
    else bot.act(g)
  }
  // Serialize spending and let pending human plans claim their gold first.
  if (builders.length && tick % 20 === 0 &&
      !g.party.some(h => h.orders?.some(o => o.kind === 'build')))
    builders[Math.floor(tick / 20) % builders.length].act(g)
}
