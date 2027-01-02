import test from 'node:test'
import assert from 'node:assert/strict'
import { W, H, START, END } from './public/game.js'
import { regionX, WOODS, fieldCell, boardRow, boardTiles, worldCell, localTile, globalTile, position } from './public/world.js'
import {
  localView, center, surfaceCenter, tile, camera, width, height, project, ground, pickEnemy, heroPlates,
  minimapTransform, localMinimapTransform, minimapFocus, worldRegion, overviewMargin, minimapTilt,
  overviewTransform, overviewZoomMin, CAMERA_VIEW_STORAGE, MINIMAP_VIEW_STORAGE,
  applyCameraView, cameraScope, captureCameraView, captureMinimapView, normalizeCameraView,
  normalizeMinimapView, readCameraView, readMinimapView, writeCameraView, writeMinimapView,
} from './public/camera.js'

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key),
  }
}

test('all tile centers and inner diamond edges pick the right tile', () => {
  for (let i = 0; i < W * H; i++) {
    const [a, b] = center(i)
    for (const [dx, dy] of [
      [0, 0],
      [23, 0],
      [-23, 0],
      [0, 11],
      [0, -11],
    ])
      assert.equal(tile(a + dx, b + dy), i)
  }
  assert.equal(tile(0, 0), null)
  assert.equal(tile(width, height), null)
})
test('scrolling preserves the tile under the cursor and cameras are independent', () => {
  const a = camera(1280, 800),
    b = camera(1280, 800)
  a.move(...a.center(START + 7))
  const point = a.ground(...a.world(500, 350))
  a.zoom(3, 500, 350)
  const after = a.ground(...a.world(500, 350))
  assert.ok(Math.hypot(after[0] - point[0], after[1] - point[1]) < 1e-10)
  a.move(...a.center(END))
  assert.equal(a.tile(...a.world(640, 400)), END)
  assert.deepEqual(b.world(640, 400), [width / 2, height / 2])
})
test('fit shows every projected corner at desktop sizes', () => {
  for (const [w, h] of [
    [1280, 800],
    [1024, 640],
  ]) {
    const view = camera(w, h)
    for (const angle of [0, -Math.PI / 4, 1.33]) {
      view.rotate(angle)
      view.zoom(view.fitScale())
      for (const u of [-0.5, W - 0.5]) for (const v of [-0.5, H - 0.5]) {
        const [a, b] = view.project(u, v)
        assert.ok(Math.abs(a - view.a) * view.z <= w / 2)
        assert.ok(Math.abs(b - view.b) * view.z <= h / 2)
      }
    }
  }
})

test('fractional cursor projection and enemy picking follow ground and airborne models', () => {
  const enemy = { a: 6.25, b: 10.125, type: 'raider', z: 1 }
  const [a, b] = project(enemy.a, enemy.b)
  assert.deepEqual(ground(a, b), [enemy.a, enemy.b])
  assert.equal(pickEnemy([enemy], [a, b - 38], 2), enemy)
  assert.equal(pickEnemy([enemy], [a, b], 2), undefined)
})

test('stacked hero plates stay separate and the enemy bar is targetable at any zoom', () => {
  const hero = { active: true, type: 0, a: 6, b: 10 }
  const rook = { a: 6.1, b: 10, type: 'champion' }
  for (const z of [0.5, 2, 5]) {
    const [first, second] = heroPlates([rook], hero, z)
    assert.ok((first.b - second.b) * z >= 27)
    assert.equal(pickEnemy([rook], [first.a + 40 / z, first.b - 4 / z], z, hero), rook)
  }
})

test('hero plates include active riflemen with teal health bars', () => {
  const ranger = { active: true, type: 'ranger', player: 2, team: 1, a: 8, b: 10, hp: 100 }
  const fallen = { active: true, type: 'ranger', player: 3, team: 0, a: 12, b: 10, respawn: 20 }
  const plates = heroPlates([], [ranger, fallen], 2, { width: W })
  assert.equal(plates.length, 1)
  assert.equal(plates[0].u, ranger)
  assert.equal(plates[0].max, 100)
  assert.equal(plates[0].color, '#69ffe0')
})

