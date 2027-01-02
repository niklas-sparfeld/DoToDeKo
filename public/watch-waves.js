import { rules } from './config.js'
import { boardTiles, sectorEnd } from './world.js'
import { pushNotice } from './notices.js'

// Packet selection belongs to each forest. Preserve packet order on tied ticks.
export function watchSchedule(waves, packetsForWave) {
  const schedule = []
  for (let wave = 0; wave < waves.length; wave++) {
    for (const packet of packetsForWave(wave)) {
      for (let n = 0; n < packet.count; n++) {
        schedule.push({
          at: packet.startTick + n * packet.intervalTicks,
          type: packet.type,
          road: packet.road,
          entryId: packet.road,
          wave,
          ...(packet.immune !== undefined ? { immune: packet.immune } : {}),
          ...(packet.protection ? { protection: true } : {}),
          leak: packet.leak,
          intervalTicks: packet.intervalTicks,
          cycle: 0,
          order: schedule.length,
          packet: packet.order,
        })
      }
    }
  }
  return schedule.sort((a, b) => a.at - b.at || a.order - b.order)
}

export function spawnDueUnits(g, state, spawn) {
  const schedule = state.schedule ?? []
  let spawned = 0
  while (schedule.length && schedule[0].at <= state.combatTicks) {
    spawn(g, schedule.shift())
    spawned++
  }
  return spawned
}

// The caller applies warnings, grants and spawns before saving the horn checkpoint.
export function advanceWatchWave(g, state, waves) {
  const interval = Math.max(1, state.tuning.waveIntervalTicks ?? 900)
  const target = Math.min(Math.max(0, waves.length - 1), Math.floor((state.combatTicks ?? 0) / interval))
  if (target <= (g.wave ?? 0)) return false
  g.wave = target
  state.waveAdvancedAt = g.tick
  const name = waves[target]?.name ?? ''
  pushNotice(g, {
    kind: 'breach',
    text: 'Wave ' + (target + 1) + ' begins' + (name ? ' · ' + name : ''),
    code: 'waveBegins', params: { wave: target + 1, name },
  })
  return true
}

function difficultyRatio(g, stat) {
  const normal = rules.wave.difficulties.normal[stat] ?? 1
  const value = rules.wave.difficulties[g.difficulty]?.[stat] ?? normal
  return value > 0 && normal > 0 ? value / normal : 1
}

// Scheduled marchers and transient children use the same scaling. A child
// joins the current edge without inheriting paid upgrades or roster slots.
export function spawnRoadUnit(g, spawn, i, to = g.next?.[i], p = 0) {
  const stats = rules.wave.enemies[spawn.type]
  const hp = Math.max(1, Math.round(stats.hp * difficultyRatio(g, 'health')))
  const unit = {
    id: ++g.serial, type: spawn.type, i, to: to >= 0 ? to : i, p,
    hp, max: hp, attack: Math.max(1, Math.round((stats.attack ?? 1) * difficultyRatio(g, 'attack'))),
    spawnedAt: g.tick, road: spawn.road, wave: spawn.wave,
    leak: spawn.leak ?? stats.leak ?? 1, spawnedTick: g.tick,
  }
  if (spawn.immune) unit.immune = spawn.immune
  if (stats.heal) unit.nextHealTick = g.tick + (stats.heal.intervalTicks ?? 60)
  if (stats.brood) {
    unit.broodBorn = 0
    unit.nextBroodTick = g.tick + (stats.brood.intervalTicks ?? 75)
  }
  g.units.push(unit)
  g.spawned++
  return unit
}

export function spawnRoadChild(g, parent, type, limit = 0.99) {
  const valid = i => Number.isInteger(i) && i >= 0 && i < boardTiles(g)
  const i = valid(parent.i) ? parent.i : sectorEnd(g)
  const to = valid(parent.to) && parent.to !== i ? parent.to : g.next?.[i]
  const p = Number.isFinite(parent.p) ? Math.max(0, Math.min(limit, parent.p)) : 0
  return spawnRoadUnit(g, { type, road: parent.road, wave: parent.wave }, i, to, p)
}
