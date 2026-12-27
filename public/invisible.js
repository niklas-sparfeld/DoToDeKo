// Invisible creep rounds and eye-tower detection shared by simulation, UI and chat.
import { rules, range, waves } from './config.js'
import { W, x, y, position } from './world.js'

export const INVISIBLE_INTERVAL = 8
export const INVISIBLE_ENEMY = 'shade'

const shadeDef = () => rules.wave?.enemies?.[INVISIBLE_ENEMY] ?? null

export function isInvisibleUnit(unit) {
  if (!unit) return false
  if (unit.invisible === true) return true
  return rules.wave?.enemies?.[unit.type]?.invisible === true
}

export function isInvisibleRound(roundNumber) {
  return Number.isInteger(roundNumber) && roundNumber > 0 && roundNumber % INVISIBLE_INTERVAL === 0
}

export function invisibleRoundFor(g) {
  return (Number.isInteger(g?.wave) ? g.wave : 0) + 1
}

// Every eighth round inserts the invisible creep into the spawning column.
export function waveSpawnType(roundNumber, index, fallback) {
  if (!isInvisibleRound(roundNumber)) return fallback
  const shade = shadeDef()
  if (!shade?.invisible) return fallback
  return index >= 0 && index % 3 === 0 ? INVISIBLE_ENEMY : fallback
}

export function invisibleRoundNumbers(g, fallbackLimit = 48) {
  const total = Array.isArray(waves(g)) ? waves(g).length : 0
  const list = []
  for (let round = INVISIBLE_INTERVAL; round <= total; round += INVISIBLE_INTERVAL) list.push(round)
  if (!list.length) {
    for (let round = INVISIBLE_INTERVAL; round <= fallbackLimit; round += INVISIBLE_INTERVAL) list.push(round)
  }
  return list
}

export function isEyeTowerDefinition(tower) {
  return !!rules.towers?.[tower?.type]?.detect
}

export function eyeTowerActive(g, tower) {
  if (!tower || !isEyeTowerDefinition(tower)) return false
  if (tower.fixed || tower.building > 0) return false
  if (tower.hp != null && !(tower.hp > 0)) return false
  if (g?.towerMove?.id === tower.id && g.towerMove.stage === 'carry') return false
  return true
}

export function revealedByEye(g, unit) {
  if (!isInvisibleUnit(unit)) return true
  if (!g || !Array.isArray(g.towers) || !g.towers.length) return false
  const width = g.width ?? W
  const point = position(unit, width)
  const ua = point[0], ub = point[1]
  for (const tower of g.towers) {
    if (!eyeTowerActive(g, tower)) continue
    const tx = x(tower.i, width), ty = y(tower.i, width)
    if (Math.hypot(ua - tx, ub - ty) <= range(tower, g)) return true
  }
  return false
}

export function targetableUnit(g, unit) {
  return !isInvisibleUnit(unit) || revealedByEye(g, unit)
}
