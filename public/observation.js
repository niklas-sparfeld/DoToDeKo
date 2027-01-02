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

function modeAt(g, layer, i) {
  const mode = layer.tiles[i] ?? layer.mode
  return mode === 'discovery' ? (isVisible(g, i) ? 'live' : 'hidden') : mode
}

function ground(g, i) {
  return { i, tree: treeAt(g, i), terrain: specialAt(g, i), lane: laneAt(g, i) }
}

function friendly(view, name, actor) {
  return name === 'units' && view.liveUnitSide != null && actor.side === view.liveUnitSide
}

function actors(g, name) {
  return name === 'units' ? g.units : g.towers
}

// Stable unit identity follows a mover across region boundaries. A live
// sighting supersedes its earlier marker even when that tile remains frozen.
function key(name, actor) {
  return name === 'units' ? actor.id : actor.i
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
      const saved = new Map(layer.memory.map(a => [key(name, a), a]))
      const capture = i => modeAt(g, layer, i) === 'live'
      if (name === 'landscape') {
        for (const i of region ?? Array(count).keys()) {
          if (fieldTile(g, i) && capture(i)) saved.set(i, structuredClone(ground(g, i)))
        }
      } else {
        for (const a of actors(g, name)) {
          if (affected(a.i) && capture(a.i) && !friendly(view, name, a))
            saved.set(key(name, a), structuredClone(a))
        }
      }
      layer.memory = [...saved.values()]
    } else {
      layer.memory = region ? layer.memory.filter(a => !affected(a.i)) : []
    }
    if (region) {
      for (const i of region) layer.tiles[i] = next
    } else {
      layer.mode = next
      layer.tiles = {}
    }
  }
}

function observedActors(g, view, name) {
  const layer = view[name]
  const live = actors(g, name).filter(a => friendly(view, name, a) || modeAt(g, layer, a.i) === 'live')
  const seen = new Set(live.map(a => key(name, a)))
  return { live, frozen: layer.memory.filter(a => !seen.has(key(name, a))) }
}

// Read-only presentation data. Only live lists are eligible for interaction.
// Resolve a fresh view after each tick, transition or snapshot replacement.
export function observe(g, view) {
  const groundMemory = new Map(view.landscape.memory.map(tile => [tile.i, tile]))
  return {
    landscape(i) {
      if (!fieldTile(g, i)) return null
      const mode = modeAt(g, view.landscape, i)
      if (mode === 'live') return ground(g, i)
      return mode === 'frozen' ? groundMemory.get(i) ?? null : null
    },
    structures: observedActors(g, view, 'structures'),
    units: observedActors(g, view, 'units'),
  }
}
