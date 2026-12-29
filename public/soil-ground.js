// Shared sparse soil-depth codec and runtime state helpers. Each versioned
// excavation layout supplies its own world id, bounds, protections and
// foundation validation. Cells are keyed by row * width + column.
export const SOIL_TERRAIN_VERSION = 1
export const MAX_SOIL_DEPTH = 8
export const SOIL_DEPTH_BOTTOM_VOXELS = -MAX_SOIL_DEPTH - 5

export const finiteInteger = value => Number.isInteger(value) && Number.isSafeInteger(value)

export function createSoilState(options = {}) {
  const generation = Number.isInteger(options.generation) && options.generation > 0 ? options.generation : 1
  const revision = Number.isInteger(options.revision) && options.revision >= 0 ? options.revision : 0
  const spec = options.spec ?? {}
  return {
    version: SOIL_TERRAIN_VERSION,
    world: options.world ?? spec.id ?? '',
    layoutGeneration: generation,
    revision,
    width: options.width ?? spec.width ?? 0,
    height: options.height ?? spec.height ?? 0,
    depths: new Map(),
    relief: new Map(),
  }
}

// The tile depth is its lowest floor. Store only non-flat tiles as runs of
// heights above that floor, leaving old [tile, depth] saves unchanged.
export function soilRelief(grid) {
  let code = ''
  for (let i = 0; i < grid.length;) {
    let end = i + 1
    while (end < i + 35 && grid[end] === grid[i]) end++
    code += (end - i).toString(36) + grid[i].toString(36)
    i = end
  }
  return { grid, code }
}

function decodeRelief(code, depth) {
  if (typeof code !== 'string' || code.length > 2048 || !/^([1-9a-z][0-9a-z])+$/.test(code))
    throw Error('Invalid terrain relief')
  const grid = new Uint8Array(1024)
  let pos = 0
  for (let i = 0; i < code.length; i += 2) {
    const end = pos + parseInt(code[i], 36), height = parseInt(code[i + 1], 36)
    if (height > depth || end > grid.length) throw Error('Invalid terrain run')
    grid.fill(height, pos, end)
    pos = end
  }
  if (pos !== grid.length || !grid.includes(0)) throw Error('Invalid terrain floor')
  return grid
}

export function decodeSoilDepths(payload, options = {}, relief = new Map()) {
  const spec = options.spec ?? options
  if (!payload) return new Map()
  const width = spec.width, height = spec.height, maxDepth = spec.maxDepth ?? MAX_SOIL_DEPTH
  const maxTiles = width * height
  if (payload.version !== (spec.version ?? SOIL_TERRAIN_VERSION))
    throw Error('Unsupported terrain edit version')
  if (payload.world !== spec.id) throw Error('Terrain edit world mismatch')
  if (payload.run != null) throw Error('Terrain edit run mismatch')
  if (!finiteInteger(payload.generation) || payload.generation < 1)
    throw Error('Invalid terrain edit generation')
  if (options.generation != null && payload.generation !== options.generation)
    throw Error('Terrain edit generation mismatch')
  if (!finiteInteger(payload.revision) || payload.revision < 0)
    throw Error('Invalid terrain edit revision')
  if (!Array.isArray(payload.depths) || payload.depths.length > maxTiles)
    throw Error('Invalid terrain depths')
  const depths = new Map()
  const foundations = spec.foundations?.() ?? null
  let previous = -1
  for (const entry of payload.depths) {
    if (!Array.isArray(entry) || (entry.length !== 2 && entry.length !== 3))
      throw Error('Invalid terrain depth entry')
    const [index, depth] = entry
    if (!finiteInteger(index) || index < 0 || index >= maxTiles || index <= previous)
      throw Error('Unsorted or out-of-bounds terrain tile')
    previous = index
    if (!finiteInteger(depth) || depth <= 0 || depth > maxDepth)
      throw Error('Invalid terrain depth')
    const col = index % width, row = Math.floor(index / width)
    if (spec.protectedTile?.(col, row, index)) throw Error('Protected terrain tile')
    if (entry.length === 3) {
      const grid = decodeRelief(entry[2], depth)
      relief.set(index, { grid, code: entry[2] })
    }
    const foundation = foundations?.get(index)
    const grid = relief.get(index)?.grid
    if (foundation?.some((stone, i) => stone && grid?.[i] !== depth))
      throw Error('Excavated building foundation')
    if (spec.validateTile) spec.validateTile(index, depth, grid)
    depths.set(index, depth)
  }
  return depths
}

