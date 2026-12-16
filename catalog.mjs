import { readFileSync } from 'node:fs'
import { W, H, START, END, rocks } from './public/world.js'

// Only read at startup and round boundaries. A failed read never installs partial data.
export function readCatalog() {
  const config = {}
  for (const key of ['towers', 'terrain', 'wave', 'loadouts']) {
    try {
      config[key] = JSON.parse(
        readFileSync(new URL('./config/' + key + '.json', import.meta.url), 'utf8'),
      )
    } catch (error) {
      throw new Error(key + '.json ' + error.message)
    }
  }
  validate(config)
  return config
}
const number =
  (min, max = 10000, integer = false) =>
  (v) =>
    Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v))
const int = number(0, 10000, true),
  positive = number(1, 10000, true),
  percent = number(0, 95, true)
const name = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 24
const size = (v) => v === undefined || number(0.75, 3)(v)
const color = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const list = (v, max = 1000) => Array.isArray(v) && v.length > 0 && v.length <= max
const record = (v) => v && typeof v === 'object' && !Array.isArray(v)
function check(path, obj, schema) {
  if (!record(obj)) throw Error('Expected object at ' + path)
  for (const key of new Set([...Object.keys(obj), ...Object.keys(schema)]))
    if (!Object.hasOwn(schema, key) || !schema[key](obj[key])) throw Error('Invalid ' + path + '.' + key)
}
export function validate(config) {
  check('config', config, {
    towers: (v) => list(v, 4),
    terrain: Array.isArray,
    wave: record,
    loadouts: record,
  })
  const { towers, terrain, wave, loadouts: l } = config
  const body = { hp: positive, armor: percent, speed: number(0.001, 0.5) }
  const hit = { attack: int, magic: int, delay: positive, range: number(0.1, 100) }
  const radius = number(0, 100)
  towers.forEach((t, i) => {
    check('tower ' + i, t, {
      name,
      description: (v) => v === undefined || (typeof v === 'string' && v.length <= 160),
      color,
      structure: (v) => ['deck', 'rune', 'solid'].includes(v),
      levels: (v) => list(v, 9),
    })
    t.levels.forEach((s, j) =>
      check('tower ' + i + ' level ' + j, s, { ...hit, cost: positive, radius }),
    )
  })
  check('wave', wave, {
    builds: positive,
    buildTicks: positive,
    countdown: positive,
    buildRange: number(1, 100),
    gold: int,
    hearts: positive,
    refund: number(0, 1),
    respawn: positive,
    turnPause: int,
    forest: list,
    lane: record,
    enemies: record,
  })
  for (const [id, e] of Object.entries(wave.enemies)) {
    check('enemy ' + id, e, {
      name,
      color,
      ...body,
      attack: positive,
      resist: percent,
      reward: int,
      xp: int,
      size,
      heroFinish: (v) => v === undefined || typeof v === 'boolean',
    })
  }
  check('lane', wave.lane, {
    creepHP: positive, creepAttack: positive, interval: positive, towerHP: positive,
    towerAttack: positive, towerRange: number(1, 10), nexusHP: positive,
    championHP: positive, championAttack: positive, respawn: positive,
    guardStart: positive, guardHP: positive, guardGrowth: int, guardMax: positive,
  })
  if (!wave.enemies.champion?.heroFinish || !wave.enemies.raider || !wave.enemies.guard) throw Error('Missing lane enemies')
  for (const [i, round] of wave.forest.entries()) {
    check('wave ' + (i + 1), round, {
      name, interval: positive, repeats: positive, growth: int, minionScale: number(0.01, 1), pattern: list,
    })
    for (const id of round.pattern) {
      if (!name(id) || !Object.hasOwn(wave.enemies, id)) throw Error('Unknown enemy ' + id)
      const e = wave.enemies[id]
      if (e.heroFinish) throw Error('Role enemy in forest')
    }
  }
  const choices = (v) => list(v, 9)
  check('loadouts', l, {
    builder: record,
    leveling: record,
    heroes: choices,
    items: choices,
    skills: record,
  })
  check('leveling', l.leveling, {
    maxLevel: positive, xpBase: positive, xpStep: positive, xpRange: number(1, 100),
  })
  check('builder', l.builder, { name, color, size, ...body, ...hit })
  const growth = { hp: int, attack: int, magic: int, armor: int, delay: int, range: number(0, 100), radius: number(0, 100) }
  for (const [id, s] of Object.entries(l.skills))
    check('skill ' + id, s, {
      name,
      ...hit,
      range: radius,
      radius: number(0.01, 100),
      shape: (v) => ['line', 'circle', 'self'].includes(v),
      maxRank: positive,
      unlockLevel: positive,
      growth: (v) => (check('skill ' + id + ' growth', v, {
        attack: growth.attack, magic: growth.magic, delay: growth.delay, range: growth.range, radius: growth.radius,
      }), true),
    })
  l.heroes.forEach((h, i) => {
    check('hero ' + i, h, {
      name,
      color,
      ...body,
      ...hit,
      size,
      growth: (v) => (check('hero ' + i + ' growth', v, {
        hp: growth.hp, attack: growth.attack, magic: growth.magic, armor: growth.armor,
      }), true),
      skills: (v) => Array.isArray(v) && v.length === 4 && v.every((id) => name(id) && Object.hasOwn(l.skills, id)),
    })
    for (const id of h.skills)
      if (l.skills[id].unlockLevel > l.leveling.maxLevel) throw Error('Unreachable skill ' + id)
  })
  l.items.forEach((s, i) => check('item ' + i, s, { name, attack: int, magic: int, armor: percent }))
  const used = new Set([...rocks, START, END])
  for (const t of terrain) {
    check('terrain', t, { name, color, speed: number(0.01, 1), range: radius, tiles: list })
    for (const point of t.tiles) {
      if (!Array.isArray(point) || point.length !== 2) throw Error('Expected [x,y] in ' + t.name)
      const [x, y] = point,
        i = x + y * W
      if (!int(x) || !int(y) || x >= W || y >= H || used.has(i))
        throw Error('Invalid or occupied ' + t.name + ' tile ' + point)
      used.add(i)
    }
  }
}
if (import.meta.main) {
  readCatalog()
  console.log('Config valid')
}
