// Gold-panel building counters: personal/team slot usage, seat dots, hover
// breakdown and single-counter forest/battlefield displays. createHud keeps
// panel visibility ordering and the shared builds-breakdown hover state.
import { sharedGold } from './gold.js'
import { isForestBoard } from './world.js'
import { plannedBuilds } from './actions.js'
import { buildingCap, builtBuilds, partyBuildingCap } from './state.js'
import { isAct1, act1Battlefield, act1TeamUsage } from './act1.js'
import { usesBuildingShares, buildingSlotUsage, slotUsageForScope } from './building-slots.js'
import { playerColor, playerName } from './roster.js'
import { isThreeWatches } from './three-watches-map.js'
import { isForkedPath } from './forked-path-map.js'
import { isIronwood } from './ironwood-map.js'
import { isGatheringStorm } from './gathering-storm-map.js'
import { threeWatchesNextGrant } from './three-watches.js'
import { forkedPathNextGrant } from './forked-path.js'
import { ironwoodNextGrant } from './ironwood.js'
import { t as tr } from './i18n.js'

const $ = (id) => document.getElementById(id)

// A shared pool has no personal share. All other building worlds show both
// counters, including Endless and area-practice cumulative boards.
export function resourceSlots(g) {
  if (usesBuildingShares(g)) return buildingSlotUsage(g)
  if (isForestBoard(g) || isAct1(g) || g.camp) return null
  return slotUsageForScope(g, {
    active: true, total: partyBuildingCap(g),
    towers: g.towers.filter(t => t.owner > 0),
    local: () => true,
  })
}

