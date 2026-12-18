import { availableCharacters, isHeroChoice, areaName } from './expedition.js'
import { rules, heroStats, ranger } from './config.js'
import { statGrid } from './statView.js'
import { playerName } from './roster.js'
import { pingColor } from './ping.js'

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
    const g = app.g, h = g.hero
    const down = h.respawn < 0
    const wait = down ? 0 : Math.ceil(h.respawn / 20)
    const stats = heroStats(h)
    const choices = availableCharacters(g)
    const builderOnly = choices.includes(-1) && !choices.some(isHeroChoice)
    $('chapter').textContent = modeNames[g.mode] + (g.mode === 'journey' ? '  /  Frontier ' + g.frontier : '') + '  /  ' +
      (down ? 'Choose character' : wait ? 'Respawning' : 'Deployment')
    const respawn = $('respawn')
    respawn.hidden = !wait && !down
    respawn.dataset.state = down ? 'pending' : wait ? 'waiting' : ''
    if (wait || down) {
      const left = down ? 0 : Math.min(1, h.respawn / Math.max(1, rules.wave.respawn))
      respawn.style.setProperty('--respawn-accent', stats.color)
      $('respawnLabel').textContent = down ? 'Downed as' : 'Respawning as'
      $('respawnName').textContent = stats.name
      $('respawnCount').textContent = down ? 'Choose' : wait + 's'
      const track = $('respawnTrack')
      track.hidden = down
      track.setAttribute('aria-valuenow', Math.round(left * 100))
      track.setAttribute('aria-valuetext', down ? 'Respawn countdown paused' : wait + 's until respawn as ' + stats.name)
      $('respawnFill').style.width = left * 100 + '%'
    }
    $('zone').textContent = areaName(g) ?? areas[g.area]
    $('objective').textContent = g.light ? rules.journal[g.gates ? 10 : g.depth - 1].hint : g.cleared ? 'Frontier secured. Maintain your defenses or prepare for the road ahead.' : objectives[g.area]
    $('deployHint').textContent = g.camp
      ? '5 vs 5 · Two-second respawn · ' + (g.phase === 'plan' ? 'The battle starts when you deploy' : 'Battle in progress')
      : down
      ? 'Down · Pick a character to start the respawn countdown.'
      : wait
      ? 'Pick another character to switch roles, or wait to respawn as ' + stats.name + '.'
      : builderOnly ? 'Shared gold · Heroes join on the Sunken Road' : ''
    $('watch').textContent = h.active ? 'Close' : 'Watch'
    const members = g.run?.roster ?? []
    const key = JSON.stringify([
      app.seat, g.discovered, g.frontier, g.area, g.camp, h.active, h.type, down, !!wait,
      g.party.map(p => [p.player, p.type]),
      members.map(p => [p.seat, p.name, p.online, p.bot]),
      rules.loadouts.heroes, choices,
    ])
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
    function ownerBadge(seat) {
      const member = members.find(p => p.seat === seat)
      const chip = document.createElement('span')
      chip.className = 'card-owner' + (seat === app.seat ? ' you' : '') +
        (member?.bot ? ' bot' : '') + (member?.online === false ? ' away' : '')
      chip.style.setProperty('--player-color', pingColor(seat))
      const dot = document.createElement('i')
      dot.setAttribute('aria-hidden', 'true')
      const name = seat === app.seat ? 'You' : member ? playerName(member) : 'Player ' + seat
      chip.append(dot, document.createTextNode(name + (member?.online === false && !member.bot ? ' · away' : '')))
      return chip
    }
    function card(name, detail, color, label, action, statList = [], owners = [], state = '') {
      const button = document.createElement('button')
      button.disabled = !action
      button.style.setProperty('--accent', color)
      if (state) for (const cls of state.split(' ')) button.classList.add(cls)
      const head = document.createElement('div')
      head.className = 'card-head'
      const title = document.createElement('strong')
      title.textContent = name
      const status = document.createElement('span')
      status.className = 'card-state'
      status.textContent = label
      head.append(title, status)
      button.append(head)
      if (owners.length) {
        const people = document.createElement('div')
        people.className = 'card-owners'
        for (const seat of new Set(owners)) people.append(ownerBadge(seat))
        button.append(people)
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
      const downSelf = mine && down
      const reservedSelf = mine && wait > 0
      const owners = g.party.filter(p => p.type === 'ranger').map(p => p.player)
      card(ranger.name, controls, ranger.color,
        downSelf ? 'Respawn' : reservedSelf ? 'Reserved' : mine ? 'Yours' : room ? 'First person' : 'Full',
        downSelf || (!mine && room) ? () => send('deploy', null, { type: 'ranger' })
          : mine ? () => draft.close() : null,
        [], owners, downSelf || reservedSelf ? 'reserved' : mine ? 'mine' : '')
    }
    if (g.camp) return
    const roster = [[-1, rules.loadouts.builder], ...rules.loadouts.heroes.map((stats, index) => [index, stats])]
    for (const [type, stats] of roster) {
      if (!choices.includes(type)) continue
      const mine = h.active && type === h.type
      const downSelf = mine && down
      const reservedSelf = mine && wait > 0
      const owners = g.party.filter(p => p.type === type).map(p => p.player)
      const taken = type !== -1 && g.party.find(p => p.type === type && p.player !== app.seat)
      const owner = taken && members.find(p => p.seat === taken.player)
      const swap = owner?.online && (owner.bot || h.player)
      const detail = stats.description || (type === -1
        ? (g.discovered === 0 ? 'Investigate the outpost to recover plans' : 'Build, upgrade and repair')
        : stats.skills.slice(0, 2).map(id => rules.loadouts.skills[id].name).join(' / '))
      let label, action, state
      if (swap) {
        label = 'Taken · ' + (owner.bot ? 'Take over' : 'Request swap')
        action = () => {
          send('swapRole', null, { target: taken.player, type })
          draft.close()
        }
        state = 'taken'
      } else if (taken) {
        label = 'Taken'
        action = null
        state = 'taken'
      } else if (downSelf) {
        label = 'Respawn'
        action = () => send('deploy', null, { type })
        state = 'reserved'
      } else if (reservedSelf) {
        label = 'Reserved'
        action = () => draft.close()
        state = 'reserved'
      } else if (mine) {
        label = 'Yours'
        action = () => draft.close()
        state = 'mine'
      } else if (type === -1) {
        label = '∞'
        action = () => send('deploy', null, { type })
        state = ''
      } else {
        label = 'Open'
        action = () => send('deploy', null, { type })
        state = ''
      }
      card(stats.name, detail, stats.color, label, action, combatStats(stats), owners, state)
    }
  }
  function openDraft() {
    try {
      if (document.pointerLockElement) document.exitPointerLock()
    } catch {}
    if (!draft.open) draft.showModal()
    drafting()
  }
  $('watch').onclick = () => {
    if (app.g?.hero?.active) draft.close()
  }
  $('role').onclick = () => {
    if (app.g?.hero?.type === 'ranger' && app.g.camp && app.g.camp.winner == null) {
      send('redeploy')
      return
    }
    openDraft()
  }
  return { draft, drafting, openDraft }
}
