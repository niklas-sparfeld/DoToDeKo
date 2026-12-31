import * as T from './vendor/three.module.min.js'
import { Batch, setClayEdges, unit } from './voxels.js'
import { pine } from './land-models.js'
import { miniature } from './campaign-miniatures.js'

// Orthographic relief. Labels use the same local coordinates as the painted
// bases, so browser hit testing works at any camera scale.
const grid = {
  ravine: [-24, -6],
  'mosswood-pass': [-16, -11],
  'old-foundry': [-14, -2],
  'sunken-road': [-7, -9],
  timberwatch: [-1, -3],
  'rime-cut': [1, -17],
  halyards: [10, -19],
  'ferry-bell': [12, -10],
  'lamp-house': [20, -15],
  'blind-end': [23, -6],
  'timberwatch-roads': [18, -2],
  greatwood: [13, 2],
  'three-watches': [23, 5],
  'forked-path': [14, 13],
  ironwood: [16, 23],
  'gathering-storm': [6, 24],
  maul: [-13, 8],
  endless: [-12, 19],
  sprengplatz: [-3, 16],
  feldstellung: [5, 7],
}
export const width = 2180,
  height = 1430

// North stays fixed. Invert the camera projection at ground level so the DOM
// labels and the relief share a single pan, zoom and reveal transform.
const yaw = -0.46,
  pitch = 0.72
const sin = Math.sin(yaw),
  cos = Math.cos(yaw),
  depth = Math.sin(pitch)
const tile = 32
function project([x, z]) {
  return [width / 2 + x * cos - z * sin, height / 2 + (x * sin + z * cos) * depth]
}
const center = id => grid[id].map(n => n * tile)
export const sites = Object.fromEntries(Object.keys(grid).map(id => [id, project(center(id))]))

// Pick the elbow that keeps successive roads clear of each other.
const zFirst = new Set(['mosswood-pass', 'rime-cut', 'ferry-bell',
  'greatwood', 'forked-path', 'sprengplatz'])
export function roadPath({ from, to }) {
  const [x, z] = center(from), [a, b] = center(to)
  const bends = to === 'endless' ? [[x, 3 * tile], [-8 * tile, 3 * tile], [-8 * tile, b]]
    : to === 'maul' ? [[x, 0], [a, 0]]
    : to === 'timberwatch' ? [[-4 * tile, z], [-4 * tile, b]]
    : [zFirst.has(to) ? [x, b] : [a, z]]
  const points = [[x, z], ...bends, [a, b]]
  const path = [[x, z]]
  function line(u, v) {
    const [p, q] = path.at(-1)
    const count = Math.ceil(Math.hypot(u - p, v - q) / 8)
    for (let i = 1; i <= count; i++) path.push([p + (u - p) * i / count, q + (v - q) * i / count])
  }
  bends.forEach(([u, v], i) => {
    const [p, q] = points[i], [m, n] = points[i + 2]
    const r = Math.min(3 * tile, Math.hypot(p - u, q - v) / (i ? 2 : 1),
      Math.hypot(m - u, n - v) / (i + 1 < bends.length ? 2 : 1))
    const dx = Math.sign(p - u) * r, dz = Math.sign(q - v) * r
    const ex = Math.sign(m - u) * r, ez = Math.sign(n - v) * r
    line(u + dx, v + dz)
    const count = Math.ceil(Math.PI * r / 16)
    for (let j = 1; j <= count; j++) {
      const angle = j * Math.PI / (2 * count)
      const h = 1 - Math.sin(angle), k = 1 - Math.cos(angle)
      path.push([u + dx * h + ex * k, v + dz * h + ez * k])
    }
  })
  line(a, b)
  return path
}

