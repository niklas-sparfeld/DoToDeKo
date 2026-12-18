// Short-lived game messages stored on the world so every client sees the same
// kill, capture and objective feed. The client owns display timing.
export const NOTICE_LIMIT = 24
export const NOTICE_MERGE_TICKS = 60

function mergeKey(notice) {
  return [
    notice.kind, notice.source, notice.team, notice.player,
    notice.actor, notice.victim, notice.victimPlayer, notice.zone,
  ].join('|')
}

export function ensureNotices(g) {
  if (!g || typeof g !== 'object') return []
  if (!Array.isArray(g.notices)) g.notices = []
  else if (g.notices.some(n => !n || typeof n !== 'object' || !Number.isInteger(n.id) || typeof n.kind !== 'string'))
    g.notices = g.notices.filter(n => n && typeof n === 'object' && Number.isInteger(n.id) && typeof n.kind === 'string')
  if (g.notices.length > NOTICE_LIMIT) g.notices.splice(0, g.notices.length - NOTICE_LIMIT)
  let max = 0
  for (const n of g.notices) if (n.id > max) max = n.id
  if (!Number.isInteger(g.noticeSerial) || g.noticeSerial < max) g.noticeSerial = max
  return g.notices
}

export function pushNotice(g, notice) {
  const list = ensureNotices(g)
  const tick = Number.isFinite(notice.tick) ? notice.tick : g.tick ?? 0
  if (notice.kind === 'kill') {
    const key = mergeKey(notice)
    for (let i = list.length - 1; i >= 0; i--) {
      const previous = list[i]
      if (tick - (previous.tick ?? tick) > NOTICE_MERGE_TICKS) break
      if (previous.kind !== 'kill' || previous.key !== key) continue
      previous.count = (Number.isInteger(previous.count) && previous.count > 0 ? previous.count : 1) + 1
      previous.tick = tick
      list.splice(i, 1)
      list.push(previous)
      return previous
    }
  }
  const entry = {
    ...notice,
    id: ++g.noticeSerial,
    tick,
    count: Number.isInteger(notice.count) && notice.count > 0 ? notice.count : 1,
  }
  if (notice.kind === 'kill') entry.key = mergeKey(notice)
  list.push(entry)
  if (list.length > NOTICE_LIMIT) list.splice(0, list.length - NOTICE_LIMIT)
  return entry
}
