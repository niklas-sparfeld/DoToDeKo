import { availableCharacters, isHeroChoice, areaName } from './expedition.js'
import { rules, heroStats, ranger } from './config.js'

const $ = (id) => document.getElementById(id)

export const modeNames = { journey: 'Journey', camp: 'Flag practice', ravine: 'Ravine ∞', forest: 'Defense ∞', ruins: 'Sunken Road ∞' }
export const areas = { camp: 'Timberwatch', forest: 'Mosswood Pass', ruins: 'The Sunken Road', ravine: 'The Ravine' }
export const objectives = {
  camp: 'Outnumber rivals at A, B or C to capture it. Each flag earns one point per second. First to 60 wins.',
  forest: 'Shape the maze. Keep a route open from the violet portal to the keep.',
  ruins: 'Escort teal creeps. Break both red towers, then the nexus. Builders have just two gold pads.',
  ravine: 'Raiders cut across the ravine floor. Build on the ridges above them.',
}
export const relics = [
  ['Clockwork', 'Construction speed +50%'],
  ['Quickdraw', 'Basic attacks take one tick less'],
  ['Treasury', '+20 gold now and each new frontier'],
]

// Deployment, role and relic choice dialog. Controls stay usable while paused.
export function createDraft(app, { send }) {
  const draft = $('deploy')
  let draftKey, draftRules
  function drafting() {
    if (!draft.open) return
    if (draftRules !== rules) {
      draftRules = rules
      draftKey = undefined
    }
    const g = app.g, h = g.hero, wait = Math.ceil(h.respawn / 20)
    const choices = availableCharacters(g)
    const builderOnly = choices.includes(-1) && !choices.some(isHeroChoice)
    $('chapter').textContent = modeNames[g.mode] + (g.mode === 'journey' ? '  /  Frontier ' + g.frontier : '') + '  /  ' +
      (g.reward ? 'Team relic' : wait ? 'Returning in ' + wait + 's' : 'Deployment')
    $('zone').textContent = g.reward ? 'Choose a relic' : areaName(g) ?? areas[g.area]
    $('objective').textContent = g.reward ? 'The first choice applies to everyone for the rest of the run.'
      : g.light ? rules.journal[g.gates ? 10 : g.depth - 1].hint : g.cleared ? 'Frontier secured. Maintain your defenses or prepare for the road ahead.' : objectives[g.area]
    $('deployHint').textContent = g.camp ? '5 vs 5 · Two-second respawn · Watch to explore the map' : g.reward ? 'Bonuses stack across the whole map.' : wait
      ? heroStats(h).name + ' reserved · Pick another role or wait to return.'
      : builderOnly ? 'Shared gold · Heroes join on the Sunken Road' : ''
    $('watch').textContent = h.active || g.reward ? 'Close' : 'Watch'
    $('watch').hidden = g.reward
    const key = JSON.stringify([app.seat, g.discovered, g.frontier, g.area, g.camp, g.reward, g.relics, g.party.map(p => [p.player, p.type]), g.run?.roster.map(p => [p.seat, p.online, p.bot]), rules.loadouts.heroes, choices])
    if (draftKey === key) return
    draftKey = key
    const list = $('roster')
    list.replaceChildren()
    function card(name, detail, color, label, action) {
      const button = document.createElement('button')
      button.disabled = !action
      button.style.setProperty('--accent', color)
      for (const [tag, value] of [['strong', name], ['span', label], ['small', detail]]) {
        const el = document.createElement(tag)
        el.textContent = value
        button.append(el)
      }
      button.onclick = action
      list.append(button)
    }
    if (g.camp) {
      if (!choices.includes('ranger')) return
      const room = g.camp.bots.some(f => g.mode !== 'journey' || !f.team)
      const controls = matchMedia('(pointer: coarse)').matches
        ? 'Move with the pad, drag to aim, jump onto roofs and fire your rifle.'
        : 'WASD move · C or Ctrl crouch · Shift slow/steady aim · Space jump · Mouse aim · Click fire · H redeploy'
      card(ranger.name, controls, ranger.color, room ? 'First person' : 'Full',
        room ? () => send('deploy', null, { type: 'ranger' }) : null)
      return
    }
    if (g.reward) {
      relics.forEach(([name, desc], slot) => card(name, desc, '#ffce80', '×' + g.relics[slot],
        () => send('relic', null, { slot })))
      return
    }
    const roster = [[-1, rules.loadouts.builder], ...rules.loadouts.heroes.map((stats, index) => [index, stats])]
    for (const [type, stats] of roster) {
      if (!choices.includes(type)) continue
      const mine = h.active && type === h.type
      const taken = type !== -1 && g.party.find(p => p.type === type && p.player !== app.seat)
      const owner = taken && g.run?.roster.find(p => p.seat === taken.player)
      const swap = owner?.online && (owner.bot || h.player)
      const detail = stats.hp + ' HP · ' + (type === -1 ? (g.discovered === 0 ? 'Investigate the outpost to recover plans' : 'Build, upgrade and repair') :
        stats.range + ' range · ' + stats.skills.slice(0, 2).map(id => rules.loadouts.skills[id].name).join(' / '))
      card(stats.name, detail, stats.color, swap ? (owner.bot ? 'Take over' : 'Request swap') : taken ? 'Taken' : mine ? 'Yours' : type === -1 ? '∞' : 'Open',
        swap ? () => {
          send('swapRole', null, { target: taken.player, type })
          draft.close()
        } : taken ? null : () => {
          if (mine) draft.close()
          else send('deploy', null, { type })
        })
    }
  }
  function openDraft() {
    if (!draft.open) draft.showModal()
    drafting()
  }
  $('watch').onclick = () => {
    if (!app.g?.reward) draft.close()
  }
  draft.addEventListener('cancel', (e) => {
    if (app.g?.reward) e.preventDefault()
  })
  $('role').onclick = () => {
    if (app.g?.reward) return
    if (app.g.hero.active && !app.g.hero.respawn) return send('redeploy')
    openDraft()
  }
  return { draft, drafting, openDraft }
}