test('raised ravine banks and the road pick their visible tile centers', () => {
  for (let col = 0; col < W; col++) for (let row = 6; row <= 14; row++) {
    const i = row * W + col
    assert.equal(tile(...surfaceCenter(i, 'ravine'), 'ravine'), i)
  }
})

test('rotation preserves the camera focus and zoom while moving enemy hit targets', () => {
  const view = camera(1280, 800)
  view.move(...view.project(7.25, 9.5))
  const unit = { a: 10, b: 12, type: 'raider', z: 1 }
  for (const angle of [0.7, -Math.PI / 2, 2 * Math.PI]) {
    view.rotate(angle)
    const [u, v] = view.ground(...view.world(640, 400))
    assert.ok(Math.hypot(u - 7.25, v - 9.5) < 1e-10)
    assert.equal(view.z, 2)
    const [a, b] = view.project(unit.a, unit.b)
    assert.equal(pickEnemy([unit], [a, b - 38], view.z, null, 'forest', view), unit)
  }
})

test('vertical tilt clamps at both limits and preserves focus and zoom', () => {
  const view = camera(1280, 800)
  view.move(...view.project(7.25, 9.5))
  for (const [degrees, expected] of [[-90, 20], [60, 60], [100, 80]]) {
    view.rotate(0.7, degrees * Math.PI / 180)
    assert.ok(Math.abs(view.tilt * 180 / Math.PI - expected) < 1e-10)
    const [u, v] = view.ground(...view.world(640, 400))
    assert.ok(Math.hypot(u - 7.25, v - 9.5) < 1e-10)
    assert.equal(view.z, 2)
  }
})

test('parallel tile edges converge toward the far end of the board', () => {
  const view = camera(1280, 800)
  view.rotate(-Math.PI / 4)
  const span = (row) => view.project(16, row)[0] - view.project(15, row)[0]
  assert.ok(span(2) < span(10) && span(10) < span(18))
  const point = view.ground(...view.world(500, 320))
  view.anchor(point, 640, 450)
  const [a, b] = view.project(...point)
  assert.ok(Math.hypot(a - view.a, b - view.b - 50 / view.z) < 1e-9)
})

test('journey panning, drag and rotation keep the same world point across a growing map', () => {
  const view = camera(1280, 800)
  view.setFrontier(35)
  view.focus(-10000, 10)
  assert.equal(view.window().center, 35)
  view.focus(10000, 10)
  assert.equal(view.window().center, 1)
  view.focus(regionX(11, 35) + 2.4, 9.2)
  view.rotate(-0.74, 0.9)
  view.zoom(1.7, 720, 340)
  const point = view.ground(...view.world(720, 340))
  assert.equal(view.region(point[0]), 11)
  const before = [view.a, view.b]
  for (const depth of [3, 4, 11, 12]) {
    const local = localView(view, regionX(depth, 35))
    const [u, v] = local.ground(...view.world(720, 340))
    assert.ok(Math.hypot(u + regionX(depth, 35) - point[0], v - point[1]) < 1e-8)
  }
  assert.deepEqual([view.a, view.b], before)
  const [a, b] = view.ground(...view.world(720, 340))
  assert.ok(Math.hypot(a - point[0], b - point[1]) < 1e-8)
  view.anchor([a, b], 380, 410)
  const [u, v] = view.ground(...view.world(380, 410))
  assert.ok(Math.hypot(a - u, b - v) < 1e-8)
  assert.equal(view.region(u), 11)
  view.setFrontier(1)
  assert.equal(view.window().center, 1)
})

