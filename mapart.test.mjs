import test from 'node:test'
import assert from 'node:assert/strict'
import { camera, overviewTransform } from './public/camera.js'
import { overviewBaseLayout, overviewBaseMatrix, renderWorldPreview, worldMap, worldMapDetails, worldOverlay } from './public/mapart.js'
import { drawLight } from './public/light-ui.js'
import { mapAt, discoveryStage, routeRevision } from './public/world.js'
import { sectorTerrainMatches } from './public/scene.js'
import { ruinFootprint } from './public/expedition.js'
import { fresh } from './public/game.js'
import { freshGreatwood, freshThreeWatches } from './public/state.js'
import { rules } from './public/config.js'
import { W, H, FIELD_H } from './public/world.js'

function makeCanvas() {
  const counts = {}
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }
  const target = {
    fillStyle: '', strokeStyle: '', globalAlpha: 1, font: '', lineWidth: 1,
    textAlign: '', textBaseline: '', lineJoin: '', imageSmoothingEnabled: true,
  }
  const methods = new Set([
    'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'fillRect', 'clearRect',
    'save', 'restore', 'drawImage', 'resetTransform', 'setTransform', 'translate',
    'scale', 'arcTo', 'arc', 'stroke', 'strokeText', 'fillText', 'clip', 'rect',
  ])
  const ctx = new Proxy(target, {
    get(t, key) {
      if (key in t) return t[key]
      if (key === 'createRadialGradient' || key === 'createLinearGradient')
        return () => ({ addColorStop() {} })
      if (key === 'measureText') return text => ({ width: String(text).length * 6 })
      if (key === 'moveTo' || key === 'lineTo') return (x, y) => {
        counts[key] = (counts[key] ?? 0) + 1
        if (Number.isFinite(x) && Number.isFinite(y)) {
          bounds.minX = Math.min(bounds.minX, x)
          bounds.maxX = Math.max(bounds.maxX, x)
          bounds.minY = Math.min(bounds.minY, y)
          bounds.maxY = Math.max(bounds.maxY, y)
        }
      }
      if (typeof key === 'string' && methods.has(key)) {
        return () => {
          counts[key] = (counts[key] ?? 0) + 1
        }
      }
      return undefined
    },
    set(t, key, value) {
      t[key] = value
      return true
    },
  })
  return {
    width: 0, height: 0, hidden: false,
    style: {},
    counts,
    bounds,
    getContext: () => ctx,
  }
}

function fakeDocument() {
  const overviewBase = makeCanvas()
  overviewBase.width = 1280
  overviewBase.height = 800
  const baseCanvases = []
  const document = {
    createElement() {
      const canvas = makeCanvas()
      baseCanvases.push(canvas)
      return canvas
    },
    getElementById(id) {
      return id === 'overviewBase' ? overviewBase : null
    },
  }
  globalThis.document = document
  return { document, overviewBase, baseCanvases }
}

function applyMatrix(m, x, y) {
  const X = m[0] * x + m[4] * y + m[12]
  const Y = m[1] * x + m[5] * y + m[13]
  const W = m[3] * x + m[7] * y + m[15]
  return [X / W, Y / W]
}

function setupView(w = 1280, h = 800) {
  const g = fresh('journey', 1, 42)
  const view = camera(w, h)
  view.setFrontier(3)
  view.rotate(-0.45, 0.85)
  view.focus(30, 10)
  view.zoom(view.tacticalFit() * 0.9)
  return { g, view }
}

