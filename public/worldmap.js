import { minimapTransform, overviewMargin } from './camera.js'
import { worldMap } from './mapart.js'
import { modeNames, areas } from './draft.js'
import { H } from './world.js'

const $ = (id) => document.getElementById(id)

// World overview dialog opened with M. Its canvas shows the full revealed
// world in the minimap's isometric style and can jump the camera on click.
export function createWorldMap(app, view, { ping } = {}) {
  const dialog = $('worldMap'),
    canvas = $('worldMapCanvas'),
    subtitle = $('worldMapSubtitle'),
    closeButton = $('closeWorldMap')

  function draw() {
    if (!dialog.open || !app.g) return
    const g = app.g
    const area = areas[g.area] ?? ''
    const text = g.mode === 'journey'
      ? `Journey · Frontier ${g.frontier} · ${area}`
      : `${modeNames[g.mode] ?? g.mode} · ${area}`
    if (subtitle.textContent !== text) subtitle.textContent = text
    worldMap(canvas, g)
  }
  function open() {
    if (!app.g || dialog.open) return
    app.keys.clear()
    app.arrows.clear()
    app.pointer = app.drag = null
    dialog.showModal()
    draw()
  }
  function close() {
    if (dialog.open) dialog.close()
  }
  function toggle() {
    if (dialog.open) close()
    else open()
  }
  closeButton.onclick = close
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close()
  })
  canvas.onpointerdown = (e) => {
    if (!app.g) return
    const r = canvas.getBoundingClientRect()
    const mx = ((e.clientX - r.left) * canvas.width) / r.width
    const my = ((e.clientY - r.top) * canvas.height) / r.height
    const t = minimapTransform(app.g, canvas.width, canvas.height, overviewMargin)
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
  return { open, close, toggle, isOpen: () => dialog.open, update: draw }
}
