import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { clayMaterial } from './public/clay-material.js'
import { clayModel } from './public/clay-geometry.js'
import { gate } from './public/voxel-models.js'
import { traceShot } from './public/attack-ray.js'
import { PerspectiveCamera, Vector3, Scene, MeshLambertMaterial, BoxGeometry, RingGeometry } from './public/vendor/three.module.min.js'
import { camera } from './public/camera.js'
import { overhead, renderSector, sectorMapDepth } from './public/scene.js'
import { fresh, step } from './public/game.js'
import { trailLight } from './public/fog.js'
import { revealAround } from './public/explore.js'
import { onward } from './public/state.js'
import { modelScale, W, H, x, y, START, elevation, regionX, sectorWidth, sectorMap, routeRevision } from './public/world.js'
import { weaponEffects } from './public/effects.js'
import { ruinFootprint, ruinSite } from './public/expedition.js'
import { ruinGeometry } from './public/ruins.js'
import { landscape, lightTrails, nightMist, sunkenEarth, trailTerrain, turf } from './public/land.js'
import { campFlatTile } from './public/camp-map.js'
import { Batch, body, itemModel, paint, tower, unit } from './public/voxels.js'
import { rules, deckHeight } from './public/config.js'
import { surroundingWoods } from './public/mapart.js'
import { rangerView, deathPose, DEATH_TICKS } from './public/camp-scene.js'

test('collectible ground items build distinct chunky voxel models', () => {
  const signatures = new Set()
  for (const entry of rules.loadouts.items.slice(1)) {
    const batch = new Batch()
    itemModel(batch.at(0, 0), entry, '#ffd46b')
    const geometry = batch.geometry()
    const positions = geometry.attributes.position
    let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity
    for (let i = 0; i < positions.count; i++) {
      minY = Math.min(minY, positions.getY(i))
      maxY = Math.max(maxY, positions.getY(i))
      minX = Math.min(minX, positions.getX(i))
      maxX = Math.max(maxX, positions.getX(i))
    }
    assert.ok((maxY - minY) * unit >= 0.55, entry.name + ' should stand tall enough to read')
    assert.ok((maxX - minX) * unit >= 0.25, entry.name + ' should have a readable silhouette')
    signatures.add(positions.count + ':' + Math.round((maxY - minY) * unit) + ':' + Math.round((maxX - minX) * unit))
  }
  assert.ok(signatures.size >= 5, 'items should not all share one generic model')
})

test('3D ground and tactical cursor agree across the map after rotation, tilt, pan and zoom', () => {
  const top = new PerspectiveCamera()
  for (const [w, h] of [
    [1280, 800],
    [390, 844],
  ]) {
    const view = camera(w, h)
    for (const [angle, tilt] of [[0, 30], [0.63, 20], [Math.PI / 2, 80], [-2.7, 51]]) {
      view.rotate(angle, tilt * Math.PI / 180)
      for (const z of [view.fitScale(), 2.4, 5]) {
        view.move(...view.center(START + 7))
        view.zoom(z, 200, 300)
        overhead(top, view)
        top.updateMatrixWorld()
        for (let i = 0; i < W * H; i++) {
          const point = new Vector3(x(i), elevation('ravine', i), y(i)).project(top)
          const world = view.world(((point.x + 1) * w) / 2, ((1 - point.y) * h) / 2)
          // At shallow angles a winding bank can hide the road's center.
          // Verify the closer intersection independently with the Three.js ray.
          const picked = view.tile(...world, 'ravine')
          if (picked !== i) {
            const h = elevation('ravine', picked)
            assert.ok(h > elevation('ravine', i))
            const ray = point.clone().unproject(top)
            ray.lerp(top.position, (h - ray.y) / (top.position.y - ray.y))
            assert.equal(Math.round(ray.x), x(picked))
            assert.equal(Math.round(ray.z), y(picked))
          }
          assert.ok(Math.hypot(...view.surfaceCenter(i, 'ravine').map((v, j) => v - world[j])) < 1e-8)
        }
      }
    }
  }
})
test('ravine turf follows the banks and flattens under towers inside bends', () => {
  const map = sectorMap(0, 'ravine')
  const bank = START + 14
  assert.ok(map.elevation[bank])
  const { ground, lines, mesh } = turf([{ i: bank }], 'ravine')
  assert.ok(lines.length)
  let lowGrid = false
  for (let k = 0; k < lines.length; k += 6) {
    const u = (lines[k] + lines[k + 3]) / 2, v = (lines[k + 2] + lines[k + 5]) / 2
    const bank = (i, j) => i >= 0 && i < W && j >= 0 && j < H && !map.lane[j * W + i]
    assert.ok(bank(Math.round(u - 0.001), Math.round(v - 0.001)) ||
      bank(Math.round(u + 0.001), Math.round(v + 0.001)), 'grid stays off road interior')
    if (lines[k + 1] < 8 / unit) lowGrid = true
  }
  assert.ok(lowGrid, 'grid continues onto low meadows')
  const clay = new Set()
  for (let k = 0; k < mesh.vertices.length; k += 12) {
    if (mesh.normals[k + 1] !== 1 || mesh.colors[k] <= mesh.colors[k + 1]) continue
    const a = (mesh.vertices[k] + mesh.vertices[k + 6]) / 2
    const b = (mesh.vertices[k + 2] + mesh.vertices[k + 8]) / 2
    clay.add(Math.round(b) * W + Math.round(a))
  }
  for (const id of map.lanePath) assert.ok(clay.has(id), 'warm floor visible through every bend')
  const levels = new Set()
  for (let id = 0; id < W * H; id++) {
    const relief = (ground(x(id), y(id)) - elevation('ravine', id)) * unit
    if (id === bank) assert.equal(relief, 0)
    else levels.add(relief)
  }
  assert.deepEqual(levels, new Set([0, 1, 2, 3, 4]))
})

