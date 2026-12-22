import { browserStorage } from './browser-storage.js'
// First-five-lands guided tips. Pure step selection lives here so the model can
// be tested without a browser; createCoach owns the spotlight and callout UI.
import { sectorOf } from './world.js'
import { isBuilderType } from './builders.js'
import { t } from './i18n.js'

export const coachStorageKey = 'bramblewatch.coach.v1'
export const COACH_STEP_MS = 80

const activeHero = hero => !!hero?.active
const isHeroClass = hero => activeHero(hero) && Number.isInteger(hero.type) && hero.type >= 0
const isBuilder = hero => activeHero(hero) && isBuilderType(hero.type)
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
    keys: options.keys ?? null,
  }
}

function discoveryTarget(ctx) {
  return ctx.journalOpen ? '#journal #copyPlan' : '#ruin'
}

const towerBar = c => c.hero?.type === -2 ? '#blueprintQuickbar' : '#towers'

export const coachSteps = [
  {
    id: 'ravine-deploy',
    frontier: 1,
    applies: c => c.journey && c.frontier === 1 && !isBuilder(c.hero),
    complete: c => c.journey && c.frontier === 1 && isBuilder(c.hero),
    target: c => c.deployOpen ? '.deploy-group.crew .deploy-card' : '#role',
    tip: 'Open the deployment screen and choose Builder or Blueprint to place towers.',
  },
  {
    id: 'ravine-discovery',
    frontier: 1,
    applies: c => c.journey && c.frontier === 1 && c.discovered < 1 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 1 && c.discovered >= 1,
    target: discoveryTarget,
    tip: 'Open the abandoned outpost to find your first tower plans.',
  },
  {
    id: 'ravine-build',
    frontier: 1,
    applies: c => c.journey && c.frontier === 1 && c.discovered >= 1 &&
      c.localTowers.length === 0 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 1 && c.discovered >= 1 && c.localTowers.length > 0,
    target: towerBar,
    tip: c => c.hero?.type === -2
      ? 'Pick the Watchtower from the quickbar (1) and place it on grass beside a bend.'
      : 'Choose a Watchtower (' + (c.keys?.tower ?? 'Q') + ') and place it on grass beside a bend to cover more of the road.',
  },
  {
    id: 'ravine-wave',
    frontier: 1,
    applies: c => c.journey && c.frontier === 1 && c.discovered >= 1 && c.phase === 'plan' &&
      c.localTowers.length > 0 && !c.camp,
    complete: c => c.journey && c.frontier === 1 && (c.phase === 'play' || (c.g?.wave ?? 0) > 0),
    target: '#startWave',
    tip: 'Start the wave when you’re ready, or wait for the countdown. You can keep building during the wave.',
  },
  {
    id: 'forest-discovery',
    frontier: 2,
    applies: c => c.journey && c.frontier === 2 && c.discovered < 2 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2,
    target: discoveryTarget,
    tip: 'Open the fallen observatory to unlock Spires and level II upgrades.',
  },
  {
    id: 'forest-build',
    frontier: 2,
    applies: c => c.journey && c.frontier === 2 && c.discovered >= 2 &&
      c.localTowers.length === 0 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2 && c.localTowers.length > 0,
    target: towerBar,
    tip: 'Choose a tower and place it here. Each land has its own gold, and your old towers stay behind.',
  },
  {
    id: 'forest-upgrade',
    frontier: 2,
    applies: c => c.journey && c.frontier === 2 && c.discovered >= 2 &&
      c.localTowers.length > 0 && c.localLevel < 1 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 2 && c.discovered >= 2 && c.localLevel >= 1,
    target: c => c.selectedLocal ? '#upgrade' : null,
    tip: c => c.selectedLocal
      ? 'Choose Upgrade. Level II costs gold and uses the same tower slot.'
      : 'Select a tower in this land to upgrade it to level II.',
  },
  {
    id: 'foundry-discovery',
    frontier: 3,
    applies: c => c.journey && c.frontier === 3 && c.discovered < 3 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 3 && c.discovered >= 3,
    target: discoveryTarget,
    tip: 'Open the ivy-covered forge to unlock level III upgrades.',
  },
  {
    id: 'foundry-upgrade',
    frontier: 3,
    applies: c => c.journey && c.frontier === 3 && c.discovered >= 3 &&
      c.localLevel < 2 && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 3 && c.discovered >= 3 && c.localLevel >= 2,
    target: c => c.selectedLocal ? '#upgrade' : c.localTowers.length === 0 ? towerBar(c) : null,
    tip: c => !c.localTowers.length
      ? 'Place a tower near a bend. You can now upgrade it to level III.'
      : c.selectedLocal ? 'Use Upgrade to reach level III.' : 'Select a tower here to upgrade it to level III.',
  },
  {
    id: 'road-meet',
    frontier: 4,
    applies: c => c.journey && c.frontier === 4 && c.discovered < 4 &&
      c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && c.discovered >= 4,
    target: discoveryTarget,
    tip: 'Open the journal from Story & Help to meet the Wardens.',
  },
  {
    id: 'road-switch',
    frontier: 4,
    applies: c => c.journey && c.frontier === 4 && c.discovered >= 4 &&
      !isHeroClass(c.hero) && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && c.discovered >= 4 && isHeroClass(c.hero),
    target: c => c.deployOpen ? '.deploy-group.warden' : '#role',
    tip: 'Use the deployment button to switch to a Warden. Switch during planning to avoid a respawn delay.',
  },
  {
    id: 'road-controls',
    frontier: 4,
    applies: c => c.journey && c.frontier === 4 && c.discovered >= 4 &&
      isHeroClass(c.hero) && !c.hero?.respawn && c.phase !== 'lost' && !c.camp,
    complete: c => c.journey && c.frontier === 4 && isHeroClass(c.hero) &&
      Array.isArray(c.hero?.cool) && c.hero.cool.some(n => n > 0),
    target: '#tools',
    ttl: 15000,
    tip: c => 'Right-click to move or attack. Press ' + (c.keys?.attackMove ?? 'A') +
      ' then click to attack-move. Press ' + (c.keys?.stop ?? 'S') +
      ' to stop. Learn a skill with Ctrl+' + (c.keys?.cast0 ?? 'Q') + ', then press ' +
      (c.keys?.cast0 ?? 'Q') + ' and choose a target.',
  },
  {
    id: 'camp-pick',
    frontier: 5,
    applies: c => c.journey && c.frontier === 5 && c.camp &&
      !isRanger(c.hero) && c.phase !== 'lost',
    complete: c => c.journey && c.frontier === 5 && c.camp && isRanger(c.hero),
    target: c => c.deployOpen ? '.deploy-group.crew .deploy-card' : '#role',
    tip: 'Use the deployment button and deploy as Rifleman to join the flag battle.',
  },
  {
    id: 'camp-controls',
    frontier: 5,
    applies: c => c.journey && c.frontier === 5 && c.camp && c.campWinner == null &&
      isRanger(c.hero) && c.phase !== 'lost',
    complete: c => c.journey && c.frontier === 5 && c.camp && c.campWinner != null,
    target: '#ticketBoard',
    ttl: 12000,
    dismissOnInput: true,
    tip: 'Stand by a flag to capture it. Each uncontested flag drains one enemy ticket per second.',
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

function tipFor(def, ctx) {
  const keys = ctx.keys ?? {}
  switch (def.id) {
    case 'ravine-build':
      return ctx.hero?.type === -2 ? t('coach.tip.ravineBuildBlueprint') : t('coach.tip.ravineBuild', { key: keys.tower ?? 'Q' })
    case 'forest-upgrade':
      return ctx.selectedLocal ? t('coach.tip.forestUpgradeSelected') : t('coach.tip.forestUpgrade')
    case 'foundry-upgrade':
      return !ctx.localTowers.length ? t('coach.tip.foundryUpgradePlace')
        : ctx.selectedLocal ? t('coach.tip.foundryUpgradeSelected') : t('coach.tip.foundryUpgrade')
    case 'road-controls':
      return t('coach.tip.roadControls', {
        attackMove: keys.attackMove ?? 'A', stop: keys.stop ?? 'S', cast0: keys.cast0 ?? 'Q',
      })
    default:
      return t('coach.tip.' + def.id, undefined, typeof def.tip === 'function' ? def.tip(ctx) : def.tip)
  }
}

export function resolveCoachStep(def, ctx) {
  if (!def) return null
  const target = typeof def.target === 'function' ? def.target(ctx) : def.target
  return {
    id: def.id,
    tip: tipFor(def, ctx),
    target: target ?? null,
    ttl: def.ttl ?? 0,
    dismissOnInput: !!def.dismissOnInput,
  }
}

export function createCoach(app, { toast = () => {} } = {}) {
  const card = document.createElement('section')
  card.className = 'coach-card'
  card.hidden = true
  card.setAttribute('aria-label', t('coach.guidedTip'))
  card.innerHTML = `
    <p aria-live="polite"></p>
    <button type="button" class="coach-skip">${t('coach.skipAll')}</button>
    <button type="button" class="coach-next">${t('coach.gotIt')}</button>`
  card.querySelector('.coach-skip').onclick = skipAll
  card.querySelector('.coach-next').onclick = dismiss
  document.body.append(card)

  let progress = readCoachProgress(browserStorage())
  let activeId = null
  let active = null
  let shownAt = 0
  let lastCheck = -Infinity
  let currentTarget = null
  let inputHooked = false
  let ttlTimer = 0

  function persist() {
    writeCoachProgress(browserStorage(), progress)
  }

  function highlight(target) {
    if (target === currentTarget) return
    currentTarget?.classList.remove('coach-spot')
    currentTarget = target
    target?.classList.add('coach-spot')
  }

  function hide(target = null) {
    highlight(target)
    card.hidden = true
    hookInput(false)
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
      active = null
      hide()
    }
  }

  function skipAll() {
    progress = { done: [...new Set([...progress.done, ...coachStepIds])], skipped: true }
    persist()
    activeId = null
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

  function place() {
    const rect = currentTarget?.getBoundingClientRect()
    const w = card.offsetWidth, h = card.offsetHeight
    const cx = rect ? rect.left + rect.width / 2 : innerWidth / 2
    const above = rect && rect.top - h - 16
    const top = !rect ? innerHeight * 0.2
      : currentTarget.id === 'ruin' && above >= 100 ? above
      : rect.bottom + 16 + h <= innerHeight - 8 ? rect.bottom + 16 : above
    card.style.left = Math.round(Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2))) + 'px'
    card.style.top = Math.round(Math.max(8, Math.min(innerHeight - h - 8, top))) + 'px'
  }

  function refresh(now = performance.now()) {
    const g = app.g
    if (!g || progress.skipped || g.frontier > 5) {
      activeId = null
      active = null
      hide()
      return
    }
    const deployOpen = !!document.getElementById('deploy')?.open
    const journalOpen = !!document.getElementById('journal')?.open
    const keys = {
      tower: app.bindingLabel?.('builder', 'tower0') ?? 'Q',
      attackMove: app.bindingLabel?.('hero', 'attackMove') ?? 'A',
      stop: app.bindingLabel?.('hero', 'stop') ?? 'S',
      cast0: app.bindingLabel?.('hero', 'cast0') ?? 'Q',
    }
    const ctx = coachContext(g, { deployOpen, journalOpen, selected: app.selected, keys })
    const next = coachStepFor(ctx, progress)
    if (next.done.length !== progress.done.length) {
      progress.done = next.done
      persist()
    }
    const view = resolveCoachStep(next.step, ctx)
    if (!view) {
      activeId = null
      active = null
      hide()
      return
    }
    const target = view.target && document.querySelector(view.target)
    const owner = target?.closest('dialog[open]')
    // Deployment and the journal already explain their actions. Accent the
    // real control so the cue scrolls with it and never covers the text.
    if (document.querySelector('dialog[open]') || app.guiding ||
        (view.target === '#towers' && app.tool === 'build') ||
        (view.target === '#blueprintQuickbar' && app.blueprint?.hand) ||
        (view.target && !target?.getClientRects().length)) {
      const actionable = owner && !target.disabled && (owner.id !== 'journal' || target.textContent !== t('deploy.close'))
      hide(actionable ? target : null)
      activeId = null
      active = null
      return
    }
    if (view.id !== activeId || view.tip !== active?.tip) {
      card.dataset.step = view.id
      card.querySelector('p').textContent = view.tip
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.animate([{ opacity: 0, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
          { duration: 420, easing: 'ease-out' })
      }
    }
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
    highlight(target)
    card.hidden = false
    place()
  }

  function update(force = false, now = performance.now()) {
    if (!force && now - lastCheck < COACH_STEP_MS) return
    lastCheck = now
    refresh(now)
  }

  function tick(now = performance.now()) {
    if (active && currentTarget?.id === 'ruin') place()
    update(false, now)
  }

  function reset() {
    activeId = null
    active = null
    hide()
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
    toast(t('coach.copyFirst'))
  }, true)

  function refreshLanguage() {
    card.setAttribute('aria-label', t('coach.guidedTip'))
    card.querySelector('.coach-skip').textContent = t('coach.skipAll')
    card.querySelector('.coach-next').textContent = t('coach.gotIt')
    if (active) {
      active.tip = tipFor(coachSteps.find(step => step.id === active.id), coachContext(app.g, {
        deployOpen: !!document.getElementById('deploy')?.open,
        journalOpen: !!document.getElementById('journal')?.open,
        selected: app.selected,
        keys: {
          tower: app.bindingLabel?.('builder', 'tower0') ?? 'Q',
          attackMove: app.bindingLabel?.('hero', 'attackMove') ?? 'A',
          stop: app.bindingLabel?.('hero', 'stop') ?? 'S',
          cast0: app.bindingLabel?.('hero', 'cast0') ?? 'Q',
        },
      }))
      card.querySelector('p').textContent = active.tip
    }
    update(true, performance.now())
  }

  return { update, tick, reset, replay, refresh, skipAll, refreshLanguage }
}
