// First-five-lands guided tips. Pure step selection lives here so the model can
// be tested without a browser; createCoach owns the spotlight and callout UI.
import { sectorOf } from './world.js'

export const coachStorageKey = 'bramblewatch.coach.v1'
export const COACH_STEP_MS = 80

const activeHero = hero => !!hero?.active
const isHeroClass = hero => activeHero(hero) && Number.isInteger(hero.type) && hero.type >= 0
const isBuilder = hero => activeHero(hero) && hero.type === -1
const isRanger = hero => activeHero(hero) && hero.type === 'ranger'

function localTowers(g) {
  if (!Array.isArray(g?.towers)) return []
  return g.towers.filter(t => !t.fixed && Number.isInteger(t?.i) && sectorOf(g, t.i) === g.frontier)
}

function selectedLocalTower(g, selected) {
  return Array.isArray(selected) && selected.some(t =>
    Number.isInteger(t?.i) && sectorOf(g, t.i) === g.frontier)
}

export function coachContext(g, options = {}) {
  const hero = options.hero ?? g?.hero ?? null
  const towers = localTowers(g)
  const levels = towers.map(t => Number.isInteger(t?.level) ? t.level : 0)
  return {
    g,
    hero,
    journey: g?.mode === 'journey' && g?.discovered != null,
    frontier: g?.frontier ?? 0,
    discovered: g?.discovered ?? 0,
    phase: g?.phase ?? 'plan',
    camp: !!g?.camp,
    campWinner: g?.camp?.winner ?? null,
    deployOpen: !!options.deployOpen,
    journalOpen: !!options.journalOpen,
    selectedLocal: g ? selectedLocalTower(g, options.selected) : false,
    localTowers: towers,
    localLevel: levels.length ? Math.max(...levels) : -1,
  }
}

function discoveryTarget(ctx) {
  return ctx.journalOpen ? '#journal #copyPlan' : '#ruin'
}

