import { detectorRange } from './invisible.js'
import { isResonatorDetector } from './watch-trades.js'
import { forestWidth, forestDepth } from './world.js'
import { gatheringStormPendingUnits } from './gathering-storm.js'
import * as T from './vendor/three.module.min.js'
import { t } from './i18n.js'
import { pine, treeModel } from './land-models.js'
import { radius, capture, heightOf } from './camp-map.js'
import { hasLineOfSight } from './attack-ray.js'
import { setClayEdges, Batch, gate, unit, body, itemModel, limb } from './voxels.js'
import { claySoil } from './clay-soil.js'
import { grassShade, earthShade } from './range-tone.js'
import { clayModel } from './clay-geometry.js'
import { clayMaterial } from './clay-material.js'
import { tower, towerScale, landmarkModel, barricadeModel } from './voxel-models.js'
import { topAt } from './voxel-world.js'
import { walker } from './navigation.js'
import { weaponEffects } from './effects.js'
import { rimeFrame, rimeGear, woodlandSpring, rimeSteps, lampRoad, landing, ferryGun, winchModel } from './light-models.js'
import { gallery, lampTower, shutter, crank } from './watchfire-models.js'
import { hearths, flagBattle, shutterGoal, waveStep, lampShutter } from './light.js'
import { isRookArena } from './rook.js'
import { ruinGeometry, ruinMaterial } from './ruins.js'
import { ruinFootprint } from './expedition.js'
import { clearing, rangeBaseCamp, yardCamp, rangerView } from './camp-scene.js'
import { lightTrails, nightMist, terrainGround, gridLines } from './land.js'
import { coarseTerrain, terrainBytes, terrainLod, trimDetails, unpackMesh } from './terrain-lod.js'
import {
  isGreatwood, isThreeWatches, isForkedPath, isIronwood, isGatheringStorm, isForestBoard, mapAt, elevationAt, fieldCell, cell, regionX, sectorWidth, areaAt, areaOf, sectorOf, localTile, fieldTile, forestX, isContinuation,
  sectorMap, modelScale, yardFires, yardBarricades, yardBarricadeHeight, yardBarricadeCrossing, yardBarricadeRaised,
  W, H,
  START, END,
  x,
  y,
  position,
} from './world.js'
import { rules, heroStats, enemy, itemTint } from './config.js'
import { isHidden, isVisible } from './explore.js'
import { pixels } from './camera.js'
import { plannedBuilds, ghostBlocked } from './actions.js'
import { pingColor, PING_TICKS } from './ping.js'
import { isBuilderType } from './builders.js'
import { targetableUnit } from './invisible.js'
import { skinForSeat } from './skins.js'
import { isSprengplatz, isTrenchworks } from './world-policy.js'
import { rangeBlasts } from './range-blast.js'
import { rangeObjects } from './range-models.js'
import { ensureRangeStructure, rangeBuildingFoundations } from './range-structure.js'
import { ensureRangeGround } from './range-ground.js'
import { ensureTrenchGround } from './trench-ground.js'
import { soilDepthsArray, SOIL_DEPTH_BOTTOM_VOXELS } from './soil-ground.js'
import { changedStructureChunks, buildStructureChunkMesh, replaceStructureMesh, disposeStructureMesh } from './structure-mesh.js'

const up = new T.Vector3(0, 1, 0)
const lit = new T.MeshLambertMaterial({ vertexColors: true })
const turfLit = lit.clone()
const woodland = new T.MeshBasicMaterial({ vertexColors: true })
const ghost = new T.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.53,
  depthWrite: false,
})
const ghostRed = new T.MeshBasicMaterial({
  color: '#ff5548',
  transparent: true,
  opacity: 0.58,
  depthWrite: false,
})
const pixel = new T.BoxGeometry()
const ring = new T.RingGeometry(0.93, 1, 48)
const disc = new T.CircleGeometry(1, 20)
const glowBeam = new T.CylinderGeometry(0.16, 0.5, 1.6, 12, 1, true)
const shade = new T.MeshBasicMaterial({
  color: 0x192036,
  transparent: true,
  opacity: 0.32,
  depthWrite: false,
})
// Isolated worlds have one render sector at their frontier. Legacy practice
// can advance the map depth while retaining its original frontier.
export const renderSector = (g, i) => isForestBoard(g) ? 1 : sectorOf(g, i)
export const sectorMapDepth = (g, depth = g.frontier) => g.mode === 'journey' ? depth : g.depth ?? 1