export function relief(roads, entries, hidden = new Set()) {
  const batch = new Batch({ foliage: true })
  let seed
  const rand = (n) => Math.floor(((seed = (seed * 16807) % 2147483647) / 2147483647) * n)
  const centers = entries.map((e) => center(e.id))
  const trail = []
  for (const { from, to, kind, state } of roads) {
    const path = roadPath({ from, to })
    for (const [i, [u, v]] of path.entries()) {
      trail.push([u, v])
      batch.box(u, -13, v, 25, 16 + (i % 2), 25, '#87562f')
      batch.box(u, 4, v, 19, 2 + (i % 2), 19, kind === 'optional' ? '#ef975a' : '#ffda86')
      if (!(i % 2)) batch.box(u, 7, v, 7, 2, 7, state === 'completed' ? '#fffcd2' : '#99562d')
    }
  }
  const revealed = entries.some((e) => e.optional)
  for (let x = -1504; x <= 1504; x += tile)
    for (let z = -1504; z <= 1504; z += tile) {
      const u = width / 2 + x * cos - z * sin,
        v = height / 2 + (x * sin + z * cos) * depth
      if (u < -40 || u > width + 40 || v < -30 || v > height + 180) continue
      // A reveal must not reshuffle scenery outside the newly opened roads.
      seed = 25 + (x + 1504) * 3072 + z + 1504
      const site = centers.some(([a, b]) => (x - a) ** 2 + (z - b) ** 2 < 116 ** 2)
      const path = trail.some(([a, b]) => (x - a) ** 2 + (z - b) ** 2 < 54 ** 2)
      const river = Math.abs(u - 555 - 52 * Math.sin((v - 420) / 95) - 13 * Math.sin(v / 39))
      const noise = Math.sin(x / 90) + Math.cos(z / 107) + Math.cos((x + z) / 64)
      const snow = v < 377 + noise * 36
      const ridge = u < 158 || v < 114 || (v < 335 && u < 728)
      const wood = u > 1420 + noise * 92
      const cover = 356 + noise * 37 - Math.hypot((u - 1080) * 0.86, v - 1130)
      const mist = !revealed && !site && !path && cover > 0
      if (river < 38) {
        batch.box(x, -40, z, tile, 29, tile, '#32899a', 0.85 + rand(24) / 100)
        if (rand(3) === 0) batch.box(x, -11, z, 3, 1, 15, '#81caca')
        continue
      }
      const bank = river < 68
      const h = site || path ? 0 : bank ? -5 : Math.max(0, Math.round(noise + 0.6)) * 5
      let color = noise > 1 ? '#93ab55' : '#829b4d'
      if (mist) color = '#b5c9c6'
      else if (bank) color = '#cfaf76'
      else if (snow) color = '#c1d9df'
      else if (ridge) color = '#757865'
      else if (wood) color = '#568055'
      else if (v > 914 + noise * 56) color = '#c19859'
      batch.box(x, -40, z, tile, h + 40, tile, color, 0.9 + rand(15) / 100)
      if (site || path) continue
      if (mist) {
        const drift = Math.min(1, cover / 160)
        batch.box(
          x,
          h,
          z,
          tile,
          2 + drift * (35 + noise * 9 + rand(8)),
          tile,
          drift < 0.3 ? '#91b5ab' : drift < 0.7 ? '#b1ccca' : '#cddedd',
        )
      } else if (ridge && !bank) {
        const peak = 42 + rand(60) + noise * 14
        batch.box(x, h, z, tile, peak, tile, '#66717a')
        batch.box(x, h + peak, z, tile, 10, tile, snow ? '#f5ffff' : '#a5997d')
      } else if (!bank && rand(100) < (wood ? 32 : 12) + noise * 7) {
        const s = 0.36 + rand(34) / 100
        const span = s * 1.55
        pine(
          (a, y, c, w, l, d, tint, shade, meta) =>
            batch.box(
              x + a * s,
              h + y * s,
              z + c * s,
              w * span,
              l * s,
              d * span,
              snow && y > 65 ? '#e5f6fa' : tint,
              shade,
              meta,
            ),
          rand,
        )
      } else if (rand(3) === 0) {
        for (let i = 0; i < 3; i++)
          batch.box(x + rand(20) - 10, h, z + rand(20) - 10, 4, 2 + rand(6), 4, color, 0.65 + rand(100) / 100)
      }
    }
  entries.forEach(({ id, completed }, i) =>
    !hidden.has(id) && miniature(batch.at(centers[i][0] / unit, centers[i][1] / unit), id, completed),
  )
  const geo = batch.geometry()
  setClayEdges(geo, true)
  return geo
}

