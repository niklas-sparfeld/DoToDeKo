// Orthographic relief. Labels use the same local coordinates as the painted
// bases, so browser hit testing works at any camera scale.
export const sites = {
  ravine: [310, 830],
  'mosswood-pass': [475, 660],
  'old-foundry': [665, 815],
  'sunken-road': [755, 605],
  timberwatch: [1020, 670],
  'rime-cut': [875, 395],
  halyards: [1100, 260],
  'ferry-bell': [1280, 420],
  'lamp-house': [1460, 235],
  'blind-end': [1650, 380],
  'timberwatch-roads': [1570, 502],
  greatwood: [1500, 630],
  'three-watches': [1810, 590],
  'forked-path': [1670, 825],
  ironwood: [1870, 990],
  'gathering-storm': [1590, 1110],
  maul: [825, 1000],
  endless: [1020, 1180],
  sprengplatz: [1240, 1040],
  feldstellung: [1325, 800],
}
export const width = 2180,
  height = 1430

export function paintLandscape(canvas, roads, entries) {
  canvas.width = width * 1.5
  canvas.height = height * 1.5
  const c = canvas.getContext('2d')
  c.scale(1.5, 1.5)
  let seed = 25
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  function oval(x, y, w, h, color) {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, Math.PI * 2)
    c.fill()
  }
  function clay(x, y, w, h, light, dark) {
    oval(x + w * 0.17, y + h * 0.69, w, h * 0.46, '#15292540')
    c.save()
    c.translate(x, y)
    c.scale(w, h)
    const g = c.createRadialGradient(-0.38, -0.56, 0.05, -0.24, -0.35, 1.37)
    g.addColorStop(0, light)
    g.addColorStop(1, dark)
    oval(0, 0, 1, 1, g)
    c.restore()
  }
  function stroke(path, color, size, dash = []) {
    c.lineCap = c.lineJoin = 'round'
    c.setLineDash(dash)
    c.strokeStyle = color
    c.lineWidth = size
    c.stroke(new Path2D(path))
  }
  function pine(x, y, s, snow = false) {
    oval(x + s * 0.3, y, s * 0.66, s * 0.22, '#17353166')
    stroke(`M${x} ${y}v-${s}`, '#694029', s * 0.21)
    for (let i = 0; i < 3; i++)
      clay(
        x,
        y - s * (0.6 + i * 0.34),
        s * (0.56 - i * 0.11),
        s * 0.48,
        snow ? '#ecffff' : ['#89b752', '#6ca865', '#9bbe54'][i],
        snow ? '#467488' : '#11473e',
      )
  }
  function house(x, y, h, roof = '#b44229') {
    clay(x, y - h / 2, 17, h / 2 + 5, '#fff0b1', '#98613d')
    for (let j = 0; j < 5; j++) clay(x, y - h - j * 5, 24 - j * 4.4, 9, j === 4 ? '#ffd18b' : '#f78b43', roof)
    stroke(`M${x - 9} ${y - 15}v-4 M${x + 9} ${y - 15}v-4`, '#593e34', 4)
    clay(x, y - 5, 5, 9, '#81503a', '#36262c')
    if (h > 32) clay(x, y - h + 18, 4, 6, '#fff5a2', '#cb7931')
  }
  const ground = c.createLinearGradient(0, 200, 0, 1240)
  for (const [stop, color] of [
    [0, '#89b8ca'],
    [0.2, '#c7ddd5'],
    [0.38, '#87a761'],
    [0.65, '#b4b95d'],
    [1, '#b18553'],
  ])
    ground.addColorStop(stop, color)
  c.fillStyle = ground
  c.fillRect(0, 0, width, height)
  for (let i = 0; i < 410; i++) {
    const x = random() * width,
      y = random() * height
    c.globalAlpha = 0.15
    clay(x, y, 35 + random() * 140, 20 + random() * 55, '#fff7ab', x > 1450 ? '#094732' : '#275346')
  }
  c.globalAlpha = 1
  const river = 'M540 -60 C400 360 930 300 585 545 S470 820 560 910 S300 1070 475 1500'
  for (const [color, size] of [
    ['#577d50', 76],
    ['#ffdb94', 69],
    ['#227887', 57],
    ['#43b9b7', 46],
    ['#65d6c9', 28],
  ])
    stroke(river, color, size)
  stroke(river, '#dcfff2a1', 3, [27, 18, 6, 40])
  for (let i = 0; i < 5000; i++) {
    const x = random() * width,
      y = random() * height
    oval(x, y, 1 + random() * 4, 1.6, random() < 0.5 ? '#fffbd44a' : '#153c3426')
  }
  c.setLineDash([])
  c.lineWidth = 85
  const channel = new Path2D(river)
  for (let i = 0; i < 1200; i++) {
    const x = random() * width,
      y = random() * height
    if (
      Object.values(sites).some(([a, b]) => Math.hypot(a - x, b - y) < 112) ||
      c.isPointInStroke(channel, x * 1.5, y * 1.5)
    )
      continue
    const ridge = y < 145 || x < 185 || (y < 400 && x < 730)
    if (ridge) {
      const r = 16 + 34 * random()
      clay(x, y, r, r * 1.3, '#d7d4be', '#445565')
      if (y < 400) clay(x, y - r * 0.87, r * 0.7, r * 0.55, '#ffffff', '#96c0d0')
    } else if (x > 1450 || random() < 0.36) pine(x, y, 11 + random() * 22, y < 440)
  }
  for (const { from, to, kind, state } of roads) {
    const [x, y] = sites[from],
      [a, b] = sites[to]
    const path = `M${x} ${y} C${x + (a - x) * 0.6} ${y + 28} ${a - (a - x) * 0.56} ${b - 24} ${a} ${b}`
    stroke(path, '#51382188', 19)
    stroke(path, kind === 'optional' ? '#e5b390' : '#f6d496', 14)
    stroke(path, state === 'completed' ? '#fff7c0' : '#956138', 5, [4, 13])
  }
  for (const { id, completed } of entries) {
    const [x, y] = sites[id]
    c.save()
    c.translate(x, y)
    const town = id === 'timberwatch'
    const size = town ? 92 : 59
    clay(0, 2, size, size * 0.46, '#ddbe73', '#724936')
    clay(0, -6, size, size * 0.43, '#fff2ad', y < 450 ? '#6d99ad' : '#8b923b')
    switch (id) {
      case 'timberwatch':
        for (let i = -2; i <= 2; i++) house(i * 31, -15, i === 0 ? 85 : 46)
        for (let i = -6; i <= 6; i++) if (i) clay(i * 11, 9 - Math.abs(i) * 2, 7, 18, '#d99549', '#70361c')
        house(0, 14, 39, '#235768')
        break
      case 'ravine':
      case 'rime-cut':
        for (const sign of [-1, 1])
          for (let i = 0; i < 3; i++)
            clay(
              sign * (22 + i * 10),
              -35 + i * 13,
              15,
              43 - i * 9,
              y < 450 ? '#faffff' : '#ffb378',
              y < 450 ? '#4182a7' : '#9c5035',
            )
        stroke('M-34 -40 Q0 -23 34 -40', '#784a28', 10)
        stroke('M-34 -41 Q0 -24 34 -41', '#ffe29b', 9, [2, 6])
        break
      case 'old-foundry':
        for (const a of [-20, 5]) stroke(`M${a} -10v-58`, '#803e29', 17)
        house(19, 0, 26, '#393c49')
        clay(-10, -9, 12, 16, '#fff575', '#ed4f13')
        break
      case 'sunken-road':
      case 'ferry-bell':
        oval(0, -6, 51, 19, '#398f99')
        for (let i = -3; i <= 3; i++) clay(i * 13, -10, 7, 12, '#eec480', '#875235')
        if (id === 'ferry-bell') clay(0, -42, 19, 24, '#fff584', '#c17516')
        break
      case 'maul':
        for (const sign of [-1, 1]) {
          house(sign * 34, 0, 29, sign < 0 ? '#0068ca' : '#d11a27')
          stroke(`M${sign * 17} -13l${-sign * 34} -43`, '#475361', 10)
          stroke(`M${sign * 17} -15l${-sign * 34} -43`, '#fff8dd', 6)
        }
        break
      case 'endless':
        stroke('M0 -12 C-55 -70 -55 46 0 -12 S55 46 0 -12', '#80462c', 13)
        stroke('M0 -14 C-55 -72 -55 44 0 -14 S55 44 0 -14', '#ffe298', 7)
        break
      case 'sprengplatz':
        oval(0, -10, 36, 19, '#562d29')
        for (let i = 0; i < 14; i++)
          clay(37 * Math.cos(i * 0.45), -10 + 20 * Math.sin(i * 0.45), 10, 10, '#ee9460', '#683831')
        clay(0, -17, 13, 14, '#687686', '#151825')
        clay(5, -35, 5, 6, '#ffec52', '#fb5314')
        break
      case 'feldstellung':
        for (const z of [-17, 3]) {
          stroke(`M-39 ${z}l23 -9 26 12 27 -12`, '#d5944f', 17)
          stroke(`M-39 ${z}l23 -9 26 12 27 -12`, '#4e3229', 9)
        }
        break
      case 'three-watches':
        for (const a of [-33, 0, 33]) house(a, 0, a ? 34 : 62)
        break
      case 'lamp-house':
        house(0, 0, 72)
        clay(0, -54, 14, 14, '#fffdeb', '#ffa21b')
        break
      case 'halyards':
        stroke('M-30 0v-62h60v62 M0 -62v46', '#714b33', 8)
        clay(0, -14, 16, 10, '#ebac69', '#643629')
        break
      case 'blind-end':
        house(0, 0, 65, '#2c364d')
        for (const a of [-16, 0, 16]) clay(a, -79, 7, 11, '#8997a2', '#283541')
        break
      default:
        for (const a of [-32, 32, 0]) pine(a, 0, a ? 32 : id === 'greatwood' ? 65 : 45)
        if (id === 'mosswood-pass') house(9, 8, 30)
        if (id === 'forked-path') stroke('M0 10v-18l-25 -21 M0 -8l25 -21', '#ffde89', 7)
        if (id === 'ironwood') clay(0, -27, 15, 29, '#bfd6dd', '#374351')
        if (id === 'gathering-storm') for (const a of [-24, 0, 24]) clay(a, -78, 25, 17, '#aba3cc', '#514771')
    }
    if (completed) {
      stroke(`M${size - 9} -8v-68`, '#463620', 5)
      stroke(`M${size - 8} -69l23 5`, '#116745', 15)
      stroke(`M${size - 3} -70l6 6 9 -9`, '#ffffcb', 3)
    }
    c.restore()
  }
  if (!entries.some((entry) => entry.optional)) {
    for (let i = 0; i < 90; i++) {
      const x = 740 + random() * 650,
        y = 885 + random() * 490 - (x - 740) * 0.21
      const mist = c.createRadialGradient(x, y, 0, x, y, 145)
      mist.addColorStop(0, '#d3e2d9bf')
      mist.addColorStop(1, '#97babb00')
      oval(x, y, 145, 145, mist)
    }
  }
}

