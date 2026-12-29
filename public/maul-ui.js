// Compact German Maul War strip: both sides' lives and income, launch clock,
// reserved slots, send buttons with real stats and recent outgoing results.
import { rules } from './config.js'
import { t } from './i18n.js'
import { maulOrderCatalog, maulSlotsAt } from './maul.js'

const $ = id => document.getElementById(id)
function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function orderLabel(orderId, tier) {
  const base = t('maul.order.' + orderId, undefined, orderId)
  return tier ? base + ' · ' + t('maul.veteran') : base
}

function orderStatsText(order) {
  const unit = order.unitStats
  return t('maul.orderStats', {
    count: order.count, hp: unit.hp, attack: unit.attack, speed: unit.speed,
    armor: unit.armor, resist: unit.resist, plate: unit.plate, leak: order.leakDamage,
  })
}

export function createMaulUi({ app, send, toast }) {
  const root = $('maulHud')
  if (!root) return { update() {}, reset() {} }
  let lastKey = '', lastSlots = ''
  let bound = false
  function bind() {
    if (bound) return
    bound = true
    root.addEventListener('click', event => {
      const target = event.target instanceof Element ? event.target.closest('[data-maul-action]') : null
      if (!target || target.disabled) return
      const action = target.dataset.maulAction
      if (action === 'view') {
        app.maulView = app.maulView === 'enemy' ? 'home' : 'enemy'
        lastKey = ''
        update()
        return
      }
      if (action === 'queue') {
        send('send', null, {
          action: 'queue', orderId: target.dataset.order, tier: Number(target.dataset.tier || 0),
        })
        return
      }
      if (action === 'cancel') {
        send('send', null, { action: 'cancel', id: Number(target.dataset.id) })
        return
      }
      if (action === 'move') {
        send('send', null, { action: 'move', id: Number(target.dataset.id), to: Number(target.dataset.to) })
        return
      }
      if (action === 'clear') send('send', null, { action: 'clear' })
    })
  }

  function reset() {
    lastKey = ''
    lastSlots = ''
    root.hidden = true
  }

  function update() {
    bind()
    const g = app.g
    if (!g?.maul || g.mode !== 'maul') {
      reset()
      return
    }
    root.hidden = false
    const m = g.maul
    const tuning = rules.wave.maul
    const homeSide = g.maulBoard?.side ?? 0
    const enemySide = 1 - homeSide
    const homeState = m.sides[homeSide]
    const enemyState = m.sides[enemySide]
    const homeLivesNow = g.hp, enemyLivesNow = m.rival.hp
    const homeIncome = tuning.baseIncome + (homeState.income ?? 0)
    const enemyIncome = tuning.baseIncome + (enemyState.income ?? 0)
    const nextLockIn = Math.max(0, Math.ceil((m.nextLockTick - g.tick) / 20))
    const slotsCap = maulSlotsAt(g, g.tick)
    const pendingIncome = homeState.orders.reduce((sum, order) => sum + (order.income ?? 0), 0)
    const result = m.result
    const resultView = result
      ? result.draw ? t('maul.result.draw') : result.winner === homeSide ? t('maul.result.win') : t('maul.result.loss')
      : ''
    const clockText = result
      ? t('maul.result.final', { result: resultView })
      : m.ordersClosed
        ? t('maul.finalStretch')
        : t('maul.attackIn', { seconds: nextLockIn })
    const payoutText = result
      ? t('maul.finalLives', { home: homeLivesNow, enemy: enemyLivesNow })
      : t('maul.nextPayout', { amount: homeIncome }) + ' · ' +
        t('maul.followingIncrease', { amount: pendingIncome })
    const viewText = app.maulView === 'enemy' ? t('maul.viewHome') : t('maul.viewEnemy')
    const catalog = maulOrderCatalog(g)
    const orderKey = catalog.map(order =>
      [order.key, order.locked, order.cost, order.income, order.leakDamage, order.unitStats.hp].join(':')).join('|')
    const slots = m.sides[homeSide].orders
    const shared = g.party.filter(h => h.active !== false).length > 1
    const editable = order => !result && !m.ordersClosed && (!shared || order.issuer === app.seat)
    const slotKey = JSON.stringify([homeSide, app.seat, shared, slotsCap, !!result, m.ordersClosed,
      slots.map(order => [order.id, order.key, order.issuer, order.cost, order.income])])
    const key = JSON.stringify([
      slotKey, g.gold, clockText, Math.ceil(g.tick / 20), homeLivesNow, enemyLivesNow,
      homeIncome, enemyIncome, pendingIncome, slotsCap, resultView, app.maulView,
      homeState.launches.slice(-2).map(launch => launch.orders.map(order =>
        [order.orderId, order.tier, order.count, order.spawned, order.killed, order.leaked, order.deepest])),
      orderKey,
    ])
    if (key === lastKey) return
    lastKey = key

    $('maulSideHomeName').textContent = t('maul.homeSide')
    $('maulSideEnemyName').textContent = t('maul.enemySide')
    $('maulLivesHome').textContent = String(homeLivesNow)
    $('maulLivesEnemy').textContent = String(enemyLivesNow)
    $('maulIncomeHome').textContent = '+' + homeIncome + 'G'
    $('maulIncomeEnemy').textContent = '+' + enemyIncome + 'G'
    $('maulHomeBanner').dataset.side = String(homeSide)
    $('maulEnemyBanner').dataset.side = String(enemySide)
    $('maulHomeBanner').textContent = homeSide === 0 ? '◆' : '▲'
    $('maulEnemyBanner').textContent = enemySide === 0 ? '◆' : '▲'
    $('maulAttackLabel').textContent = clockText
    $('maulPayoutLabel').textContent = payoutText
    const toggle = $('maulViewToggle')
    toggle.textContent = viewText
    toggle.setAttribute('aria-pressed', String(app.maulView === 'enemy'))
    const resultBox = $('maulResult')
    resultBox.hidden = !result
    if (result) {
      resultBox.replaceChildren()
      const line = el('strong', null, resultView + ' · ' +
        t('maul.result.reason.' + result.reason, undefined, result.reason) +
        ' · ' + t('maul.result.time', { seconds: Math.round(result.tick / 20) }))
      const timeline = el('div', 'maul-timeline')
      for (const event of (m.timeline ?? []).slice(-6)) {
        if (event.kind === 'lock') {
          timeline.append(el('span', null, t('maul.timelineLock', {
            seconds: Math.round(event.tick / 20), side: event.side === homeSide ? t('maul.homeSide') : t('maul.enemySide'),
            count: event.orders.length, income: event.incomeGain, payout: event.payout,
          })))
        } else if (event.kind === 'stretch') {
          timeline.append(el('span', null, t('maul.timelineStretch', { seconds: Math.round(event.tick / 20) })))
        } else if (event.kind === 'result') {
          timeline.append(el('span', null, t('maul.timelineResult', { seconds: Math.round(event.tick / 20) })))
        }
      }
      resultBox.append(line, timeline)
    }

    const ordersHost = $('maulOrders')
    // Keep the click target mounted while countdowns and battle results change.
    let visible = 0
    for (const order of catalog) {
      if (order.locked && order.tier === 1) continue
      const button = ordersHost.children[visible++] ?? el('button')
      button.className = 'maul-order side-' + homeSide
      button.type = 'button'
      button.dataset.maulAction = 'queue'
      button.dataset.order = order.orderId
      button.dataset.tier = String(order.tier)
      const affordable = (g.gold ?? 0) >= order.cost
      const queueFull = slots.length >= slotsCap
      button.disabled = !!result || m.ordersClosed || order.locked || !affordable || queueFull
      button.dataset.side = String(homeSide)
      button.title = orderStatsText(order)
      if (order.locked) button.classList.add('locked')
      if (!affordable) button.classList.add('poor')
      const portrait = el('span', 'maul-portrait', order.type === 'ox' ? 'O' : order.type === 'skitter' ? 's' :
        order.type === 'runner' ? 'r' : order.type === 'armored-guard' ? 'G' : 'R')
      portrait.dataset.type = order.type
      portrait.dataset.side = String(homeSide)
      const copy = el('span', 'maul-order-copy')
      copy.append(el('strong', null, orderLabel(order.orderId, order.tier)))
      const meta = el('small', null,
        (order.locked ? t('maul.unlocksIn', { seconds: Math.max(0, Math.ceil((order.unlockTick - g.tick) / 20)) })
          : t('maul.price', { cost: order.cost })) +
        ' · ' + t('maul.incomeGain', { amount: order.income }) +
        ' · ' + t('maul.leakDamage', { amount: order.leakDamage }))
      copy.append(meta)
      button.replaceChildren(portrait, copy)
      if (!button.parentNode) ordersHost.append(button)
    }

    while (ordersHost.childElementCount > visible) ordersHost.lastElementChild.remove()
    if (slotKey !== lastSlots) {
      lastSlots = slotKey
      $('maulSlotCount').textContent = slots.length + '/' + slotsCap
      const slotsHost = $('maulSlots')
      slotsHost.replaceChildren()
      if (!slots.length) slotsHost.append(el('small', 'maul-empty', t('maul.noOrders')))
      for (const [index, order] of slots.entries()) {
        const card = el('div', 'maul-slot side-' + homeSide)
        card.dataset.side = String(homeSide)
        const label = el('span', 'maul-slot-name', (index + 1) + '. ' + orderLabel(order.orderId, order.tier))
        const issuer = shared ? ' · ' + t('maul.issuer', { seat: order.issuer }) : ''
        const meta = el('small', null, t('maul.price', { cost: order.cost }) + ' · ' +
          t('maul.incomeGain', { amount: order.income }) + issuer)
        const controls = el('span', 'maul-slot-controls')
        const up = el('button', 'maul-mini', '▲')
        up.type = 'button'; up.dataset.maulAction = 'move'; up.dataset.id = String(order.id)
        up.dataset.to = String(index - 1); up.disabled = index === 0 || !editable(order)
        up.setAttribute('aria-label', t('maul.moveUp'))
        const down = el('button', 'maul-mini', '▼')
        down.type = 'button'; down.dataset.maulAction = 'move'; down.dataset.id = String(order.id)
        down.dataset.to = String(index + 1); down.disabled = index >= slots.length - 1 || !editable(order)
        down.setAttribute('aria-label', t('maul.moveDown'))
        const cancel = el('button', 'maul-mini danger', '×')
        cancel.type = 'button'; cancel.dataset.maulAction = 'cancel'; cancel.dataset.id = String(order.id)
        cancel.disabled = !editable(order)
        cancel.setAttribute('aria-label', t('maul.cancelOrder'))
        controls.append(up, down, cancel)
        card.append(label, meta, controls)
        slotsHost.append(card)
      }
      const clear = $('maulClear')
      clear.disabled = !slots.some(editable)
    }

    const resultsHost = $('maulResults')
    resultsHost.replaceChildren()
    const launches = homeState.launches.slice(-2).reverse()
    if (!launches.length) resultsHost.append(el('small', 'maul-empty', t('maul.noSends')))
    for (const launch of launches) {
      for (const order of launch.orders) {
        const row = el('span', 'maul-result-row side-' + homeSide)
        row.dataset.side = String(homeSide)
        const done = (order.killed ?? 0) + (order.leaked ?? 0)
        const status = order.spawned < order.count
          ? t('maul.groupWaiting', { spawned: order.spawned, count: order.count })
          : done >= order.count
            ? t('maul.groupDone', { killed: order.killed ?? 0, leaked: order.leaked ?? 0 })
            : t('maul.groupFighting', { killed: order.killed ?? 0, leaked: order.leaked ?? 0, count: order.count })
        row.append(el('b', null, orderLabel(order.orderId, order.tier)), el('small', null, status))
        resultsHost.append(row)
      }
    }
    // Keep English labels from leaking into the strip and make the side colors explicit.
    root.dataset.homeSide = String(homeSide)
  }

  return { update, reset }
}