test('tower bases fit one tile and the deck height stays fixed at every level', () => {
  assert.equal(unit, 32)
  for (const [type, def] of rules.towers.entries()) {
    let last = 0
    for (const level of def.levels.keys()) {
      const batch = new Batch()
      tower(batch.at(0, 0), def, level)
      const geo = batch.geometry()
      geo.computeBoundingBox()
      const { min, max } = geo.boundingBox
      assert.deepEqual(min.toArray(), [-0.5, 0, -0.5])
      assert.equal(max.x, 0.5)
      assert.equal(max.z, 0.5)
      if (def.structure === 'deck') {
        // Only the corner fittings can rise above the playable platform.
        let floor = 0
        for (let i = 0; i < batch.vertices.length; i += 3) {
          const [x, y, z] = batch.vertices.slice(i, i + 3)
          if (Math.abs(x) < 0.15 || Math.abs(z) < 0.15) floor = Math.max(floor, y)
        }
        assert.ok(Math.abs(floor - deckHeight) < 0.01)
      }
      assert.ok(max.y > last)
      last = max.y
      geo.dispose()
    }
  }
})

test('ordinary shoulders span one third of a tower base and allow larger bosses', () => {
  const batch = new Batch()
  body(batch.at(0, 0), '#ffffff', 'plain', false)
  const geo = batch.geometry()
  geo.computeBoundingBox()
  const width = geo.boundingBox.max.x - geo.boundingBox.min.x
  assert.equal(width * modelScale({}), 1 / 3)
  assert.equal(width * modelScale({ size: 2 }), 2 / 3)
  geo.dispose()
})

