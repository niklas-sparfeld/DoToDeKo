// World 14 · Ironwood recipe, weapon and square-mark commands. Shared squares
// require every affected builder's agreement before gold is spent.
import { availableGold, spendGold } from './gold.js'
import { rules } from './config.js'
import { pushNotice } from './notices.js'
import { sectorEnd } from './world.js'
import { routeFor, walkRoute } from './pathing.js'
import { forkedPathPlacementError } from './forked-path.js'
import { constructionSlotError } from './construction.js'
import {
  ironwoodRecipe, ironwoodRecipePreview, ironwoodSquareTiles, ironwoodTowerInWeapon,
  formIronwoodWeapon, dismantleIronwoodWeapon, recipePlanBySquare, ironwoodWeaponFee,
  ironwoodProposalSignature, cleanupIronwoodProposals, cancelRecipePlan,
  isRecipeWorld, recipeState,
} from './ironwood.js'
import { tradeFor, towerTrade } from './watch-trades.js'
import { isBuilderType } from './builders.js'
import { UNHANDLED } from './command-utils.js'

const COMBINE_KINDS = new Set([
  'combine', 'combineRecipe', 'combineTowers', 'buildRecipe', 'recipe', 'placeRecipe',
  'proposeRecipe', 'proposeCombine', 'craftRecipe',
])
const ACCEPT_KINDS = new Set([
  'accept', 'acceptProposal', 'approveRecipe', 'approveProposal', 'acceptRecipe', 'agree',
])
const DECLINE_KINDS = new Set(['decline', 'declineProposal', 'rejectProposal', 'cancelRecipeProposal', 'cancelProposal', 'cancelCombine', 'withdrawProposal'])
const DISMANTLE_KINDS = new Set(['dismantle', 'dismantleWeapon', 'splitWeapon', 'splitRecipe', 'dismantleRecipe'])
const MARK_KINDS = new Set(['mark', 'markSquare', 'markRecipe', 'proposeMark'])
const CLEAR_MARK_KINDS = new Set(['clearMark', 'unmarkSquare'])
const CANCEL_PLAN_KINDS = new Set(['cancelRecipePlan', 'cancelRecipeOrder', 'cancelRecipe', 'cancelPlan'])

function squareFromCommand(g, command) {
  if (Array.isArray(command.tiles)) {
    if (command.tiles.length !== 4 || !command.tiles.every(Number.isInteger)) return null
    const sorted = [...command.tiles].sort((a, b) => a - b)
    const tiles = ironwoodSquareTiles(g, sorted[0])
    if (!tiles || [...tiles].sort((a, b) => a - b).join(',') !== sorted.join(',')) return null
    return tiles
  }
  if (Number.isInteger(command.i)) return ironwoodSquareTiles(g, command.i)
  if (Number.isInteger(command.anchor)) return ironwoodSquareTiles(g, command.anchor)
  return null
}

function recipeIdFrom(command) {
  for (const value of [command.recipe, command.recipeId]) if (typeof value === 'string') return value
  if (typeof command.type === 'string') return command.type
  if (typeof command.weapon === 'string') return command.weapon
  return null
}

function sameOwners(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  const sortedA = [...a].map(Number).sort((x, y) => x - y)
  const sortedB = [...b].map(Number).sort((x, y) => x - y)
  return sortedA.every((value, index) => value === sortedB[index])
}

function startRecipeOrder(g, preview, recipe, player) {
  const state = recipeState(g)
  const missing = preview.missing.map(entry => ({ i: entry.i, type: entry.type }))
  const target = missing.length
    ? (g.party ?? []).find(p => p.player === player && isBuilderType(p.type) && !p.respawn)
    : null
  if (missing.length && !target) return 'Builder required'
  const existing = {}
  const pending = []
  for (const entry of preview.existing ?? []) {
    if (entry.tower) existing[entry.tile] = entry.tower.id
    else if (entry.planned && Number.isInteger(entry.towerType)) {
      pending.push({ i: entry.tile, type: entry.towerType })
    }
  }
  state.planSerial = (state.planSerial ?? 0) + 1
  const plan = {
    id: state.planSerial,
    recipe: recipe.id,
    anchor: preview.tiles[0],
    tiles: [...preview.tiles],
    player,
    missing,
    existing,
    pending,
    fee: preview.fee ?? ironwoodWeaponFee(g),
    createdTick: g.tick,
  }
  state.recipePlans ??= []
  state.recipePlans.push(plan)
  const chosen = tradeFor(g, player)
  if (chosen && state.lockedTrades) state.lockedTrades[String(player)] = true
  if (target) {
    target.orders = Array.isArray(target.orders) ? target.orders : []
    for (const entry of missing) {
      const cost = rules.towers[entry.type]?.levels?.[0]?.cost ?? 0
      const trade = towerTrade(entry.type)
      const borrowed = trade != null && trade !== chosen
      target.orders.push({
        kind: 'build', i: entry.i, type: entry.type, planned: true,
        prepaid: true, spent: cost, borrowed, recipePlan: plan.id,
      })
    }
  }
  pushNotice(g, {
    kind: 'bonus', text: 'Recipe ordered · ' + recipe.name,
    code: 'recipeOrdered', params: { name: recipe.name },
  })
  return null
}