export function encodeSoilEdits(state, options = {}) {
  const spec = options.spec ?? options
  const width = spec.width, height = spec.height
  const maxDepth = spec.maxDepth ?? MAX_SOIL_DEPTH
  const revision = Number.isInteger(options.revision) ? options.revision : state.revision
  const generation = Number.isInteger(options.generation) ? options.generation : state.layoutGeneration
  const entries = [...state.depths.entries()]
    .filter(([index, depth]) => Number.isInteger(index) && index >= 0 && index < width * height &&
      Number.isInteger(depth) && depth > 0 && depth <= maxDepth &&
      !spec.protectedTile?.(index % width, Math.floor(index / width), index))
    .sort((a, b) => a[0] - b[0])
  return {
    version: spec.version ?? SOIL_TERRAIN_VERSION,
    world: spec.id,
    run: null,
    generation,
    revision,
    depths: entries.map(([index, depth]) => {
      const tile = state.relief.get(index)
      return tile ? [index, depth, tile.code] : [index, depth]
    }),
  }
}

export function validateSoilEdits(payload, options = {}) {
  if (payload === undefined || payload === null) return true
  try {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false
    const spec = options.spec ?? options
    if (payload.version !== (spec.version ?? SOIL_TERRAIN_VERSION) || payload.world !== spec.id) return false
    if (payload.run !== null && payload.run !== undefined) return false
    if (options.generation != null && payload.generation !== options.generation) return false
    if (!finiteInteger(payload.revision) || payload.revision < 0) return false
    decodeSoilDepths(payload, options)
    return true
  } catch {
    return false
  }
}

export function soilDepthsArray(state, size = (state?.width ?? 0) * (state?.height ?? 0)) {
  const out = new Uint8Array(size)
  if (!state) return out
  for (const [index, depth] of state.depths) {
    if (index >= 0 && index < out.length) out[index] = depth
  }
  return out
}

export function sharedGeometryRevision(g) {
  const worldStores = [g?.range, g?.trench]
  let revision = 0
  for (const store of worldStores) {
    const edits = store?.edits?.revision
    const terrain = store?.terrain?.revision
    if (Number.isInteger(edits) && edits >= 0) revision = Math.max(revision, edits)
    if (Number.isInteger(terrain) && terrain >= 0) revision = Math.max(revision, terrain)
  }
  if (Number.isInteger(g?.structureState?.revision) && g.structureState.revision >= 0)
    revision = Math.max(revision, g.structureState.revision)
  return revision
}

// Build a runtime lookup object without putting enumerable runtime state on g.
export function attachSoilState(g, state, names) {
  const stateKey = names?.stateKey ?? 'soilState'
  const depthKey = names?.depthKey ?? 'soilDepthAt'
  Object.defineProperty(g, stateKey, {
    value: state, writable: true, configurable: true, enumerable: false,
  })
  Object.defineProperty(g, depthKey, {
    value: i => (state?.depths?.get(i) ?? 0),
    writable: true, configurable: true, enumerable: false,
  })
  return state
}

export function applySoilColumnTarget(state, index, target, { fill = false } = {}) {
  const oldDepth = state.depths.get(index) ?? 0
  if (fill) {
    if (oldDepth <= 0) return 0
    const oldGrid = state.relief.get(index)?.grid
    const grid = new Uint8Array(1024)
    let deepest = 0
    for (let i = 0; i < grid.length; i++) {
      const columnDepth = Math.max(0, oldDepth - (oldGrid?.[i] ?? 0))
      const raised = columnDepth <= 1 ? 0 : Math.floor(columnDepth * 0.4)
      grid[i] = raised
      if (raised > deepest) deepest = raised
    }
    if (deepest <= 0) {
      state.depths.delete(index)
      state.relief.delete(index)
      return 0
    }
    state.depths.set(index, deepest)
    for (let i = 0; i < grid.length; i++) grid[i] = deepest - grid[i]
    if (grid.some(Boolean)) state.relief.set(index, soilRelief(grid))
    else state.relief.delete(index)
    return deepest
  }
  // Digging lowers every column toward the held floor. Preserve any deeper
  // blast columns that already exist in this tile.
  const oldGrid = state.relief.get(index)?.grid
  const grid = new Uint8Array(1024)
  let deepest = 0
  for (let i = 0; i < grid.length; i++) {
    const columnDepth = Math.max(0, oldDepth - (oldGrid?.[i] ?? 0))
    const lowered = Math.max(columnDepth, target)
    grid[i] = lowered
    if (lowered > deepest) deepest = lowered
  }
  state.depths.set(index, deepest)
  for (let i = 0; i < grid.length; i++) grid[i] = deepest - grid[i]
  if (grid.some(Boolean)) state.relief.set(index, soilRelief(grid))
  else state.relief.delete(index)
  return deepest
}

// Cheap runtime signature so pathing caches invalidate even when a test or
// caller swaps mutable ground maps without changing the persisted revision.
export function soilStateSignature(g) {
  let out = ''
  for (const state of [g?.rangeGroundState, g?.trenchGroundState]) {
    if (!state) continue
    out += (state.world ?? '') + ':' + (state.revision ?? 0) + ':' + state.depths.size + ':'
    for (const [index, depth] of state.depths) out += index + ',' + depth + ';'
    for (const [index, relief] of state.relief) out += index + ',' + relief.code + ';'
  }
  return out
}