test('overview base layout and matrix project exactly through the camera', () => {
  const g = fresh('journey', 1, 42)
  g.frontier = 3
  g.width = 3 * W
  g.blocks = [3, 2, 1]
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const view = camera(w, h)
    view.setFrontier(3)
    view.rotate(-0.52, 0.87)
    view.focus(28, 10)
    view.zoom(view.tacticalFit() * 0.9)
    const layout = overviewBaseLayout(g, view)
    const t = overviewTransform(view)
    for (const [u, v] of [[0, 0], [10.3, 4.7], [g.width - 1, H - 1]]) {
      const fx = layout.flat.fx0 + layout.flat.fxU * u + layout.flat.fxV * v
      const fy = layout.flat.fy0 + layout.flat.fyU * u + layout.flat.fyV * v
      const sx = (fx - layout.minX) * layout.scale
      const sy = (fy - layout.minY) * layout.scale
      const projected = applyMatrix(overviewBaseMatrix(layout, view), sx, sy)
      const expected = t.point(u, v)
      assert.ok(Math.hypot(projected[0] - expected[0], projected[1] - expected[1]) < 1e-6)
    }
    // A base painted at another orientation still maps its ground plane exactly
    // while the camera rotates, until the idle rebuild swaps in fresh faces.
    const oldView = camera(w, h)
    oldView.setFrontier(3)
    oldView.rotate(0.4, 0.6)
    oldView.focus(22, 9)
    oldView.zoom(oldView.tacticalFit() * 0.8)
    const oldLayout = overviewBaseLayout(g, oldView)
    for (const [u, v] of [[0, 0], [10.3, 4.7], [g.width - 1, H - 1]]) {
      const fx = oldLayout.flat.fx0 + oldLayout.flat.fxU * u + oldLayout.flat.fxV * v
      const fy = oldLayout.flat.fy0 + oldLayout.flat.fyU * u + oldLayout.flat.fyV * v
      const sx = (fx - oldLayout.minX) * oldLayout.scale
      const sy = (fy - oldLayout.minY) * oldLayout.scale
      const projected = applyMatrix(overviewBaseMatrix(oldLayout, view), sx, sy)
      const expected = t.point(u, v)
      assert.ok(Math.hypot(projected[0] - expected[0], projected[1] - expected[1]) < 1e-6)
    }
  }
})

test('world overview reuses its static base across pan, zoom, towers, plans and explored markers', () => {
  const { overviewBase, baseCanvases } = fakeDocument()
  const { g, view } = setupView()
  const overview = makeCanvas()
  overview.width = view.w
  overview.height = view.h
  const map = makeCanvas()
  map.width = view.w
  map.height = view.h

  worldMap(overview, g, view)
  const base = baseCanvases[0]
  assert.ok(base, 'renders an offscreen orthographic base')
  assert.equal(base.counts.clearRect, 1)
  assert.equal(overviewBase.counts.clearRect, 1)
  const transform = overviewBase.style.transform
  assert.ok(transform.startsWith('matrix3d('))
  assert.equal(overviewBase.hidden, false)

  view.focus(40, 11)
  view.zoom(view.tacticalFit() * 0.7)
  worldMap(overview, g, view)
  worldMap(overview, g, view)
  assert.equal(base.counts.clearRect, 1, 'pan and zoom only update the transform')
  assert.equal(overviewBase.counts.clearRect, 1)
  assert.notEqual(overviewBase.style.transform, transform)

  g.towers.push({ i: 10 * W + 20, type: rules.towers[0].type ?? 0, level: 1 })
  g.party.push({
    active: true, respawn: 0, type: -1, player: 1,
    orders: [{ kind: 'build', planned: true, i: 10 * W + 22, type: rules.towers[0].type ?? 0 }],
  })
  const detailsBefore = map.counts.fill ?? 0
  worldMap(overview, g, view)
  worldMapDetails(map, g, view, 1)
  assert.equal(base.counts.clearRect, 1, 'towers and ghost plans are overlay details')
  assert.equal(overviewBase.counts.clearRect, 1)
  assert.ok((map.counts.fill ?? 0) > detailsBefore)

  g.exploration.explored[1] = 'f'.repeat(Math.ceil(W * FIELD_H / 4))
  worldMap(overview, g, view)
  assert.equal(base.counts.clearRect, 1, 'explored trails do not rebuild the static base')
  assert.equal(overviewBase.counts.clearRect, 2, 'explored trails refresh only the trail and base composite')
})

test('world overview rebuilds its static base when the world revision changes', () => {
  const { baseCanvases } = fakeDocument()
  const { g, view } = setupView()
  const overview = makeCanvas()
  overview.width = view.w
  overview.height = view.h
  worldMap(overview, g, view)
  const base = baseCanvases[0]
  assert.equal(base.counts.clearRect, 1)
  g.seed = (g.seed + 1) >>> 0
  worldMap(overview, g, view)
  assert.equal(base.counts.clearRect, 2)
})

test('world overlay labels controllers while zoomed out', () => {
  const { g, view } = setupView()
  const hero = { active: true, respawn: 0, type: -1, player: 1, a: 30, b: 10 }
  const ranger = { active: true, respawn: 0, type: 'ranger', player: 2, a: 31, b: 10 }
  g.hero = hero
  g.party = [hero, ranger]
  g.run = { roster: [{ seat: 1, name: 'Mira' }, { seat: 2, name: 'Tomas' }] }
  const overlay = makeCanvas()
  overlay.width = view.w
  overlay.height = view.h
  assert.doesNotThrow(() => worldOverlay(overlay, g, view, { alpha: 1 }))
  assert.ok((overlay.counts.fillText ?? 0) >= 2)
  assert.ok((overlay.counts.strokeText ?? 0) >= 2)
})