test('open meadow has fine voxel steps, elevated special tiles, and level tower beds', () => {
  const { ground, mesh } = turf([], 'forest')
  const levels = new Set()
  for (let a = 0; a < W; a += 0.25)
    for (let b = 8; b < 12; b += 0.25)
      levels.add(ground(a, b) * unit)
  assert.deepEqual([...levels].sort(), [0, 1, 2, 3, 4])
  // Height changes inside a quarter-tile cell show the 1-voxel terrain grid.
  let crisp = false
  for (let i = 0; i < W * 4 && !crisp; i++)
    for (let j = 32; j < 48 && !crisp; j++) {
      const heights = new Set()
      for (let x = 0; x < 8; x++)
        for (let y = 0; y < 8; y++)
          heights.add(ground(-0.5 + i * 0.25 + (x + 0.5) / 32, -0.5 + j * 0.25 + (y + 0.5) / 32))
      if (heights.size > 1) crisp = true
    }
  assert.ok(crisp)
  // Check that the rendered turf reaches the heights used for actor placement.
  const tops = new Set()
  for (let k = 0; k < mesh.vertices.length; k += 12) {
    const y = mesh.vertices[k + 1] * unit
    const area = Math.abs(
      (mesh.vertices[k + 6] - mesh.vertices[k]) * (mesh.vertices[k + 8] - mesh.vertices[k + 2]),
    )
    if (mesh.normals[k + 1] === 1 && y > 0.5 && area > 0.01) tops.add(y)
  }
  assert.deepEqual([...tops].sort((a, b) => a - b), [1, 2, 3, 4])
  // Special tiles rise with the meadow instead of cutting flat holes in it.
  const map = sectorMap(0, 'forest', 1)
  let varied = false
  for (let id = 0; id < W * H && !varied; id++) {
    if (!map.terrain[id]) continue
    const special = new Set()
    const tx = x(id), ty = y(id)
    for (let a = tx - 0.5; a < tx + 0.5; a += 1 / 32)
      for (let b = ty - 0.5; b < ty + 0.5; b += 1 / 32) special.add(ground(a, b))
    if (special.size > 1) varied = true
  }
  assert.ok(varied)
  const cleared = turf([{ i: START + 6 - W }], 'forest')
  for (let a = 5.5; a < 6.5; a += 0.25)
    for (let b = 8.5; b < 9.5; b += 0.25)
      assert.equal(cleared.ground(a, b), 0)
  // Adjacent meadow heights stay unchanged.
  assert.equal(cleared.ground(6, 10), ground(6, 10))
  assert.equal(cleared.ground(11, 8), ground(11, 8))
})

test('camp, Sunken Road and outer trails reuse themed organic ground', () => {
  const camp = turf([], 'camp', 42, 1)
  let campHigh = 0, campMax = 0
  for (let a = 0; a < W; a += 0.25)
    for (let b = 0; b < H; b += 0.25) {
      const h = camp.ground(a, b) * unit
      campMax = Math.max(campMax, h)
      if (h > 0.5) campHigh++
    }
  assert.ok(campHigh > 0, 'camp ground is not sterile flat')
  assert.ok(campMax <= 2, 'camp stays calmer than wild hills')
  assert.ok(campFlatTile(10, 5))
  assert.equal(camp.ground(10, 5), 0, 'camp cover tiles stay levelled')

  const ruins = turf([], 'ruins', 42, 1)
  let ruinHigh = 0, ruinMax = 0
  for (let a = 0; a < W; a += 0.25)
    for (let b = 0; b < H; b += 0.25) {
      const h = ruins.ground(a, b) * unit
      ruinMax = Math.max(ruinMax, h)
      if (h > 0.5) ruinHigh++
    }
  assert.ok(ruinHigh > 0, 'Sunken Road forest floor has hummocks')
  assert.ok(ruinMax <= 3)
  for (let a = 1; a < W; a += 2) assert.equal(ruins.ground(a, 10), 0, 'timber track stays level')

  const g = fresh('forest', 1, 42)
  const map = sectorMap(42, 'forest', 1)
  const trails = trailTerrain(g, 1)
  let trailRelief = false
  for (let k = 0; k < map.explore.tree.length && !trailRelief; k++) {
    if (map.explore.tree[k]) continue
    const i = W * H + k, col = x(i), row = y(i)
    for (let v = 0; v < trails.vertices.length; v += 3) {
      if (trails.normals[v + 1] !== 1) continue
      if (Math.floor(trails.vertices[v] + 0.5) !== col ||
          Math.floor(trails.vertices[v + 2] + 0.5) !== row) continue
      const h = trails.vertices[v + 1] * unit
      if (h > 0.5 && h <= 4) { trailRelief = true; break }
    }
  }
  assert.ok(trailRelief, 'explorable forest bands rise with organic ground')
})

test('isolated towers, ghosts and both halves of Timberwatch render at the board origin', () => {
  for (const id of ['mosswood-pass', 'timberwatch', 'rime-cut']) {
    const g = fresh('endless', 1, 42, 'normal', undefined, id)
    for (const i of [0, g.width - 1]) {
      const depth = renderSector(g, i)
      assert.equal(depth, g.frontier)
      assert.equal(regionX(depth, g.frontier, g), 0)
      assert.equal(sectorWidth(g, depth), g.width)
    }
  }
})

test('non-Journey render depth matches the sector depth simulated by the run', () => {
  const g = fresh('ruins', 1, 123)
  g.countdown = 1
  step(g)
  onward(g)
  assert.equal(g.depth, 2)
  assert.equal(sectorMapDepth(g, 1), 2)
  const journey = fresh('journey', 1, 42)
  assert.equal(sectorMapDepth(journey, 5), 5)
})