export function createLandscape(view, list, reveal) {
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
    if (e.button !== 0 || !plane.contains(e.target)) return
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
      animation.cancel()
      home()
    }
    animation = null
    plane.querySelector('.mist')?.remove()
    reveal.hidden = true
  }
  view.querySelector('[data-skip]').onclick = finish
  function render(snapshot, entries, entering, award) {
    current = sites[snapshot.partyPosition?.destination] ?? sites.ravine
    next = sites[snapshot.recommended?.destination] ?? current
    if (entering || x == null) home()
    const roads = snapshot.roads ?? []
    const signature = JSON.stringify([roads, entries.map((e) => [e.id, e.completed])])
    if (signature !== key) {
      paintLandscape(canvas, roads, entries)
      key = signature
    }
    if (award && snapshot.reveal && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scale = clamp(Math.min(view.clientWidth / 810, view.clientHeight / 735), 0.74, 1.1)
      frame(sites.timberwatch, sites.endless)
      const mist = document.createElement('canvas')
      mist.className = 'mist'
      paintLandscape(
        mist,
        roads.filter((r) => r.kind !== 'optional'),
        entries.filter((e) => !e.optional),
      )
      plane.prepend(mist)
      const center = sites.timberwatch.join('px ') + 'px'
      animation = canvas.animate(
        [0, 850].map((r) => ({
          clipPath: `circle(${r}px at ${center})`,
        })),
        { duration: 2700, easing: 'ease-in-out' },
      )
      animation.onfinish = finish
    }
    reveal.hidden = !animation
  }
  function release() {
    finish()
    drag = null
    if (key) canvas.width = 0
    key = null
  }
  return { render, ensure, release }
}
