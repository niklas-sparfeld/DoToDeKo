// Construction command panels: worker simple/trade tower rows, Choose trade
// button and the catalog guide/enemy reference rows. createHud keeps update
// ordering, blueprint quickbar coupling and shared tooltip state.
import { rules } from './config.js'
import { simpleTowerIndices, tradeTowerIndices } from './expedition.js'
import { towerDescription, itemStats } from './choices.js'
import { towerIcons, towerIconKey } from './icons.js'
import { statGrid } from './statView.js'
import { isForkedPath } from './forked-path-map.js'
import { isThreeWatches } from './three-watches-map.js'
import { tradeFor, tradeLocked, watchTrades, isWatchWorld, supportTowerIndices } from './watch-trades.js'
import { isBlueprintType } from './builders.js'
import { itemDisplayName, itemDisplayDescription } from './roster.js'
import { enemyStats } from './hud-status.js'
import { t as tr, content } from './i18n.js'

const $ = (id) => document.getElementById(id)

export function createConstructionHud(app, {
  showTip, hideTip, openDraft, select, renderBlueprintQuickbar,
}) {
  let towerBarKey = ''

  function towerButtonKey(g) {
    const player = g?.hero?.player ?? app.seat
    return JSON.stringify([isWatchWorld(g)
      ? [tradeFor(g, player), tradeLocked(g, player), tradeTowerIndices(g, player), watchTrades(g).length, supportTowerIndices(g)]
      : 'ordinary'])
  }

  function emptyCommandButton(key) {
    const button = document.createElement('button')
    button.type = 'button'
    button.disabled = true
    button.className = 'empty'
    button.tabIndex = -1
    button.setAttribute('aria-hidden', 'true')
    const badge = document.createElement('kbd')
    badge.textContent = key
    button.append(badge)
    return button
  }

  function appendTowerButton(host, index, key, slotKind, slot) {
    const tower = rules.towers[index]
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.index = String(index)
    if (slotKind) button.dataset[slotKind + 'Slot'] = String(slot)
    const description = towerDescription(index, app.g) + (key ? ' (' + key + ')' : '')
    button.dataset.description = slotKind === 'trade' && slot >= 2
      ? tr('commands.supportPlan', { plan: description }) : description
    button.title = button.dataset.description
    button.setAttribute('aria-label', button.dataset.description)
    button.setAttribute('data-tower-index', String(index))
    button.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true">' +
      (towerIcons[towerIconKey(tower)] ?? '') +
      '</svg><kbd>' +
      key +
      '</kbd><small>' +
      tower.levels[0].cost +
      'g</small>'
    button.style.color = tower.color
    button.onclick = () => select(index)
    button.onpointerenter = () => {
      if (!button.disabled) showTip({ kind: 'tower', index })
    }
    button.onpointerleave = () => hideTip()
    host.append(button)
  }

  function towerButtons() {
    const g = app.g
    const player = g?.hero?.player ?? app.seat
    const simpleHost = $('towers')
    if (simpleHost) {
      simpleHost.replaceChildren()
      const simple = simpleTowerIndices()
      for (let slot = 0; slot < 5; slot++) {
        const key = app.bindingLabel?.('builder', 'tower' + slot) ?? (slot === 4 ? 'T' : 'yxcv'[slot].toUpperCase())
        const index = simple[slot]
        if (index == null || !rules.towers[index]) simpleHost.append(emptyCommandButton(key))
        else appendTowerButton(simpleHost, index, key, 'simple', slot)
      }
    }
    const tradeHost = $('tradeTowers')
    if (tradeHost) {
      tradeHost.replaceChildren()
      const trades = g && isWatchWorld(g) ? watchTrades(g) : []
      const chosen = g && isWatchWorld(g) ? tradeFor(g, player) : null
      const locked = g && isWatchWorld(g) ? tradeLocked(g, player) : false
      if (trades.length && !chosen && !locked) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'choose-trade'
        button.dataset.chooseTrade = 'true'
        button.textContent = tr('commands.chooseTrade')
        button.setAttribute('aria-label', tr('commands.chooseTrade'))
        button.title = tr('commands.chooseTrade')
        button.onclick = () => {
          hideTip()
          openDraft?.()
        }
        tradeHost.append(button)
      } else {
        const indices = [...(chosen ? tradeTowerIndices(g, player) : [null, null]), ...supportTowerIndices(g)]
        for (let slot = 0; slot < 4; slot++) {
          const index = indices[slot]
          const key = slot < 2
            ? (app.bindingLabel?.('builder', 'trade' + slot) ?? 'as'[slot].toUpperCase())
            : index == null ? 'DF'[slot - 2] : ''
          if (index == null || !rules.towers[index]) tradeHost.append(emptyCommandButton(key))
          else appendTowerButton(tradeHost, index, key, 'trade', slot)
        }
      }
    }
    towerBarKey = g ? towerButtonKey(g) : ''
  }

  function refreshCatalog() {
    towerButtons()
    if (app.g && isBlueprintType(app.g.hero?.type)) renderBlueprintQuickbar(app.g)
    $('hearts').textContent = '/' + rules.wave.hearts
    $('guide').replaceChildren()
    function guideRow(name, stats, note) {
      const row = document.createElement('div')
      row.className = 'guide-row'
      if (name) {
        const title = document.createElement('strong')
        title.textContent = name
        row.append(title)
      }
      if (stats?.length) row.append(statGrid(stats, { inline: true, compact: true, focusable: false }))
      if (note) {
        const small = document.createElement('small')
        small.textContent = note
        row.append(small)
      }
      $('guide').append(row)
    }
    for (const [index, entry] of rules.loadouts.items.entries()) {
      if (index === 0 || entry.secret) continue
      guideRow(itemDisplayName(entry), itemStats(entry), itemDisplayDescription(entry))
    }
    for (const [enemyId, u] of Object.entries(rules.wave.enemies)) {
      const shown = u === rules.wave.enemies.champion
        ? { ...u, hp: rules.wave.lane.championHP, attack: rules.wave.lane.championAttack }
        : u
      guideRow(content('enemy', enemyId, 'name', shown.name), enemyStats(shown))
    }
    for (const style of rules.wave.styles ?? []) {
      guideRow(tr('hud.styleWaves', { name: content('style', style.id, 'name', style.name) }), [],
        content('style', style.id, 'hint', style.hint ?? ''))
    }
  }

  return {
    towerButtonKey, towerButtons, refreshCatalog,
    emptyCommandButton, key: () => towerBarKey,
  }
}