function sameLane(a, b) {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
function sameFootprint(a, b) {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
const emptyFootprint = []
// Terrain geometry only depends on the sector map inputs, never on towers or
// explored vertex colours, so those updates keep the cached group intact.
export function sectorTerrainMatches(group, g, area, mapDepth, width, savedLane) {
  if (group.area !== area || group.mapDepth !== mapDepth || group.seed !== g.seed ||
      group.routeVersion !== g.routeVersion || group.width !== width ||
      (group.discovered == null) !== (g.discovered == null) ||
      !sameLane(group.savedLane, savedLane)) return false
  const footprint = g.discovered == null || mapDepth > 3
    ? emptyFootprint
    : ruinFootprint(g, mapDepth)
  return sameFootprint(group.footprint, footprint)
}

export function overhead(top, view) {
  const { w, h } = view
  const [a, b] = view.ground(view.a, view.b)
  top.aspect = w / h
  top.fov = 360 / Math.PI * Math.atan(h / (2 * pixels * view.z * view.distance))
  // The overhead camera stays at least 40 tiles away. Reserve depth precision for ground details.
  top.near = 2
  top.far = view.distance + 100
  const radius = view.distance * Math.cos(view.tilt) / Math.SQRT2
  top.position.set(a + radius * view.dx, view.distance * view.depth, b + radius * view.dz)
  top.lookAt(a, 0, b)
  top.updateProjectionMatrix()
}
export function battlefield(canvas, { detailBudget, clayEnabled = () => true } = {}) {
  const context = canvas.getContext('webgl2', { antialias: true })
  if (!context) {
    document.body.textContent =
      t('scene.webgl')
    throw Error('WebGL 2 unavailable')
  }
  const renderer = new T.WebGLRenderer({ canvas, context })
  const info = context.getExtension('WEBGL_debug_renderer_info')
  const software =
    info && /swiftshader|llvmpipe|software/i.test(context.getParameter(info.UNMASKED_RENDERER_WEBGL))
  renderer.autoClear = false
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = software ? T.BasicShadowMap : T.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  const top = new T.PerspectiveCamera()
  const sun = new T.DirectionalLight('#fff1cf', 2.03)
  sun.position.set(6, 23, 19)
  sun.target.position.set(15, 0, 10)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 1, far: 60 })
  sun.shadow.mapSize.setScalar(software ? 1024 : 2048)
  sun.shadow.normalBias = 0.018
  sun.shadow.bias = -0.00015
  // Move the shadow window with the camera in whole shadow texels. The
  // light direction and the sampling grid stay fixed in world coordinates.
  const light = sun.position.clone().sub(sun.target.position)
  const right = up.clone().cross(light).normalize()
  const vertical = light.clone().cross(right).normalize()
  let lightCenter = 15, lightRow = 10
  function followLight(u, v = 10) {
    if (Math.abs(u - lightCenter) < 6 && Math.abs(v - lightRow) < 6) return
    lightRow = v
    lightCenter = u
    const texel = 42 / sun.shadow.mapSize.x
    sun.target.position.set(u, 0, v)
    for (const axis of [right, vertical]) {
      const along = (u - 15) * axis.x + (v - 10) * axis.z
      sun.target.position.addScaledVector(axis, Math.round(along / texel) * texel - along)
    }
    sun.position.copy(sun.target.position).add(light)
    renderer.shadowMap.needsUpdate = true
  }
  const ambient = new T.HemisphereLight('#fffaff', '#c7b8ac', 1.68)
  scene.add(sun, sun.target, ambient)
  const mapOrigin = { value: 0 }
  const clayMaterials = new Map(), clayMapMaterials = new Map(), clayCanopyMaterials = new Map()
  const mistColor = new T.Color(nightMist)
  let clay = false, clayFailed = false
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    const message = gl.getProgramInfoLog(program)
    const details = [gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)]
    if (gl.getShaderSource(fragment)?.includes('vClaySurface')) {
      clayFailed = true
      console.warn('Using voxel rendering after the clay shader failed', message, ...details)
    } else console.error('WebGL shader failed', message, ...details)
  }

  function surfaceMaterial(base, world = false, canopy = false) {
    if (!clay) return base
    const cache = canopy ? clayCanopyMaterials : world ? clayMapMaterials : clayMaterials
    if (!cache.has(base)) cache.set(base, clayMaterial(base, { world, canopy,
      turf: base === turfLit, simple: software, origin: mapOrigin, mistColor }))
    return cache.get(base)
  }

  const models = new Map(), clayModels = new Map(),
    paints = new Map(),
    overlayPaints = new Map(),
    rookMarks = new Map()
  function rookMat(color, opacity, depthTest = false) {
    const key = color + '/' + opacity.toFixed(2) + '/' + (depthTest ? 1 : 0)
    if (!rookMarks.has(key)) rookMarks.set(key, new T.MeshBasicMaterial({
      color, transparent: true, opacity, depthWrite: false, depthTest, fog: false, side: T.DoubleSide,
    }))
    return rookMarks.get(key)
  }
  function model(key, build, soft = clay) {
    const cache = soft ? clayModels : models
    if (!cache.has(key)) {
      const batch = soft ? clayModel(build) : new Batch()
      if (!soft) build(batch.at(0, 0))
      const geo = key === 'packed-keep' ? unpackMesh(batch.packed()) : batch.geometry()
      cache.set(key, geo)
    }
    return cache.get(key)
  }
  function paint(color) {
    if (!paints.has(color)) paints.set(color, new T.MeshBasicMaterial({ color }))
    return paints.get(color)
  }
  function overlayPaint(color) {
    if (!overlayPaints.has(color)) overlayPaints.set(color, new T.MeshBasicMaterial({
      color, transparent: true, opacity: 0.96, depthTest: false, depthWrite: false, fog: false,
    }))
    return overlayPaints.get(color)
  }
  function styleSurface(mesh, base, world) {
    const canopy = mesh.geometry.hasAttribute('clayCorner')
    if (canopy) setClayEdges(mesh.geometry, clay)
    mesh.userData.surface = { base, world, canopy }
    mesh.material = surfaceMaterial(base, world, canopy)
  }

  function fixed(parent, geometry, a = 0, b = 0, material = lit, world = true) {
    const mesh = new T.Mesh(geometry, material)
    styleSurface(mesh, material, world)
    mesh.position.set(a, 0, b)
    mesh.castShadow = material === lit
    mesh.receiveShadow = material === lit || material === turfLit
    parent.add(mesh)
    return mesh
  }

  const keepGeometry = key => model(key, emit => gate(emit, true))
  function fixedKeep(parent, a, b, key = 'packed-keep') {
    const mesh = fixed(parent, keepGeometry(key), a, b, lit, false)
    mesh.userData.keep = key
    return mesh
  }
  const fort = (type, level, branch = null, soft = clay) =>
    model('tower' + type + '/' + level + '/' + (branch ?? ''), (b) => tower(b, rules.towers[type], level, branch), soft)
  const gridMaterial = new T.LineBasicMaterial({ color: 0x154426, transparent: true, opacity: 0.25 })
  const terrainGroups = new Map()
  const terrainCache = new Map()
  const details = new Map()
  const budget = detailBudget ?? (software ? 160 : 192) * 1024 ** 2
  let worker, pending, failed = false, deferredSector = false
  function requestDetail(group, request, lod, key) {
    if (pending || failed) return
    const job = { group, lod, key }
    pending = job
    function fail(error) {
      console.warn('Using coarse terrain after terrain worker failure', error)
      worker?.terminate()
      worker = pending = null
      failed = true
    }
    try {
      if (!worker) {
        worker = new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' })
        worker.onerror = fail
        worker.onmessageerror = fail
        request.terrain = rules.terrain
      }
      worker.onmessage = event => {
        worker.onmessage = null
        job.data = event.data
      }
      worker.postMessage(request)
    } catch (error) {
      fail(error)
    }
  }
  const barricadeLift = new Map()
  let lastFrame = 0
  let catalog, mode, seed, mapDepthKey, routeVersion
  const sectorArea = (g, depth) => g.mode === 'journey' ? areaAt(depth, g) : g.area
  const towerDepth = (g, t) => renderSector(g, t.i)
  const localIndex = (g, i, depth) =>
    y(i, g.width) * W + (x(i, g.width) - regionX(depth, g.frontier, g))

  function disposeGroup(group) {
    if (group.low) disposeGroup(group.low)
    group.meshJob = null
    group.meshWorker?.terminate()
    if (group.intact) for (const mesh of group.intact.values()) disposeStructureMesh(mesh, group.structure)
    if (group.rangeChunks) {
      for (const entry of group.rangeChunks.values()) disposeStructureMesh(entry.mesh, group.structure)
      group.rangeChunks.clear()
    }
    if (group.groundChunks) {
      for (const entry of group.groundChunks.values()) {
        entry.mesh?.geometry?.dispose()
        entry.mesh?.removeFromParent()
      }
      group.groundChunks.clear()
    }
    group.soilMesh?.removeFromParent()
    group.structure?.removeFromParent()
    group.forts?.removeFromParent()
    group.ghosts?.removeFromParent()
    // Wide sectors reuse geometry across both blocks, so dispose each once.
    for (const geometry of new Set(group.children.filter(mesh => !mesh.userData.keep).map(mesh => mesh.geometry).filter(Boolean)))
      geometry.dispose()
    group.removeFromParent()
    renderer.shadowMap.needsUpdate = true
  }
  function placeRuin(parent, geometry, footprint) {
    const offset = footprint.length === 4 ? 0.5 : 0
    const mesh = fixed(parent, geometry, x(footprint[0]) - offset, y(footprint[0]) - offset, ruinMaterial, false)
    mesh.position.y = parent.foundation
    if (!offset) mesh.scale.setScalar(0.5)
    mesh.castShadow = mesh.receiveShadow = true
    parent.ruin = mesh
  }
  const detailKey = (depth, lod) => depth + ':' + lod
  function disposeDetails(depth) {
    const prefix = depth + ':'
    for (const [key, detail] of details) {
      if (!key.startsWith(prefix)) continue
      details.delete(key)
      disposeGroup(detail)
    }
  }
  function makeDetail(request, data, width, key, previous, lod) {
    // A tower edit only changes turf. It can finish after the old detail
    // has been evicted, in which case a complete job is needed again.
    if (!data.batches && !previous) return null
    const group = data.batches ? new T.Group() : previous
    group.key = key
    group.lod = lod
    group.heights = data.heights
    const { seed, area, depth, lane, version } = request
    group.ground = terrainGround(sectorMap(seed, area, depth, lane, version), data.heights)
    if (group.grid) {
      group.grid.geometry.dispose()
      group.grid.removeFromParent()
      group.turf?.geometry.dispose()
      group.turf?.removeFromParent()
      group.wide?.removeFromParent()
    }
    group.grid = new T.LineSegments(new T.BufferGeometry().setAttribute('position',
      new T.BufferAttribute(data.grid, 3)), gridMaterial)
    group.add(group.grid)
    if (data.turf) {
      const geometry = unpackMesh(data.turf)
      group.turf = fixed(group, geometry, 0, 0, turfLit)
      if (width > W) {
        group.wide = fixed(group, geometry, W, 0, turfLit)
      }
    }
    renderer.shadowMap.needsUpdate = true
    if (!data.batches) {
      group.bytes = terrainBytes(group)
      return group
    }
    function across(mesh, material, shadow = true) {
      const geometry = unpackMesh(mesh)
      fixed(group, geometry, 0, 0, material).castShadow = shadow
      if (width > W) fixed(group, geometry, W, 0, material).castShadow = shadow
    }
    for (const batch of data.batches) across(batch)
    if (data.sides) across(data.sides, woodland, false)
    if (data.keep) {
      fixedKeep(group, x(END) + 0.54, y(END))
      if (width > W) fixedKeep(group, W + x(END) + 0.54, y(END))
    }
    if (data.portal) group.portal = fixed(group, unpackMesh(data.portal))
    group.entrance = fixed(group, unpackMesh(data.ends[0]), 0, 0, woodland)
    group.exit = fixed(group, unpackMesh(data.ends[1]), width - W, 0, woodland)
    if (data.trails) group.trails = fixed(group, unpackMesh(data.trails), 0, 0, woodland)
    group.explored = data.explored
    group.foundation = data.foundation
    if (data.ruin) placeRuin(group, unpackMesh(data.ruin), request.footprint)
    group.bytes = terrainBytes(group)
    return group
  }

  function visibleDepths(g, view) {
    if (g.maulBoard) return [1, 0]
    if (g.mode !== 'journey' || g.frontier <= 1) return [g.frontier]
    let minU = Infinity, maxU = -Infinity
    for (const px of [0, view.w]) for (const py of [0, view.h]) {
      const [u] = view.ground(...view.world(px, py))
      minU = Math.min(minU, u)
      maxU = Math.max(maxU, u)
    }
    // Warm one block beyond either edge, prioritising the focus in sync.
    const lo = Math.max(0, Math.floor((minU + 0.5) / W) - 1)
    const hi = Math.min(g.width / W - 1, Math.floor((maxU + 0.5) / W) + 1)
    const depths = []
    for (let block = lo; block <= hi; block++) {
      const depth = g.blocks?.[block] ?? g.frontier - block
      if (depths.at(-1) !== depth) depths.push(depth)
    }
    if (!depths.length) depths.push(g.frontier)
    return depths
  }

  function syncBuildings(g, group, depth, towers) {
    const layout = towers.map(t => `${t.i}/${t.level}/${t.type}/${t.branch ?? ''}/${!!t.building}`).join('/')
    if (layout !== group.layout || group.fortStyle !== clay) {
      group.forts.clear()
      for (const t of towers) {
        const mesh = fixed(group.forts, fort(t.type, t.level, t.branch), x(t.i, g.width) - regionX(depth, g.frontier, g), y(t.i, g.width), lit, false)
        mesh.position.y = elevationAt(g, t.i)
        mesh.scale.y = towerScale(t)
      }
      group.layout = layout
      group.fortStyle = clay
      renderer.shadowMap.needsUpdate = true
    }
    const ghosts = plannedBuilds(g).filter(o => towerDepth(g, o) === depth)
    const ghostLayout = ghosts.map(o => `${o.i}/${o.type}/${ghostBlocked(g, o.order) ? 1 : 0}`).join('/')
    if (ghostLayout !== group.ghostLayout) {
      group.ghosts.clear()
      for (const o of ghosts) {
        const mesh = new T.Mesh(fort(o.type, 0, null, false), ghostBlocked(g, o.order) ? ghostRed : ghost)
        mesh.position.set(
          x(o.i, g.width) - regionX(depth, g.frontier, g),
          elevationAt(g, o.i),
          y(o.i, g.width),
        )
        group.ghosts.add(mesh)
      }
      group.ghostLayout = ghostLayout
    }
  }

  // The patrol is a single level board. Rebuild only chunks whose discovery
  // or sight changed. Use the same seeded trees as voxel collision.
  function syncPatrol(g, showGrid) {
    let group = terrainGroups.get(1)
    if (!group) {
      group = new T.Group()
      group.forts = new T.Group()
      group.ghosts = new T.Group()
      group.add(group.forts, group.ghosts)
      const camp = mapAt(g, 0).camp
      if (camp) fixed(group, clearing(camp.width, camp.north ? 'north' : true), camp.a, camp.b)
      group.chunks = new Map()
      group.ground = () => 0
      terrainCache.set(1, group)
      terrainGroups.set(1, group)
      scene.add(group)
    }
    syncBuildings(g, group, 1, g.towers)
    const { explored, sight } = isThreeWatches(g) ? g.threeWatches
      : isForkedPath(g) ? g.forkedPath
        : isIronwood(g) ? g.ironwood
          : isGatheringStorm(g) ? g.gatheringStorm : g.greatwood
    const composite = isContinuation(g), origin = forestX(g)
    if (group.explored === explored && group.sight === sight && group.grid === showGrid &&
        group.width === g.width) return
    const map = mapAt(g, 0)
    const size = 8
    for (let b = 0; b < g.height; b += size) for (let a = 0; a < g.width; a += size) {
      const start = b * g.width + a
      const endX = Math.min(a + size, g.width), endY = Math.min(b + size, g.height)
      const previous = group.chunks.get(start)
      let key = ''
      for (let row = b; row < endY; row++) {
        if (!composite) {
          const lo = (row * g.width + a) >> 2, hi = Math.ceil((row * g.width + endX) / 4)
          key += explored.slice(lo, hi) + sight.slice(lo, hi)
        } else {
          if (a < origin + forestWidth(g) && endX > origin && row < forestDepth(g)) {
            const localStart = row * forestWidth(g) + Math.max(0, a - origin)
            const localEnd = row * forestWidth(g) + Math.min(endX - origin, forestWidth(g))
            const lo = localStart >> 2, hi = Math.ceil(localEnd / 4)
            key += explored.slice(lo, hi) + sight.slice(lo, hi)
          }
        }
      }
      if (previous?.key === key) {
        if (previous.grid) previous.grid.visible = showGrid
        continue
      }
      for (const mesh of [previous?.mesh, previous?.grid, previous?.keep]) if (mesh) {
        mesh.removeFromParent()
        if (!mesh.userData.keep) mesh.geometry.dispose()
      }
      const chunk = { key }
      group.chunks.set(start, chunk)
      if (!composite && !/[^0]/.test(key)) continue
      const batch = new Batch({ foliage: true }), lines = []
      for (let z = b; z < endY; z++) for (let x = a; x < endX; x++) {
        const i = z * g.width + x
        if (!fieldTile(g, i)) continue
        if (isHidden(g, i)) {
          // A continuous silhouette under fog, independent of hidden terrain.
          if (map.camp?.north) {
            const edge = Math.min(x - origin, origin + forestWidth(g) - 1 - x, z, forestDepth(g) - 1 - z)
            const ripple = Math.sin(z * .31 + x * .26) + Math.cos(z * .14 - x * .37)
            const tone = Math.min(1, Math.max(.18, (edge + ripple + 1) / 7)) * (.8 + (i * 13 % 11) / 55)
            batch.at(x, z)(0, 0, 0, unit, 0, unit, '#203e35', tone)
          }
          continue
        }
        const shade = 1
        const box = batch.at(x, z)
        const oldRegion = composite && map.oldMask[i]
        const area = oldRegion ? areaOf(g, i) : null
        const grass = map.camp?.north && Math.abs(x - map.camp.a - 5) <= 1 &&
          z >= map.camp.b - 14 && z <= map.camp.b + 11 ? '#b68b60'
          : map.camp && !map.camp.north && z >= map.camp.b + 9 && z <= map.camp.b + 11 &&
          x >= map.camp.a - 23 && x <= map.camp.a + 6 ? '#b68b60'
          : map.pathMask[i] ? '#98a754'
          : oldRegion ? (area === 'ruins' ? '#8f6e4a' : area === 'ravine' ? '#bb7551'
            : area === 'camp' ? '#7aa148' : '#779e46')
          : (isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g))
            ? (map.deploymentMask?.[i] ? '#7d7650' : map.gladeMask?.[i] ? '#9ab85a' : '#5e7c40')
            : map.unbuildable[i] ? '#aa905d' : '#779e46'
        box(0, 0, 0, unit, 0, unit, grass, shade * (0.9 + (i * 13 % 11) / 80))
        if (map.tree[i]) treeModel(map, i, [], box)
        else if (x === map.keep.col && z === map.keep.row) chunk.keep = fixedKeep(group, x, z, 'patrol-keep')
        else if (!map.unbuildable[i])
          lines.push(x - .5, .01, z - .5, x + .5, .01, z - .5, x - .5, .01, z - .5, x - .5, .01, z + .5)
      }
      if (batch.vertexCount) chunk.mesh = fixed(group, batch.geometry())
      if (lines.length) {
        chunk.grid = new T.LineSegments(new T.BufferGeometry().setAttribute('position',
          new T.Float32BufferAttribute(lines, 3)), gridMaterial)
        chunk.grid.visible = showGrid
        group.add(chunk.grid)
      }
    }
    Object.assign(group, { explored, sight, grid: showGrid, width: g.width })
    renderer.shadowMap.needsUpdate = true
  }

  // Keep the old surface until the whole replacement is ready. One job in
  // flight bounds the queue even when remote snapshots outrun meshing.
  function meshNext(group) {
    if (group.meshJob) return
    const owner = [...group.owners.values()].find(o => group.installed.get(o.id)?.revision !== o.revision)
    if (!owner) return
    const previous = group.installed.get(owner.id)
    const record = group.records.get(owner.id)
    const keys = previous ? changedStructureChunks(owner.blueprint, previous.record, record)
      : [...owner.blueprint.chunks.keys()]
    const job = group.meshJob = {}
    const finish = chunks => {
      if (group.meshJob !== job) return
      group.meshJob = null
      if (group.owners.get(owner.id)?.revision === owner.revision) {
        const intact = group.intact.get(owner.id)
        disposeStructureMesh(intact, group.structure)
        group.intact.delete(owner.id)
        for (const data of chunks) {
          const key = owner.id + '|' + data.chunk
          const mesh = replaceStructureMesh(group.structure, group.rangeChunks.get(key)?.mesh, data, lit, {
            position: [owner.col, owner.baseY, owner.row],
          })
          if (mesh) {
            styleSurface(mesh, lit, true)
            mesh.castShadow = mesh.receiveShadow = true
          }
          group.rangeChunks.set(key, { mesh })
        }
        group.installed.set(owner.id, { revision: owner.revision, record })
        renderer.shadowMap.needsUpdate = true
      }
      meshNext(group)
    }
    const fallback = () => {
      if (group.meshJob !== job) return
      group.meshWorker?.terminate()
      group.meshWorker = null
      group.workerFailed = true
      finish(keys.map(key => buildStructureChunkMesh(owner, key)))
    }
    if (group.workerFailed) return fallback()
    try {
      const worker = group.meshWorker ??= new Worker(new URL('./range-mesh-worker.js', import.meta.url), { type: 'module' })
      worker.onerror = worker.onmessageerror = fallback
      worker.onmessage = event => finish(event.data)
      worker.postMessage({ id: owner.id, keys, removed: owner.removed, durability: owner.durability })
    } catch { fallback() }
  }

  function syncRangeStructure(g, group) {
    const revision = g.range.edits?.revision ?? 0
    if (group.rangeGeneration === g.range.generation && group.rigidRevision === revision) return
    if (group.rangeGeneration !== g.range.generation) {
      group.meshWorker?.terminate()
      group.meshWorker = null
      group.meshJob = null
      for (const entry of group.rangeChunks.values()) disposeStructureMesh(entry.mesh, group.structure)
      group.rangeChunks.clear()
      group.installed = new Map()
      // Show authored solids immediately while the worker bakes exact surfaces.
      for (const { id, boxes } of rangeObjects()) {
        if (group.intact.has(id)) continue
        const batch = new Batch()
        for (const [x, y, z, w, h, d, color, shade] of boxes)
          batch.box(x * 32, y * 32, z * 32, w * 32, h * 32, d * 32, color, shade)
        group.intact.set(id, fixed(group.structure, batch.geometry()))
      }
      group.rangeGeneration = g.range.generation
      renderer.shadowMap.needsUpdate = true
    }
    group.rigidRevision = revision
    group.records = new Map((g.range.edits?.owners ?? []).map(record => [record.id, record]))
    group.owners = ensureRangeStructure(g).owners
    meshNext(group)
  }

  // Rebuild edited chunks and seam neighbours from the same soil heights
  // used by collision and saves.
  function syncSoil(g, showGrid) {
    const range = isSprengplatz(g)
    const area = range ? 'range' : 'trenchworks'
    const terrain = (range ? g.range : g.trench).terrain
    let group = terrainGroups.get(1)
    if (!group || group.area !== area) {
      if (group) {
        terrainCache.delete(1)
        terrainGroups.delete(1)
        disposeGroup(group)
      }
      group = new T.Group()
      Object.assign(group, {
        area, mapDepth: 1, seed: g.seed, routeVersion: g.routeVersion,
        width: g.width, groundChunks: new Map(),
      })
      group.low = new T.Group()
      group.soilMesh = new T.Group()
      group.add(group.low, group.soilMesh)
      if (range) {
        group.structure = new T.Group()
        group.rangeChunks = new Map()
        group.intact = new Map()
        group.add(group.structure)
        fixed(group, rangeBaseCamp())
      } else {
        group.forts = new T.Group()
        group.ghosts = new T.Group()
        group.add(group.forts, group.ghosts)
        const map = mapAt(g, 0)
        const trees = new Batch()
        for (let i = 0; i < map.tree.length; i++) {
          if (map.tree[i]) treeModel(map, i, [], trees.at(x(i), y(i)))
        }
        fixed(group.low, trees.geometry())
        fixedKeep(group.low, x(END) + 0.54, y(END))
        const portal = new Batch()
        gate(portal.at(-0.23, y(START)), false)
        fixed(group.low, portal.geometry())
        group.low.grid = new T.LineSegments(new T.BufferGeometry(), gridMaterial)
        group.low.add(group.low.grid)
      }
      terrainCache.set(1, group)
      terrainGroups.set(1, group)
      scene.add(group)
      renderer.shadowMap.needsUpdate = true
    }
    if (!group.soilDepths || group.soil !== terrain || group.soilClay !== clay) {
      const state = range ? ensureRangeGround(g) : ensureTrenchGround(g)
      updateSoilMesh(group, state, range)
    }
    group.soil = terrain
    if (range) syncRangeStructure(g, group)
    else {
      group.low.grid.visible = showGrid
      syncBuildings(g, group, 1, g.towers)
    }
  }

  function updateSoilMesh(group, state, range) {
    const size = W * H
    const current = soilDepthsArray(state, size)
    const relief = state.relief
    const previous = group.soilClay === clay ? group.soilDepths : null
    group.soilClay = clay
    const dirtyChunks = new Set()
    const chunkSize = 6, chunksX = Math.ceil(W / chunkSize)
    const mark = index => {
      const col = index % W, row = Math.floor(index / W)
      dirtyChunks.add(Math.floor(col / chunkSize) + Math.floor(row / chunkSize) * chunksX)
    }
    if (!previous) {
      for (let i = 0; i < size; i++) mark(i)
    } else {
      for (let i = 0; i < size; i++) {
        if (previous[i] === current[i] && group.relief.get(i)?.code === relief.get(i)?.code) continue
        const col = i % W, row = Math.floor(i / W)
        // The clay filter reads across corners as well as shared sides.
        for (let z = Math.max(0, row - 1); z <= Math.min(H - 1, row + 1); z++)
          for (let x = Math.max(0, col - 1); x <= Math.min(W - 1, col + 1); x++)
            if (clay || x === col || z === row) mark(z * W + x)
      }
    }
    const foundations = range ? rangeBuildingFoundations() : null
    const soilSide = new T.Color('#99643d')
    for (const key of dirtyChunks) {
      const old = group.groundChunks.get(key)
      if (old) {
        old.mesh?.geometry?.dispose()
        old.mesh?.removeFromParent()
        group.groundChunks.delete(key)
      }
      const cx = key % chunksX, cy = Math.floor(key / chunksX)
      const startCol = cx * chunkSize, startRow = cy * chunkSize
      const batch = new Batch()
      for (let row = startRow; row < Math.min(H, startRow + chunkSize); row++) {
        for (let col = startCol; col < Math.min(W, startCol + chunkSize); col++) {
          const id = row * W + col, depth = current[id]
          const foundation = foundations?.get(id)
          if (clay && claySoil(batch, col, row, current, relief, grassShade, foundation, earthShade)) continue
          const bottom = SOIL_DEPTH_BOTTOM_VOXELS
          const box = batch.at(col, row)
          const grid = relief.get(id)?.grid
          if (!grid && !foundation) {
            if (!depth) {
              box(0, bottom, 0, 32, -depth - bottom, 32, '#779e46', grassShade)
            } else {
              for (let z = 0; z < 32; z += 8) for (let x = 0; x < 32; x += 8)
                box(x - 12, bottom, z - 12, 8, -depth - bottom, 8,
                  '#a9794b', (u, v) => earthShade(u, v, depth))
            }
            continue
          }
          // Merge equal-height rectangles instead of drawing 1024 columns.
          // Keep runs small enough for the pigment field to show on cut soil.
          const cells = grid?.slice() ?? new Uint8Array(1024)
          if (foundation) for (let i = 0; i < cells.length; i++) {
            if (foundation[i]) cells[i] = 255
          }
          for (let i = 0; i < cells.length; i++) {
            const h = cells[i]
            if (h === 255) continue
            const x = i % 32, z = i >> 5
            let w = 1, d = 1
            while (x + w < 32 && w < 8 && cells[i + w] === h) w++
            rows: while (z + d < 32 && d < 8) {
              for (let j = 0; j < w; j++) if (cells[i + d * 32 + j] !== h) break rows
              d++
            }
            for (let j = 0; j < d; j++) cells.fill(255, i + j * 32, i + j * 32 + w)
            const cut = depth - h
            box(x + w / 2 - 16, bottom, z + d / 2 - 16, w, -cut - bottom, d,
              cut ? '#a9794b' : '#779e46', cut ? (u, v) => earthShade(u, v, cut) : grassShade)
          }
        }
      }
      if (batch.vertexCount) {
        // Grass only covers the top. A cut exposes soil even on the side
        // of a column that still supports the wall at its original height.
        const { vertices, normals, colors } = batch
        for (let i = 0; i < normals.length; i += 3) {
          if (normals[i + 1] !== 0) continue
          const shade = 0.78 * earthShade(vertices[i], vertices[i + 2], -vertices[i + 1] * unit)
          colors[i] = soilSide.r * shade
          colors[i + 1] = soilSide.g * shade
          colors[i + 2] = soilSide.b * shade
        }
        const geometry = batch.geometry()
        geometry.computeBoundingSphere()
        const mesh = fixed(group.soilMesh, geometry)
        mesh.castShadow = false
        mesh.receiveShadow = true
        group.groundChunks.set(key, { mesh })
      }
    }
    group.soilDepths = current
    group.relief = relief
    group.ground = (a, b) => {
      const col = Math.floor(a + 0.5), row = Math.floor(b + 0.5)
      if (col < 0 || col >= W || row < 0 || row >= H) return 0
      const id = row * W + col
      const i = Math.floor((b - row + 0.5) * 32) * 32 + Math.floor((a - col + 0.5) * 32)
      return ((relief.get(id)?.grid[i] ?? 0) - current[id]) / 32
    }
    if (group.low.grid) {
      group.low.grid.geometry.dispose()
      group.low.grid.geometry = new T.BufferGeometry().setAttribute('position',
        new T.Float32BufferAttribute(gridLines(group.ground, null, 8), 3))
    }
    if (dirtyChunks.size) renderer.shadowMap.needsUpdate = true
  }

  function sync(g, depths, showGrid, focus, scale, pov) {
    const worldDepth = isForestBoard(g) ? g.branch + ':' + g.width
      : isSprengplatz(g) || isTrenchworks(g) ? g.area + ':' + (g.run?.id ?? '') : sectorMapDepth(g, 1)
    const reset = catalog !== rules || mode !== g.mode || seed !== g.seed ||
      mapDepthKey !== worldDepth || routeVersion !== g.routeVersion
    if (reset) {
      for (const cache of [models, clayModels]) {
        for (const geo of cache.values()) geo.dispose()
        cache.clear()
      }
      for (const mat of paints.values()) mat.dispose()
      for (const mat of overlayPaints.values()) mat.dispose()
      paints.clear()
      overlayPaints.clear()
      rookMarks.clear()
      barricadeLift.clear()
      lastFrame = 0
      for (const group of terrainCache.values()) disposeGroup(group)
      terrainCache.clear()
      for (const detail of details.values()) disposeGroup(detail)
      details.clear()
      worker?.terminate()
      worker = pending = null
      terrainGroups.clear()
      mode = g.mode
      seed = g.seed
      mapDepthKey = worldDepth
      routeVersion = g.routeVersion
      catalog = rules
    }
    if (isForestBoard(g)) return syncPatrol(g, showGrid)
    if (isSprengplatz(g) || isTrenchworks(g)) return syncSoil(g, showGrid)
    const visible = new Set(depths)
    for (const [depth, group] of terrainGroups) {
      if (visible.has(depth)) continue
      group.removeFromParent()
      // Inactive roots must not retain an evicted detail or its height sampler.
      group.detail?.removeFromParent()
      group.detail = group.portal = group.ground = group.ruin = null
      group.low.visible = true
      group.lod = 0
      terrainGroups.delete(depth)
      renderer.shadowMap.needsUpdate = true
    }
    const distance = depth => {
      const start = g.maulBoard || g.mode === 'journey' ? regionX(depth, g.frontier, g) : 0
      return Math.max(0, start - 0.5 - focus, focus - start - sectorWidth(g, depth) + 0.5)
    }
    depths.sort((a, b) => distance(a) - distance(b))
    const active = new Set()
    let remaining = budget
    const ready = pending?.data ? pending : null
    if (ready) pending = null
    const deadline = performance.now() + 5
    let built = false
    deferredSector = false
    for (const depth of depths) {
      const area = sectorArea(g, depth)
      const mapDepth = sectorMapDepth(g, depth)
      const width = sectorWidth(g, depth)
      const savedLane = g.savedLanes?.[mapDepth] ?? null
      let group = terrainCache.get(depth)
      if (group && !sectorTerrainMatches(group, g, area, mapDepth, width, savedLane)) {
        terrainGroups.delete(depth)
        terrainCache.delete(depth)
        group.detail = null
        disposeDetails(depth)
        disposeGroup(group)
        group = null
      }
      if (!group) {
        if (built && performance.now() >= deadline) {
          deferredSector = true
          continue
        }
        built = true
        group = new T.Group()
        terrainCache.set(depth, group)
        const footprint = ruinFootprint(g, mapDepth)
        Object.assign(group, { area, mapDepth, seed: g.seed, routeVersion: g.routeVersion, width,
          discovered: g.discovered ?? null, savedLane: savedLane?.slice() ?? null, footprint,
          costs: {}, lod: 0 })
        group.request = { area, depth: mapDepth, seed: g.seed, lane: group.savedLane ?? undefined,
          version: g.routeVersion, footprint }
        group.forts = new T.Group()
        group.ghosts = new T.Group()
        const low = group.low = new T.Group()
        group.add(group.forts, group.ghosts, low)
        const { board, trails, portal, ground, lines, keep } = coarseTerrain(group.request)
        low.ground = ground
        low.grid = new T.LineSegments(new T.BufferGeometry().setAttribute('position',
          new T.Float32BufferAttribute(lines, 3)), gridMaterial)
        low.add(low.grid)
        const base = unpackMesh(board.packed())
        fixed(low, base)
        if (width > W) fixed(low, base, W)
        if (keep) {
          fixedKeep(low, x(END) + 0.54, y(END))
          if (width > W) fixedKeep(low, W + x(END) + 0.54, y(END))
        }
        const banks = unpackMesh(trails.packed())
        low.trails = fixed(low, banks, 0, 0, woodland)
        if (width > W) fixed(low, banks, W, 0, woodland)
        if (portal.vertexCount) low.portal = fixed(low, unpackMesh(portal.packed()))
        if (footprint.length) {
          low.foundation = Math.max(...footprint.map(i => ground(x(i), y(i))))
          placeRuin(low, ruinGeometry(mapDepth, true), footprint)
        }
        if (area === 'camp') fixed(group, clearing(width))
        if (area === 'forest' && g.routeVersion && mapDepth === 7) fixed(group, yardCamp())
        group.bytes = terrainBytes(group) + terrainBytes(low)
      }
      if (!group.parent) {
        scene.add(group)
        terrainGroups.set(depth, group)
        renderer.shadowMap.needsUpdate = true
      }
      if (g.maulBoard || g.mode === 'journey') group.position.x = regionX(depth, g.frontier, g)
      const explored = g.exploration?.explored?.[mapDepth] ?? ''
      const towers = g.towers.filter(t => towerDepth(g, t) === depth)
      const local = towers.map(t => ({ i: localIndex(g, t.i, depth) }))
      const key = local.map(t => t.i).join()
      const want = terrainLod(distance(depth), scale, group.lod, pov)
      group.lod = want
      if (ready?.group === group && ready.key === key && ready.lod) {
        const cacheKey = detailKey(depth, ready.lod)
        const previous = details.get(cacheKey) ?? null
        const built = makeDetail(group.request, ready.data, width, key, previous, ready.lod)
        if (built) {
          details.set(cacheKey, built)
          group.costs[ready.lod] = built.bytes
        }
      }
      let detail = null, detailSlot = null, requestLod = 0, requestPrevious = null
      if (want > 0 && remaining > 0) {
        for (let lod = want; lod >= 1; lod--) {
          const cacheKey = detailKey(depth, lod)
          const cached = details.get(cacheKey)
          const cost = group.costs[lod] ?? cached?.bytes ?? 0
          if (cost > remaining) continue
          if (cached) {
            if (!detail) {
              detail = cached
              detailSlot = cacheKey
            }
            if (cached.key !== key && !requestLod) {
              requestLod = lod
              requestPrevious = cached
            } else if (cached.key === key && lod === want) break
          } else if (!requestLod) requestLod = lod
        }
        // Keep a higher cached level visible while a cheaper level builds.
        if (!detail && group.detail && group.detail.lod > want && group.detail.key === key) {
          const cost = group.detail.bytes ?? 0
          if (cost <= remaining) {
            detail = group.detail
            detailSlot = detailKey(depth, detail.lod)
          }
        }
      }
      // Reserve the closest sector first. Remember sizes even after eviction
      // so an over-budget neighbour cannot trigger a build/evict loop.
      if (requestLod && !pending && !failed && (group.costs[requestLod] ?? 0) <= remaining) {
        requestDetail(group, {
          ...group.request, towers: local, explored,
          turfOnly: !!requestPrevious, lod: requestLod === 1 ? 'medium' : 'full',
        }, requestLod, key)
        if (!detail) remaining = 0
      }
      if (detail && detailSlot) {
        remaining -= detail.bytes
        active.add(detailSlot)
        details.delete(detailSlot)
        details.set(detailSlot, detail)
        detail.entrance.visible = depth === g.frontier
        detail.exit.visible = g.maulBoard ? depth === 0 : g.mode !== 'journey' || depth === 1
      } else detail = null
      if (group.detail !== detail) {
        group.detail?.removeFromParent()
        group.detail = detail
        if (detail) group.add(detail)
        group.low.visible = !detail
        renderer.shadowMap.needsUpdate = true
      }
      const surface = detail ?? group.low
      surface.grid.visible = showGrid
      group.ground = surface.ground
      group.portal = surface.portal
      group.ruin = surface.ruin
      if (surface.trails && surface.explored !== explored) {
        lightTrails(surface.trails.geometry, g, mapDepth)
        surface.explored = explored
      }
      syncBuildings(g, group, depth, towers)
      if (group.portal) group.portal.visible = !!g.maulBoard || depth === g.frontier
    }
    trimDetails(details, active, budget, disposeGroup)
  }
  // Reuse transient meshes. Animation and targeting never allocate GPU buffers per frame.
  const pool = []
  const shadowSlots = []
  let count = 0
  let shadowPending = true
  let shadowDrawn = -1
  function put(geo, mat, a, h, b, w = 1, height = 1, d = 1, claySurface = mat === lit) {
    if (!pool[count]) {
      const m = new T.Mesh(geo, mat)
      scene.add(m)
      pool.push(m)
    }
    const mesh = pool[count++]
    mesh.visible = true
    mesh.geometry = geo
    mesh.material = claySurface ? surfaceMaterial(mat) : mat
    mesh.castShadow = mesh.receiveShadow = mat === lit
    mesh.position.set(a, h, b)
    mesh.scale.set(w, height, d)
    // A pooled mesh may have last been a limb with YXZ rotation order.
    mesh.rotation.set(0, 0, 0, 'XYZ')
    mesh.renderOrder = 0
    return mesh
  }
  function castersChanged() {
    let changed = false
    for (let i = 0; i < pool.length; i++) {
      const mesh = pool[i]
      const active = i < count && mesh.castShadow
      let slot = shadowSlots[i]
      if (!slot) {
        if (!active) continue
        slot = shadowSlots[i] = {
          active: false, geometry: null, material: null, pose: new Float32Array(16),
        }
      }
      if (!active) {
        if (slot.active) {
          slot.active = false
          changed = true
        }
        continue
      }
      mesh.updateMatrix()
      const pose = mesh.matrix.elements
      if (!slot.active) {
        slot.active = true
        slot.geometry = mesh.geometry
        slot.material = mesh.material
        slot.pose.set(pose)
        changed = true
        continue
      }
      if (slot.geometry !== mesh.geometry || slot.material !== mesh.material) {
        slot.geometry = mesh.geometry
        slot.material = mesh.material
        changed = true
      }
      for (let k = 0; k < 16; k++)
        if (slot.pose[k] !== pose[k]) {
          slot.pose.set(pose)
          changed = true
          break
        }
    }
    return changed
  }
  // Dynamic casters share one cached sun shadow map. Refresh it when their
  // poses change, at most once per simulation tick, unless static edits
  // already marked the map dirty in sync() or followLight().
  function syncShadows(time) {
    if (castersChanged()) shadowPending = true
    if (renderer.shadowMap.needsUpdate) {
      shadowPending = false
      shadowDrawn = time
      return
    }
    if (!shadowPending || (shadowDrawn >= 0 && time - shadowDrawn < 0.05)) return
    renderer.shadowMap.needsUpdate = true
    shadowPending = false
    shadowDrawn = time
  }
  function spark(a, h, b, s, color) {
    return put(pixel, paint(color), a, h, b, s, s, s)
  }
  function circle(a, b, r, mat, geo = ring, height = 0) {
    put(geo, mat, a, height + 0.023, b, r, r, 1).rotation.x = -Math.PI / 2
  }
  function beam(from, to, color, size) {
    const v = to.clone().sub(from)
    const mid = from.clone().lerp(to, 0.5)
    put(pixel, paint(color), mid.x, mid.y, mid.z, size, v.length(), size).quaternion.setFromUnitVectors(
      up,
      v.normalize(),
    )
  }
  function depthAtX(g, a) {
    if (g.maulBoard) return a > W ? 0 : 1
    const block = Math.max(0, Math.min(g.width / W - 1, Math.floor((a + 0.5) / W)))
    return renderSector(g, block * W)
  }
  function character(u, ally, time, g, escort = false) {
    const stats = ally ? heroStats(u) : enemy(u)
    const maulSide = !ally && g?.mode === 'maul' && Number.isInteger(u.side) ? u.side : null
    const color = maulSide != null ? (maulSide ? '#ff9b6d' : '#7fe9d4')
      : escort ? '#37dcca' : u.task === 'escort' ? '#923747' : stats.color
    const soft = clay && (ally || escort)
    const scale = modelScale(stats)
    const style = maulSide != null
      ? maulSide ? 'guard' : 'swift'
      : ally
        ? isBuilderType(u.type) ? 'plain' : ['swift', 'mage', 'guard'][u.type % 3]
        : u.arenaBoss
          ? 'rook'
          : stats.heroFinish
            ? 'crown'
            : stats.armor
              ? 'guard'
              : stats.resist
                ? 'swift'
                : 'plain'
    const skinId = ally ? skinForSeat(g, u.player) : 'classic'
    const id = style + color + ally + skinId
    const width = g.width
    const [a, b] = position(u, width)
    const depth = depthAtX(g, a)
    const group = terrainGroups.get(depth)
    const localA = g.maulBoard || g.mode === 'journey' ? a - regionX(depth, g.frontier, g) : a
    const floor = group?.ground?.(localA, b) ?? 0
    const shot = ally && g.shots?.find((s) => s.from && Math.hypot(s.from[0] - a, s.from[1] - b) < 0.5 && s.i == null && !s.siege && s.target)
    const angle = shot
      ? Math.atan2(shot.target[0] - a, shot.target[1] - b)
      : u.facing ?? (u.i === u.to
        ? Math.PI * 0.25
        : Math.atan2(x(u.to, width) - x(u.i, width), y(u.to, width) - y(u.i, width)))
    const swing = (u.moving ?? (u.i !== u.to)) ? Math.sin(time * 12 + a + b) : 0
    const crossing = ally && g.routeVersion && depth === 7 ? yardBarricadeCrossing(localA, b) : null
    const step = crossing
      ? yardBarricadeHeight * (barricadeLift.get(crossing.bar.flag) ?? 0) * crossing.ease
      : 0
    // Rest feet on planks and sills. The animated yard crossing supplies
    // its own lift, and airborne units already have a simulated height.
    const support = crossing || u.z != null ? floor : topAt(g, a, b, 0, floor + walker.step)
    const h = Math.max(u.z ?? floor, floor, Number.isFinite(support) ? support : floor)
    const base = h + step + Math.abs(swing) * 0.035 * scale
    put(
      model(id, (p) => body(p, color, style, ally, skinId), soft),
      lit,
      a,
      base,
      b,
      scale,
      scale,
      scale,
      soft,
    ).rotation.y = angle
    for (const side of [-1, 1])
      for (const arm of [true, false]) {
        const offset = side * scale * (arm ? 7 / 32 : 0.09)
        const part = put(
          model(id + side + arm, (p) => limb(p, color, style, side, arm, skinId), soft),
          lit,
          a + Math.cos(angle) * offset,
          base + scale * (arm ? 0.52 : 0.28),
          b - Math.sin(angle) * offset,
          scale,
          scale,
          scale,
          soft,
        )
        const strike = arm && (shot || u.bite > g.tick + 15)
        part.rotation.set(strike ? -1.35 : side * swing * (arm ? 0.48 : -0.54), angle, 0, 'YXZ')
      }
  }
  function landmark(u, friendly, time) {
    const color = friendly ? '#3efae5' : '#ff485f'
    const nexus = u.structure === 'Nexus'
    const soft = clay && friendly
    const base = model(u.structure + color, b => landmarkModel(b, nexus, color), soft)
    put(base, lit, u.a, 0, u.b, 1, 1, 1, soft)
    const size = nexus ? 0.59 : 0.24
    const gem = put(pixel, paint(color), u.a, (nexus ? 1 : 1.65) + Math.sin(time * 3) * 0.05, u.b, size, size, size)
    gem.rotation.set(0.7, time, 0.7)
  }
  function pingModel(color) {
    return model('ping/' + color, b => {
      // Dark ink pole with a player-colour stripe on its front and back.
      b(0, 0, 0, 2.6, 38, 2.6, '#0d1820')
      b(0, 1, 0, 1.2, 36, 2.9, color)
      b(0, 38, 0, 3.6, 2, 3.6, '#0d1820')
      b(0, 39, 0, 2.2, 2, 2.2, color)
      // Banner extending from the pole, framed in ink so it reads at any zoom.
      b(10.5, 25, 0, 19, 11, 2, '#0d1820')
      b(10.5, 26.8, 0, 15.4, 7.6, 2.5, color)
    }, false)
  }
  function itemLight(color, part) {
    const key = 'itemLight/' + part + '/' + color
    if (!paints.has(key)) paints.set(key, new T.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: part === 'halo' ? 0.22 : part === 'ring' ? 0.68 : part === 'beam' ? 0.16 : 0.9,
      blending: T.AdditiveBlending,
      depthWrite: false,
      side: T.DoubleSide,
      fog: false,
    }))
    return paints.get(key)
  }

  function drawGroundItems(g, time) {
    for (const pile of g.groundItems ?? []) {
      const entry = rules.loadouts.items[pile.item]
      if (!entry) continue
      const tile = fieldCell(pile.a, pile.b, g.width)
      if (tile == null || !isVisible(g, tile)) continue
      const depth = depthAtX(g, pile.a)
      const group = terrainGroups.get(depth)
      if (!group) continue
      const localA = g.mode === 'journey' ? pile.a - regionX(depth, g.frontier, g) : pile.a
      const i = cell(pile.a, pile.b, g.width)
      const floor = group.ground?.(localA, pile.b) ?? (i != null ? elevationAt(g, i) : 0)
      const color = itemTint(entry)
      const phase = time * 2.1 + pile.id * 1.7
      const pulse = 0.5 + 0.5 * Math.sin(phase * 0.8)
      const spin = time * 0.55 + pile.id * 0.9
      const bob = 0.05 + 0.045 * (0.5 + 0.5 * Math.sin(phase))
      const shadow = put(disc, shade, pile.a, floor + 0.018, pile.b, 0.46, 0.46, 1)
      shadow.rotation.x = -Math.PI / 2
      const halo = put(disc, itemLight(color, 'halo'), pile.a, floor + 0.022, pile.b,
        0.52 + pulse * 0.12, 0.52 + pulse * 0.12, 1)
      halo.rotation.x = -Math.PI / 2
      const pulseRing = put(ring, itemLight(color, 'ring'), pile.a, floor + 0.026, pile.b,
        0.42 + pulse * 0.18, 0.42 + pulse * 0.18, 1)
      pulseRing.rotation.x = -Math.PI / 2
      put(glowBeam, itemLight(color, 'beam'), pile.a, floor + 0.82, pile.b, 1, 1, 1).rotation.y = spin
      const modelMesh = put(model('item' + pile.item, b => itemModel(b, entry, color)), lit,
        pile.a, floor + bob, pile.b, 1, 1, 1)
      modelMesh.rotation.y = spin
      for (let m = 0; m < 3; m++) {
        const angle = spin * 1.6 + m * Math.PI * 2 / 3
        const lift = floor + 0.38 + 0.22 * Math.sin(phase + m * 2.1)
        const mote = put(pixel, itemLight(color, 'mote'),
          pile.a + Math.cos(angle) * 0.48, lift, pile.b + Math.sin(angle) * 0.48,
          0.06, 0.06, 0.06)
        mote.rotation.set(time * 1.3 + m, time * 1.7, time * 1.1)
      }
    }
  }

  function drawPings(g, time) {
    for (const p of g.pings ?? []) {
      const color = pingColor(p.player)
      const life = Math.min(1, p.ttl / 12)
      const pop = Math.min(1, (PING_TICKS - p.ttl + 2) / 3)
      const pulse = 1 + 0.06 * Math.sin(time * 6.5 + p.player * 1.3)
      const scale = life * pop * pulse
      if (scale <= 0.01) continue
      const depth = depthAtX(g, p.a)
      const group = terrainGroups.get(depth)
      const localA = g.mode === 'journey' ? p.a - regionX(depth, g.frontier, g) : p.a
      const i = cell(p.a, p.b, g.width)
      const base = group?.ground?.(localA, p.b) ?? (i != null ? elevationAt(g, i) : 0)
      for (let k = 0; k < 2; k++) {
        const phase = (time * 0.85 + k * 0.5 + p.player * 0.13) % 1
        const r = (0.16 + phase * 0.42) * scale
        const mesh = put(ring, overlayPaint(color), p.a, base + 0.04, p.b, r, r, 1)
        mesh.rotation.x = -Math.PI / 2
        mesh.renderOrder = 60
      }
      circle(p.a, p.b, 0.11 * scale, paint('#0d1820'), disc, base + 0.012)
      circle(p.a, p.b, 0.055 * scale, paint(color), disc, base + 0.016)
      const flag = put(pingModel(color), lit, p.a, base, p.b, scale, scale, scale, false)
      flag.rotation.y = 0.16 * Math.sin(time * 3.2 + p.player * 0.9)
    }
  }
  function rookArena(g, time) {
    const l = g.light
    if (!l || !isRookArena(g)) return
    const floor = 0.045
    const ringAt = (a, b, radius, color, opacity) => {
      const mesh = put(ring, rookMat(color, opacity), a, floor, b, radius, radius, 1)
      mesh.rotation.x = -Math.PI / 2
      mesh.renderOrder = 48
      return mesh
    }
    const discAt = (a, b, radius, color, opacity) => {
      if (radius <= 0.02) return null
      const mesh = put(disc, rookMat(color, opacity), a, floor - 0.004, b, radius, radius, 1)
      mesh.rotation.x = -Math.PI / 2
      mesh.renderOrder = 47
      return mesh
    }
    const stamp = (from, da, db, length, width, color, opacity) => {
      const midA = from.a + da * length / 2, midB = from.b + db * length / 2
      const mesh = put(pixel, rookMat(color, opacity), midA, floor + 0.012, midB,
        Math.max(0.2, width * 2.2), 0.014, length)
      mesh.rotation.y = Math.atan2(da, db)
      mesh.renderOrder = 47
      // broad arrowhead at the far end
      const headA = from.a + da * (length - 0.28), headB = from.b + db * (length - 0.28)
      const head = put(pixel, rookMat(color, opacity), headA, floor + 0.014, headB,
        Math.max(0.8, width * 4.2), 0.015, 0.86)
      head.rotation.y = Math.atan2(da, db)
      head.renderOrder = 47
    }
    const pulse = (point, radius, arrival, startedAt, span, color, depthScale = 1) => {
      const progress = Math.max(0, Math.min(1, (g.tick - startedAt) / Math.max(1, span)))
      ringAt(point.a, point.b, radius, color, 0.92)
      if (depthScale !== 1) ringAt(point.a, point.b, radius * depthScale, '#ff9d4a', 0.85)
      discAt(point.a, point.b, radius * (0.12 + 0.88 * progress), color, 0.24 + progress * 0.22)
    }
    // Flag rifle posts beside each banner.
    for (const [i, s] of (l.sites ?? []).entries()) {
      const owner = s.progress >= 60 ? 0 : s.progress <= -60 ? 1 : null
      const color = owner === 0 ? '#63f7d7' : owner === 1 ? '#ff5d52' : '#8c7b5a'
      const base = elevationAt(g, cell(s.a, s.b, g.width)) || 0
      put(model('rookPost/' + color, b => {
        b(0, 0, 0, 6, 24, 6, '#303641')
        b(0, 2, 0, 8, 3, 8, color)
        b(0, 21, 0, 9, 3, 9, '#4c5667')
        b(0, 24, 0, 5, 7, 5, color)
        b(4, 13, 0, 17, 2, 2, '#573b27')
        b(12, 14, 0, 3, 6, 3, '#aab5c4')
      }), lit, s.a + 0.64, base, s.b + 0.5)
    }
    if (g.phase !== 'play' || !g.rook) return
    const act = g.rook.act
    if (act) {
      if (act.kind === 'cleave' || act.kind === 'fan') {
        const span = Math.max(1, act.releaseAt - act.startedAt)
        const progress = Math.max(0, Math.min(1, (g.tick - act.startedAt) / span))
        const color = act.released ? '#fff2cf' : progress > 0.75 ? '#ffcb77' : '#ff7c63'
        for (const line of act.lines ?? [])
          stamp(line.from, line.da, line.db, line.range, line.width, color, 0.42 + 0.3 * progress)
      } else if (act.kind === 'slam') {
        pulse(act.point, act.radius, act.pulses[0], act.startedAt, act.pulses[0] - act.startedAt, '#ff5548')
      } else if (act.kind === 'doubleSlam') {
        const start = act.pulses[0] - (act.lockTicks ?? 26)
        pulse(act.point, act.radius, act.pulses[0], start, act.pulses[0] - start, '#ff5548')
        pulse(act.point, act.radius * 0.78, act.pulses[1], start, act.pulses[1] - start, '#ff9d4a')
      } else if (act.kind === 'charge') {
        const pathColor = g.tick < act.releaseAt ? '#ffbf66' : '#fff0c4'
        stamp(act.from, act.da, act.db, act.distance, act.pathWidth / 2 + 0.1, pathColor, 0.5)
        if (act.landingSlam) {
          pulse({ a: act.to.a, b: act.to.b }, act.landingSlam.radius,
            act.landingSlam.at, act.startedAt, act.landingSlam.at - act.startedAt, '#ff5548')
        }
      }
    }
    for (const bolt of g.rook.bolts ?? []) {
      const a = bolt.a + bolt.da * bolt.travelled, b = bolt.b + bolt.db * bolt.travelled
      ringAt(a, b, 0.34, '#ffefc2', 0.95)
      discAt(a, b, 0.26, '#ff6b5a', 0.85)
      spark(a, 0.3, b, 0.36, '#ffd9a1')
    }
  }

  function lightWorks(g, time) {
    const l = g.light
    if (!l) return
    const brass = '#db994a'
    const block = (color, ...args) => put(pixel, paint(color), ...args)
    const journey = g.mode === 'journey'
    const stage = journey ? g.frontier : g.depth ?? 1
    const groupKey = g.frontier
    if (stage === 9 && terrainGroups.has(groupKey)) lampHouse(g, time, journey ? regionX(9, g.frontier, g) : 0)
    if (!terrainGroups.has(groupKey)) return
    if (g.depth === 6) {
      rimeSteps(block)
      put(model('woodlandSpring',woodlandSpring),lit,12,0,8)
      for (let i = 0; i < 3; i++)
        spark(12+Math.sin(i)*0.16,0.69+(time+i*0.12)%0.16,7.92,0.055,'#a4d5ab')
    }
    if (g.depth === 8) {
      landing(block)
      const crew = g.allies.find(u => u.crew === 'cross')
      block('#704836', 15, 0.13, crew?.b ?? 8.3, 1.1, 0.22, 1.6)
      ferryGun(block)
    }
    for (const s of l.sites) {
      const base = elevationAt(g,cell(s.a,s.b,g.width))
      if (s.progress != null) put(pingModel(s.powered ? '#5ff1cd' : s.progress < 0 ? '#ff5346' : brass),lit,s.a,base,s.b)
      if (s.name === 'Winch') {
        winchModel(block, s, base)
        put(model('rimeFrame',rimeFrame),lit,s.a,base,s.b)
        const officer = g.units.find(u => u.task === 'officer')
        const lift = officer?.lift ?? 0
        put(model('rimeGear',rimeGear),lit,s.a+0.78,base+0.61,s.b).rotation.x = lift*0.15
        if (lift) spark(s.a,base+1.35+0.1*Math.sin(time*8),s.b,0.22,'#ff5532')
      }
    }
    if (g.routeVersion && g.depth === 7 && terrainGroups.has(groupKey)) {
      const off = journey ? regionX(7, g.frontier, g) : 0
      for (const [a, b] of yardFires) for (let i = 0; i < 6; i++) {
        const h = 0.22 + 0.16 * Math.sin(time * 8 + i * 11)
        block(i % 2 ? '#ff7822' : '#ffdc51', off + a + Math.sin(i * 2.1) * 0.12, 0.18 + h / 2,
          b + Math.cos(i * 1.7) * 0.12, 0.11, h, 0.11)
      }
      const dt = Math.min(0.12, Math.max(0, time - lastFrame))
      lastFrame = time
      for (const bar of yardBarricades) {
        const target = yardBarricadeRaised(g, bar) ? 1 : 0
        let lift = barricadeLift.get(bar.flag) ?? target
        lift += Math.sign(target - lift) * Math.min(Math.abs(target - lift), dt * 4)
        barricadeLift.set(bar.flag, lift)
        if (lift <= 0.02) continue
        for (const [a, b] of bar.tiles) {
          barricadeModel((color, y, z, w, height, d, angle = 0) => {
            block(color, off + a, y, b + z, w, height, d).rotation.x = angle
          }, yardBarricadeHeight, lift)
        }
      }
    }
  }
  function lampHouse(g, time, offset) {
    const l = g.light
    const stage = g.mode === 'journey' ? g.frontier : g.depth ?? 1
    const w = waveStep(g)
    const s = lampShutter(g, w)
    lampRoad((color,...args) => put(pixel,paint(color),...args),offset)
    put(model('gallery',gallery),lit,offset+16,0,5)
    for (const [i,a] of hearths.entries()) {
      const u = offset+a
      const done = stage > 9 || i < s || (w > 2 && i !== s) ||
        (i === s && g.phase === 'play' && l.open)
      const active = !done && i === s
      const lift = done ? 1 : active && g.phase === 'play' ? Math.min(1,(l.lift || 0)/shutterGoal(i)) : 0
      put(model('lampTower',lampTower),lit,u,0,5)
      put(model('crank',crank),lit,u,0.8,5.46).rotation.z = lift*Math.PI*3
      for (let side=0;side<4;side++) {
        const angle = side*Math.PI/2
        put(model('shutter',shutter),lit,u+Math.sin(angle)*0.45,1.67+lift*0.82,
          5+Math.cos(angle)*0.45).rotation.y = angle
      }
      if (lift) put(pixel,paint(done ? '#fff295' : '#ff8723'),u,1.67+lift*0.4,5,0.77,lift*0.8,0.77)
      if (done) {
        circle(u,5,1.55,itemLight('#ffa728','halo'),disc,0.16)
        for (let j=0;j<6;j++) {
          const rise = (time*0.6+j/6)%1
          spark(u+Math.cos(j*2)*0.83,2+rise*1.6,5+Math.sin(j*2)*0.83,0.09*(1-rise),'#ffe885')
        }
      }
      if (active) circle(u,5,0.82,glow('#ffcf50'),ring,0.16)
    }
    if (g.depth === 9) {
      const a = l.lighter+0.72
      character({ a, b:5, type:'raider', moving:l.lighter>hearths[s] },false,time,g,true)
      put(pixel,paint('#663823'),a,0.62,5.22,0.05,0.65,0.05)
      spark(a,1+Math.sin(time*8)*0.035,5.22,0.17,'#ffcb48')
    }
  }

  function glow(color) {
    const key = 'glow/' + color
    if (!paints.has(key)) paints.set(key, new T.MeshBasicMaterial({
      color, transparent: true, opacity: 0.7, depthWrite: false, side: T.DoubleSide,
    }))
    return paints.get(key)
  }
  const drawEffects = weaponEffects({ beam, spark, put, glow })
  function drawWorld(g, time, view, pov) {
    lightWorks(g, time)
    rookArena(g, time)
    drawGroundItems(g, time)
    if (flagBattle(g)) drawRifles([...g.party, ...g.units, ...(g.light?.fillers ?? [])], g.light, pov, g)
    for (const tower of g.towers) {
      if (!isResonatorDetector(g, tower.type)) continue
      const radius = detectorRange(g, tower)
      if (!radius) continue
      const col = x(tower.i, g.width), row = y(tower.i, g.width), base = elevationAt(g, tower.i)
      circle(col, row, radius, paint('#527d83'), ring, base + 0.016)
      const phase = ((g.tick + tower.i) % 46) / 46
      if (phase > 0.12) circle(col, row, radius * phase, paint('#7be4e9'), ring, base + 0.025)
    }
    const enemies = g.units.filter(u => targetableUnit(g, u) && (!isForestBoard(g) || isVisible(g, u.i)))
    if (isGreatwood(g)) {
      drawRifles([...g.party, ...enemies, ...(g.greatwood.rifle?.fillers ?? [])], g.greatwood.rifle, pov, g)
      {
        for (const sign of mapAt(g, 0).signs ?? []) {
          if (isHidden(g, sign.b * g.width + sign.a)) continue
          put(pixel, paint('#6f5238'), sign.a, 0.3, sign.b, 0.12, 0.6, 0.12)
          put(pixel, paint('#d6be8b'), sign.a, 0.62, sign.b, 0.5, 0.28, 0.08)
        }
        for (const site of mapAt(g, 0).supplies ?? []) {
          if (isHidden(g, site.b * g.width + site.a)) continue
          const claimed = g.greatwood.supplies?.[site.id] === true
          put(pixel, paint('#6f5238'), site.a, 0.35, site.b, 0.55, 0.5, 0.55)
          put(pixel, paint(claimed ? '#4bfed3' : '#ffd778'), site.a, 0.86, site.b, 0.06, 0.55, 0.06)
          put(pixel, paint(claimed ? '#4bfed3' : '#ffd778'), site.a + 0.22, 0.72, site.b, 0.3, 0.22, 0.04)
        }
      }
      for (const site of g.greatwood.rings) {
        if (isHidden(g, site.b * g.width + site.a)) continue
        const color = paint(site.progress === capture ? '#4bfed3' : site.progress === -capture ? '#ff5645' : '#ffd778')
        circle(site.a, site.b, radius, color)
        put(pixel, paint('#704b30'), site.a, 0.95, site.b, 0.06, 1.9, 0.06)
        put(pixel, color, site.a + 0.36, 1.65, site.b, 0.72, 0.42, 0.06)
      }
    }
    if (isGatheringStorm(g)) {
      for (const unit of gatheringStormPendingUnits(g)) {
        character(unit, false, time, g)
        if (unit.newcomer) {
          const i = cell(unit.a, unit.b, g.width)
          const base = i != null ? elevationAt(g, i) : 0
          circle(unit.a, unit.b, 0.42, paint('#ffd778'), ring, base + 0.035)
        }
      }
    }
    for (const u of [...enemies, ...g.allies]) {
      const friendly = g.allies.includes(u)
      if (u.structure) {
        landmark(u, friendly, time)
        continue
      }
      if (u.task !== 'bearer' || u.team == null) character(u, false, time, g, friendly)
      const [a,b] = position(u,g.width)
      const base = elevationAt(g,u.i)
      const field = rules.wave.enemies?.[u.type]?.shieldField
      if (field) circle(a, b, field.radius, paint(u.boss ? '#b28cff' : '#63c9de'), ring, base + 0.03)
      if (u.tradeShield) {
        circle(a, b, 0.53, paint('#eac568'), ring, base + 0.035)
        const marks = ['rigger', 'bowyer', 'bellfounder']
        const colors = ['#9de16d', '#70d4ec', '#edbd65']
        for (const [index, mark] of marks.entries())
          put(pixel, paint(u.tradeMarks?.includes(mark) ? colors[index] : '#384550'),
            a + (index - 1) * 0.18, base + 1.18, b, 0.12, 0.12, 0.12)
      }
      if (u.task === 'bearer') put(pingModel('#ff4343'),lit,a,base,b)
      if (u.task === 'officer' && !u.warded && g.depth === 6) {
        put(pingModel('#ff4931'),lit,a,base+0.84,b,0.72,0.72,0.72)
        circle(a,b,0.52,paint('#ff4632'),ring,base+0.04)
      } else if (u.task === 'escort' && u.warded) {
        put(pixel,paint('#334259'),a,base+0.63,b,0.7,0.12,0.65)
        put(pixel,paint('#ffca69'),a,base+0.7,b,0.16,0.06,0.68)
      } else if (u.task === 'officer') for (let i=-2; i<=2; i++)
        put(pixel,paint(i%2 ? '#ffdd91' : '#a93135'),a+i*0.19,base+1.2*modelScale(enemy(u))-Math.abs(i)*0.04,b,0.2,0.14,0.8)
      if (u.slowTicks > 0) for (let i=0; i<4; i++) {
        const d = 0.18+i*0.17, side = i%2 ? 0.1 : -0.1, angle = u.facing ?? 0
        put(pixel,paint('#ffffff'),a-d*Math.sin(angle)+side*Math.cos(angle),base+0.08,
          b-d*Math.cos(angle)-side*Math.sin(angle),0.11,0.04,0.18).rotation.y = angle
      }
      if (flagBattle(g) && !u.structure && u.task !== 'bearer' && (u.vulnTicks ?? 0) > 0) {
        put(pixel, paint(0xffd166), a, base + 0.94, b, 0.085, 0.085, 0.085)
        put(pixel, paint(0xfff4c7), a, base + 0.94, b, 0.04, 0.04, 0.04)
      }
    }
    for (const actor of g.party) {
      if (!actor.active || actor.respawn || actor.type === 'ranger') continue
      character(actor, true, time, g)
    }
    drawEffects(g, time, (a, b) => {
      const depth = depthAtX(g, a)
      const local = g.maulBoard || g.mode === 'journey' ? a - regionX(depth, g.frontier, g) : a
      return terrainGroups.get(depth)?.ground?.(local, b) ?? elevationAt(g, cell(a, b, g.width))
    })
    const front = terrainGroups.get(g.frontier)
    if (front?.portal?.visible) {
      const offset = regionX(g.frontier, g.frontier, g)
      for (let i = 0; i < 14; i++)
        spark(
          offset + x(START) + 0.02 + 0.26 * Math.cos(i),
          (time + i * 0.37) % 1.9,
          y(START) + 0.53 * Math.sin(i * 17),
          0.053,
          '#efc7a6',
        )
    }
    if (!pov) drawPings(g, time)
  }
  const drawRangeBlasts = rangeBlasts(scene)
  const { perspective, drawCamp, drawRifles, setClay } = rangerView(scene, lit, {
    put, paint, overlayPaint, circle, pixel, ring, surfaceMaterial,
  })
  const barPoint = new T.Vector3()
  const barForward = new T.Vector3()
  const barOffset = new T.Vector3()
  function projectPlayerBars(g, view, camera, pov) {
    if (!pov?.actor) return []
    const fighters = g.camp ? [...g.party, ...(g.camp.bots ?? [])]
      : isSprengplatz(g) ? [...g.party]
      : flagBattle(g) ? [...g.party, ...g.units]
        : isForestBoard(g) ? [...g.party, ...g.units.filter(u => targetableUnit(g, u) && isVisible(g, u.i))]
          : []
    camera.updateMatrixWorld()
    camera.getWorldDirection(barForward)
    const eye = { a: camera.position.x, b: camera.position.z, z: camera.position.y }
    const viewerTeam = pov.actor.team ?? 0
    const bars = []
    for (const f of fighters) {
      if (!f || f === pov.actor ||
          (Number.isInteger(f.player) && f.player === pov.actor.player && f.type === 'ranger') ||
          !(f.hp > 0) || f.respawn) continue
      if (!(f.type === 'ranger' || f.task === 'bearer') || f.team == null) continue
      if (!Number.isFinite(f.a) || !Number.isFinite(f.b)) continue
      const base = Number.isFinite(f.z) ? f.z : 0
      const height = heightOf(f)
      barPoint.set(f.a, base + height + 0.14, f.b)
      barOffset.copy(barPoint).sub(camera.position)
      if (barForward.dot(barOffset) <= 0.25) continue
      const distance = barOffset.length()
      if (distance > 38) continue
      if (!hasLineOfSight(g, eye, { a: f.a, b: f.b, z: base + height * 0.85 })) continue
      barPoint.project(camera)
      if (!Number.isFinite(barPoint.x) || !Number.isFinite(barPoint.y) || barPoint.z < -1 || barPoint.z > 1) continue
      const x = (barPoint.x * 0.5 + 0.5) * view.w
      const y = (-barPoint.y * 0.5 + 0.5) * view.h
      if (x < -64 || x > view.w + 64 || y < -28 || y > view.h + 28) continue
      const max = Number.isFinite(f.max) && f.max > 0 ? f.max : 100
      bars.push({
        x, y, distance,
        hp: Math.max(0, Math.min(max, f.hp)),
        max,
        team: f.team,
        color: (f.team ?? 0) === viewerTeam ? '#51f8d6' : '#ff8475',
      })
    }
    bars.sort((l, r) => r.distance - l.distance)
    return bars
  }
  // A tall chimney can project several tiles beyond its base. Test the
  // rendered surface on click, leaving ordinary ground picking unchanged.
  render.hitRuin = (depth, view, px, py) => {
    const mesh = terrainGroups.get(depth)?.ruin
    if (!mesh || view.overviewMix() >= 0.5) return false
    const ray = new T.Raycaster()
    ray.setFromCamera({ x: 2 * px / view.w - 1, y: 1 - 2 * py / view.h }, top)
    return ray.intersectObject(mesh, false).length > 0
  }
  // A static view may still need a deferred sector or worker detail.
  render.terrainReadyToDraw = () => !!pending?.data || deferredSector
  render.info = () => ({
    clay, ...renderer.info.render, ...renderer.info.memory,
    terrainBytes: [...details.values()].reduce((total, group) => total + group.bytes, 0),
    models: models.size + clayModels.size,
  })
  // The party map replaces the battlefield while visible. Borrow its context
  // for one frame and copy before the browser discards the drawing buffer.
  let landscapeClay
  render.landscape = (target, relief, camera, geometry) => {
    const { width, height } = canvas
    landscapeClay ??= clayMaterial(lit, {
      world: true, canopy: true, simple: software, origin: { value: 0 }, mistColor,
    })
    const mesh = new T.Mesh(geometry, clayFailed ? lit : landscapeClay)
    mesh.castShadow = mesh.receiveShadow = true
    relief.add(mesh)
    try {
      renderer.setSize(target.width, target.height, false)
      renderer.shadowMap.needsUpdate = true
      renderer.clear()
      renderer.render(relief, camera)
      if (clayFailed && mesh.material !== lit) {
        mesh.material = lit
        renderer.clear()
        renderer.render(relief, camera)
      }
      target.getContext('2d').drawImage(canvas, 0, 0)
    } finally {
      renderer.setSize(width, height, false)
      renderer.shadowMap.needsUpdate = true
    }
  }
  return render

  function syncStyle(g) {
    const want = !clayFailed && clayEnabled()
    if (want === clay) return
    clay = want
    const visit = mesh => {
      const surface = mesh.userData.surface
      if (mesh.trails) mesh.explored = null
      if (surface?.canopy) setClayEdges(mesh.geometry, clay)
      if (surface) mesh.material = surfaceMaterial(surface.base, surface.world, surface.canopy)
      if (mesh.userData.keep) mesh.geometry = keepGeometry(mesh.userData.keep)
    }
    for (const group of terrainCache.values()) {
      group.forts?.clear()
      group.fortStyle = null
      group.traverse(visit)
    }
    for (const detail of details.values()) if (!detail.parent) detail.traverse(visit)
    for (const mesh of pool) {
      mesh.visible = false
      mesh.geometry = pixel
      mesh.material = lit
    }
    shadowSlots.length = 0
    setClay(clay)
    sun.intensity = clay ? 2.45 : 2.03
    ambient.intensity = clay ? 1.45 : 1.68
    renderer.shadowMap.needsUpdate = true
    if (!clay) {
      for (const geo of clayModels.values()) geo.dispose()
      clayModels.clear()
    }
  }

  function render(g, view, time, preview, showGrid, pov) {
    syncStyle(g)
    if (clay) mapOrigin.value = isForestBoard(g) ? forestX(g) : g.mode === 'journey' ? regionX(1, g.frontier, g) : 0
    const center = pov ? depthAtX(g, pov.a) : 0
    const depths = isForestBoard(g) ? [] : pov && g.mode === 'journey'
      ? [center - 1, center, center + 1].filter(d => d > 0 && d <= g.frontier)
      : visibleDepths(g, view)
    const focus = pov ? pov.a : view.ground(view.a, view.b)[0]
    sync(g, depths, !!showGrid, focus, pixels * view.z, !!pov)
    if (isForestBoard(g)) followLight(focus, pov ? pov.b : view.ground(view.a, view.b)[1])
    else followLight(pov ? pov.a : g.maulBoard || g.mode === 'journey' || g.camp ? view.ground(view.a, view.b)[0] : 15)
    count = 0
    const { w, h } = view
    const scale = Math.min(1, Math.sqrt((software ? 380000 : 2400000) / (w * h)))
    const rw = Math.round(w * scale),
      rh = Math.round(h * scale)
    if (canvas.width !== rw || canvas.height !== rh) renderer.setSize(rw, rh, false)
    scene.background = paint(pov && !isForestBoard(g) ? '#ffdfae' : nightMist).color
    const camera = perspective(pov, view, time) ?? top
    if (!pov) overhead(top, view)
    for (const depth of depths) if (sectorArea(g, depth) === 'camp' || sectorArea(g, depth) === 'range' || sectorArea(g, depth) === 'trenchworks')
      drawCamp(g, regionX(depth, g.frontier, g), sectorWidth(g, depth), depth === g.frontier, pov, time)
    if (preview) {
      const { i, type, valid } = preview
      if (valid) put(fort(type, 0, null, false), ghost, x(i, g.width), elevationAt(g, i), y(i, g.width))
    }
    if (g.maulBoard) {
      for (let row = 0; row < H; row++) {
        const tree = model('divider' + row % 3, box => {
          box(0, -8, 0, 64, 10, 64, '#45623a')
          pine(box, n => Math.floor(n * (0.32 + row % 3 * 0.19)))
        })
        put(tree, lit, W, 0, row, 0.55, 0.39, 0.55)
      }
      for (const side of [0, 1]) {
        const hall = model('barracks' + side, box => {
          const banner = side ? '#d76545' : '#279f98'
          box(0, 0, 0, 56, 10, 54, '#817260')
          box(0, 10, 0, 46, 28, 44, '#e1be87')
          for (const dx of [-20, 20]) box(dx, 9, 0, 5, 31, 47, '#68412d')
          box(0, 10, 22, 16, 23, 3, '#4b3028')
          for (let j = 0; j < 5; j++) box(0, 37 + j * 5, 0, 60 - j * 11, 6, 55, banner)
          box(0, 60, 0, 3, 26, 3, '#633b23')
          box(11, 73, 0, 22, 13, 3, banner)
        })
        put(hall, lit, W - 1 + side * (W + 1), 0, 7, 0.65, 0.65, 0.65)
      }
    }
    drawRangeBlasts(g.range)
    drawWorld(g, time, view, pov)
    for (let i = count; i < pool.length; i++) pool[i].visible = false
    syncShadows(time)
    renderer.clear()
    renderer.render(scene, camera)
    return pov ? projectPlayerBars(g, view, camera, pov) : null
  }
}
