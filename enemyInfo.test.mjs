import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalog } from './catalog.mjs'
import { configure, rules } from './public/config.js'
import { armorGrade, armorType, enemyInfo, magicResistanceLabel } from './public/enemyInfo.js'

configure(readCatalog())

const stat = (info, key) => info.stats.find((entry) => entry.key === key)

test('armor names and magic resistance tiers describe enemy defenses', () => {
  assert.equal(armorType(0), 'Ungerüstet')
  assert.equal(armorType(5), 'Leichte Rüstung')
  assert.equal(armorType(15), 'Mittlere Rüstung')
  assert.equal(armorType(25), 'Schwere Rüstung')
  assert.equal(armorGrade(0), 'Keine')
  assert.equal(armorGrade(5), 'Leicht')
  assert.equal(armorGrade(15), 'Mittel')
  assert.equal(armorGrade(25), 'Schwer')
  assert.equal(magicResistanceLabel(0), '')
  assert.equal(magicResistanceLabel(5), 'Geringer Magiewiderstand')
  assert.equal(magicResistanceLabel(15), 'Magiewiderstand')
  assert.equal(magicResistanceLabel(30), 'Hoher Magiewiderstand')
})

test('basic enemies report live health, armor type, resistances and avatar', () => {
  const raider = enemyInfo({}, { id: 1, type: 'raider', hp: 96, max: 128, attack: 18 })
  assert.equal(raider.name, 'Räuber')
  assert.equal(raider.hp, 96)
  assert.equal(raider.maxHp, 128)
  assert.equal(raider.hpPercent, 75)
  assert.equal(raider.badge, '')
  assert.equal(raider.subtitle, 'Ungerüstet')
  assert.equal(stat(raider, 'attack').value, 18)
  assert.equal(stat(raider, 'armor').value, 0)
  assert.equal(stat(raider, 'armor').note, 'Keine')
  assert.equal(stat(raider, 'resist').value, 0)
  assert.equal(stat(raider, 'speed').value, 1.5)
  assert.deepEqual(raider.foot, [
    { icon: 'gold', text: 'Belohnung', value: 2 },
    { icon: 'xp', text: 'Erfahrung', value: 10 },
  ])
  assert.ok(raider.avatar.includes('<svg'))

  const guard = enemyInfo({}, { id: 2, type: 'guard', hp: 100, max: 179, attack: 24 })
  assert.equal(guard.subtitle, 'Schwere Rüstung')
  assert.equal(stat(guard, 'armor').value, 25)
  assert.equal(stat(guard, 'armor').note, 'Schwer')

  const runner = enemyInfo({}, { id: 3, type: 'runner', hp: 81, max: 81 })
  assert.equal(runner.subtitle, 'Ungerüstet · Hoher Magiewiderstand')
  assert.equal(stat(runner, 'resist').value, 30)

  assert.notEqual(raider.avatar, guard.avatar)
  assert.notEqual(guard.avatar, runner.avatar)
})

test('Rook is labelled as a boss with his lane attack and level health', () => {
  const rook = enemyInfo({}, { id: 4, type: 'champion', hp: 50, max: 100, attack: 14 })
  assert.equal(rook.name, 'Rook')
  assert.equal(rook.badge, 'Boss')
  assert.equal(rook.subtitle, 'Mittlere Rüstung · Geringer Magiewiderstand')
  assert.equal(stat(rook, 'armor').value, 15)
  assert.equal(stat(rook, 'armor').note, 'Mittel')
  assert.equal(stat(rook, 'resist').value, 10)
  assert.equal(stat(rook, 'attack').value, 14)
  assert.deepEqual(rook.foot.map((entry) => entry.value), [6, 120])
})

test('lane creeps use siege attack values and structures show range and lock state', () => {
  const creep = enemyInfo({ area: 'ruins' }, { id: 5, type: 'raider', hp: 36, max: 36 })
  assert.equal(stat(creep, 'attack').value, rules.wave.lane.creepAttack)
  assert.equal(stat(creep, 'speed'), undefined)

  const tower = enemyInfo({ area: 'ruins' }, { id: 6, structure: 'Tower', hp: 145, max: 145, locked: true })
  assert.equal(tower.name, 'Turm')
  assert.equal(tower.badge, 'Gesperrt')
  assert.equal(tower.subtitle, 'Gesperrte Struktur')
  assert.equal(stat(tower, 'attack').value, rules.wave.lane.towerAttack)
  assert.equal(stat(tower, 'range').value, rules.wave.lane.towerRange)
  assert.equal(stat(tower, 'armor').value, 0)
  assert.equal(stat(tower, 'resist').value, 0)
  assert.deepEqual(tower.foot, [])

  const nexus = enemyInfo({ area: 'ruins' }, { id: 7, structure: 'Nexus', hp: 210, max: 210 })
  assert.equal(nexus.subtitle, 'Struktur')
  assert.equal(stat(nexus, 'attack'), undefined)
  assert.equal(stat(nexus, 'range'), undefined)
  assert.notEqual(tower.avatar, nexus.avatar)
})

test('inspection reports temporary conditions, unpaid enemies and dead or missing units', () => {
  const officer = enemyInfo({}, {
    id: 8, type: 'guard', hp: 40, max: 65, task: 'officer', warded: true, unpaid: true,
  })
  assert.equal(officer.badge, 'Offizier')
  assert.deepEqual(officer.tags, [{ icon: 'shield', text: 'Geschützt' }])
  assert.deepEqual(officer.foot, [{ text: 'Keine Belohnung' }])

  const marked = enemyInfo({}, {
    id: 9, type: 'runner', hp: 20, max: 81, stun: 5, slowTicks: 10, slow: 20, vulnTicks: 10, vuln: 20,
  })
  assert.deepEqual(marked.tags, [
    { icon: 'stun', text: 'Betäubt' },
    { icon: 'slow', text: 'Verlangsamt' },
    { icon: 'vuln', text: 'Markiert' },
  ])
  assert.equal(enemyInfo({}, { id: 10, type: 'raider', hp: 0, max: 128 }), null)
  assert.equal(enemyInfo({}, null), null)
})