function commitCombineNow(g, proposal, preview, recipe) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase !== proposal.phase) return 'Proposal closed'
  if (proposal.signature !== ironwoodProposalSignature(g, proposal.tiles)) return 'Proposal closed'
  const fresh = ironwoodRecipePreview(g, recipe.id, proposal.tiles[0], proposal.player)
  if (fresh.error) return fresh.error
  if (fresh.invalid?.length) return fresh.invalid[0].error
  if (!sameOwners(fresh.owners, proposal.owners)) return 'Selection changed'
  const slotError = constructionSlotError(g, proposal.player, fresh.missing.length)
  if (slotError) return slotError
  if (availableGold(g, proposal.player) < fresh.cost) return 'Need more gold'
  const waiting = fresh.existing.some(entry =>
    (entry.tower && entry.building > 0) || entry.planned)
  if (!fresh.missing.length && !waiting) {
    const error = formIronwoodWeapon(g, recipe.id, proposal.tiles, { player: proposal.player })
    return error ?? undefined
  }
  const error = startRecipeOrder(g, fresh, recipe, proposal.player)
  if (error) return error
  spendGold(g, proposal.player, fresh.cost)
  const plan = recipeState(g).recipePlans.at(-1)
  plan.proposalId = proposal.id
  recipeState(g).marks = (recipeState(g).marks ?? []).filter(mark =>
    mark.tiles.slice().sort((a, b) => a - b).join(',') !== proposal.tiles.slice().sort((a, b) => a - b).join(','))
  return undefined
}

function proposeCombine(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  cleanupIronwoodProposals(g)
  const tiles = squareFromCommand(g, command)
  if (!tiles) return 'Choose a square'
  let recipeId = recipeIdFrom(command)
  if (!recipeId) {
    const preview = ironwoodRecipePreview(g, null, tiles[0], player)
    if (preview.error) return preview.error
    recipeId = preview.recipe
  }
  const recipe = ironwoodRecipe(recipeId, g)
  if (!recipe) return 'Unknown recipe'
  const preview = ironwoodRecipePreview(g, recipe.id, tiles[0], player)
  if (preview.error) return preview.error
  if (preview.invalid?.length) return preview.invalid[0].error
  if (preview.usingRecipePlan) return 'Recipe already ordered'
  const slotError = constructionSlotError(g, player, preview.missing.length)
  if (slotError) return slotError
  if (availableGold(g, player) < preview.cost) return 'Need more gold'
  const previewTowers = [
    ...g.towers,
    ...preview.missing.map(entry => ({ i: entry.i, type: entry.type })),
    ...preview.existing.filter(entry => entry.planned && Number.isInteger(entry.towerType))
      .map(entry => ({ i: entry.tile, type: entry.towerType })),
  ]
  const next = routeFor(g, previewTowers, sectorEnd(g), false)
  const paths = walkRoute(g, sectorEnd(g), previewTowers, true)
  const blocked = forkedPathPlacementError(g, previewTowers, paths, next)
  if (blocked) return blocked
  const owners = [...preview.owners]
  if (!owners.length) owners.push(player)
  const key = tiles.slice().sort((a, b) => a - b).join(',')
  recipeState(g).proposals = (recipeState(g).proposals ?? []).filter(proposal =>
    proposal.kind === 'mark' || proposal.tiles.slice().sort((a, b) => a - b).join(',') !== key)
  recipeState(g).proposalSerial = (recipeState(g).proposalSerial ?? 0) + 1
  const proposal = {
    id: recipeState(g).proposalSerial,
    kind: 'combine', recipe: recipe.id,
    tiles: [...tiles],
    player,
    owners,
    approved: owners.includes(player) ? [player] : [],
    declined: [],
    phase: g.phase,
    signature: ironwoodProposalSignature(g, tiles),
    cost: preview.cost,
    createdAt: g.tick,
  }
  const ready = owners.every(owner => proposal.approved.includes(owner))
  if (ready) {
    const error = commitCombineNow(g, proposal, preview, recipe)
    return error ?? undefined
  }
  recipeState(g).proposals.push(proposal)
  return undefined
}