test('overview forest wraps the board organically with clearings, roads and a fading treeline', () => {
  const forest = surroundingWoods(fresh('forest', 1, 42))
  assert.ok(forest.some(cell => cell.u < 0))
  assert.ok(forest.some(cell => cell.u >= W))
  assert.ok(forest.some(cell => cell.v < 0))
  assert.ok(forest.some(cell => cell.v >= H))
  assert.ok(forest.every(cell => cell.vis > 0 && cell.vis <= 1))
  assert.ok(forest.some(cell => cell.vis > 0.8 && cell.tree))
  assert.ok(forest.some(cell => cell.vis < 0.2))
  assert.ok(forest.some(cell => cell.grassClump))
  const road = surroundingWoods(fresh('ruins', 1, 42))
  assert.ok(road.some(cell => cell.road && cell.v === 10 && !cell.tree))
})
test('outer woods fade to the background on all four sides, with removable end caps', () => {
  const { sides, ends } = landscape('ravine', 1, 42)
  const mist = paint(nightMist)
  const faded = new Set(), visible = new Set()
  for (const batch of [sides, ...ends]) {
    const { vertices, colors } = batch
    for (let i = 0; i < vertices.length; i += 3) {
      const u = vertices[i], v = vertices[i + 2]
      const distances = [-u - 0.5, u - W + 0.5, -v - 0.5, v - H + 0.5]
      const edge = batch === sides ? (v < 0 ? 2 : 3) : ends.indexOf(batch)
      const distance = distances[edge]
      const hidden = colors[i] === Math.fround(mist.r) && colors[i + 1] === Math.fround(mist.g) &&
        colors[i + 2] === Math.fround(mist.b)
      if (distance >= 7) {
        assert.ok(hidden)
        faded.add(edge)
      }
      if (distance > 0 && distance < 1 && !hidden) visible.add(edge)
    }
  }
  assert.equal(visible.size, 4)
  assert.equal(faded.size, 4)
})

test('Sunken Road pines continue beyond the playable ground into the mist', () => {
  const { sides, ends } = landscape('ruins', 1, 42)
  assert.equal(sides, null)
  for (const batch of ends)
    assert.ok(batch.vertices.some((v, i) => i % 3 === 1 && v > 3))
  const trails = trailTerrain(fresh('ruins', 1, 42), 1)
  assert.ok(trails.vertices.some((v, i) => i % 3 === 1 && v > 3))
})

test('Sunken Road is a timber track through forest floor, not stone paving', () => {
  const earth = paint(sunkenEarth), slate = paint('#434f50')
  let road = 0, planks = 0, floor = 0
  for (const batch of landscape('ruins').batches) {
    const { vertices: v, normals, colors } = batch
    for (let k = 0; k < v.length; k += 3) {
      if (normals[k + 1] !== 1) continue
      const y = v[k + 1] * unit, r = colors[k], g = colors[k + 1], b = colors[k + 2]
      assert.ok(Math.abs(r - slate.r) > 1e-5 || Math.abs(g - slate.g) > 1e-5 || Math.abs(b - slate.b) > 1e-5,
        'old slate paving is gone')
      if (Math.abs(y - 0.16) < 0.01 && Math.abs(r - earth.r) < 1e-5 && Math.abs(g - earth.g) < 1e-5 && Math.abs(b - earth.b) < 1e-5)
        road++
      if (y > 0.7 && y < 1 && r > g && g > b) planks++
      if (Math.abs(y) < 0.01 && g > r && g > b) floor++
    }
  }
  assert.ok(road > 0, 'packed-earth road shoulders')
  assert.ok(planks > 0, 'timber boardwalk planks on the road')
  assert.ok(floor > 0, 'grassy forest floor beside the track')
})

test('discovery courtyards use adjacent woodland outside hidden trails and keep one discovery address', () => {
  for (const seed of [0, 1, 27, 149, 12345]) {
    for (const [depth, id] of [[1, 'ravine'], [2, 'mosswood-pass'], [3, 'old-foundry']]) {
      const g = fresh('journey', 1, seed, 'normal', undefined, id)
      const map = sectorMap(seed, g.area, depth, g.savedLanes?.[depth], routeRevision(g))
      const i = ruinSite(g, depth)
      const tiles = ruinFootprint(g, depth)
      assert.deepEqual(tiles, [i, i - 1, i - W, i - W - 1])
      assert.ok(!map.tree[i + 1] || !map.tree[i + W])
      for (const tile of tiles) {
        assert.ok(map.tree[tile])
        assert.ok((!map.explore || map.area !== 'forest' || (y(tile) >= 5 && y(tile) < H - 5)) && !map.lane?.[tile])
      }
    }
    const g = fresh('journey', 1, seed)
    assert.deepEqual(ruinFootprint(g, 4), [])
    const practice = fresh('forest', 1, seed)
    assert.deepEqual(ruinFootprint(practice, 1), [])
  }
})