test('minimap shows the whole current world and follows the player between revealed worlds', () => {
  const forest = { width: W, mode: 'forest', area: 'forest', depth: 1 }
  const full = localMinimapTransform(forest, 480, 240, [2, 2])
  for (const [u, v] of [[-0.5, -0.5], [W - 0.5, -0.5], [-0.5, H - 0.5], [W - 0.5, H - 0.5]]) {
    const [a, b] = full.point(u, v)
    assert.ok(a >= 8 - 1e-6 && a <= 472 + 1e-6)
    assert.ok(b >= 8 - 1e-6 && b <= 232 + 1e-6)
    const [wu, wv] = full.toWorld(a, b)
    assert.ok(Math.hypot(wu - u, wv - v) < 1e-9)
  }
  const otherFocus = localMinimapTransform(forest, 480, 240, [28, 18])
  assert.deepEqual([otherFocus.scale, otherFocus.ox, otherFocus.oy], [full.scale, full.ox, full.oy])
  const journey = { width: 3 * W, mode: 'journey', frontier: 3, area: 'ravine', seed: 7 }
  assert.deepEqual(worldRegion(journey, [5, 10]), { x: 0, width: W, depth: 3, area: 'ravine', current: true })
  const middle = localMinimapTransform(journey, 480, 240, [W + 5, 10])
  assert.deepEqual(middle.region, { x: W, width: W, depth: 2, area: 'forest', current: false })
  for (const [u, v] of [[W - 0.5, -0.5], [2 * W - 0.5, -0.5], [W - 0.5, H - 0.5], [2 * W - 0.5, H - 0.5]]) {
    const [a, b] = middle.point(u, v)
    assert.ok(a >= 8 - 1e-6 && a <= 472 + 1e-6)
    assert.ok(b >= 8 - 1e-6 && b <= 232 + 1e-6)
  }
  const camp = { width: 2 * W, mode: 'camp', area: 'camp', depth: 1, blocks: [1, 1] }
  const wide = localMinimapTransform(camp, 480, 240, [40, 10])
  assert.deepEqual(wide.region, { x: 0, width: 2 * W, depth: 1, area: 'camp', current: true })
  for (const [u, v] of [[-0.5, -0.5], [2 * W - 0.5, -0.5], [-0.5, H - 0.5], [2 * W - 0.5, H - 0.5]]) {
    const [a, b] = wide.point(u, v)
    assert.ok(a >= 8 - 1e-6 && a <= 472 + 1e-6)
    assert.ok(b >= 8 - 1e-6 && b <= 232 + 1e-6)
  }
})
test('world overview fits the whole revealed map and minimap focus follows the hero or watcher camera', () => {
  const g = { width: 40 * W }
  const t = minimapTransform(g, 1200, 600, overviewMargin)
  for (const [u, v] of [[-0.5, -0.5], [g.width - 0.5, -0.5], [-0.5, H - 0.5], [g.width - 0.5, H - 0.5]]) {
    const [a, b] = t.point(u, v)
    assert.ok(a >= overviewMargin - 1e-6 && a <= 1200 - overviewMargin + 1e-6)
    assert.ok(b >= overviewMargin - 1e-6 && b <= 600 - overviewMargin + 1e-6)
    const [wu, wv] = t.toWorld(a, b)
    assert.ok(Math.hypot(wu - u, wv - v) < 1e-9)
  }
  const view = camera(1000, 700)
  view.focus(17, 8)
  assert.deepEqual(minimapFocus({ width: 3 * W, hero: { a: 5.5, b: 7.25 } }, view), [5.5, 7.25])
  assert.deepEqual(minimapFocus({ width: 3 * W, hero: {} }, view), [17, 8])
  assert.deepEqual(minimapFocus({ width: W, hero: null }), [15, 10])
})
test('minimap zoom, pan and rotation reuse the camera projection and overview margins support HUD insets', () => {
  const g = { width: W, mode: 'forest', area: 'forest', depth: 1 }
  const flatView = { angle: 0, tilt: minimapTilt, zoom: 1, panX: 0, panY: 0 }
  const base = localMinimapTransform(g, 480, 240, [15, 10], 8, flatView)
  const rotated = localMinimapTransform(g, 480, 240, [15, 10], 8, { ...flatView, angle: -0.6, tilt: 0.95, zoom: 1 })
  assert.notDeepEqual([rotated.scale, rotated.ox, rotated.oy], [base.scale, base.ox, base.oy])
  for (const [u, v] of [[-0.5, -0.5], [W - 0.5, -0.5], [-0.5, H - 0.5], [W - 0.5, H - 0.5]]) {
    const [a, b] = rotated.point(u, v)
    assert.ok(a >= 8 - 1e-6 && a <= 472 + 1e-6)
    assert.ok(b >= 8 - 1e-6 && b <= 232 + 1e-6)
    const [wu, wv] = rotated.toWorld(a, b)
    assert.ok(Math.hypot(wu - u, wv - v) < 1e-9)
  }
  const zoomed = localMinimapTransform(g, 480, 240, [15, 10], 8, { angle: 0, tilt: minimapTilt, zoom: 2, panX: 15, panY: -10 })
  assert.ok(Math.abs(zoomed.scale - base.scale * 2) < 1e-9)
  const [px, py] = zoomed.point(15, 10)
  const [bx, by] = base.point(15, 10)
  assert.ok(Math.hypot(px - (240 + 15), py - (120 - 10)) < 1e-9)
  assert.ok(Math.hypot(bx - 240, by - 120) < 1e-9)
  const [wu, wv] = zoomed.toWorld(px, py)
  assert.ok(Math.hypot(wu - 15, wv - 10) < 1e-9)
  const insets = { top: 100, right: 300, bottom: 50, left: 20 }
  const full = minimapTransform(g, 1200, 600, insets)
  for (const [u, v] of [[-0.5, -0.5], [W - 0.5, -0.5], [-0.5, H - 0.5], [W - 0.5, H - 0.5]]) {
    const [a, b] = full.point(u, v)
    assert.ok(a >= 20 - 1e-6 && a <= 900 + 1e-6)
    assert.ok(b >= 100 - 1e-6 && b <= 550 + 1e-6)
  }
})