function seatLabel(g, seat, local) {
  const member = Array.isArray(g.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
  const raw = member ? playerName(member) : tr('roster.playerSeat', { seat })
  if (seat === local) {
    const baseSeat = tr('roster.playerSeat', { seat })
    return raw && raw !== baseSeat ? tr('hud.youName', { name: raw }) : tr('common.you')
  }
  return raw
}

function seatColor(g, seat, index) {
  const member = Array.isArray(g.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
  if (member) return playerColor(member)
  const colors = ['#51f8d6', '#ff8475', '#ffda83', '#9ff1ff', '#a7e8ba', '#d9acff']
  return colors[index % colors.length]
}

export function createBuildsHud(app, { syncBuildsBreakdown }) {
  let slotHudKey = ''

  function renderSlotHud(g, usage, local) {
    const box = $('builds')
    const watchGrant = isThreeWatches(g) ? threeWatchesNextGrant(g)
      : isForkedPath(g) ? forkedPathNextGrant(g)
        : isIronwood(g) ? ironwoodNextGrant(g) : null
    const watchSummary = isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
      ? [watchGrant
        ? tr('hud.nextGrant', {
          seconds: Math.ceil(watchGrant.inTicks / 20), gold: watchGrant.gold, slots: watchGrant.slots,
        })
        : '', tr('hud.sharedPurse', { gold: sharedGold(g) })]
      : []
    // Snapshots arrive at simulation frequency. Rebuild only when visible
    // slot data, ownership or player presentation changes.
    const key = JSON.stringify([local, usage.team, usage.rows,
      g.run?.roster?.map(p => [p.seat, playerName(p), playerColor(p)]),
      isThreeWatches(g) || isForkedPath(g) || isIronwood(g) || isGatheringStorm(g)
        ? [sharedGold(g), watchGrant?.inTicks, watchGrant?.at, (g.threeWatches ?? g.forkedPath ?? g.ironwood ?? g.gatheringStorm)?.tuning?.slots] : null])
    if (key === slotHudKey) return
    slotHudKey = key
    const localRow = usage.bySeat.get(local) ??
      { seat: local, cap: 0, built: 0, reserved: 0, used: 0, free: 0, excess: 0 }
    const team = usage.team
    const youFull = usage.bySeat.has(local) && localRow.used >= localRow.cap
    const teamFull = team.used >= team.cap
    const counts = (row) => row.used + '/' + row.cap
    $('youCharges').textContent = counts(localRow)
    $('charges').textContent = counts(team)
    $('buildsYou').classList.toggle('full', youFull)
    $('buildsTeam').classList.toggle('full', teamFull)
    $('buildsYou').hidden = !usage.seats.length
    // Long Endless games can accumulate thousands of slots. Keep their counters and breakdown.
    const showDots = usage.seats.length > 0 && usage.total <= 48
    $('buildStrips').hidden = !showDots
    box.classList.remove('single-pool')
    box.classList.toggle('you-full', youFull)
    box.classList.toggle('team-full', teamFull)
    const alerts = []
    if (youFull) alerts.push(tr('hud.yourSlotsFull'))
    if (teamFull) alerts.push(tr('hud.worldLimit'))
    for (const text of watchSummary) if (text) alerts.push(text)
    const alert = $('buildsAlert')
    alert.hidden = !alerts.length
    alert.textContent = alerts.join(' · ')

    const dots = $('buildDots'), breakdown = $('buildsBreakdown')
    dots.replaceChildren()
    breakdown.replaceChildren(alert)
    const summary = []
    const rows = usage.rows.map((row, index) => ({ row, index }))
    if (!rows.some(({ row }) => row.seat === local) && usage.bySeat.size) rows.push({ row: localRow, index: -1 })
    for (const { row, index } of rows) {
      const localSeat = row.seat === local
      const color = seatColor(g, row.seat, Math.max(0, index))
      const name = seatLabel(g, row.seat, local)
      const group = document.createElement('span')
      group.className = 'builds-seat-group' + (localSeat ? ' local' : '')
      group.style.setProperty('--seat-color', color)
      group.dataset.seat = String(row.seat)
      group.dataset.remaining = String(row.free)
      group.title = tr('hud.slotsRemaining', { name, count: row.free })
      const freeLabel = document.createElement('em')
      freeLabel.className = 'builds-seat-free'
      freeLabel.textContent = tr('common.free', { count: row.free })
      group.append(freeLabel)
      const dotCount = showDots ? Math.max(row.cap, row.used) : 0
      for (let n = 0; n < dotCount; n++) {
        const dot = document.createElement('i')
        dot.className = 'builds-dot ' + (n < row.built ? 'built'
          : n < row.used ? 'reserved' : 'free') + (n >= row.cap ? ' excess' : '')
        group.append(dot)
      }
      dots.append(group)

      const line = document.createElement('div')
      line.className = 'builds-breakdown-row' + (localSeat ? ' local' : '') + (row.excess ? ' excess' : '')
      line.style.setProperty('--seat-color', color)
      const title = document.createElement('b')
      title.textContent = name
      const count = document.createElement('em')
      count.textContent = counts(row)
      const detail = document.createElement('small')
      detail.textContent = tr('hud.slotBreakdown', {
        built: row.built, reserved: row.reserved, free: row.free,
        excess: row.excess ? ' · ' + tr('hud.overLimit', { count: row.excess }) : '',
      })
      line.append(title, count, detail)
      breakdown.append(line)
      summary.push(name + ' ' + counts(row) + ' (' + detail.textContent + ')')
    }
    const teamLine = document.createElement('div')
    teamLine.className = 'builds-breakdown-row team' + (teamFull ? ' full' : '')
    const teamTitle = document.createElement('b')
    teamTitle.textContent = tr('hud.teamTotal')
    const teamCount = document.createElement('em')
    teamCount.textContent = counts(team)
    const teamDetail = document.createElement('small')
    teamDetail.textContent = tr('hud.slotBreakdown', {
      built: team.built, reserved: team.reserved, free: team.free,
      excess: team.excess ? ' · ' + tr('hud.overLimit', { count: team.excess }) : '',
    })
    teamLine.append(teamTitle, teamCount, teamDetail)
    breakdown.append(teamLine)
    const text = tr('hud.slotsA11y', {
      you: counts(localRow), built: localRow.built, reserved: localRow.reserved,
      free: localRow.free, excess: localRow.excess ? ', ' + tr('hud.overLimitPlain', { count: localRow.excess }) : '',
      team: counts(team), teamBuilt: team.built, teamReserved: team.reserved,
      teamFree: team.free, teamExcess: team.excess ? ', ' + tr('hud.overLimitPlain', { count: team.excess }) : '',
      summary: summary.join('; '), teamDetail: teamDetail.textContent,
    })
    box.setAttribute('aria-label', text)
    box.removeAttribute('title')
    $('buildsA11y').textContent = text
    syncBuildsBreakdown()
  }

  function refreshBuilds(g) {
    const box = $('builds')
    if (!box) return
    const usage = resourceSlots(g)
    if (usage) {
      if (!usage.scope.active || !usage.total) {
        box.hidden = true
        return
      }
      box.hidden = false
      const local = Number.isInteger(app.seat) ? app.seat : g.hero?.player ?? 1
      renderSlotHud(g, usage, local)
      return
    }
    slotHudKey = ''
    $('buildsTeam').classList.remove('full')
    if (isForestBoard(g)) {
      const cap = buildingCap(g, 0)
      const used = builtBuilds(g, 0)
      const queued = plannedBuilds(g).length
      box.hidden = !!g.camp
      if (box.hidden) return
      box.classList.add('single-pool')
      box.classList.remove('you-full', 'team-full')
      $('buildsYou').hidden = true
      $('buildStrips').hidden = true
      $('buildsBreakdown').hidden = true
      $('buildsAlert').hidden = true
      const count = used + '/' + cap + (queued ? ' · ' + tr('roster.queuedCount', { count: queued }) : '')
      $('charges').textContent = count
      box.title = tr('hud.teamTowersAvailable', { count, free: Math.max(0, cap - used - queued) })
      box.setAttribute('aria-label', box.title)
      $('buildsA11y').textContent = box.title
      return
    }
    if (isAct1(g)) {
      const active = act1Battlefield(g)
      box.hidden = !active
      if (!active) return
      box.classList.add('single-pool')
      box.classList.remove('you-full', 'team-full')
      $('buildsYou').hidden = true
      $('buildStrips').hidden = true
      $('buildsBreakdown').hidden = true
      $('buildsAlert').hidden = true
      const usage = act1TeamUsage(g)
      const count = usage.used + '/' + usage.cap + (usage.queued ? ' · ' + tr('roster.queuedCount', { count: usage.queued }) : '')
      $('charges').textContent = count
      box.title = tr('hud.teamTowersAvailable', { count, free: usage.free }) + tr('hud.sharedPoolHint')
      box.setAttribute('aria-label', box.title)
      $('buildsA11y').textContent = box.title
      return
    }
    box.hidden = true
  }

  return { refreshBuilds }
}