function findProposal(g, command) {
  const id = Number.isInteger(command.id) ? command.id
    : Number.isInteger(command.proposalId) ? command.proposalId
      : Number.isInteger(command.proposal) ? command.proposal : null
  const list = recipeState(g).proposals ?? []
  if (id != null) return list.find(proposal => proposal.id === id && proposal.kind !== 'mark') ?? null
  const tiles = squareFromCommand(g, command)
  if (tiles) {
    const key = tiles.slice().sort((a, b) => a - b).join(',')
    return list.find(proposal => proposal.kind !== 'mark' &&
      proposal.tiles.slice().sort((a, b) => a - b).join(',') === key) ?? null
  }
  return null
}

function acceptProposal(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  const proposal = findProposal(g, command)
  if (!proposal) return 'No proposal'
  if (proposal.phase !== g.phase ||
      proposal.signature !== ironwoodProposalSignature(g, proposal.tiles)) {
    recipeState(g).proposals = recipeState(g).proposals.filter(item => item.id !== proposal.id)
    return 'Proposal closed'
  }
  if (!proposal.owners.includes(player)) return 'Not an owner'
  if (proposal.declined?.includes(player)) return 'Proposal closed'
  if (!proposal.approved.includes(player)) proposal.approved.push(player)
  proposal.approved.sort((a, b) => a - b)
  const ready = proposal.owners.every(owner => proposal.approved.includes(owner))
  if (!ready) return undefined
  if (proposal.kind === 'dismantle') {
    const error = dismantleIronwoodWeapon(g, proposal.weaponId)
    if (error === 'Need more gold') return error
    recipeState(g).proposals = recipeState(g).proposals.filter(item => item.id !== proposal.id)
    return error ?? undefined
  }
  const recipe = ironwoodRecipe(proposal.recipe, g)
  if (!recipe) {
    recipeState(g).proposals = recipeState(g).proposals.filter(item => item.id !== proposal.id)
    return 'Unknown recipe'
  }
  const error = commitCombineNow(g, proposal, null, recipe)
  if (error === 'Need more gold') return error
  recipeState(g).proposals = recipeState(g).proposals.filter(item => item.id !== proposal.id)
  return error ?? undefined
}

function declineProposal(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  const proposal = findProposal(g, command)
  if (!proposal) return 'No proposal'
  if (player !== proposal.player && !proposal.owners.includes(player)) return 'Not an owner'
  if (!proposal.declined.includes(player)) proposal.declined.push(player)
  recipeState(g).proposals = recipeState(g).proposals.filter(item => item.id !== proposal.id)
  return undefined
}

function dismantleCommand(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  if (g.phase !== 'plan') return 'Plan only'
  cleanupIronwoodProposals(g)
  let weapon = null
  const weaponId = Number.isInteger(command.weaponId) ? command.weaponId
    : Number.isInteger(command.id) ? command.id : null
  if (weaponId != null) weapon = (recipeState(g).weapons ?? []).find(item => item.id === weaponId) ?? null
  if (!weapon && Number.isInteger(command.i)) {
    const tower = (g.towers ?? []).find(t => t.i === command.i)
    weapon = tower ? ironwoodTowerInWeapon(g, tower) : null
  }
  if (!weapon && Array.isArray(command.tiles) && command.tiles.length === 4) {
    const tower = (g.towers ?? []).find(t => command.tiles.includes(t.i) && t.weapon != null)
    weapon = tower ? ironwoodTowerInWeapon(g, tower) : null
  }
  if (!weapon) return 'Choose a weapon'
  const owners = [...(weapon.owners ?? [])]
  if (!owners.includes(player)) return 'Not your tower'
  if (owners.length <= 1) return dismantleIronwoodWeapon(g, weapon.id) ?? undefined
  const key = weapon.id
  recipeState(g).proposals = (recipeState(g).proposals ?? []).filter(proposal =>
    proposal.kind !== 'dismantle' || proposal.weaponId !== key)
  recipeState(g).proposalSerial = (recipeState(g).proposalSerial ?? 0) + 1
  const proposal = {
    id: recipeState(g).proposalSerial,
    kind: 'dismantle',
    recipe: weapon.recipe,
    weaponId: weapon.id,
    tiles: [...weapon.tiles],
    player,
    owners,
    approved: [player],
    declined: [],
    phase: g.phase,
    signature: ironwoodProposalSignature(g, weapon.tiles),
    cost: 0,
    createdAt: g.tick,
  }
  if (owners.every(owner => proposal.approved.includes(owner)))
    return dismantleIronwoodWeapon(g, weapon.id) ?? undefined
  recipeState(g).proposals.push(proposal)
  return undefined
}