test('fit frames every revealed journey sector after rotation', () => {
  for (const [w, h] of [[1280, 800], [390, 844]]) {
    const view = camera(w, h)
    view.setFrontier(4)
    view.focus((4 * W - 1) / 2, (H - 1) / 2)
    view.rotate(0.4, 0.9)
    view.zoom(view.fitScale())
    for (const u of [-0.5, 4 * W - 0.5]) for (const v of [-0.5, H - 0.5]) {
      const [a, b] = view.project(u, v)
      assert.ok(Math.abs(a - view.a) * view.z <= w / 2)
      assert.ok(Math.abs(b - view.b) * view.z <= h / 2)
    }
  }
})
test('the starting view stays fully tactical even on large displays', () => {
  for (const [w, h] of [[390, 844], [1280, 800], [2560, 1440], [3840, 2160]]) {
    const view = camera(w, h)
    assert.equal(view.overviewMix(), 0)
    assert.equal(view.mapMarkerAlpha(), 0)
    assert.equal(view.tacticalLabelAlpha(), 1)
    view.zoom(view.tacticalFit() * 1.7)
    assert.equal(view.overviewMix(), 0)
    assert.equal(view.mapMarkerAlpha(), 0)
  }
})
test('zooming out gradually fades the map, markers and labels and keeps the overview fit', () => {
  const view = camera(1280, 800)
  view.focus((W - 1) / 2, (H - 1) / 2)
  const fit = view.tacticalFit()
  assert.ok(fit > 0 && fit < 1)
  view.zoom(fit * 3)
  assert.equal(view.overviewMix(), 0)
  assert.equal(view.mapMarkerAlpha(), 0)
  assert.equal(view.tacticalLabelAlpha(), 1)
  view.zoom(fit * 1.4)
  assert.equal(view.overviewMix(), 0)
  assert.equal(view.mapMarkerAlpha(), 0)
  assert.equal(view.tacticalLabelAlpha(), 1)
  view.zoom(fit)
  assert.equal(view.overviewMix(), 0)
  assert.equal(view.mapMarkerAlpha(), 0)
  assert.equal(view.tacticalLabelAlpha(), 1)
  view.zoom(fit * 0.88)
  for (const alpha of [view.overviewMix(), view.mapMarkerAlpha(), view.tacticalLabelAlpha()])
    assert.ok(alpha > 0 && alpha < 1)
  view.zoom(fit * 0.72)
  assert.equal(view.overviewMix(), 1)
  assert.equal(view.mapMarkerAlpha(), 1)
  assert.equal(view.tacticalLabelAlpha(), 0)
  view.zoom(0.001)
  assert.ok(Math.abs(view.z - fit * overviewZoomMin) < 1e-9)
  const ratio = view.z / view.tacticalFit()
  view.rotate(0.6, 0.9)
  assert.ok(Math.abs(view.z / view.tacticalFit() - ratio) < 1e-9)
  assert.equal(view.overviewMix(), 1)
})
test('overview transform matches the main camera and keeps a local tile tangent', () => {
  const view = camera(1280, 800)
  view.setFrontier(4)
  view.focus(45, 10)
  view.rotate(-0.5, 0.85)
  view.zoom(view.tacticalFit() * 0.75)
  const t = overviewTransform(view)
  for (const [u, v] of [[0, 0], [10.3, 4.7], [4 * W - 1, H - 1]]) {
    const [a, b] = view.project(u, v)
    const expected = [view.w / 2 + (a - view.a) * view.z, view.h / 2 + (b - view.b) * view.z]
    assert.ok(Math.hypot(t.point(u, v)[0] - expected[0], t.point(u, v)[1] - expected[1]) < 1e-8)
    t.at(u, v)
    const basis = t.basis()
    const eps = 1e-4
    const plusU = t.point(u + eps, v), minusU = t.point(u - eps, v)
    const plusV = t.point(u, v + eps), minusV = t.point(u, v - eps)
    assert.ok(Math.abs(basis.duX - (plusU[0] - minusU[0]) / (2 * eps)) < 1e-4)
    assert.ok(Math.abs(basis.duY - (plusU[1] - minusU[1]) / (2 * eps)) < 1e-4)
    assert.ok(Math.abs(basis.dvX - (plusV[0] - minusV[0]) / (2 * eps)) < 1e-4)
    assert.ok(Math.abs(basis.dvY - (plusV[1] - minusV[1]) / (2 * eps)) < 1e-4)
    assert.ok(basis.dhY < 0)
  }
})