export const coachSteps = [
  {
    id: 'ravine-deploy',
    frontier: 1,
    title: 'Pick your Builder',
    applies: c => c.journey && c.frontier === 1 && !isBuilder(c.hero),
    complete: c => c.journey && c.frontier === 1 && isBuilder(c.hero),
    target: c => c.deployOpen ? '.deploy-group.crew .deploy-card' : '#role',
    dialog: c => c.deployOpen ? {
      kicker: 'The Ravine · Your character',
      lines: [
        { who: 'Leader', text: 'And now what? Who is going out there?' },
        { who: 'Carpenter', text: 'You are. Click Deploy as Builder and let’s get this over with.' },
      ],
      hint: 'The Builder is your own character. You can switch roles later with H.',
    } : {
      kicker: 'The Ravine · Your character',
      lines: [
        { who: 'Leader', text: 'And now what? Who is going out there?' },
        { who: 'Carpenter', text: 'You are. Press H or click Deploy to open the character screen — then pick the Builder.' },
      ],
      hint: 'The Builder is your own character. You can switch roles later with H.',
    },
  },
  {
    id: 'ravine-discovery',
    frontier: 1,
    title: 'Find the first ruin',
    applies: c => c.journey && c.frontier === 1 && c.discovered < 1 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 1 && c.discovered >= 1,
    target: discoveryTarget,
    dialog: c => ({
      kicker: 'The Ravine · Progress by ruins',
      lines: c.journalOpen ? [
        { who: 'Leader', text: 'Drawings, under a loose hearthstone?' },
        { who: 'Carpenter', text: 'Copy plans, genius. That’s how the whole expedition learns to build.' },
      ] : [
        { who: 'Leader', text: 'And now what? What do we do?' },
        { who: 'Carpenter', text: 'Have you never explored a forest, you dipshit? Look around! Explore! Find something interesting, poke at it!' },
      ],
      hint: c.journalOpen
        ? 'Press Copy plans to unlock the Watchtower and Ember.'
        : 'Click the glowing ruin marker. The plans inside unlock what you can build in this land.',
    }),
  },
  {
    id: 'ravine-build',
    frontier: 1,
    title: 'Build a tower',
    applies: c => c.journey && c.frontier === 1 && c.discovered >= 1 &&
      c.localTowers.length === 0 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 1 && c.discovered >= 1 && c.localTowers.length > 0,
    target: '#towers',
    dialog: {
      kicker: 'The Ravine · Your first towers',
      lines: [
        { who: 'Leader', text: 'We copied a watchtower from a pile of rubble. Now what?' },
        { who: 'Carpenter', text: 'Now we build one. Pick Watchtower or Ember — Q or W — then click a grassy bank beside the road.' },
      ],
      hint: 'Towers shoot raiders passing through their range. You can keep building while the wave marches.',
    },
  },
  {
    id: 'ravine-wave',
    frontier: 1,
    title: 'Start the first wave',
    applies: c => c.journey && c.frontier === 1 && c.discovered >= 1 && c.phase === 'plan' &&
      c.localTowers.length > 0 && !c.camp,
    complete: c => c.journey && c.frontier === 1 && (c.phase === 'play' || (c.g?.wave ?? 0) > 0),
    target: '#startWave',
    dialog: {
      kicker: 'The Ravine · First wave',
      lines: [
        { who: 'Leader', text: 'Is that it? Do we wait?' },
        { who: 'Carpenter', text: 'Press Start next wave when you’re ready. Or don’t — and find out what the countdown is for.' },
      ],
      hint: 'Killing raiders pays gold. You can start the next wave early, or let the countdown run out.',
    },
  },
  {
    id: 'forest-discovery',
    frontier: 2,
    title: 'Search the fallen observatory',
    applies: c => c.journey && c.frontier === 2 && c.discovered < 2 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2,
    target: discoveryTarget,
    dialog: c => ({
      kicker: 'Mosswood Pass · A new ruin',
      lines: c.journalOpen ? [
        { who: 'Leader', text: 'Braces, a blue lens, and a very tall weather vane.' },
        { who: 'Carpenter', text: 'Copy the drawings, genius. Now we can raise Spires and build towers higher.' },
      ] : [
        { who: 'Leader', text: 'Another ruin. It looks like a heap of rocks with opinions.' },
        { who: 'Carpenter', text: 'It’s an observatory, you absolute turnip. Copy the braces — Spires and taller towers are inside.' },
      ],
      hint: c.journalOpen
        ? 'Press Copy plans to unlock the Spire and level II upgrades.'
        : 'Click the glowing ruin marker to search the fallen observatory.',
    }),
  },
  {
    id: 'forest-build',
    frontier: 2,
    title: 'Build in the new land',
    applies: c => c.journey && c.frontier === 2 && c.discovered >= 2 &&
      c.localTowers.length === 0 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2 && c.localTowers.length > 0,
    target: '#towers',
    dialog: {
      kicker: 'Mosswood Pass · New land, new gold',
      lines: [
        { who: 'Leader', text: 'The old watchtower is still back in the Ravine. Is it coming with us?' },
        { who: 'Carpenter', text: 'No. New land, new gold. Our old towers guard the last stretch. Pick a tower and plant one here.' },
      ],
      hint: 'Towers left in earlier lands stay behind on guard. This land’s gold is only for this land.',
    },
  },
  {
    id: 'forest-upgrade',
    frontier: 2,
    title: 'Upgrade a tower',
    applies: c => c.journey && c.frontier === 2 && c.discovered >= 2 &&
      c.localTowers.length > 0 && c.localLevel < 1 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2 && c.localLevel >= 1,
    target: c => c.selectedLocal ? '#upgrade' : null,
    dialog: c => ({
      kicker: 'Mosswood Pass · Level II upgrades',
      lines: c.selectedLocal ? [
        { who: 'Leader', text: 'It’s already shooting things. Isn’t that enough?' },
        { who: 'Carpenter', text: 'Press Q — or click Upgrade — and make it shoot harder. It doesn’t even take another tower slot.' },
      ] : [
        { who: 'Leader', text: 'How do we make them stronger?' },
        { who: 'Carpenter', text: 'Click a tower you built here, then press Q to upgrade it. Level II hits harder for gold only.' },
      ],
      hint: 'Upgrading costs gold, not a team tower slot. The Upgrade button is Q and Sell is R.',
    }),
  },
  {
    id: 'foundry-discovery',
    frontier: 3,
    title: 'Search the old foundry',
    applies: c => c.journey && c.frontier === 3 && c.discovered < 3 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 3 && c.discovered >= 3,
    target: discoveryTarget,
    dialog: c => ({
      kicker: 'The Old Foundry · A new ruin',
      lines: c.journalOpen ? [
        { who: 'Leader', text: 'Someone wrote three names on the workbench.' },
        { who: 'Carpenter', text: 'And they left us the moulds. Copy plans — our towers can reach level III now.' },
      ] : [
        { who: 'Leader', text: 'Ivy. Wonderful. I always wanted to be killed by a shrub.' },
        { who: 'Carpenter', text: 'Those are forge doors, you lumbering turnip. Copy the casting and our towers can reach level III.' },
      ],
      hint: c.journalOpen
        ? 'Press Copy plans to unlock level III upgrades.'
        : 'Click the glowing ruin marker to open the ivy-covered forge.',
    }),
  },
  {
    id: 'foundry-upgrade',
    frontier: 3,
    title: 'Reinforce to level III',
    applies: c => c.journey && c.frontier === 3 && c.discovered >= 3 &&
      c.localLevel < 2 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 3 && c.discovered >= 3 && c.localLevel >= 2,
    target: c => c.selectedLocal ? '#upgrade' : c.localTowers.length === 0 ? '#towers' : null,
    dialog: c => ({
      kicker: 'The Old Foundry · Level III upgrades',
      lines: c.localTowers.length === 0 ? [
        { who: 'Leader', text: 'The forge is ours. Can we make the towers bigger?' },
        { who: 'Carpenter', text: 'Not with wooden spoons. Build a tower here, click it, then press Q to raise it toward level III.' },
      ] : c.selectedLocal ? [
        { who: 'Leader', text: 'Will it turn into a castle?' },
        { who: 'Carpenter', text: 'Close enough. Press Q — or click Upgrade — to raise it. Level III is the top, and upgrades use no extra tower slot.' },
      ] : [
        { who: 'Leader', text: 'Can we make the towers bigger? They look small next to my expectations.' },
        { who: 'Carpenter', text: 'Level III, if you can afford it. Click a tower you built here and press Q until it stops getting taller.' },
      ],
      hint: 'Upgrades cost gold only. Reinforce your strongest bend before the last wave.',
    }),
  },
  {
    id: 'road-meet',
    frontier: 4,
    title: 'Meet the Wardens',
    applies: c => c.journey && c.frontier === 4 && c.discovered < 4 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && c.discovered >= 4,
    target: c => c.journalOpen ? '#journal #copyPlan' : null,
    dialog: c => c.journalOpen ? {
      kicker: 'The Sunken Road · The last Wardens',
      lines: [
        { who: 'Leader', text: 'Three names on a workbench. Rowan. Vela. Bram.' },
        { who: 'Carpenter', text: 'And three strangers at the fire with the same names. Click Meet the Wardens, genius.' },
      ],
      hint: 'The Wardens are shared heroes. Each brings a different kit and keeps their level and items.',
    } : {
      kicker: 'The Sunken Road · The last Wardens',
      lines: [
        { who: 'Leader', text: 'The journal has three visitors in it. Are they staying for dinner?' },
        { who: 'Carpenter', text: 'Press J to open the journal, then Meet the Wardens. And try not to eat the page.' },
      ],
      hint: 'Press J to open the journal, then Meet the Wardens to unlock heroes for the whole party.',
    },
  },
  {
    id: 'road-switch',
    frontier: 4,
    title: 'Switch to a Warden',
    applies: c => c.journey && c.frontier === 4 && c.discovered >= 4 &&
      !isHeroClass(c.hero) && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && c.discovered >= 4 && isHeroClass(c.hero),
    target: c => c.deployOpen ? '.deploy-group.warden' : '#role',
    dialog: c => c.deployOpen ? {
      kicker: 'The Sunken Road · Heroes join',
      lines: [
        { who: 'Leader', text: 'So which one am I?' },
        { who: 'Carpenter', text: 'One of the Wardens on the right. Rowan shoots, Vela drags folk together, Bram refuses to fall over. Click Deploy on one.' },
      ],
      hint: 'Heroes earn XP and fight at full strength. You can’t build while playing one — press H to switch back.',
    } : {
      kicker: 'The Sunken Road · Heroes join',
      lines: [
        { who: 'Leader', text: 'The Wardens are here. Am I still the one with the hammer?' },
        { who: 'Carpenter', text: 'Not anymore. Press H or click Change role, then pick a Warden and deploy. Try Rowan, Vela or Bram.' },
      ],
      hint: 'Press H any time to change roles. Switching mid-fight kills your old character and starts the respawn timer.',
    },
  },
  {
    id: 'road-controls',
    frontier: 4,
    title: 'Play your Warden',
    applies: c => c.journey && c.frontier === 4 && c.discovered >= 4 &&
      isHeroClass(c.hero) && !c.hero?.respawn && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && isHeroClass(c.hero) &&
      Array.isArray(c.hero?.cool) && c.hero.cool.some(n => n > 0),
    target: '#tools',
    dim: false,
    ttl: 15000,
    dialog: {
      kicker: 'The Sunken Road · Hero controls',
      lines: [
        { who: 'Leader', text: 'Right. Arrow, magic or a very large shield. What do I do with it?' },
        { who: 'Carpenter', text: 'Right-click to move or attack. Press Q, W, E or R to cast a skill, then click the map. Escape cancels.' },
      ],
      hint: 'You have a skill point: press Ctrl+Q, or click + on a skill, to learn it. Escort the teal creeps, break the red towers, then the nexus.',
    },
  },
  {
    id: 'camp-pick',
    frontier: 5,
    title: 'Deploy as Rifleman',
    applies: c => c.journey && c.frontier === 5 && c.camp &&
      !isRanger(c.hero) && c.phase !== 'lost',
    complete: c => c.journey && c.frontier === 5 && c.camp && isRanger(c.hero),
    target: c => c.deployOpen ? '.deploy-group.crew .deploy-card' : '#role',
    dialog: c => c.deployOpen ? {
      kicker: 'Timberwatch · A new role',
      lines: [
        { who: 'Leader', text: 'A rifle. I’ve never held one of these.' },
        { who: 'Carpenter', text: 'Point the dangerous end at the red coats. Click Deploy as Rifleman — the fight starts the moment you do.' },
      ],
      hint: 'WASD move · Click fire · R reload · Q trip mine · E grenade · Space jump. Hold a flag to drain Red tickets.',
    } : {
      kicker: 'Timberwatch · A new role',
      lines: [
        { who: 'Leader', text: 'A rifle. I’ve never held one of these.' },
        { who: 'Carpenter', text: 'Press H or click Deploy to open the deployment screen. Pick the Rifleman — the fight starts when you deploy.' },
      ],
      hint: 'WASD move · Click fire · R reload · Q trip mine · E grenade · Space jump.',
    },
  },
  {
    id: 'camp-controls',
    frontier: 5,
    title: 'Hold the flags',
    applies: c => c.journey && c.frontier === 5 && c.camp && c.campWinner == null &&
      isRanger(c.hero) && c.phase !== 'lost',
    complete: c => c.journey && c.frontier === 5 && c.camp && c.campWinner != null,
    target: '#ticketBoard',
    dim: false,
    ttl: 12000,
    dismissOnInput: true,
    dialog: {
      kicker: 'Timberwatch · Flag battle',
      lines: [
        { who: 'Leader', text: 'Five against five. Three flags. How do we win?' },
        { who: 'Carpenter', text: 'Stand in a flag to take it. Every flag you hold drains one Red ticket a second. Every death costs one. Shoot straight.' },
      ],
      hint: 'WASD move · Click fire · R reload · Q trip mine · E grenade · Space jump · H change role.',
    },
  },
]

