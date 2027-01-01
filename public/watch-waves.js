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