test('both sides of a Journey seam project to one line at every camera angle', () => {
  const view = camera(1280, 800)
  view.setFrontier(30)
  const left = localView(view, regionX(21, 30))
  const right = localView(view, regionX(20, 30))
  view.focus(regionX(20, 30) - 0.5, 10)
  for (const angle of [-1.4, -0.5, 0, 1.8]) {
    view.rotate(angle, 0.9)
    assert.deepEqual(left.project(W - 0.5, 10), right.project(-0.5, 10))
    assert.equal(left.tile(...left.project(W - 1, 10)), END)
    assert.equal(right.tile(...right.project(0, 10)), START)
    const bank = END - 2 * W
    assert.equal(left.tile(...left.surfaceCenter(bank, 'ravine'), 'ravine'), bank)
  }
})

test('forest camera follows and picks both outer trails at desktop sizes', () => {
  const g = { width: 2 * W, mode: 'journey', frontier: 2 }
  for (const [w, h] of [[1280, 720], [1024, 640]]) {
    const view = camera(w, h)
    view.setFrontier(2, WOODS)
    view.rotate(0.58, 0.95)
    const mini = localMinimapTransform(g, 480, 240, [10, 0])
    for (const b of [-WOODS, H - 1 + WOODS]) {
      view.focus(10, b)
      assert.equal(view.tile(view.a, view.b, g), fieldCell(10, b, g.width, g.height))
      assert.equal(view.tile(...view.project(W + 10, b), g), null)
      const [a, v] = mini.point(10, b)
      assert.ok(a >= 8 && a <= 472 && v >= 8 && v <= 232)
      const [u, row] = mini.toWorld(a, v)
      assert.ok(Math.hypot(u - 10, row - b) < 1e-8)
    }
  }
})

