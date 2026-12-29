import { availableGold } from './gold.js'
import { ironwoodRecipes, ironwoodRecipePreview, recipeState } from './ironwood.js'
import { controllerName } from './roster.js'
import { rules } from './config.js'
import { tradeFor, towerTrade } from './watch-trades.js'
import { constructionSlotError } from './construction.js'
import { t, content } from './i18n.js'
import { reasonText } from './messages.js'

export function createRecipeHud(app, send, update) {
  const panel = document.getElementById('recipePanel')
  const select = document.getElementById('recipeChoice')
  const actions = document.getElementById('recipeActions')
  const mark = document.getElementById('recipeMark')
  mark.onclick = () => {
    app.menu = null
    app.tool = app.tool === 'recipe' ? null : 'recipe'
    update()
  }
  select.onchange = update
  panel.ontoggle = () => {
    if (!panel.open && app.tool === 'recipe') app.tool = null
    update()
  }
  let signature = ''
  return function render(g, builder) {
    const state = recipeState(g)
    panel.hidden = !builder || !state || state.secured || g.phase === 'lost' ||
      (state === g.gatheringStorm && state.phase !== 'plan')
    if (panel.hidden) {
      panel.open = false
      if (app.tool === 'recipe') app.tool = null
      signature = ''
      return
    }
    const mine = app.seat
    const requests = state.proposals.filter(p => p.player === mine || p.owners.includes(mine))
    const pending = requests.filter(p => p.owners.includes(mine) && !p.approved.includes(mine))
    panel.querySelector('summary').textContent = t('recipe.title') + (pending.length ? ' · ' + pending.length + ' !' : '')
    if (!panel.open) return
    const recipes = ironwoodRecipes(g)
    const name = id => content('recipe', id, 'name', id)
    if (!select.length) select.replaceChildren(...recipes.map(r => new Option(name(r.id), r.id)))
    const recipe = select.value
    const ownMark = state.marks.find(m => m.player === mine)
    const anchor = ownMark?.tiles[0]
    const plans = state.recipePlans.filter(p => p.player === mine)
    const weapons = state.weapons.filter(w => w.owners.includes(mine))
    const trade = tradeFor(g, mine)
    const key = JSON.stringify([g.branch, g.phase, mine, trade, recipe, anchor, app.online, app.tool, requests, plans,
      weapons.map(w => w.id), ownMark && [availableGold(g, mine), g.seats, state.tuning.slots, g.towers.map(t => [t.i, t.type, t.weapon, t.owner]),
        g.party.map(h => h.orders?.map(o => o.i)), g.blueprintJobs?.map(j => j.i)]])
    if (key === signature) return
    signature = key
    mark.disabled = !app.online
    mark.textContent = t(app.tool === 'recipe' ? 'recipe.pick' : 'recipe.mark')
    select.title = content('recipe', recipe, 'description', '')
    actions.replaceChildren()
    const label = text => {
      const row = document.createElement('div')
      row.textContent = text
      actions.append(row)
    }
    const action = (text, kind, data, disabled = false) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = text
      button.disabled = !app.online || disabled
      button.onclick = () => send(kind, kind === 'combine' ? anchor : null, data)
      actions.append(button)
    }
    const square = item => (item.tiles[0] % g.width) + ',' + Math.floor(item.tiles[0] / g.width)
    for (const p of requests) {
      label(t(p.kind === 'combine' ? 'recipe.combine' : 'recipe.split') + ' · ' + name(p.recipe) +
        ' (' + square(p) + ') · ' + t('common.goldShort', { amount: p.cost }))
      if (pending.includes(p)) action(t('recipe.accept'), 'acceptProposal', { id: p.id })
      action(t('recipe.decline'), 'declineProposal', { id: p.id })
    }
    if (ownMark) {
      const preview = ironwoodRecipePreview(g, recipe, anchor, mine)
      const error = preview.error ?? preview.invalid?.[0]?.error
      if (error) label(reasonText(error))
      else if (!preview.usingRecipePlan) {
        const missing = preview.missing.map(({ type }) => {
          const def = rules.towers[type]
          return content('tower', def.id, 'name', def.name)
        })
        if (missing.length) label(t('recipe.missing', { pieces: missing.join(', ') }))
        if (preview.missing.some(({ type }) => towerTrade(type) !== trade)) label(t('recipe.borrowed'))
        if (preview.owners.some(owner => owner !== mine))
          label(t('recipe.owners', { names: preview.owners.map(owner => controllerName(g.run?.roster, owner)).join(', ') }))
        const slotError = constructionSlotError(g, mine, preview.slots)
        if (slotError) label(reasonText(slotError))
        label(t('recipe.quote', { slots: preview.slots, range: preview.reach, lost: preview.lostAuras.length }))
        if (preview.losesDetection) label(t('recipe.losesDetection'))
        action(t('recipe.combine') + ' · ' + t('common.goldShort', { amount: preview.cost }),
          'combine', { recipe }, !preview.affordable || !!slotError)
      }
      action(t('recipe.clear'), 'clearMark', { id: ownMark.id })
    }
    for (const plan of plans)
      action(name(plan.recipe) + ' · ' + t('recipe.cancel'), 'cancelRecipePlan', { id: plan.id })
    for (const weapon of weapons)
      action(name(weapon.recipe) + ' (' + square(weapon) + ') · ' + t('recipe.split'), 'dismantle', { weaponId: weapon.id }, g.phase !== 'plan')
  }
}
