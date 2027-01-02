import { targetableUnit } from './invisible.js'
import { isVisible } from './explore.js'
import { FIELD_H, fieldTile, specialAt, treeAt, laneAt } from './world.js'

const presets = {
  hidden:   { landscape: 'hidden', structures: 'hidden', units: 'hidden' },
  terrain:  { landscape: 'live',   structures: 'hidden', units: 'hidden' },
  scouted:  { landscape: 'live',   structures: 'live',   units: 'hidden' },
  frozen:   { landscape: 'frozen', structures: 'frozen', units: 'frozen' },
  visible:  { landscape: 'live',   structures: 'live',   units: 'live' },
  discovery: { landscape: 'discovery', structures: 'discovery', units: 'discovery' },
}

// The scenario owns one plain record per independent view. Optional friendly
// units bypass formation concealment, including during initial deployment.
export function createObserver(liveUnitSide = null) {
  const layer = () => ({ mode: 'discovery', tiles: {}, memory: [] })
  return { liveUnitSide, landscape: layer(), structures: layer(), units: layer() }
}

export function modeAt(g, layer, i) {
  const mode = layer.tiles[i] ?? layer.mode
  return mode === 'discovery' ? (isVisible(g, i) ? 'live' : 'hidden') : mode
}

function ground(g, i) {
  return { i, tree: treeAt(g, i), terrain: specialAt(g, i), lane: laneAt(g, i) }
}

// A siege building, for example, belongs to structures even when combat
// keeps it in the unit roster. Preserve each collection's order and identity.
const sources = ['units', 'towers', 'party', 'allies']
export function actorLayer(source, actor) {
  return source === 'towers' || actor.structure ? 'structures' : 'units'
}

export function sightingKey(source, actor) {
  const id = source === 'party' ? actor.player : actor.id ?? ('tile:' + actor.i)
  return source + ':' + id
}

function alwaysLive(view, name, actor) {
  return name === 'units' && view.liveUnitSide != null && actor.side === view.liveUnitSide
}

function liveActor(g, view, source, actor) {
  if (source === 'units' && !targetableUnit(g, actor)) return false
  if (source === 'party' && (!actor.active || actor.respawn)) return false
  const name = actorLayer(source, actor)
  if (alwaysLive(view, name, actor)) return true
  return modeAt(g, view[name], actor.i) === 'live'
}

function remember(source, actor) {
  // Retaining a formation must not copy private orders or control state
  // into a public snapshot. Party members need only their visible model.
  if (source === 'party') {
    const { player, type, side, i, to, p, a, b, z, hp, max, level } = actor
    return { player, type, side, i, to, p, a, b, z, hp, max, level, active: true, orders: [] }
  }
  const { commandGroup, orderIndex, orders, ...visible } = actor
  return structuredClone(visible)
}

function freezeActors(g, view, name, affected) {
  const layer = view[name]
  const saved = new Map(layer.memory.map(({ source, actor }) =>
    [sightingKey(source, actor), { source, actor }]))
  for (const source of sources) for (const actor of g[source] ?? []) {
    if (actorLayer(source, actor) !== name || !affected(actor.i)) continue
    if (alwaysLive(view, name, actor)) continue
    if (liveActor(g, view, source, actor))
      saved.set(sightingKey(source, actor), { source, actor: remember(source, actor) })
  }
  return [...saved.values()]
}

export function setVisibility(g, view, preset, options = {}) {
  if (!Object.hasOwn(presets, preset)) throw new Error('Unknown visibility preset')
  const { layers = Object.keys(presets[preset]), tiles } = options
  const region = tiles == null ? null : new Set(tiles)
  const count = g.width * (g.height ?? FIELD_H)
  if (region) for (const i of region) {
    if (!fieldTile(g, i)) throw new RangeError('Invalid visibility tile')
  }
  for (const name of layers) {
    if (!Object.hasOwn(presets[preset], name)) throw new Error('Unknown visibility layer')
  }
  for (const name of layers) {
    const layer = view[name], next = presets[preset][name]
    const affected = i => !region || region.has(i)
    if (next === 'frozen') {
      // Only capture live values at the transition. A second freeze must
      // neither refresh old sightings nor discover previously hidden actors.
      if (name === 'landscape') {
        const saved = new Map(layer.memory.map(tile => [tile.i, tile]))
        for (const i of region ?? Array(count).keys()) {
          if (fieldTile(g, i) && modeAt(g, layer, i) === 'live') saved.set(i, structuredClone(ground(g, i)))
        }
        layer.memory = [...saved.values()]
      } else layer.memory = freezeActors(g, view, name, affected)
    } else {
      layer.memory = region ? layer.memory.filter(entry =>
        !affected(name === 'landscape' ? entry.i : entry.actor.i)) : []
    }
    if (region) {
      for (const i of region) layer.tiles[i] = next
    } else {
      layer.mode = next
      layer.tiles = {}
    }
  }
}

// Only live lists are eligible for interaction. A current sighting wins
// over a remembered marker when an actor crosses a region boundary.
export function observe(g, view) {
  let groundMemory
  const seen = new Set()
  const actors = {}
  for (const source of sources) {
    const live = (g[source] ?? []).filter(a => liveActor(g, view, source, a))
    for (const a of live) seen.add(sightingKey(source, a))
    actors[source] = { live, frozen: [] }
  }
  for (const layer of [view.units, view.structures]) {
    for (const { source, actor } of layer.memory) {
      if (!seen.has(sightingKey(source, actor))) actors[source].frozen.push(actor)
    }
  }
  return {
    landscape(i) {
      if (!fieldTile(g, i)) return null
      const mode = modeAt(g, view.landscape, i)
      if (mode === 'live') return ground(g, i)
      if (mode !== 'frozen') return null
      groundMemory ??= new Map(view.landscape.memory.map(tile => [tile.i, tile]))
      return groundMemory.get(i) ?? null
    },
    structures: actors.towers,
    units: actors.units,
    allies: actors.allies,
    party: actors.party,
  }
}