test('camera pose survives local storage with its scope, pan, rotation, tilt and zoom', () => {
  const view = camera(1280, 800)
  const g = {
    run: { id: 'run-1' }, seed: 7, mode: 'journey', area: 'ravine', world: 2,
    width: 3 * W, frontier: 3, depth: 3, branch: 'main', outing: null,
  }
  view.setFrontier(3)
  view.focus(42.25, 12.5)
  view.rotate(-0.72, 0.94)
  view.zoom(1.63)
  const scope = cameraScope(g)
  const pose = captureCameraView(view, scope)
  assert.equal(typeof scope, 'string')
  assert.ok(scope.includes('run-1'))
  const storage = memoryStorage()
  assert.equal(writeCameraView(storage, pose), true)
  assert.equal(storage.getItem(CAMERA_VIEW_STORAGE), JSON.stringify(pose))
  assert.deepEqual(readCameraView(storage), pose)
  const restored = camera(1280, 800)
  restored.setFrontier(3)
  assert.equal(applyCameraView(restored, readCameraView(storage)), true)
  const [u, v] = restored.ground(restored.a, restored.b)
  assert.ok(Math.hypot(u - 42.25, v - 12.5) < 1e-9)
  assert.ok(Math.abs(restored.angle + 0.72) < 1e-12)
  assert.ok(Math.abs(restored.tilt - 0.94) < 1e-12)
  assert.ok(Math.abs(restored.z - 1.63) < 1e-12)
  const captured = captureCameraView(restored, scope)
  for (const key of ['u', 'v', 'z', 'angle', 'tilt'])
    assert.ok(Math.abs(captured[key] - pose[key]) < 1e-9, key)
})

test('camera scope changes with the run and board but ignores live play state', () => {
  const base = {
    run: { id: 'run-1' }, seed: 7, mode: 'journey', area: 'ravine', world: 2,
    width: 3 * W, frontier: 3, depth: 3, branch: 'main', outing: null, phase: 'plan', wave: 1,
  }
  assert.equal(cameraScope(base), cameraScope({ ...base, phase: 'play', wave: 5, hero: { a: 12 } }))
  assert.notEqual(cameraScope(base), cameraScope({ ...base, run: { id: 'run-2' } }))
  assert.notEqual(cameraScope(base), cameraScope({ ...base, area: 'forest' }))
  assert.notEqual(cameraScope(base), cameraScope({ ...base, frontier: 4, width: 4 * W }))
})

test('camera storage ignores corrupt data and clamps restored tilt, zoom and focus', () => {
  const storage = memoryStorage({ [CAMERA_VIEW_STORAGE]: '{bad json' })
  assert.equal(readCameraView(storage), null)
  storage.setItem(CAMERA_VIEW_STORAGE, JSON.stringify({ u: 'x', v: 1, z: 2, angle: 0, tilt: 1 }))
  assert.equal(readCameraView(storage), null)
  assert.equal(normalizeCameraView({ u: 1, v: 1, z: 0, angle: 0, tilt: 1 }), null)
  const blocked = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  assert.equal(readCameraView(blocked), null)
  assert.equal(writeCameraView(blocked, { u: 1, v: 1, z: 2, angle: 0, tilt: 1 }), false)
  const view = camera(1280, 800)
  view.setFrontier(1)
  assert.equal(applyCameraView(view, { scope: 'x', u: 999, v: -999, z: 999, angle: 0.3, tilt: 99 }), true)
  assert.ok(Math.abs(view.tilt - 4 * Math.PI / 9) < 1e-12)
  assert.ok(Math.abs(view.z - 5) < 1e-12)
  const [u, v] = view.ground(view.a, view.b)
  assert.ok(u <= W - 1 + 1e-9 && u >= -1e-9)
  assert.ok(v <= H - 1 + 1e-9 && v >= -1e-9)
  assert.equal(applyCameraView(view, { u: 10, v: 10, z: 0.0001, angle: 0, tilt: 0 }), true)
  assert.ok(Math.abs(view.tilt - Math.PI / 9) < 1e-12)
  assert.ok(Math.abs(view.z - view.tacticalFit() * overviewZoomMin) < 1e-9)
})