test('ruin meshes have repeatable textured silhouettes and only slight foliage overhang', () => {
  const silhouettes = new Set()
  for (const depth of [1, 2, 3]) {
    const geo = ruinGeometry(depth), repeat = ruinGeometry(depth)
    const { position, uv, normal } = geo.attributes
    assert.deepEqual(position.array, repeat.attributes.position.array)
    assert.equal(position.count, uv.count)
    for (const attribute of [position, uv, normal]) assert.ok(attribute.array.every(Number.isFinite))
    geo.computeBoundingBox()
    const { min, max } = geo.boundingBox
    assert.ok(min.x >= -1.15 && min.z >= -1.15 && max.x <= 1.15 && max.z <= 1.15)
    assert.ok(max.x - min.x > 1.5 && max.z - min.z > 1.5 && max.y > 1.5)
    silhouettes.add(max.y)
    geo.dispose()
    repeat.dispose()
  }
  assert.equal(silhouettes.size, 3)
})

test('projectile travel precedes terrain-following impact and windups stay visible', () => {
  const waves = [], beams = []
  const mesh = () => ({ rotation: { set() {} }, scale: {} })
  const draw = weaponEffects({
    put(geo) { waves.push(geo); return mesh() },
    beam(start, end) { beams.push(end) },
    spark: mesh, glow: color => color,
  })
  const ground = a => a < 4 ? 0 : 0.5
  const shot = { from: [1, 2], target: [4, 2], effect: 'ember', life: 4, radius: 2 }
  const g = { shots: [shot], tick: 0 }
  draw(g, 0, ground)
  assert.ok(beams[0].x > 1 && beams[0].x < 4)
  assert.equal(waves.length, 0)
  shot.life = 2
  g.tick = 2
  draw(g, 0.1, ground)
  assert.equal(waves.length, 2)
  const pos = waves[0].attributes.position
  for (let i = 0; i < pos.count; i++)
    assert.ok(Math.abs(pos.getZ(i) - ground(4 + 2 * pos.getX(i)) - 0.055) < 1e-6)
  g.shots = [{ point: [4, 2], radius: 2, cast: true, life: 12 }]
  draw(g, 0.12, ground)
  assert.equal(waves.length, 3)
  assert.equal(waves[0], waves[2])
})

test('fractional interpolated ticks advance projectile effects without resetting age', () => {
  const heads = []
  const mesh = () => ({ rotation: { set() {} }, scale: {} })
  const draw = weaponEffects({
    put: mesh,
    beam(start, end) { heads.push(end.x) },
    spark: mesh,
    glow: color => color,
  })
  const g = { shots: [{ from: [1, 2], target: [8, 2], effect: 'ember', life: 4 }], tick: 4 }
  draw(g, 1, () => 0)
  const first = heads.at(-1)
  heads.length = 0
  g.tick = 4.5
  draw(g, 1.02, () => 0)
  assert.ok(heads.length > 0)
  assert.ok(heads.at(-1) > first, 'projectile head keeps advancing between interpolated ticks')
})

test('Rifleman death poses recoil, topple, bounce and fade before disappearing', () => {
  assert.equal(deathPose(-1), null)
  assert.equal(deathPose(DEATH_TICKS), null)
  const start = deathPose(0), mid = deathPose(6), hit = deathPose(12), bounce = deathPose(14), last = deathPose(DEATH_TICKS - 1)
  assert.ok(start.recoil > 0, 'the first frame shows the shot flinch')
  assert.ok(mid.angle > 0 && mid.angle < hit.angle, 'the body accelerates toward the ground')
  assert.ok(hit.angle > 1.4 && mid.lift < hit.lift, 'the body ends on its side with its shoulder on the ground')
  assert.ok(bounce.lift > hit.lift, 'impact bounces the body once')
  assert.ok(last.alpha > 0 && last.alpha < 0.5, 'the body fades after settling')
  assert.ok(deathPose(7, -1).angle < 0, 'slots fall to alternating sides')
})

