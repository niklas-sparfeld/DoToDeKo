import { availableCharacters, isHeroChoice, areaName } from './expedition.js'
import { rules, heroStats, ranger } from './config.js'
import { statGrid } from './statView.js'

const $ = (id) => document.getElementById(id)

export const modeNames = { journey: 'Journey', camp: 'Flag practice', ravine: 'Ravine ∞', forest: 'Defense ∞', ruins: 'Sunken Road ∞' }
export const areas = { camp: 'Timberwatch', forest: 'Mosswood Pass', ruins: 'The Sunken Road', ravine: 'The Ravine' }
export const objectives = {
  camp: 'Outnumber rivals at A, B or C to capture it. First to 60 points wins. Lose all three flags to red and you lose immediately.',
  forest: 'Shape the maze. Keep a route open from the violet portal to the keep.',
  ruins: 'Escort teal creeps. Break both red towers, then the nexus. Builders have just two gold pads.',
  ravine: 'Raiders cut across the ravine floor. Build on the ridges above them.',
}
// Deployment and role dialog. Controls stay usable while paused.
export function createDraft(app, { send }) {
  const draft = $('deploy')
  let draftKey, draftRules
  function drafting() {
    if (!draft.open) return
    if (draftRules !== rules) {
      draftRules = rules
      draftKey = undefined
    }
    const g = app.g, h = g.hero, wait = Math.ceil(h.respawn / 20), stats = heroStats(h)
    const choices = availableCharacters(g)
    const builderOnly = choices.includes(-1) && !choices.some(isHeroChoice)
    $('chapter').textContent = modeNames[g.mode] + (g.mode === 'journey' ? '  /  Frontier ' + g.frontier : '') + '  /  ' +
      (wait ? 'Respawning' : 'Deployment')
    const respawn = $('respawn')
    respawn.hidden = !wait
    if (wait) {
      const left = Math.min(1, h.respawn / Math.max(1, rules.wave.respawn))
      respawn.style.setProperty('--respawn-accent', stats.color)
      $('respawnName').textContent = stats.name
      $('respawnCount').textContent = wait + 's'
      $('respawnTrack').setAttribute('aria-valuenow', Math.round(left * 100))
      $('respawnTrack').setAttribute('aria-valuetext', wait + 's until respawn as ' + stats.name)
      $('respawnFill').style.width = left * 100 + '%'
    }
    $('zone').textContent = areaName(g) ?? areas[g.area]
    $('objective').textContent = g.light ? rules.journal[g.gates ? 10 : g.depth - 1].hint : g.cleared ? 'Frontier secured. Maintain your defenses or prepare for the road ahead.' : objectives[g.area]
    $('deployHint').textContent = g.camp
      ? '5 vs 5 · Two-second respawn · ' + (g.phase === 'plan' ? 'The battle starts when you deploy' : 'Battle in progress')
      : wait
      ? 'Pick another character to switch roles, or wait to respawn as ' + stats.name + '.'
      : builderOnly ? 'Shared gold · Heroes join on the Sunken Road' : ''
    $('watch').textContent = h.active ? 'Close' : 'Watch'
    const key = JSON.stringify([app.seat, g.discovered, g.frontier, g.area, g.camp, h.active, h.type, !!wait, g.party.map(p => [p.player, p.type]), g.run?.roster.map(p => [p.seat, p.online, p.bot]), rules.loadouts.heroes, choices])
    if (draftKey === key) return
    draftKey = key
    const list = $('roster')
    list.replaceChildren()
    function combatStats(stats) {
      const magic = (stats.magic ?? 0) > (stats.attack ?? 0)
      const damage = (stats.attack ?? 0) + (stats.magic ?? 0)
      return [
        { icon: 'hp', label: 'Health', value: stats.hp },
        { icon: 'armor', label: 'Armor', value: stats.armor ?? 0, unit: '%' },
        { icon: magic ? 'magic' : 'attack', label: magic ? 'Magic damage' : 'Physical damage', value: damage },
        { icon: 'delay', label: 'Attack speed', value: (20 / stats.delay).toFixed(2), unit: '/s' },
        { icon: 'range', label: 'Range', value: stats.range },
      ]
    }
    function card(name, detail, color, label, action, statList = [], reserved = false) {
      const button = document.createElement('button')
      button.disabled = !action
      button.style.setProperty('--accent', color)
      if (reserved) button.classList.add('reserved')
      for (const [tag, value] of [['strong', name], ['span', label]]) {
        const el = document.createElement(tag)
        el.textContent = value
        button.append(el)
      }
      if (statList.length) {
        button.append(statGrid(statList, { compact: true, focusable: false, className: 'card-stats' }))
      }
      const small = document.createElement('small')
      small.textContent = detail
      button.append(small)
      button.onclick = action
      list.append(button)
    }
    if (choices.includes('ranger')) {
      const room = !g.camp || g.camp.bots.some(f => g.mode !== 'journey' || !f.team)
      const controls = matchMedia('(pointer: coarse)').matches
        ? 'Move with the pad, drag to aim, jump onto roofs and fire your rifle.'
        : 'WASD move · C or Ctrl crouch · Shift slow/steady aim · Space jump · Mouse aim · Click fire · H redeploy'
      const mine = h.active && h.type === 'ranger'
      card(ranger.name, controls, ranger.color, mine ? (wait ? 'Reserved' : 'Yours') : room ? 'First person' : 'Full',
        mine ? () => draft.close() : room ? () => send('deploy', null, { type: 'ranger' }) : null, [], !!wait && mine)
    }
    if (g.camp) return
    const roster = [[-1, rules.loadouts.builder], ...rules.loadouts.heroes.map((stats, index) => [index, stats])]
    for (const [type, stats] of roster) {
      if (!choices.includes(type)) continue
      const mine = h.active && type === h.type
      const reserved = !!wait && mine
      const taken = type !== -1 && g.party.find(p => p.type === type && p.player !== app.seat)
      const owner = taken && g.run?.roster.find(p => p.seat === taken.player)
      const swap = owner?.online && (owner.bot || h.player)
      const detail = stats.description || (type === -1
        ? (g.discovered === 0 ? 'Investigate the outpost to recover plans' : 'Build, upgrade and repair')
        : stats.skills.slice(0, 2).map(id => rules.loadouts.skills[id].name).join(' / '))
      card(stats.name, detail, stats.color, swap ? (owner.bot ? 'Take over' : 'Request swap') : taken ? 'Taken' : reserved ? 'Reserved' : mine ? 'Yours' : type === -1 ? '∞' : 'Open',
        swap ? () => {
          send('swapRole', null, { target: taken.player, type })
          draft.close()
        } : taken ? null : () => {
          if (mine) draft.close()
          else send('deploy', null, { type })
        }, combatStats(stats), reserved)
    }
  }
  function openDraft() {
    if (!draft.open) draft.showModal()
    drafting()
  }
  $('watch').onclick = () => {
    if (app.g?.hero?.active) draft.close()
  }
  $('role').onclick = () => {
    if (app.g.hero.active && !app.g.hero.respawn) return send('redeploy')
    openDraft()
  }
  return { draft, drafting, openDraft }
}