test('minimap view persists rotation, tilt, zoom, pan and region identity locally', () => {
  const storage = memoryStorage()
  const saved = {
    angle: -0.6, tilt: 0.95, zoom: 2, panX: 15, panY: -10, regionKey: 'forest|1|7|1|1|1|0|W',
  }
  assert.equal(writeMinimapView(storage, saved), true)
  assert.equal(storage.getItem(MINIMAP_VIEW_STORAGE), JSON.stringify(saved))
  assert.deepEqual(readMinimapView(storage), saved)
  assert.deepEqual(captureMinimapView(saved), saved)
  const empty = memoryStorage({ [MINIMAP_VIEW_STORAGE]: '{bad json' })
  assert.deepEqual(readMinimapView(empty), {
    angle: 0, tilt: minimapTilt, zoom: 1, panX: 0, panY: 0,
  })
  const blocked = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  assert.deepEqual(readMinimapView(blocked), {
    angle: 0, tilt: minimapTilt, zoom: 1, panX: 0, panY: 0,
  })
  assert.equal(writeMinimapView(blocked, saved), false)
  const clamped = normalizeMinimapView({ angle: 0.2, tilt: -5, zoom: 99, panX: 4, panY: 5, regionKey: 'x' })
  assert.deepEqual(clamped, { angle: 0.2, tilt: Math.PI / 9, zoom: 4, panX: 4, panY: 5, regionKey: 'x' })
  const flat = normalizeMinimapView({ angle: 0.2, tilt: 99, zoom: 0.1, panX: 4, panY: 5 })
  assert.deepEqual(flat, { angle: 0.2, tilt: 4 * Math.PI / 9, zoom: 1, panX: 0, panY: 0 })
})

test('guided focus eases the pan and zoom together and yields to manual controls', () => {
  const view = camera(1280, 800)
  const pose = () => [view.a, view.b, view.z]
  view.focus(10, 5)
  const start = pose()
  view.guideTo(20, 10, 3, 10)
  assert.ok(view.advanceGuide(100))
  assert.deepEqual(pose(), start)
  assert.ok(view.advanceGuide(400))
  assert.ok(view.z > 2 && view.z < 3)
  const [a, b] = view.flat(20, 10)
  const fraction = view.z - 2
  assert.ok(Math.abs((view.a - start[0]) / (a - start[0]) - fraction) < 1e-8)
  assert.equal(view.advanceGuide(1600), false)
  assert.deepEqual(pose(), [a, b - 10, 3])
  for (const control of [() => view.focus(7, 8), () => view.zoom(2), () => view.rotate(1)]) {
    view.guideTo(12, 4, 3)
    view.advanceGuide(2000)
    control()
    const manual = pose()
    assert.equal(view.advanceGuide(4000), false)
    assert.deepEqual(pose(), manual)
  }
  view.guideTo(15, 7, 2)
  assert.equal(view.advanceGuide(5000, true), false)
  assert.deepEqual(pose(), [...view.flat(15, 7), 2])
})

test('same-width rectangles pick and project their own edges regardless of theme', () => {
  const view = camera(1280, 720)
  for (const height of [H, 54, 117]) {
    const g = { width: 47, height, area: 'grassland', mode: 'journey', frontier: 1 }
    view.setFrontier(g.width / W, 0, height)
    view.rotate(0.58, 0.95)
    const mini = localMinimapTransform(g, 480, 240)
    assert.equal(mini.region.width, g.width)
    assert.equal(mini.region.area, g.area)
    assert.equal(boardTiles(g), g.width * height)
    for (const row of [0, height - 1]) for (const col of [0, g.width - 1]) {
      const i = row * g.width + col
      assert.equal(boardRow(g, i), row)
      assert.equal(localTile(g, i), i)
      assert.equal(globalTile(g, i), i)
      assert.equal(worldCell(g, col, row), i)
      view.focus(col, row)
      assert.equal(view.tile(...view.surfaceCenter(i, g), g), i)
      const [a, b] = mini.point(col, row)
      assert.ok(a >= 0 && a < 480 && b >= 0 && b < 240)
      assert.equal(worldCell(g, ...mini.toWorld(a, b)), i)
    }
    const last = boardTiles(g) - 1
    assert.deepEqual(position({ i: last - g.width, to: last, p: 0.5 }, g), [46, height - 1.5])
    assert.equal(worldCell(g, 0, -1), null)
    assert.equal(worldCell(g, 0, height), null)
    assert.equal(worldCell(g, g.width, 0), null)
  }
})