export const coachStepIds = coachSteps.map(step => step.id)

export function readCoachProgress(storage) {
  try {
    const raw = storage?.getItem(coachStorageKey)
    if (!raw) return { done: [], skipped: false }
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') return { done: [], skipped: false }
    const done = Array.isArray(data.done)
      ? [...new Set(data.done.filter(id => typeof id === 'string' && coachStepIds.includes(id)))]
      : []
    return { done, skipped: data.skipped === true }
  } catch {
    return { done: [], skipped: false }
  }
}

export function writeCoachProgress(storage, progress) {
  try {
    storage?.setItem(coachStorageKey, JSON.stringify({
      done: [...new Set(progress.done)].filter(id => coachStepIds.includes(id)),
      skipped: !!progress.skipped,
    }))
  } catch {}
}

export function coachStepFor(ctx, progress = { done: [], skipped: false }) {
  if (progress.skipped || !ctx.journey || ctx.phase === 'lost') {
    return { step: null, done: [...new Set(progress.done)] }
  }
  const done = new Set(progress.done)
  for (const def of coachSteps) {
    if (done.has(def.id)) continue
    if (def.complete?.(ctx)) done.add(def.id)
  }
  const step = coachSteps.find(def => !done.has(def.id) && def.applies(ctx) && !def.complete?.(ctx)) ?? null
  return { step, done: [...done] }
}