test('dead Riflemen draw a falling body, dust and then vanish from the scene', () => {
  const meshes = []
  const effects = {
    put(geo, mat, a, h, b, w, height, d) {
      const mesh = {
        geo, mat, a, h, b, w, height, d,
        rotation: { set(...args) { this.args = args } },
      }
      meshes.push(mesh)
      return mesh
    },
    paint: color => color,
    overlayPaint: color => color,
    circle() {},
    pixel: new BoxGeometry(),
    ring: new RingGeometry(0.93, 1, 8),
  }
  const view = rangerView(new Scene(), new MeshLambertMaterial({ vertexColors: true }), effects)
  const death = { a: 12, b: 8, z: 0.5, team: 1, slot: 1, time: 5, yaw: 0.2, crouch: false, player: 0 }
  view.drawRifles([], { time: 5, deaths: [death] }, null)
  assert.equal(meshes.length, 1)
  assert.deepEqual([meshes[0].a, meshes[0].b], [12, 8])
  assert.equal(meshes[0].rotation.args[3], 'YXZ')
  assert.ok(Math.abs(meshes[0].rotation.args[1] + 0.2) < 1e-9)
  meshes.length = 0
  view.drawRifles([], { time: 19, deaths: [death] }, null)
  assert.equal(meshes.length, 7, 'the impact adds a ring of dust puffs')
  meshes.length = 0
  view.drawRifles([], { time: 5 + DEATH_TICKS, deaths: [death] }, null)
  assert.equal(meshes.length, 0)
})

test('Riflemen keep their team-relative clay or voxel style as corpses', () => {
  const meshes = []
  const lit = new MeshLambertMaterial({ vertexColors: true })
  const view = rangerView(new Scene(), lit, {
    surfaceMaterial: material => material,
    put(geometry, material, a, h, b, w, height, d, soft) {
      meshes.push({ geometry, material, soft })
      return { rotation: { set() {} } }
    },
  })
  const fighters = [0, 1].map(team => ({ type: 'ranger', team, a: team, b: 0, z: 0, hp: 100, yaw: 0 }))
  const deaths = fighters.map(f => ({ ...f, time: 0 }))
  const camp = { time: DEATH_TICKS - 4, deaths }
  view.drawRifles(fighters, camp, null)
  const voxels = meshes.slice()
  assert.ok(voxels.every(mesh => !mesh.soft))
  assert.ok(voxels.slice(2).every(mesh => mesh.material.transparent))

  view.setClay(true)
  for (const team of [0, 1]) {
    meshes.length = 0
    view.drawRifles(fighters, camp, { actor: { team } })
    assert.deepEqual(meshes.map(mesh => mesh.soft), [team === 0, team === 1, team === 0, team === 1])
    assert.equal(meshes[team].geometry, meshes[team + 2].geometry)
    assert.notEqual(meshes[team].geometry, voxels[team].geometry)
    assert.equal(meshes[1 - team].geometry, voxels[1 - team].geometry)
    assert.equal(meshes[3 - team].geometry, voxels[3 - team].geometry)
  }
  meshes.length = 0
  view.drawRifles(fighters, camp, null, { hero: { team: 1 } })
  assert.deepEqual(meshes.map(mesh => mesh.soft), [false, true, false, true])
})

test('fractional snapshot times keep tracer particles using valid materials', () => {
  const mats = []
  const effects = {
    put(geo, mat, a, h, b, w, height, d) {
      mats.push(mat)
      return {
        geo, mat, a, h, b, w, height, d,
        rotation: { set() {} },
        quaternion: { setFromUnitVectors() {} },
      }
    },
    paint: color => color,
    overlayPaint: color => color,
    circle() {},
    pixel: new BoxGeometry(),
    ring: new RingGeometry(0.93, 1, 8),
  }
  const view = rangerView(new Scene(), new MeshLambertMaterial({ vertexColors: true }), effects)
  const shot = { from: [1, 1, 1], to: [1, 1, -4], team: 0, time: 5, player: 1, hit: true, weapon: 'ak' }
  for (const time of [5, 5.5, 6.25, 7]) {
    mats.length = 0
    view.drawRifles([], { time, shots: [shot] }, null)
    assert.ok(mats.length > 0)
    assert.ok(mats.every(material => material != null), 'age ' + (time - shot.time) + ' has a material')
  }
})

