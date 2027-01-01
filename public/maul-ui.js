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

const keys = 'QWERASDFYXCV'
const icons = { patrol: '⚔', skitters: '✣', runners: '➤', guard: '♜', ox: '♉' }

export function createMaulUi({ app, send, toast }) {
  const panel = $('barracks'), grid = $('maulOrders'), queue = $('maulSlots')
  const income = $('maulIncome'), score = $('maulScore')
  let previous, lastLives, queueKey
  const issue = data => send('send', null, data)
  function reset() {
    panel.hidden = income.hidden = score.hidden = true
    previous = lastLives = queueKey = null
  }
  function update() {
    const g = app.g, m = g?.maul
    if (!m) return reset()
    const side = m.viewerSide ?? 0
    const builders = g.party.filter(h => h.side === side).length
    const home = m.sides[side], rival = m.sides[1 - side]
    const base = rules.wave.maul.baseIncome
    const slots = home.orders, capacity = maulSlotsAt(g, g.tick)
    const pending = slots.reduce((sum, o) => sum + o.income, 0)
    income.hidden = score.hidden = false
    income.textContent = '+' + (base + home.income) + ' / Runde' + (pending ? ' (+' + pending + ')' : '')
    income.title = t('maul.nextPayout', { amount: base + home.income }) + ' · ' + t('maul.followingIncrease', { amount: pending })
    score.textContent = 'Du ' + g.hp + ' ♥  ·  Gegner ' + rival.hp + ' ♥ (+' + (base + rival.income) + ')  ·  ⚔ ' + slots.length + '/' + capacity
    const recent = home.launches.findLast(launch => launch.orders.length)
    const report = recent?.orders.map(o => orderLabel(o.orderId, o.tier) + ' · ' +
      t('maul.groupFighting', { killed: o.killed, leaked: o.leaked, count: o.count })) ?? []
    score.title = ['Eigene Leben · Gegner und Einkommen · Kaserne (F2)', ...report].join('\n')
    if (lastLives != null && lastLives > rival.hp) toast('Durchbruch! Gegner −' + (lastLives - rival.hp) + ' ♥')
    lastLives = rival.hp
    panel.hidden = app.selection.kind !== 'barracks' || !g.hero.active || !!m.result
    if (panel.hidden) return
    const signature = JSON.stringify([g.gold, app.seat, app.online, builders, Math.floor(g.tick / 20), m.ordersClosed, slots])
    if (signature === previous) return
    previous = signature
    const editable = o => builders === 1 || o.issuer === app.seat
    const last = slots.findLast(editable)
    const disabled = !app.online || m.ordersClosed
    const nextQueue = JSON.stringify([disabled, app.seat, builders, slots])
    if (queueKey !== nextQueue) {
      queueKey = nextQueue
      renderQueue()
    }
    function renderQueue() {
      queue.replaceChildren()
      if (!slots.length) queue.textContent = t('maul.noOrders')
      for (const [index, o] of slots.entries()) {
        const row = el('div')
        row.append(el('span', null, orderLabel(o.orderId, o.tier) + (builders > 1 ? ' · P' + o.issuer : '')))
        for (const [symbol, label, to] of [['↑', 'moveUp', index - 1], ['↓', 'moveDown', index + 1], ['×', 'cancelOrder', null]]) {
          const button = el('button', null, symbol)
          button.title = t('maul.' + label)
          button.disabled = disabled || !editable(o) || (to != null && (to < 0 || to >= slots.length))
          button.onclick = () => issue({ action: to == null ? 'cancel' : 'move', id: o.id, to })
          row.append(button)
        }
        queue.append(row)
      }
    }
    function command(index, icon, caption, title, blocked, data, veteran = false) {
      const button = grid.children[index] ?? el('button')
      button.replaceChildren(el('kbd', null, keys[index]), el('b', null, icon), el('small', null, caption))
      button.classList.toggle('veteran', veteran)
      button.title = title
      button.setAttribute('aria-label', keys[index] + ' · ' + title)
      button.disabled = disabled || blocked
      button.onclick = () => issue(data)
      if (!button.parentNode) grid.append(button)
    }
    const catalog = maulOrderCatalog(g).sort((a, b) => a.tier - b.tier)
    for (const [index, o] of catalog.entries()) {
      const wait = Math.ceil((o.unlockTick - g.tick) / 20)
      const title = [orderLabel(o.orderId, o.tier), t('maul.price', o), t('maul.incomeGain', { amount: o.income }),
        orderStatsText(o), ...(o.locked ? [t('maul.unlocksIn', { seconds: wait })] : [])].join(' · ')
      command(index, icons[o.orderId], o.locked ? wait + 's' : o.cost + 'G', title,
        o.locked || slots.length >= capacity || g.gold < o.cost,
        { action: 'queue', orderId: o.orderId, tier: o.tier }, !!o.tier)
    }
    command(10, '↶', 'Zurück', t('maul.cancelOrder'), !last, { action: 'cancel', id: last?.id })
    command(11, '×', 'Leeren', 'Eigene Gruppen stornieren', !last, { action: 'clear' })
  }
  return { update, reset }
}
