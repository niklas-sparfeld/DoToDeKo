import { minimapTransform, worldRegion } from './camera.js'
import { worldMap } from './mapart.js'
import { modeNames, areas } from './draft.js'
import { H } from './world.js'

const $ = (id) => document.getElementById(id)

// Full-screen voxel world overlay opened with M. The game and HUD stay visible
// behind a greyed-out backdrop; the minimap panel docks to the right side.
export function createWorldMap(app, view, { ping } = {}) {
  const overlay = $('worldMap'),
    canvas = $('worldMapCanvas'),
    subtitle = $('worldMapSubtitle'),
    closeButton = $('closeWorldMap'),
    foot = $('worldMapFoot'),
    hover = $('worldMapHover'),
    overviewPanel = document.querySelector('.overview'),
    header = document.querySelector('header')
  let open = false
  let insets = { top: 96, right: 28, bottom: 60, left: 24 }

  function isOpen() {
    return open
  }
  function resize() {
    const w = Math.max(1, innerWidth),
      h = Math.max(1, innerHeight)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
  }
  function measureInsets() {
    const headerBottom = header?.getBoundingClientRect().bottom ?? 80
    let top = Math.max(16, headerBottom + 12)
    const camp = $('camp')
    if (camp && !camp.hidden) {
      const scoreRect = $('score')?.getBoundingClientRect()
      if (scoreRect?.height) top = Math.max(top, scoreRect.bottom + 12)
    }
    let bottom = 24
    const footRect = foot?.getBoundingClientRect()
    if (footRect?.height) bottom = Math.max(bottom, innerHeight - footRect.top + 12)
    let right = 24
    const panelStyle = overviewPanel ? getComputedStyle(overviewPanel) : null
    const panelRect = overviewPanel?.getBoundingClientRect()
    if (innerWidth >= 760 && panelStyle?.visibility !== 'hidden' && panelStyle?.display !== 'none' &&
        panelRect?.width && panelRect?.height &&
        panelRect.left > innerWidth * 0.45 &&
        panelRect.top < innerHeight * 0.65 &&
        panelRect.bottom > innerHeight * 0.25) {
      right = Math.max(right, innerWidth - panelRect.left + 14)
    }
    insets = {
      top: Math.round(top),
      right: Math.round(right),
      bottom: Math.round(bottom),
      left: 24,
    }
  }
  function mapPoint(e) {
    const r = canvas.getBoundingClientRect()
    return [
      ((e.clientX - r.left) * canvas.width) / r.width,
      ((e.clientY - r.top) * canvas.height) / r.height,
    ]
  }
  function draw() {
    if (!open || !app.g) return
    const g = app.g
    const area = areas[g.area] ?? ''
    const text = g.mode === 'journey'
      ? `Journey · Frontier ${g.frontier} · ${area}`
      : `${modeNames[g.mode] ?? g.mode} · ${area}`
    if (subtitle.textContent !== text) subtitle.textContent = text
    worldMap(canvas, g, insets)
  }
  function openMap() {
    if (!app.g || open) return
    open = true
    overlay.hidden = false
    document.body.classList.add('map-open')
    try {
      if (document.pointerLockElement) document.exitPointerLock()
    } catch {}
    app.keys.clear()
    app.arrows.clear()
    app.pointer = app.drag = null
    if (hover) hover.hidden = true
    resize()
    measureInsets()
    draw()
  }
  function close() {
    if (!open) return
    open = false
    overlay.hidden = true
    document.body.classList.remove('map-open')
    if (hover) hover.hidden = true
  }
  function toggle() {
    if (open) close()
    else openMap()
  }
  function update() {
    if (!open) return
    resize()
    draw()
  }
  closeButton.onclick = close
  window.addEventListener('resize', () => {
    if (!open) return
    resize()
    measureInsets()
    draw()
  })
  canvas.onpointermove = (e) => {
    if (!open || !app.g || !hover) return
    const g = app.g
    const [mx, my] = mapPoint(e)
    const t = minimapTransform(g, canvas.width, canvas.height, insets)
    const [u, v] = t.toWorld(mx, my)
    if (u < -0.5 || u > g.width - 0.5 || v < -0.5 || v > H - 0.5) {
      hover.hidden = true
      return
    }
    const region = worldRegion(g, [u, v])
    const name = areas[region.area] ?? region.area
    const text = g.mode === 'journey'
      ? `Frontier ${region.depth} · ${name}`
      : `${modeNames[g.mode] ?? g.mode} · ${name}`
    hover.textContent = text
    hover.hidden = false
    const w = hover.offsetWidth,
      h = hover.offsetHeight
    hover.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX + 16)) + 'px'
    hover.style.top = Math.max(8, Math.min(innerHeight - h - 8, e.clientY + 16)) + 'px'
  }
  canvas.onpointerleave = () => {
    if (hover) hover.hidden = true
  }
  canvas.onpointerdown = (e) => {
    if (!open || !app.g || e.button !== 0) return
    const [mx, my] = mapPoint(e)
    const t = minimapTransform(app.g, canvas.width, canvas.height, insets)
    const [u, v] = t.toWorld(mx, my)
    if (app.tool === 'ping' && ping) {
      ping(
        Math.max(0, Math.min(app.g.width - 1, u)),
        Math.max(0, Math.min(H - 1, v)),
      )
      return
    }
    if (app.g.hero?.type !== 'ranger') view.focus(u, v)
    close()
  }
  return { open: openMap, close, toggle, isOpen, update }
}