test('knife strikes draw no projectile while gunshots still draw tracers', () => {
  const meshes = []
  const effects = {
    put(geo, mat, a, h, b, w, height, d) {
      meshes.push({ geo, mat, a, h, b, w, height, d })
      return {
        rotation: { set() {} },
        quaternion: { setFromUnitVectors() {} },
      }
    },
    paint: color => color,
    overlayPaint: color => color,
    circle() {},
    pixel: new BoxGeometry(),
    ring: new RingGeometry(0.93, 1, 8),
  }
  const view = rangerView(new Scene(), new MeshLambertMaterial({ vertexColors: true }), effects)
  const shot = { from: [1, 1, 1], to: [1, 1, -4], team: 0, time: 5, player: 1, hit: false, weapon: 'knife', melee: true }
  view.drawRifles([], { time: 5, shots: [shot] }, null)
  assert.equal(meshes.length, 0)
  shot.melee = false
  shot.weapon = 'ak'
  shot.hit = true
  view.drawRifles([], { time: 5, shots: [shot] }, null)
  assert.ok(meshes.length > 0)
})

test('World 2 fades the real forest into the background and relights it in place', () => {
  const g = fresh('journey', 1, 42, 'normal', undefined, 'mosswood-pass')
  const map = sectorMap(g.seed, g.area, 2, undefined, routeRevision(g))
  const { entrance } = map.explore.sites[0]
  const u = x(entrance)
  const initial = trailLight(g, 2)
  assert.equal(initial(u, 0), 1)
  assert.ok(initial(u, -1) > initial(u, -2))
  assert.equal(initial(u, -6), 0)
  assert.equal(initial(u, H + 5), 0)
  assert.ok(!surroundingWoods(g).some(c => c.u >= 0 && c.u < W && (c.v < 0 || c.v >= H)))

  const geometry = trailTerrain(g, 2).geometry()
  const { position, color } = geometry.attributes
  const background = paint(nightMist)
  lightTrails(geometry, g, 2)
  const deep = position.array.findIndex((v, i) => i % 3 === 2 && v < -7) - 2
  assert.ok(deep >= 0)
  assert.deepEqual([...color.array.slice(deep, deep + 3)], background.toArray().map(Math.fround))
  const before = color.array.slice()
  revealAround(g, 2, entrance, 3.2)
  lightTrails(geometry, g, 2)
  assert.equal(trailLight(g, 2)(u, -3), 1)
  assert.equal(trailLight(g, 2)(u, H), initial(u, H))
  assert.ok(color.array.some((value, i) => value > before[i]))
  assert.equal(geometry.attributes.position, position)
  g.exploration.explored = {}
  lightTrails(geometry, g, 2)
  assert.deepEqual(color.array, before)
})

test('the keep and spire substitute only their authored hipped roof courses', () => {
  const buildKeep = emit => gate(emit, true)
  const buildSpire = emit => tower(emit, rules.towers[2], 2)
  const figures = [
    [buildKeep, [32, 18, 18], 'd62b06a3a27a509fcbcee0c35d7169f265de7ad821c1aa1661b183e00c7c0f06'],
    [buildSpire, [26], 'd4032559695d0603cb4738fca6bf2008f6fea167f320ad27b18caae85adbae50'],
  ]
  const g = fresh('journey', 1, 42)
  g.towers.push({ i: W * 12 + 26, type: 2, level: 2 })
  const hit = () => traceShot(g, { a: 24, b: 12, z: 0.6 }, { a: 29, b: 12, z: 0.6 })
  const originalHit = hit()
  assert.equal(originalHit.owner, g.towers[0])
  for (const [build, sizes, original] of figures) {
    const boxes = [], trim = [], roofs = []
    build((...args) => boxes.push(args))
    const emit = (...args) => trim.push(args)
    emit.clayRoof = (...args) => roofs.push(args)
    build(emit)
    assert.deepEqual(roofs.map(roof => roof[3]), sizes)
    assert.deepEqual(trim.filter(box => box[6] === '#55362a' || box[6] === '#e3b45e'),
      boxes.filter(box => box[6] === '#55362a' || box[6] === '#e3b45e'))
    assert.ok(trim.length < boxes.length)
    assert.equal(createHash('sha256').update(JSON.stringify(boxes)).digest('hex'), original)
    const clay = clayModel(build)
    assert.deepEqual(clay.vertices, clayModel(build).vertices)
    assert.deepEqual(clay.indices, clayModel(build).indices)
  }
  assert.deepEqual(hit(), originalHit)
})