function markCommand(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  const tiles = squareFromCommand(g, command)
  if (!tiles) return 'Choose a square'
  const recipeId = recipeIdFrom(command)
  if (recipeId && !ironwoodRecipe(recipeId, g)) return 'Unknown recipe'
  const key = tiles.slice().sort((a, b) => a - b).join(',')
  recipeState(g).marks = (recipeState(g).marks ?? []).filter(mark => mark.player !== player)
  if (command.clear === true) return undefined
  recipeState(g).markSerial = (recipeState(g).markSerial ?? 0) + 1
  recipeState(g).marks.push({
    id: recipeState(g).markSerial, player, recipe: recipeId, tiles: [...tiles],
    createdAt: g.tick,
  })
  return undefined
}

function clearMarkCommand(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  const id = Number.isInteger(command.id) ? command.id : null
  recipeState(g).marks = (recipeState(g).marks ?? []).filter(mark => {
    if (id != null) return mark.id !== id || mark.player !== player
    if (Number.isInteger(command.i)) return !mark.tiles.includes(command.i) || mark.player !== player
    return mark.player !== player
  })
  return undefined
}

function cancelPlanCommand(g, command, h, player) {
  if (!isRecipeWorld(g) || !recipeState(g)) return 'Action unavailable'
  if (g.phase === 'lost') return 'Round over'
  if (!isBuilderType(h.type) || !h.active) return 'Builder required'
  cleanupIronwoodProposals(g)
  const plans = recipeState(g).recipePlans ?? []
  const id = Number.isInteger(command.planId) ? command.planId
    : Number.isInteger(command.id) ? command.id : null
  let plan = id != null ? plans.find(item => item.id === id) ?? null : null
  if (!plan) {
    const tiles = squareFromCommand(g, command)
    if (tiles) plan = recipePlanBySquare(g, tiles)
  }
  if (!plan) return 'No proposal'
  if (plan.player !== player) return 'Not an owner'
  cancelRecipePlan(g, plan, true)
  return undefined
}

export function runIronwoodRecipeCommand(g, command, h, player) {
  const kind = command?.kind
  let handled = false
  if (COMBINE_KINDS.has(kind)) handled = true
  else if (ACCEPT_KINDS.has(kind)) handled = true
  else if (DECLINE_KINDS.has(kind)) handled = true
  else if (DISMANTLE_KINDS.has(kind)) handled = true
  else if (MARK_KINDS.has(kind)) handled = true
  else if (CLEAR_MARK_KINDS.has(kind)) handled = true
  else if (CANCEL_PLAN_KINDS.has(kind)) handled = true
  if (!handled) return UNHANDLED
  if (!isRecipeWorld(g)) return 'Action unavailable'
  if (COMBINE_KINDS.has(kind)) return proposeCombine(g, command, h, player)
  if (ACCEPT_KINDS.has(kind)) return acceptProposal(g, command, h, player)
  if (DECLINE_KINDS.has(kind)) return declineProposal(g, command, h, player)
  if (DISMANTLE_KINDS.has(kind)) return dismantleCommand(g, command, h, player)
  if (MARK_KINDS.has(kind)) return markCommand(g, command, h, player)
  if (CANCEL_PLAN_KINDS.has(kind)) return cancelPlanCommand(g, command, h, player)
  return clearMarkCommand(g, command, h, player)
}

export {
  ironwoodRecipePreview, recipePlanBySquare, ironwoodWeaponFee,
  ironwoodProposalSignature, cleanupIronwoodProposals,
}
