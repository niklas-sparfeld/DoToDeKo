// Hero equipment panel: visible inventory slots, item drag/use actions,
// cooldown sweeps and selected item action. createHud keeps update ordering.
import { rules, itemKind, itemTint, INVENTORY_SIZE } from './config.js'
import { itemAt } from './inventory.js'
import { itemIcons, itemIconKey, svgWrap } from './icons.js'
import { itemDisplayName } from './roster.js'
import { t as tr } from './i18n.js'

const $ = (id) => document.getElementById(id)

export function createInventoryHud(app, { send, refused, update, itemDrag, showTip, hideTip }) {
  const ended = () => app.g.phase === 'lost'
  let selectedItem = null
  let lastUse = { key: '', at: 0 }
  let inventoryKey = ''
  let inventoryViews = []
  let inventoryHeroKey = ''

  function inventoryVisible(g) {
    const h = g.hero
    return !!h && h.active && Number.isInteger(h.type) && h.type >= 0 && !!rules.loadouts.heroes[h.type]
  }

  function selectItem(slot) {
    if (!app.g) return
    const h = app.g.hero
    if (!Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return
    if (!inventoryVisible(app.g) || !itemAt(h, slot)) return
    selectedItem = slot
    update()
  }

  function useSelectedItem(slotArg) {
    if (!app.g || !app.online) return
    const slot = Number.isInteger(slotArg) ? slotArg : selectedItem
    if (slot == null || !Number.isInteger(slot) || slot < 0 || slot >= INVENTORY_SIZE) return
    const h = app.g.hero
    if (!inventoryVisible(app.g) || h.respawn) return
    const entry = itemAt(h, slot)
    if (!entry) return
    const kind = itemKind(entry)
    if (kind === 'passive') return refused(tr('error.itemPassive'), { kind: 'use' })
    if (kind === 'active' && (h.itemCool?.[slot] ?? 0) > 0) return refused(tr('error.itemCooldown'), { kind: 'use' })
    const now = performance.now()
    const key = String(h.player ?? 0) + ':' + slot + ':' + h.inventory?.[slot]
    if (lastUse.key === key && now - lastUse.at < 300) return
    lastUse = { key, at: now }
    selectedItem = slot
    send('useItem', null, { slot })
  }

  function refreshInventory(g, online) {
    const panel = $('inventory')
    const show = inventoryVisible(g)
    panel.hidden = !show
    if (!show) {
      selectedItem = null
      inventoryKey = ''
      inventoryViews = []
      return
    }
    const h = g.hero
    const heroKey = (h.player ?? 0) + ':' + h.type
    if (heroKey !== inventoryHeroKey) {
      inventoryHeroKey = heroKey
      selectedItem = null
    }
    const inv = Array.isArray(h.inventory) ? h.inventory : []
    if (selectedItem != null && !(Number.isInteger(inv[selectedItem]) && inv[selectedItem] > 0)) selectedItem = null
    const alive = h.active && !h.respawn && !ended()
    const itemKeys = [0, 1, 2, 3].map(slot =>
      app.bindingLabel?.('hero', 'item' + slot) ?? ['1', '2', '3', '5'][slot]).join(',')
    const useKeyLabel = app.bindingLabel?.('hero', 'useItem') ?? 'U'
    const key = JSON.stringify([
      rules.loadouts.items, inv, selectedItem, online, alive, h.type,
      h.itemCool?.map((n) => n > 0 ? 1 : 0) ?? [], itemKeys, useKeyLabel,
    ])
    if (key !== inventoryKey) {
      inventoryKey = key
      const slots = $('itemSlots')
      slots.replaceChildren()
      const views = []
      for (let slot = 0; slot < INVENTORY_SIZE; slot++) {
        const entry = itemAt(h, slot)
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'item-slot' + (entry ? '' : ' empty')
        button.dataset.slot = String(slot)
        button.dataset.key = String(slot + 1)
        const keyLabel = app.bindingLabel?.('hero', 'item' + slot) ?? ['1', '2', '3', '5'][slot]
        button.setAttribute('aria-pressed', String(selectedItem === slot))
        if (entry) {
          button.style.setProperty('--item-color', itemTint(entry))
          button.setAttribute('aria-label', tr('hud.itemSlotAria', {
            slot: slot + 1, key: keyLabel, name: itemDisplayName(entry),
            kind: tr('choices.' + (itemKind(entry) === 'active' ? 'active' : itemKind(entry) === 'consumable' ? 'singleUse' : 'passive')),
          }))
          const icon = document.createElement('span')
          icon.className = 'item-icon'
          icon.innerHTML = svgWrap(itemIcons[itemIconKey(entry)])
          const cool = document.createElement('span')
          cool.className = 'item-cool'
          button.append(icon, cool)
          button.onpointerdown = (event) => {
            itemDrag?.start(slot, event, button)
          }
          button.onclick = () => {
            if (itemDrag?.consumeClick?.()) return
            selectItem(slot)
          }
          button.onpointerenter = () => showTip({ kind: 'item', slot })
          button.onpointerleave = () => hideTip()
        } else {
          button.disabled = true
          button.setAttribute('aria-label', tr('hud.itemSlotEmptyAria', { slot: slot + 1, key: keyLabel }))
        }
        const keyBadge = document.createElement('kbd')
        keyBadge.className = 'item-key'
        keyBadge.textContent = keyLabel
        button.append(keyBadge)
        slots.append(button)
        views.push({ button, cool: button.querySelector('.item-cool'), entry })
      }
      inventoryViews = views
      const actions = $('itemActions')
      actions.replaceChildren()
      const entry = selectedItem != null ? itemAt(h, selectedItem) : null
      const kind = entry ? itemKind(entry) : null
      const usable = !!entry && kind !== 'passive'
      actions.hidden = !usable
      if (usable) {
        const use = document.createElement('button')
        use.type = 'button'
        use.className = 'item-use'
        use.append(document.createTextNode(tr('hud.useItem', { name: itemDisplayName(entry) }) + ' '))
        const useKey = document.createElement('kbd')
        useKey.textContent = useKeyLabel
        use.append(useKey)
        use.disabled = !online || !alive || (kind === 'active' && (h.itemCool?.[selectedItem] ?? 0) > 0)
        use.onclick = useSelectedItem
        use.onpointerenter = () => showTip({ kind: 'item', slot: selectedItem })
        use.onpointerleave = () => hideTip()
        actions.append(use)
      }
    }
    for (const view of inventoryViews) {
      if (!view.cool) continue
      const slot = Number(view.button.dataset.slot)
      const cool = view.entry && itemKind(view.entry) === 'active' ? Math.max(0, h.itemCool?.[slot] ?? 0) : 0
      const total = view.entry && itemKind(view.entry) === 'active' ? view.entry.delay : 0
      const sweep = total > 0 ? (1 - Math.min(1, cool / total)) * 360 : 360
      view.button.style.setProperty('--cool-sweep', sweep.toFixed(1) + 'deg')
      view.cool.textContent = cool > 0 ? tr('common.seconds', { count: Math.ceil(cool / 20) }) : ''
      view.button.classList.toggle('cooling', cool > 0)
    }
  }

  return { selectItem, useSelectedItem, refreshInventory }
}