test('shallow overview falls back to band projection when base corners cross the camera plane', () => {
  const { overviewBase } = fakeDocument()
  const g = fresh('journey', 1, 42)
  g.frontier = 3
  g.width = 3 * W
  g.blocks = [3, 2, 1]
  const view = camera(1280, 800)
  view.setFrontier(3)
  view.rotate(0, Math.PI / 9)
  view.focus(0, 0)
  view.zoom(view.fitScale() * 1.65)
  const overview = makeCanvas()
  overview.width = 1280
  overview.height = 800
  worldMap(overview, g, view)
  assert.equal(overviewBase.hidden, true)
  assert.ok((overview.counts.drawImage ?? 0) > 0)
})

test('world preview renders lo-fi overview snapshots for normal and Greatwood worlds', () => {
  for (const g of [
    fresh('endless', 1, 7, 'normal', undefined, 'mosswood-pass'),
    freshGreatwood(7),
  ]) {
    const canvas = makeCanvas()
    renderWorldPreview(canvas, g, { width: 640, height: 360 })
    assert.equal(canvas.width, 640)
    assert.equal(canvas.height, 360)
    assert.ok((canvas.counts.fillRect ?? 0) > 0)
    assert.ok((canvas.counts.fill ?? 0) > 100)
  }
})

test('world preview draws the full board for large forest maps', () => {
  for (const g of [freshGreatwood(7), freshThreeWatches(7, 'normal', 'endless')]) {
    const canvas = makeCanvas()
    renderWorldPreview(canvas, g, { width: 640, height: 360 })
    assert.ok(canvas.bounds.minY < 64, 'map reaches the top margin')
    assert.ok(canvas.bounds.maxY > 300, 'map reaches the bottom margin')
  }
})

test('cached sector terrain depends only on its map inputs', () => {
  const g = fresh('journey', 1, 42)
  const area = g.area, mapDepth = 1, width = W
  const savedLane = g.savedLanes?.[1] ?? null
  const group = {
    area, mapDepth, seed: g.seed, routeVersion: routeRevision(g), width,
    discovered: discoveryStage(g),
    savedLane: savedLane ? savedLane.slice() : null,
    footprint: ruinFootprint(g, mapDepth),
  }
  assert.equal(sectorTerrainMatches(group, g, area, mapDepth, width, savedLane), true)
  g.towers.push({ i: 10 * W + 4, type: 0, level: 1 })
  g.exploration.explored[1] = 'f'.repeat(Math.ceil(W * FIELD_H / 4))
  assert.equal(sectorTerrainMatches(group, g, area, mapDepth, width, savedLane), true)
  assert.equal(sectorTerrainMatches(group, g, area, mapDepth, W * 2, savedLane), false)
  const lane = [0, 1, 2]
  assert.equal(sectorTerrainMatches(group, g, area, mapDepth, width, lane), false)
  g.mode = 'endless'
  g.standalone = undefined
  assert.equal(sectorTerrainMatches(group, g, area, mapDepth, width, savedLane), false)
})

test('voxel batch geometry is deterministic and uses compact typed attributes', async () => {
  const { Batch } = await import('./public/voxels.js')
  const build = () => {
    const batch = new Batch()
    const box = batch.at(3, 4)
    box(0, 0, 0, 32, 32, 32, '#779e46')
    box(1, 32, 2, 16, 8, 16, '#204337', x => 0.7 + x / 10)
    return batch.geometry()
  }
  const a = build(), b = build()
  assert.ok(a.attributes.position.array instanceof Float32Array)
  assert.ok(a.attributes.color.array instanceof Float32Array)
  assert.ok(a.index.array instanceof Uint32Array)
  assert.deepEqual(a.attributes.position.array, b.attributes.position.array)
  assert.deepEqual(a.attributes.normal.array, b.attributes.normal.array)
  assert.deepEqual(a.attributes.color.array, b.attributes.color.array)
  assert.deepEqual(a.index.array, b.index.array)
  a.dispose()
  b.dispose()
})

test('Deep Wood road overlays project every entry, including the middle road on the centre tile', () => {
  for (const id of ['three-watches', 'forked-path', 'ironwood', 'gathering-storm']) {
    const g = fresh('journey', 1, 7, 'normal', undefined, id)
    const points = []
    const view = { project(a, b) { points.push([a, b]); return [a, b] } }
    drawLight(makeCanvas().getContext(), g, view, () => {}, 1)
    assert.deepEqual(points.slice(0, 3), mapAt(g, 0).entries.map(({ a, b }) => [a, b]), id)
  }
})
