import { rules } from './config.js'

// Plain marchers share their parent's remaining orders. A scenario can
// supply a different factory for its own scaling, IDs and accounting.
function spawnMarcher(g, parent, type) {
  const { hp, attack, leak = 1 } = rules.wave.enemies[type]
  const { i, to, p, side, commandGroup, orderIndex } = parent
  const child = {
    id: ++g.serial, type, i, to, p, hp, max: hp, attack, leak, spawnedAt: g.tick,
  }
  if (side != null) child.side = side
  if (commandGroup != null) Object.assign(child, { commandGroup, orderIndex })
  g.units.push(child)
  return child
}

// Detach the whole batch before resolving any consequences. The removed
// actors retain the killing blow, movement progress and launch identity.
// Their queues remain valid until the field compacts them after scoring.
export function takeCasualties(g, spawnChild, roster = g.units) {
  const dead = []
  for (let i = 0; i < roster.length; i++) {
    const u = roster[i]
    if (!(u.hp > 0)) dead.push(u)
    else if (dead.length) roster[i - dead.length] = u
  }
  if (!dead.length) return dead
  roster.length -= dead.length
  for (const victim of dead) {
    if (victim.structure) continue
    const split = rules.wave.enemies[victim.type]?.split
    if (!split) continue
    if (!spawnChild) {
      // Hand-placed actors and timed waves can have IDs above the serial.
      g.serial = [...roster, ...dead].reduce((id, u) => Math.max(id, u.id), Math.max(g.serial ?? 0, g.tick))
      spawnChild = spawnMarcher
    }
    for (let n = 0; n < split.count; n++) {
      const child = spawnChild(g, victim, split.type)
      child.parent = victim.id
      child.splitChild = true
    }
  }
  return dead
}