export function resolveCoachStep(def, ctx) {
  if (!def) return null
  const dialog = typeof def.dialog === 'function' ? def.dialog(ctx) : def.dialog
  const target = typeof def.target === 'function' ? def.target(ctx) : def.target
  return {
    id: def.id,
    frontier: def.frontier,
    title: def.title,
    target: target ?? null,
    dim: def.dim !== false,
    ttl: def.ttl ?? 0,
    dismissOnInput: !!def.dismissOnInput,
    kicker: dialog?.kicker ?? '',
    lines: Array.isArray(dialog?.lines) ? dialog.lines : [],
    hint: dialog?.hint ?? '',
  }
}

const TARGET_PAD = 6
const CARD_GAP = 12
const VIEW_PAD = 8

function elementVisible(el) {
  if (!el || el.hidden || el.getClientRects().length === 0) return false
  const style = getComputedStyle(el)
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
}

function spotRect(el, pad = TARGET_PAD) {
  const r = el.getBoundingClientRect()
  if (!(r.width > 0 && r.height > 0)) return null
  return {
    left: r.left - pad,
    top: r.top - pad,
    right: r.right + pad,
    bottom: r.bottom + pad,
    width: r.width + pad * 2,
    height: r.height + pad * 2,
  }
}

export function createCoach(app, { toast = () => {} } = {}) {
  const root = document.createElement('div')
  root.id = 'coachRoot'
  root.className = 'coach-layer'
  root.hidden = true
  const spot = document.createElement('div')
  spot.className = 'coach-spot'
  const card = document.createElement('section')
  card.className = 'coach-card'
  card.setAttribute('role', 'region')
  card.setAttribute('aria-label', 'Guided tip')
  root.append(spot, card)
  document.body.append(root)

  let progress = readCoachProgress(localStorage)
  let activeId = null
  let activeKey = ''
  let active = null
  let shownAt = 0
  let lastCheck = -Infinity
  let currentTarget = null
  let currentContainer = null
  let inputHooked = false
  let ttlTimer = 0

  function persist() {
    writeCoachProgress(localStorage, progress)
  }

  function hide() {
    root.hidden = true
    spot.hidden = true
    if (currentContainer && root.parentElement !== document.body) root.remove()
    if (root.parentElement !== document.body) document.body.append(root)
    currentTarget = null
    currentContainer = null
    clearTimeout(ttlTimer)
    ttlTimer = 0
  }

  function markDone(id = activeId) {
    if (!id) return
    if (!progress.done.includes(id)) {
      progress.done = [...progress.done, id]
      persist()
    }
    if (id === activeId) {
      activeId = null
      activeKey = ''
      active = null
      hide()
    }
  }

  function skipAll() {
    progress = { done: [...new Set([...progress.done, ...coachStepIds])], skipped: true }
    persist()
    activeId = null
    activeKey = ''
    active = null
    hide()
  }

  function dismiss() {
    if (!activeId) return
    markDone(activeId)
    update(true, performance.now())
  }

  function onAnyInput() {
    if (!active?.dismissOnInput) return
    if (performance.now() - shownAt < 300) return
    markDone(activeId)
    update(true, performance.now())
  }

  function hookInput(on) {
    if (on === inputHooked) return
    inputHooked = on
    if (on) {
      window.addEventListener('keydown', onAnyInput, true)
      window.addEventListener('pointerdown', onAnyInput, true)
    } else {
      window.removeEventListener('keydown', onAnyInput, true)
      window.removeEventListener('pointerdown', onAnyInput, true)
    }
  }

  function renderCard(view) {
    card.dataset.step = view.id
    card.replaceChildren()
    const head = document.createElement('div')
    head.className = 'coach-head'
    const kicker = document.createElement('span')
    kicker.className = 'coach-kicker'
    kicker.textContent = view.kicker || ('Frontier ' + view.frontier)
    const skip = document.createElement('button')
    skip.type = 'button'
    skip.className = 'coach-skip'
    skip.textContent = 'Skip tips'
    skip.setAttribute('aria-label', 'Skip all guided tips')
    skip.onclick = skipAll
    head.append(kicker, skip)
    const title = document.createElement('strong')
    title.className = 'coach-title'
    title.textContent = view.title
    card.append(head, title)
    if (view.lines.length) {
      const lines = document.createElement('div')
      lines.className = 'coach-lines'
      for (const line of view.lines) {
        const row = document.createElement('p')
        row.className = 'coach-line'
        row.dataset.who = /leader/i.test(line.who) ? 'leader' : 'carpenter'
        const who = document.createElement('b')
        who.className = 'coach-who'
        who.textContent = line.who
        const text = document.createElement('span')
        text.textContent = line.text
        row.append(who, text)
        lines.append(row)
      }
      card.append(lines)
    }
    if (view.hint) {
      const hint = document.createElement('p')
      hint.className = 'coach-hint'
      hint.textContent = view.hint
      card.append(hint)
    }
    const foot = document.createElement('div')
    foot.className = 'coach-foot'
    const progressLabel = document.createElement('span')
    progressLabel.className = 'coach-progress'
    progressLabel.textContent = view.frontier + ' / 5 · ' + view.title
    const next = document.createElement('button')
    next.type = 'button'
    next.className = 'coach-next'
    next.textContent = 'Got it'
    next.onclick = dismiss
    foot.append(progressLabel, next)
    card.append(foot)
  }

  function placeCard(rect, bounds) {
    const w = card.offsetWidth || 330
    const h = card.offsetHeight || 170
    if (!rect) {
      const left = Math.max(VIEW_PAD, Math.min(window.innerWidth - w - VIEW_PAD, (window.innerWidth - w) / 2))
      const top = Math.max(VIEW_PAD, Math.min(window.innerHeight - h - VIEW_PAD, window.innerHeight * 0.2))
      card.style.left = Math.round(left) + 'px'
      card.style.top = Math.round(top) + 'px'
      return
    }
    const below = rect.bottom + CARD_GAP
    const above = rect.top - CARD_GAP - h
    let top
    if (below + h <= bounds.bottom) top = below
    else if (above >= bounds.top) top = above
    else top = Math.max(bounds.top, Math.min(bounds.bottom - h, below <= bounds.bottom - h ? below : above))
    const cx = (rect.left + rect.right) / 2
    const left = Math.max(bounds.left, Math.min(bounds.right - w, cx - w / 2))
    card.style.left = Math.round(left) + 'px'
    card.style.top = Math.round(top) + 'px'
  }

  function place() {
    if (root.hidden || !active) return
    const viewport = {
      left: VIEW_PAD, top: VIEW_PAD,
      right: window.innerWidth - VIEW_PAD, bottom: window.innerHeight - VIEW_PAD,
    }
    const el = currentTarget
    const rect = el && elementVisible(el) ? spotRect(el) : null
    const dialog = el?.closest?.('dialog[open]') ?? null
    const bounds = dialog
      ? (() => {
          const r = dialog.getBoundingClientRect()
          return {
            left: Math.max(viewport.left, r.left + VIEW_PAD),
            top: Math.max(viewport.top, r.top + VIEW_PAD),
            right: Math.min(viewport.right, r.right - VIEW_PAD),
            bottom: Math.min(viewport.bottom, r.bottom - VIEW_PAD),
          }
        })()
      : viewport
    if (rect) {
      spot.hidden = false
      spot.style.left = Math.round(rect.left) + 'px'
      spot.style.top = Math.round(rect.top) + 'px'
      spot.style.width = Math.round(rect.width) + 'px'
      spot.style.height = Math.round(rect.height) + 'px'
      spot.classList.toggle('no-dim', !active.dim)
    } else {
      spot.hidden = true
    }
    placeCard(rect, bounds)
  }

  function targetElement(selector) {
    if (!selector) return null
    try {
      const el = document.querySelector(selector)
      return el && elementVisible(el) ? el : null
    } catch {
      return null
    }
  }

  function refresh(now = performance.now()) {
    const g = app.g
    if (!g) {
      activeId = null
      activeKey = ''
      active = null
      hide()
      return
    }
    const deployOpen = !!document.getElementById('deploy')?.open
    const journalOpen = !!document.getElementById('journal')?.open
    const ctx = coachContext(g, { deployOpen, journalOpen, selected: app.selected })
    const next = coachStepFor(ctx, progress)
    if (next.done.length !== progress.done.length) {
      progress.done = next.done
      persist()
    }
    const view = resolveCoachStep(next.step, ctx)
    if (!view) {
      activeId = null
      activeKey = ''
      active = null
      hide()
      return
    }
    const key = JSON.stringify(view)
    if (view.id !== activeId) {
      activeId = view.id
      shownAt = now
      clearTimeout(ttlTimer)
      ttlTimer = 0
    }
    active = view
    if (view.ttl > 0 && !ttlTimer) {
      ttlTimer = setTimeout(() => {
        ttlTimer = 0
        if (activeId === view.id) {
          markDone(view.id)
          update(true, performance.now())
        }
      }, view.ttl)
    }
    hookInput(!!view.dismissOnInput)
    if (key !== activeKey) {
      activeKey = key
      renderCard(view)
    }
    // The callout sits in whichever top layer owns the highlighted control.
    const target = targetElement(view.target)
    const openDialogs = [...document.querySelectorAll('dialog[open]')]
    const owner = target?.closest?.('dialog[open]') ?? null
    if (openDialogs.length && !owner) {
      hide()
      currentTarget = null
      return
    }
    currentTarget = target
    if (owner) {
      if (root.parentElement !== owner) owner.append(root)
      if (currentContainer !== owner) currentContainer = owner
    } else if (root.parentElement !== document.body) {
      document.body.append(root)
      currentContainer = null
    }
    root.hidden = false
    place()
  }

  function update(force = false, now = performance.now()) {
    if (!force && now - lastCheck < COACH_STEP_MS) return
    lastCheck = now
    refresh(now)
  }

  function tick(now = performance.now()) {
    if (active) place()
    update(false, now)
  }

  function reset() {
    activeId = null
    activeKey = ''
    active = null
    hide()
    hookInput(false)
    lastCheck = -Infinity
  }

  function replay() {
    try { localStorage.removeItem(coachStorageKey) } catch {}
    progress = { done: [], skipped: false }
    reset()
    update(true, performance.now())
  }

  // Block starting the first wave while the ruin tip is still asking the player
  // to look around. Dismissing or skipping the tip releases the button.
  document.addEventListener('click', event => {
    if (activeId !== 'ravine-discovery') return
    const button = event.target instanceof Element ? event.target.closest('#startWave') : null
    if (!button) return
    event.preventDefault()
    event.stopImmediatePropagation()
    toast('Poke the ruin first — the glowing marker beside the road.')
  }, true)

  return { update, tick, reset, replay, refresh, skipAll }
}