// Bake only when the visible route changes. Panning and zooming need no GPU
// scene updates, and the reveal can composite snapshots of the same view.
function paintLandscape(draw, canvas, roads, entries, hidden) {
  const scene = new T.Scene()
  const w = width / (2 * unit),
    h = height / (2 * unit)
  const camera = new T.OrthographicCamera(-w, w, h, -h, 1, 200)
  camera.position.set(sin, Math.tan(pitch), cos).multiplyScalar(70)
  camera.lookAt(0, 0, 0)
  const sun = new T.DirectionalLight('#fff1cf', 2.25)
  sun.position.set(-62, 96, 20)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 1, far: 200 })
  sun.shadow.mapSize.setScalar(2048)
  sun.shadow.normalBias = 0.045
  sun.shadow.bias = -0.00015
  scene.add(sun, new T.HemisphereLight('#fffaff', '#c7b8ac', 1.68))
  const geometry = relief(roads, entries, hidden)
  try {
    canvas.width = width * 1.5
    canvas.height = height * 1.5
    draw(canvas, scene, camera, geometry)
  } finally {
    geometry.dispose()
    sun.shadow.dispose()
  }
}

export function createLandscape(view, list, reveal, draw) {
  const plane = list.parentElement
  plane.style.width = width + 'px'
  plane.style.height = height + 'px'
  const canvas = plane.querySelector('canvas')
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
  let x,
    y,
    scale = 1,
    drag,
    moved,
    key,
    current,
    next,
    animation
  function move(left, top) {
    const bound = (v, space) => (space > 0 ? space / 2 : clamp(v, space, 0))
    x = bound(left, view.clientWidth - width * scale)
    y = bound(top, view.clientHeight - height * scale)
    plane.style.transform = `translate(${x}px,${y}px) scale(${scale})`
    plane.style.setProperty('--label-scale', Math.max(0.82, 1 / scale))
  }
  function frame(a, b = a) {
    move(
      view.clientWidth * 0.5 - ((a[0] + b[0]) * scale) / 2,
      view.clientHeight * 0.5 - ((a[1] + b[1]) * scale) / 2,
    )
  }
  function home() {
    scale = Math.min(1.25, Math.max(0.78, view.clientWidth / 950))
    frame(current, next)
  }
  function zoom(factor, a = view.clientWidth / 2, b = view.clientHeight / 2) {
    const old = scale
    scale = clamp(scale * factor, 0.74, 1.8)
    move(a - ((a - x) * scale) / old, b - ((b - y) * scale) / old)
  }
  view.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      const box = view.getBoundingClientRect()
      zoom(Math.exp(-event.deltaY * 0.0016), event.clientX - box.left, event.clientY - box.top)
    },
    { passive: false },
  )
  view.addEventListener('pointerdown', (e) => {
    if ((e.button !== 0 && e.button !== 1) || !plane.contains(e.target)) return
    if (e.button === 1) e.preventDefault()
    moved = false
    drag = { startX: e.clientX, startY: e.clientY, x, y }
    e.target.setPointerCapture(e.pointerId)
  })
  view.addEventListener('pointermove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.startX,
      dy = e.clientY - drag.startY
    if (!moved && Math.hypot(dx, dy) < 5) return
    moved = true
    move(drag.x + dx, drag.y + dy)
  })
  view.addEventListener('lostpointercapture', () => {
    drag = null
  })
  view.addEventListener(
    'click',
    (e) => {
      if (moved && e.detail && plane.contains(e.target)) e.stopPropagation()
      moved = false
    },
    true,
  )
  view.querySelector('[data-home]').onclick = home
  view.querySelector('[data-in]').onclick = () => zoom(1.2)
  view.querySelector('[data-out]').onclick = () => zoom(1 / 1.2)
  function ensure(id) {
    const point = sites[id]
    const a = point[0] * scale + x,
      b = point[1] * scale + y
    if (
      (a < 435 && b > view.clientHeight - 230) ||
      a < 115 ||
      b < 125 ||
      a > view.clientWidth - 115 ||
      b > view.clientHeight - 100
    )
      frame(point)
  }
  list.addEventListener('focusin', (e) => {
    if (!drag && e.target.matches(':focus-visible')) ensure(e.target.closest('li').dataset.destination)
  })
  new ResizeObserver(() => {
    if (view.clientWidth && current) move(x, y)
  }).observe(view)
  function finish() {
    if (animation) {
      cancelAnimationFrame(animation.frame)
      animation.overlay.remove()
      for (const item of list.children) item.hidden = false
      home()
    }
    animation = null
    reveal.hidden = true
  }
  view.querySelector('[data-skip]').onclick = finish
  function render(snapshot, entries, entering, award) {
    current = sites[snapshot.partyPosition?.destination] ?? sites.ravine
    next = sites[snapshot.recommended?.destination] ?? current
    if (entering || x == null) home()
    const roads = (snapshot.roads ?? []).filter(r => r.state !== 'locked')
    const signature = JSON.stringify([roads, entries.map((e) => [e.id, e.completed])])
    if (signature !== key) {
      finish()
      paintLandscape(draw, canvas, roads, entries)
      key = signature
    }
    if (award?.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const pending = new Set(award)
      // The road to Greatwood passes through a navigation-only junction.
      if (pending.has('greatwood')) pending.add('timberwatch-roads')
      const growing = roads.filter(r => pending.has(r.to))
      if (growing.length) grow(roads, entries, pending, growing)
    }
    reveal.hidden = !animation
  }
  function grow(roads, entries, pending, growing) {
    const overlay = document.createElement('canvas')
    const bare = document.createElement('canvas')
    paintLandscape(draw, overlay, roads.filter(r => !pending.has(r.to)), entries.filter(e => !pending.has(e.id)))
    paintLandscape(draw, bare, roads, entries, pending)
    canvas.after(overlay)
    const ctx = overlay.getContext('2d')
    ctx.scale(overlay.width / width, overlay.height / height)
    const paths = growing.filter(r => !pending.has(r.from)).map(edge => {
      const points = roadPath(edge)
      const onward = growing.find(r => r.from === edge.to)
      if (onward) points.push(...roadPath(onward))
      return { id: onward?.to ?? edge.to, points: points.map(project), index: 0 }
    })
    const points = paths.flatMap(path => path.points)
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    const lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)]
    scale = Math.min(1.25, view.clientWidth / (hi[0] - lo[0] + 350), view.clientHeight / (hi[1] - lo[1] + 320))
    frame(lo, hi)
    // Stamp only the newly travelled stretch. The intermediate bake keeps
    // tall models invisible until the last paving stone reaches their base.
    function stamp(source, [u, v], radius) {
      ctx.save()
      ctx.beginPath()
      ctx.arc(u, v, radius, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(source, 0, 0, width, height)
      ctx.restore()
    }
    let previous, elapsed = 0, done
    function tick(now) {
      elapsed += Math.min(64, now - (previous ?? now))
      previous = now
      const count = Math.floor(elapsed / 23)
      for (const path of paths) {
        while (path.index < path.points.length && path.index < count) {
          stamp(bare, path.points[path.index++], 48)
          if (path.index === path.points.length) {
            stamp(canvas, sites[path.id], 150)
            pending.delete(path.id)
            list.querySelector('[data-destination="' + path.id + '"]')?.removeAttribute('hidden')
          }
        }
      }
      if (paths.every(p => p.index === p.points.length)) {
        done ??= now
        overlay.style.opacity = Math.max(0, 1 - (now - done) / 350)
        if (now - done >= 500) return finish()
      }
      animation.frame = requestAnimationFrame(tick)
    }
    animation = { overlay, pending, frame: requestAnimationFrame(tick) }
  }
  function release() {
    finish()
    drag = null
    if (key) canvas.width = 0
    key = null
  }
  return { render, ensure, release, pending: id => animation?.pending.has(id) }
}