test('clay roof remains closed with a continuous pitch and finite smooth normals', () => {
  for (const size of [18, 26, 32]) {
    const batch = clayModel(emit => emit.clayRoof(0, 0, 0, size, '#a44b32'))
    const geo = batch.geometry()
    geo.computeBoundingBox()
    const { min, max } = geo.boundingBox
    assert.deepEqual(min.toArray(), [-size / 64, 0, -size / 64])
    assert.deepEqual(max.toArray(), [size / 64, 2 * Math.ceil(size / 4) / 32, size / 64])
    const edges = new Map()
    for (let i = 0; i < batch.indices.length; i += 3) {
      const corners = batch.indices.subarray(i, i + 3)
      for (let j = 0; j < 3; j++) {
        const a = corners[j], b = corners[(j + 1) % 3]
        const key = Math.min(a, b) + ':' + Math.max(a, b)
        edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : -1))
      }
    }
    assert.ok([...edges.values()].every(count => count === 0))
    let slopeNormals = 0
    for (let i = 0; i < batch.normals.length; i += 3) {
      const [x, y, z] = batch.normals.subarray(i, i + 3)
      assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6)
      if (y > 0.15 && y < 0.95) slopeNormals++
    }
    assert.ok(slopeNormals > 20)
  }
})

test('edge rounding leaves partial joints, trim and separated steps exact', () => {
  const batch = clayModel(emit => {
    emit(0, 0, 0, 8, 8, 8, '#aa5533')
    // Touch part of the +x/+z edge without obscuring the rest of the box.
    emit(5, 2, 4, 2, 3, 2, '#0055aa')
    emit(12, 0, 0, 4, 0.5, 4, '#aabbcc')
    emit(12, 0.75, 0, 4, 0.5, 4, '#aabbcc')
  })
  const points = Array.from({ length: batch.vertexCount }, (_, i) =>
    Array.from(batch.vertices.subarray(i * 3, i * 3 + 3), v => v * unit))
  const contact = points.slice(0, 24).filter(([x, , z]) => x === 4 && z === 4).map(p => p[1])
  assert.ok(Math.min(...contact) <= 2 && Math.max(...contact) >= 5,
    'the entire contact interval on the larger box stays square')
  assert.ok(points.some(([x, , z]) => x === -4 && z > -2 && z < 0),
    'the broad exposed edge curves inward')
  assert.ok(points.some(([x, , z], i) => x < -3 && z < -3 &&
    batch.normals[i * 3] < -0.7 && batch.normals[i * 3 + 2] < -0.7),
    'the arc has an intermediate diagonal normal, beyond the flat chamfer')
  assert.ok(points.filter(([x]) => x >= 10).every(([, y]) => y <= 0.5 || y >= 0.75),
    'no geometry fills the gap between isolated steps')
})

test('clay shades a raised join without staining a flush seam', () => {
  function surface(height) {
    const batch = clayModel(emit => {
      emit(0, 0, 0, 8, 8, 8, '#ffffff')
      emit(8, 0, 0, 8, height, 8, '#ffffff')
    })
    const brightness = []
    for (let i = 0; i < batch.vCount; i += 3) {
      if (batch.vertices[i] <= 4 / unit && batch.vertices[i + 1] === 8 / unit &&
          batch.normals[i + 1] === 1) brightness.push(batch.colors[i])
    }
    assert.ok(brightness.length)
    return brightness
  }
  assert.ok(surface(8).every(value => value === 1))
  const raised = surface(12)
  assert.ok(Math.min(...raised) < 1)
  assert.equal(Math.max(...raised), 1)
})

test('clay programs share one filtered grain volume and leave the voxel material alone', () => {
  const base = new MeshLambertMaterial()
  function compile(simple) {
    const material = clayMaterial(base, { simple, world: !simple })
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
    material.onBeforeCompile(shader)
    return shader.uniforms.clayGrain.value
  }
  const grain = compile(false)
  assert.ok(grain.isData3DTexture && grain.generateMipmaps)
  assert.equal(compile(true), grain)
  assert.equal(compile(false), grain)
  assert.equal(base.onBeforeCompile, MeshLambertMaterial.prototype.onBeforeCompile)
})
