import { readFileSync } from 'node:fs'

// Only read at startup and round boundaries. A failed read never installs partial data.
export function readCatalog() {
  const config = {}
  for (const key of ['towers', 'terrain', 'wave', 'loadouts', 'progression', 'exploration', 'worlds']) {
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
    towers: (v) => list(v, 12),
    progression: v => list(v, 16) && v.length === 16,
    terrain: Array.isArray,
    wave: record,
    loadouts: record,
    exploration: record,
    worlds: (v) => list(v, 32) && v.length >= 10,
  })
  const { towers, terrain, wave, loadouts: l, exploration } = config
  const prose = v => typeof v === 'string' && v.trim() && v.length <= 600
  const character = (v) => ['builder', 'ranger', 'heroes'].includes(v)
  const characters = v => Array.isArray(v) && v.length > 0 && new Set(v).size === v.length && v.every(character)
  const contentId = (v) => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 32
  config.progression.forEach((entry, i) => {
    check('progression ' + i, entry, {
      id: contentId,
      title: name,
      ...(i < 3 ? { site: name } : {}),
      ...(i < 4 ? { reward: prose } : {}),
      hint: prose,
      characters,
      ...(i < 3 ? { towers: number(1, 4, true), levels: number(1, 9, true), scale: number(0.01, 1) } : {}),
    })
  })
  const worldIds = new Set(), worldNumbers = new Set()
  config.worlds.forEach((world, i) => {
    check('world ' + i, world, {
      id: (v) => typeof v === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length <= 32,
      name,
      act: positive,
      world: positive,
      area: (v) => ['ravine', 'forest', 'ruins', 'camp'].includes(v),
      depth: positive,
      progressionIndex: (v) => Number.isInteger(v) && v >= 0 && v < config.progression.length,
      description: (v) => typeof v === 'string' && v.length > 0 && v.length <= 240,
      blueprint: (v) => typeof v === 'boolean',
      aliases: (v) => v === undefined ||
        (Array.isArray(v) && v.length <= 16 && v.every(a => typeof a === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a))),
    })
    if (worldIds.has(world.id)) throw Error('Duplicate world id ' + world.id)
    worldIds.add(world.id)
    const key = world.act + ':' + world.world
    if (worldNumbers.has(key)) throw Error('Duplicate world number ' + key)
    worldNumbers.add(key)
    if (world.name !== config.progression[world.progressionIndex].title)
      throw Error('World ' + world.id + ' name must match its progression title')
  })
  const body = { hp: positive, armor: percent, speed: number(0.001, 0.5) }
  const hit = { attack: int, magic: int, delay: positive, range: number(0.1, 100) }
  const radius = number(0, 100)
  const branchEffect = {
    shots: v => v === undefined || number(1, 8, true)(v),
    pierce: v => v === undefined || typeof v === 'boolean',
    pierceWidth: v => v === undefined || number(0.01, 10)(v),
    ground: v => {
      if (v === undefined) return true
      if (!record(v) || Object.keys(v).some(k => !['magic', 'radius', 'ticks', 'intervalTicks'].includes(k))) return false
      return number(0, 1000)(v.magic) && number(0.1, 10)(v.radius) &&
        positive(v.ticks) && positive(v.intervalTicks)
    },
    freezeTicks: v => v === undefined || positive(v),
    freezeLockTicks: v => v === undefined || positive(v),
    continuousSlow: v => v === undefined || percent(v),
  }
  towers.forEach((t, i) => {
    check('tower ' + i, t, {
      id: contentId,
      name,
      description: (v) => v === undefined || (typeof v === 'string' && v.length <= 160),
      color,
      structure: (v) => ['deck', 'rune', 'solid'].includes(v),
      levels: (v) => list(v, 9),
      trade: v => v === undefined || ['rigger', 'bowyer', 'bellfounder'].includes(v),
      role: v => v === undefined || ['specialist', 'aura'].includes(v),
      detect: v => v === undefined || typeof v === 'boolean',
      branches: v => {
        if (v === undefined) return true
        if (t.trade !== undefined || !Array.isArray(v) || v.length !== 2) return false
        const ids = new Set()
        for (const branch of v) {
          if (!record(branch) || ids.has(branch.id)) return false
          try {
            check('tower ' + i + ' branch', branch, {
              id: contentId, name, ...hit, cost: positive, radius,
              description: (d) => d === undefined || (typeof d === 'string' && d.length <= 160),
              slow: d => d === undefined || percent(d),
              slowTicks: d => d === undefined || positive(d),
              rootTicks: d => d === undefined || positive(d),
              bounces: d => d === undefined || int(d),
              bounceRange: d => d === undefined || number(0.1, 100)(d),
              heaviest: d => d === undefined || typeof d === 'boolean',
              ...branchEffect,
            })
          } catch { return false }
          ids.add(branch.id)
        }
        return ids.size === 2
      },
    })
    t.levels.forEach((s, j) =>
      check('tower ' + i + ' level ' + j, s, { ...hit, cost: positive, radius,
        slow: v => v === undefined || percent(v), slowTicks: v => v === undefined || positive(v),
        rootTicks: v => v === undefined || positive(v),
        bounces: v => v === undefined || int(v),
        bounceRange: v => v === undefined || number(0.1, 100)(v),
        heaviest: v => v === undefined || typeof v === 'boolean',
        aura: v => {
          if (v === undefined) return true
          if (!record(v) || Object.keys(v).some(k => !['kind', 'radius', 'value'].includes(k))) return false
          return ['range', 'delay', 'damage'].includes(v.kind) &&
            number(0.5, 20)(v.radius) && number(0.01, 10)(v.value)
        },
      }),
    )
  })
  const validForestImmunity = kind => kind === undefined || kind === 'ice' || kind === 'plant'
  const waveSchema = {
    buildingSlots: (v) => list(v, 32) && v.length >= 10 && v.every(int) && v[0] > 0,
    act1Gold: (v) => Array.isArray(v) && v.length === 10 && v.every(int),
    act1Slots: (v) => Array.isArray(v) && v.length === 10 && v.every(int),
    buildTicks: positive,
    countdown: positive,
    buildRange: number(1, 100),
    gold: int,
    hearts: positive,
    refund: number(0, 1),
    respawn: positive,
    turnPause: int,
    towerHealth: positive,
    breachTowerMultiplier: number(1, 100),
    heroDamageScale: number(0.05, 1),
    difficulties: (v) => {
      if (!record(v) || !Object.keys(v).length || !Object.hasOwn(v, 'normal')) return false
      for (const [key, d] of Object.entries(v)) {
        if (!/^[a-z0-9][a-z0-9-]*$/i.test(key) || !record(d)) return false
        if (!Object.hasOwn(d, 'health') || !number(0.05, 5)(d.health)) return false
        if (Object.hasOwn(d, 'attack') && !number(0.05, 5)(d.attack)) return false
        if (Object.keys(d).some((field) => !['health', 'attack'].includes(field))) return false
      }
      return true
    },
    areaHealth: (v) => {
      if (!record(v)) return false
      for (const [key, value] of Object.entries(v)) {
        if (!['forest', 'ravine', 'ruins', 'camp'].includes(key)) return false
        if (!number(0.05, 4)(value)) return false
      }
      return true
    },
    partyHealth: (v) => {
      if (!record(v) || !Object.hasOwn(v, 'builder') || !Object.hasOwn(v, 'heroes')) return false
      for (const [kind, table] of Object.entries(v)) {
        if (!['builder', 'heroes'].includes(kind) || !record(table) || !Object.keys(table).length) return false
        for (const [count, value] of Object.entries(table)) {
          if (!/^[1-9][0-9]?$/.test(count) || !number(0.05, 5)(value)) return false
        }
      }
      return true
    },
    partyAreaHealth: (v) => {
      if (!record(v)) return false
      for (const [kind, areas] of Object.entries(v)) {
        if (!['builder', 'heroes'].includes(kind) || !record(areas)) return false
        for (const [area, value] of Object.entries(areas)) {
          if (!['forest', 'ravine', 'ruins', 'camp'].includes(area)) return false
          if (!number(0.05, 4)(value)) return false
        }
      }
      return true
    },
    partyWeights: (v) => {
      if (!record(v) || !Object.hasOwn(v, 'human') || !Object.hasOwn(v, 'bot')) return false
      if (Object.keys(v).some((field) => field !== 'human' && field !== 'bot')) return false
      return number(0.05, 2)(v.human) && number(0, 2)(v.bot)
    },
    rook: (v) => {
      if (v === undefined) return true
      const fields = [
        'maxHp', 'armor', 'resist', 'size', 'startDelay', 'lockTicks', 'fanLockTicks',
        'slamLockTicks', 'chargeLockTicks', 'doubleGapTicks', 'doubleRecoverTicks',
        'cleaveRange', 'cleaveWidth', 'cleaveSpeed', 'cleaveDamage', 'fanAngle', 'fanCount',
        'slamRadius', 'walkSpeed', 'walkRadius', 'slamDamage', 'chargeSpeed', 'chargeWidth', 'chargeDamage',
        'chargeRecoverTicks', 'slamStuckTicks', 'cleaveRecoverTicks', 'fanRecoverTicks',
        'postDamage', 'postInterval', 'postRange', 'streamInterval', 'streamHealth',
        'packInterval', 'packSize', 'squadInterval', 'squadSize', 'squadHP', 'squadSpeed',
        'squadStart', 'maxSquads',
      ]
      if (!record(v) || Object.keys(v).some(key => !fields.includes(key))) return false
      if (!positive(v.maxHp) || !percent(v.armor) || !percent(v.resist) || !number(1, 12)(v.size)) return false
      for (const key of ['startDelay', 'lockTicks', 'fanLockTicks', 'slamLockTicks',
        'chargeLockTicks', 'doubleGapTicks', 'doubleRecoverTicks', 'cleaveDamage',
        'fanCount', 'slamDamage', 'chargeDamage', 'chargeRecoverTicks',
        'slamStuckTicks', 'cleaveRecoverTicks', 'fanRecoverTicks', 'postDamage',
        'postInterval', 'streamInterval', 'packInterval', 'packSize', 'squadInterval',
        'squadSize', 'squadHP', 'squadStart', 'maxSquads'])
        if (!positive(v[key])) return false
      for (const key of ['cleaveRange', 'postRange', 'slamRadius', 'walkRadius'])
        if (!number(0.01, 100)(v[key])) return false
      for (const key of ['cleaveWidth', 'cleaveSpeed', 'fanAngle', 'chargeSpeed', 'chargeWidth', 'walkSpeed'])
        if (!number(0.001, 100)(v[key])) return false
      return number(0.01, 1)(v.streamHealth) && number(0.001, 1)(v.squadSpeed)
    },
    maul: (v) => {
      if (!record(v)) return false
      const fields = [
        'version', 'openingGold', 'lives', 'buildingSlots', 'baseIncome', 'incomeTicks',
        'openingTicks', 'musterTicks', 'groupIntervalTicks', 'unitGapTicks', 'baseSlots',
        'slotUnlocks', 'finalStretchTick', 'finalCutoffTick', 'stretchHealthStep',
        'veteranUnlockTick', 'veteranCostScale', 'veteranHealthScale', 'veteranAttackScale',
        'orders',
      ]
      if (Object.keys(v).some(key => !fields.includes(key))) return false
      if (v.version !== 1) return false
      for (const key of ['openingGold', 'lives', 'buildingSlots', 'baseIncome', 'incomeTicks',
        'openingTicks', 'musterTicks', 'groupIntervalTicks', 'unitGapTicks', 'baseSlots',
        'veteranUnlockTick'])
        if (!int(v[key]) || v[key] <= 0) return false
      for (const key of ['finalStretchTick', 'finalCutoffTick'])
        if (!number(1, 200000, true)(v[key])) return false
      for (const key of ['stretchHealthStep', 'veteranCostScale', 'veteranHealthScale', 'veteranAttackScale'])
        if (!number(0.1, 20)(v[key])) return false
      if (!Array.isArray(v.slotUnlocks) || v.slotUnlocks.length < 1 || v.slotUnlocks.length > 8) return false
      let lastTick = -1, lastSlots = 0
      for (const entry of v.slotUnlocks) {
        if (!record(entry) || Object.keys(entry).some(key => !['tick', 'slots'].includes(key))) return false
        if (!int(entry.tick) || entry.tick < lastTick || !positive(entry.slots) || entry.slots < lastSlots) return false
        lastTick = entry.tick
        lastSlots = entry.slots
      }
      if (v.slotUnlocks[0].tick !== 0 || v.slotUnlocks[0].slots < v.baseSlots) return false
      if (!Array.isArray(v.orders) || v.orders.length < 3 || v.orders.length > 12) return false
      const ids = new Set()
      for (const order of v.orders) {
        if (!record(order) || Object.keys(order).some(key => ![
          'id', 'name', 'type', 'count', 'cost', 'income', 'unlockTick', 'unitGapTicks',
          'hpScale', 'attackScale',
        ].includes(key))) return false
        if (!contentId(order.id) || ids.has(order.id)) return false
        ids.add(order.id)
        if (typeof order.name !== 'string' || !order.name.trim() || order.name.length > 32) return false
        if (typeof order.type !== 'string' || !Object.hasOwn(config.wave.enemies, order.type) ||
            config.wave.enemies[order.type].heroFinish) return false
        if (!positive(order.count) || !positive(order.cost) || !int(order.income) || !int(order.unlockTick) ||
            !positive(order.unitGapTicks)) return false
        if (order.hpScale !== undefined && !number(0.1, 20)(order.hpScale)) return false
        if (order.attackScale !== undefined && !number(0.1, 20)(order.attackScale)) return false
      }
      return true
    },
    styles: (v) => list(v, 8) && v.every(style => {
      if (!record(style)) return false
      if (!/^[a-z0-9][a-z0-9-]*$/i.test(style.id) || style.id.length > 24) return false
      if (typeof style.name !== 'string' || !style.name.trim() || style.name.length > 24) return false
      if (style.hint !== undefined && (typeof style.hint !== 'string' || !style.hint.trim() || style.hint.length > 160)) return false
      return number(0.05, 5)(style.health) && number(0.05, 5)(style.total) &&
        number(0.1, 3)(style.duration) && typeof style.pure === 'boolean'
    }) && new Set(v.map(style => style.id)).size === v.length,
    forest: list,
    lane: record,
    enemies: record,
    greatwood: (v, revised = false) => {
      if (!record(v)) return false
      const allowed = [
        'version', 'gold', 'slots', 'respawn', 'deathDelay', 'deathTimeDivisor', 'waves',
        'supplyBonus', 'supplyTicks', 'openingHoldTicks', 'revealTicks', 'reinforcementInterval',
        'siegeWave', 'tailTicks', 'siegeTailTicks', 'windowTicks', 'windows', 'siegeTowerHp', 'siegeTowerAttack',
        'siegeTowerRange', 'siegeTowerDelay', 'siegeNexusHp', 'cycleRewardCap', 'reopenGold', 'regroupGold', 'fieldHealth', 'openingOpponents', 'reopenWindowTicks',
      ]
      if (Object.keys(v).some(key => !allowed.includes(key))) return false
      if (v.version !== 2) return false
      if (!int(v.gold) || !positive(v.slots) || !positive(v.respawn)) return false
      if (!positive(v.deathDelay) || !positive(v.deathTimeDivisor)) return false
      for (const key of ['supplyBonus', 'supplyTicks', 'openingHoldTicks', 'revealTicks',
        'reinforcementInterval', 'siegeWave', 'tailTicks', 'siegeTailTicks', 'windowTicks'])
        if (v[key] !== undefined && !int(v[key])) return false
      for (const key of ['reopenGold', 'regroupGold', 'openingOpponents', 'reopenWindowTicks']) if (v[key] !== undefined && !int(v[key])) return false
      if (v.fieldHealth !== undefined && !number(0.1, 3)(v.fieldHealth)) return false
      if (v.windows !== undefined && (!Array.isArray(v.windows) || !v.windows.every(n => positive(n)))) return false
      if (!list(v.waves, 32) || v.waves.length !== (revised ? 20 : 26)) return false
      for (const wave of v.waves) {
        if (!record(wave)) return false
        if (Object.keys(wave).some(key => !['id', 'name', 'interval', 'growth', 'minionScale', 'groups', 'stage', 'alignArrivals'].includes(key))) return false
        if (typeof wave.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(wave.id)) return false
        if (typeof wave.name !== 'string' || !wave.name.trim() || wave.name.length > 24) return false
        if (!positive(wave.interval) || !int(wave.growth) || !number(0.01, 1)(wave.minionScale)) return false
        if (wave.stage !== undefined && !number(1, 150)(wave.stage)) return false
        if (wave.alignArrivals !== undefined && (!revised || wave.alignArrivals !== true)) return false
        if (!Array.isArray(wave.groups) || !wave.groups.length || wave.groups.length > 3) return false
        const bands = new Set()
        for (const group of wave.groups) {
          if (!record(group)) return false
          if (Object.keys(group).some(key => !['band', 'pattern', 'repeats', 'delay', 'bearers', 'immune'].includes(key))) return false
          if (!['north', 'centre', 'south'].includes(group.band) || bands.has(group.band)) return false
          bands.add(group.band)
          if (!Array.isArray(group.pattern) || !group.pattern.length || !group.pattern.every(id =>
            typeof id === 'string' && Object.hasOwn(config.wave.enemies, id) && !config.wave.enemies[id].heroFinish)) return false
          if (!positive(group.repeats) || !validForestImmunity(group.immune)) return false
          if (group.delay !== undefined && !int(group.delay)) return false
          if (group.bearers !== undefined) {
            if (!Array.isArray(group.bearers) || group.bearers.length > 2) return false
            for (const bearer of group.bearers) {
              if (!record(bearer)) return false
              if (Object.keys(bearer).some(key => !['type', 'ring', 'lead'].includes(key))) return false
              if (typeof bearer.type !== 'string' || !Object.hasOwn(config.wave.enemies, bearer.type) || config.wave.enemies[bearer.type].heroFinish) return false
              if (!['a', 'b', 'c', 'north', 'centre', 'south'].includes(bearer.ring)) return false
              if (bearer.lead !== undefined && !number(0.1, 1)(bearer.lead)) return false
            }
          }
        }
      }
      return true
    },
    threeWatches: (v, revised = false) => {
      if (!record(v)) return false
      const allowed = [
        'version', 'gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
        'damageBonus', 'leakSmall', 'leakHeavy', 'pack', 'pair', 'scouts', 'trades', 'waves',
      ]
      if (Object.keys(v).some(key => !allowed.includes(key))) return false
      if (v.version !== 1) return false
      if (!int(v.gold)) return false
      for (const key of ['slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'leakSmall', 'leakHeavy'])
        if (!(key === 'grantLastTick' && revised ? number(1, 60000, true)(v[key]) : positive(v[key]))) return false
      for (const key of ['rangeBonus', 'delayReduction', 'damageBonus'])
        if (!number(0, 10)(v[key])) return false
      if (!v.grantEveryTicks > 0 || !v.grantFirstTick > 0 || v.grantLastTick < v.grantFirstTick) return false
      for (const kind of revised ? ['pack', 'pair', 'scouts'] : ['pack', 'pair']) {
        const def = v[kind]
        if (!record(def) || Object.keys(def).some(k => !['type', 'count', 'intervalTicks', 'leak'].includes(k))) return false
        if (typeof def.type !== 'string' || !Object.hasOwn(config.wave.enemies, def.type)) return false
        if (!positive(def.count) || !positive(def.intervalTicks) || !positive(def.leak)) return false
      }
      if (!Array.isArray(v.trades) || v.trades.length !== 3) return false
      const tradeIds = new Set(), specialists = new Set(), auras = new Set()
      for (const trade of v.trades) {
        if (!record(trade) || Object.keys(trade).some(k => !['id', 'name', 'shortLabel', 'specialist', 'aura'].includes(k))) return false
        if (!['rigger', 'bowyer', 'bellfounder'].includes(trade.id) || tradeIds.has(trade.id)) return false
        tradeIds.add(trade.id)
        if (typeof trade.name !== 'string' || !trade.name.trim() || trade.name.length > 24) return false
        if (typeof trade.shortLabel !== 'string' || !trade.shortLabel.trim() || trade.shortLabel.length > 24) return false
        for (const [key, set] of [['specialist', specialists], ['aura', auras]]) {
          const id = trade[key]
          if (typeof id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || set.has(id)) return false
          const tower = config.towers.find(t => t.id === id)
          if (config.towers.length >= 10 && !tower) return false
          if (tower && tower.trade !== trade.id) return false
          set.add(id)
        }
      }
      if (!Array.isArray(v.waves) || v.waves.length !== (revised ? 20 : 8)) return false
      for (const wave of v.waves) {
        if (!record(wave) || Object.keys(wave).some(k => !['id', 'name', 'packets'].includes(k))) return false
        if (typeof wave.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(wave.id)) return false
        if (typeof wave.name !== 'string' || !wave.name.trim() || wave.name.length > 24) return false
        if (!Array.isArray(wave.packets) || !wave.packets.length || wave.packets.length > 24) return false
        for (const packet of wave.packets) {
          if (!record(packet) || Object.keys(packet).some(k => !['road', 'at', 'kind', 'immune', 'protection'].includes(k))) return false
          if (!['north', 'middle', 'south'].includes(packet.road)) return false
          if (!int(packet.at) || !(revised ? ['pack', 'pair', 'scouts'] : ['pack', 'pair']).includes(packet.kind)) return false
          if (!validForestImmunity(packet.immune)) return false
          if (packet.protection !== undefined && (!revised || packet.kind !== 'pair' || packet.protection !== true)) return false
        }
      }
      return true
    },
    forkedPath: (v, revised = false) => {
      if (!record(v)) return false
      const allowed = [
        'version', 'gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
        'damageBonus', 'leakSmall', 'leakHeavy', 'waves',
      ]
      if (Object.keys(v).some(key => !allowed.includes(key))) return false
      if (v.version !== 1) return false
      if (!int(v.gold)) return false
      for (const key of ['slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'leakSmall', 'leakHeavy'])
        if (!(key === 'grantLastTick' && revised ? number(1, 60000, true)(v[key]) : positive(v[key]))) return false
      for (const key of ['rangeBonus', 'delayReduction', 'damageBonus'])
        if (!number(0, 10)(v[key])) return false
      if (!v.grantEveryTicks > 0 || !v.grantFirstTick > 0 || v.grantLastTick < v.grantFirstTick) return false
      if (!Array.isArray(v.waves) || v.waves.length !== (revised ? 20 : 8)) return false
      for (const wave of v.waves) {
        if (!record(wave) || Object.keys(wave).some(k => !['id', 'name', 'packets'].includes(k))) return false
        if (typeof wave.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(wave.id)) return false
        if (typeof wave.name !== 'string' || !wave.name.trim() || wave.name.length > 24) return false
        if (!Array.isArray(wave.packets) || !wave.packets.length || wave.packets.length > 24) return false
        for (const packet of wave.packets) {
          if (!record(packet) || Object.keys(packet).some(k =>
            !['road', 'at', 'type', 'count', 'intervalTicks', 'leak', 'immune'].includes(k))) return false
          if (!validForestImmunity(packet.immune)) return false
          if (!['north', 'middle', 'south'].includes(packet.road)) return false
          if (!int(packet.at) || !positive(packet.count) || !positive(packet.intervalTicks)) return false
          if (packet.leak !== undefined && !positive(packet.leak)) return false
          if (typeof packet.type !== 'string' || !Object.hasOwn(config.wave.enemies, packet.type) ||
              config.wave.enemies[packet.type].heroFinish) return false
        }
      }
      return true
    },
    ironwood: (v, revised = false) => {
      if (!record(v)) return false
      const allowed = [
        'version', 'gold', 'slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'rangeBonus', 'delayReduction',
        'damageBonus', 'leakSmall', 'leakHeavy', 'weaponFee', 'recipes', 'waves',
      ]
      if (Object.keys(v).some(key => !allowed.includes(key))) return false
      if (v.version !== 1) return false
      if (!int(v.gold) || !positive(v.weaponFee)) return false
      for (const key of ['slots', 'hearts', 'planTicks', 'waveIntervalTicks',
        'grantFirstTick', 'grantEveryTicks', 'grantLastTick', 'grantGold', 'grantSlots',
        'newPlanCost', 'newPlanBuildTicks', 'auraRadius', 'leakSmall', 'leakHeavy'])
        if (!(key === 'grantLastTick' && revised ? number(1, 60000, true)(v[key]) : positive(v[key]))) return false
      for (const key of ['rangeBonus', 'delayReduction', 'damageBonus'])
        if (!number(0, 10)(v[key])) return false
      if (!v.grantEveryTicks > 0 || !v.grantFirstTick > 0 || v.grantLastTick < v.grantFirstTick) return false
      if (!Array.isArray(v.recipes) || v.recipes.length !== 3) return false
      const recipeIds = new Set()
      for (const recipe of v.recipes) {
        if (!record(recipe) || Object.keys(recipe).some(k => !['id', 'name', 'components', 'stats'].includes(k))) return false
        if (typeof recipe.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(recipe.id) || recipeIds.has(recipe.id)) return false
        recipeIds.add(recipe.id)
        if (typeof recipe.name !== 'string' || !recipe.name.trim() || recipe.name.length > 24) return false
        if (!Array.isArray(recipe.components) || recipe.components.length !== 4 ||
            new Set(recipe.components).size !== 4) return false
        let specialists = 0, auras = 0
        const tradePairs = new Set()
        for (const id of recipe.components) {
          if (typeof id !== 'string') return false
          if (config.towers.length < 10) continue
          const tower = config.towers.find(t => t.id === id)
          if (!tower || !tower.trade) return false
          if (tower.role === 'specialist') specialists++
          else if (tower.role === 'aura') auras++
          else return false
          tradePairs.add(tower.trade)
        }
        if (config.towers.length >= 10 && (specialists !== 2 || auras !== 2 || tradePairs.size !== 2)) return false
        const s = recipe.stats
        if (!record(s)) return false
        const statKeys = ['attack', 'magic', 'delay', 'range', 'radius', 'rootTicks', 'shots',
          'bounces', 'bounceRange', 'pulses', 'pulseGap', 'stun']
        if (Object.keys(s).some(k => !statKeys.includes(k))) return false
        if (!number(0, 10000)(s.attack) || !number(0, 10000)(s.magic) || !positive(s.delay) ||
            !number(0.1, 100)(s.range)) return false
        for (const key of ['radius', 'bounceRange']) if (s[key] !== undefined && !number(0.1, 100)(s[key])) return false
        for (const key of ['rootTicks', 'shots', 'bounces', 'pulses', 'pulseGap', 'stun'])
          if (s[key] !== undefined && !positive(s[key])) return false
        if (!(s.attack + s.magic > 0)) return false
      }
      if (!Array.isArray(v.waves) || v.waves.length !== (revised ? 20 : 8)) return false
      for (const wave of v.waves) {
        if (!record(wave) || Object.keys(wave).some(k => !['id', 'name', 'packets'].includes(k))) return false
        if (typeof wave.id !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(wave.id)) return false
        if (typeof wave.name !== 'string' || !wave.name.trim() || wave.name.length > 24) return false
        if (!Array.isArray(wave.packets) || !wave.packets.length || wave.packets.length > 24) return false
        for (const packet of wave.packets) {
          if (!record(packet) || Object.keys(packet).some(k =>
            !['road', 'at', 'type', 'count', 'intervalTicks', 'leak', 'immune'].includes(k))) return false
          if (!validForestImmunity(packet.immune)) return false
          if (!['north', 'middle', 'south'].includes(packet.road)) return false
          if (!int(packet.at) || !positive(packet.count) || !positive(packet.intervalTicks)) return false
          if (packet.leak !== undefined && !positive(packet.leak)) return false
          if (typeof packet.type !== 'string' || !Object.hasOwn(config.wave.enemies, packet.type) ||
              config.wave.enemies[packet.type].heroFinish) return false
        }
      }
      return true
    },
    gatheringStorm: (v, revised = false) => {
      if (!record(v)) return false
      const allowed = [
        'version', 'gold', 'slots', 'hearts', 'roundGold', 'roundSlots', 'revealTicks',
        'releaseUnitGap', 'releaseGroupGap', 'newPlanCost', 'newPlanBuildTicks',
        'auraRadius', 'rangeBonus', 'delayReduction', 'damageBonus', 'leakSmall', 'leakHeavy',
        'weaponFee', 'initialArmy', 'rounds', 'recipes', 'trades',
      ]
      if (Object.keys(v).some(key => !allowed.includes(key))) return false
      if (v.version !== 1) return false
      if (!int(v.gold) || !positive(v.slots) || !positive(v.hearts) || !positive(v.roundGold)) return false
      if (!int(v.roundSlots)) return false
      for (const key of ['revealTicks', 'releaseUnitGap', 'newPlanCost', 'newPlanBuildTicks',
        'leakSmall', 'leakHeavy', 'weaponFee'])
        if (!positive(v[key])) return false
      if (!int(v.releaseGroupGap)) return false
      for (const key of ['rangeBonus', 'delayReduction', 'damageBonus'])
        if (!number(0, 10)(v[key])) return false
      if (!positive(v.auraRadius)) return false
      const validRoad = r => ['left', 'center', 'right'].includes(r)
      const validType = t => typeof t === 'string' && Object.hasOwn(config.wave.enemies, t) &&
        !config.wave.enemies[t].heroFinish
      const validGroup = (group) => {
        if (!record(group)) return false
        if (Object.keys(group).some(k => !['type', 'count', 'road', 'roads', 'choose',
          'options', 'oppositeOf', 'sameRoadAs', 'immune'].includes(k))) return false
        if (!validForestImmunity(group.immune)) return false
        if (group.options !== undefined) {
          if (!Array.isArray(group.options) || !group.options.length || group.options.length > 4) return false
          for (const option of group.options) {
            if (!record(option) || Object.keys(option).some(k => !['type', 'count'].includes(k))) return false
            if (!validType(option.type) || !number(1, 20, true)(option.count)) return false
          }
        } else if (!validType(group.type) || !number(1, 20, true)(group.count)) return false
        if (group.road !== undefined && !validRoad(group.road)) return false
        if (group.roads !== undefined && (!Array.isArray(group.roads) || !group.roads.length ||
            new Set(group.roads).size !== group.roads.length || !group.roads.every(validRoad))) return false
        if (group.choose !== undefined && (!number(1, 3, true)(group.choose) ||
            (Array.isArray(group.roads) && group.choose > group.roads.length))) return false
        for (const key of ['oppositeOf', 'sameRoadAs'])
          if (group[key] !== undefined && !int(group[key])) return false
        return true
      }
      if (!Array.isArray(v.initialArmy) || !v.initialArmy.length || v.initialArmy.length > 8 ||
          !v.initialArmy.every(validGroup)) return false
      if (!Array.isArray(v.rounds) || v.rounds.length !== (revised ? 20 : 10)) return false
      const roundIds = new Set()
      for (const round of v.rounds) {
        if (!record(round) || Object.keys(round).some(k => !['id', 'name', 'final', 'groups'].includes(k))) return false
        if (!contentId(round.id) || roundIds.has(round.id)) return false
        roundIds.add(round.id)
        if (typeof round.name !== 'string' || !round.name.trim() || round.name.length > 40) return false
        if (round.final !== undefined && typeof round.final !== 'boolean') return false
        if (!Array.isArray(round.groups) || !round.groups.length || round.groups.length > 8 ||
            !round.groups.every(validGroup)) return false
      }
      if (!v.rounds.some(round => round.final === true)) return false
      if (v.recipes !== undefined && !Array.isArray(v.recipes)) return false
      if (v.trades !== undefined && !Array.isArray(v.trades)) return false
      return true
    },
  }
  waveSchema.forestRebalance = value => value === undefined || record(value)

  check('wave', wave, waveSchema)
  if (wave.forestRebalance !== undefined) {
    const keys = ['greatwood', 'threeWatches', 'forkedPath', 'ironwood', 'gatheringStorm']
    check('forestRebalance', wave.forestRebalance, Object.fromEntries(keys.map(key => [key, overrides => {
      if (!record(overrides)) return false
      const tuning = { ...wave[key], ...overrides }
      if (!waveSchema[key](tuning, true)) return false
      const waves = tuning.waves ?? tuning.rounds
      const spawns = definition => definition.packets ?? definition.groups
      const protectedSpawn = entry => !!(entry.immune || entry.protection)
      return waves.slice(0, 4).every(definition => !spawns(definition).some(protectedSpawn)) &&
        spawns(waves[4]).some(entry => entry.immune) &&
        !(tuning.initialArmy ?? []).some(protectedSpawn)
    }])))
  }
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
      leak: (v) => v === undefined || positive(v),
      immunities: (v) => v === undefined || (Array.isArray(v) && v.length > 0 && new Set(v).size === v.length &&
        v.every(kind => ['ice', 'plant'].includes(kind))),
      heroFinish: (v) => v === undefined || typeof v === 'boolean',
      boss: (v) => v === undefined || typeof v === 'boolean',
      invisible: (v) => v === undefined || typeof v === 'boolean',
      plate: (v) => v === undefined || int(v),
      split: (v) => {
        if (v === undefined) return true
        if (!record(v) || Object.keys(v).some(k => !['type', 'count'].includes(k))) return false
        return typeof v.type === 'string' && Object.hasOwn(config.wave.enemies, v.type) &&
          v.type !== id && number(1, 12, true)(v.count)
      },
      heal: (v) => {
        if (v === undefined) return true
        if (!record(v) || Object.keys(v).some(k => !['amount', 'radius', 'intervalTicks'].includes(k))) return false
        return positive(v.amount) && number(0.1, 20)(v.radius) && positive(v.intervalTicks)
      },
      shieldField: (v) => {
        if (v === undefined) return true
        if (!record(v) || Object.keys(v).some(k => !['reduction', 'radius'].includes(k))) return false
        return number(0.05, 0.9)(v.reduction) && number(0.1, 20)(v.radius)
      },
      brood: (v) => {
        if (v === undefined) return true
        if (!record(v) || Object.keys(v).some(k => !['type', 'count', 'intervalTicks'].includes(k))) return false
        return typeof v.type === 'string' && Object.hasOwn(config.wave.enemies, v.type) &&
          v.type !== id && number(1, 12, true)(v.count) && positive(v.intervalTicks)
      },
      controlResist: (v) => v === undefined || percent(v),
    })
  }
  check('lane', wave.lane, {
    creepHP: positive, creepAttack: positive, interval: positive, towerHP: positive,
    towerAttack: positive, towerRange: number(1, 10), nexusHP: positive,
    championHP: positive, championAttack: positive, respawn: positive,
    guardStart: positive, guardHP: positive, guardGrowth: int, guardMax: positive,
    goldBudget: positive, overGoldScale: number(0.05, 0.95), minGoldScale: number(0.01, 1),
  })
  if (!wave.enemies.champion?.heroFinish || !wave.enemies.raider || !wave.enemies.guard) throw Error('Missing lane enemies')
  for (const [i, round] of wave.forest.entries()) {
    check('wave ' + (i + 1), round, {
      id: contentId, name, interval: positive, repeats: positive, growth: int, minionScale: number(0.01, 1), pattern: list,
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
    items: (v) => list(v, 24),
    skills: record,
  })
  check('leveling', l.leveling, {
    levelsPerArea: positive, xpBase: positive, xpStep: positive, xpRange: number(1, 100),
    overLevelScale: number(0.05, 0.95), minXpScale: number(0.01, 1),
    benchXpShare: number(0, 1),
  })
  const optional = (rule) => (v) => v === undefined || rule(v)
  const characterDescription = optional((v) => typeof v === 'string' && v.length <= 160)
  check('builder', l.builder, { id: contentId, name, description: characterDescription, color, size, ...body, ...hit })
  const growth = { hp: int, attack: int, magic: int, armor: int, delay: int, range: number(0, 100), radius: number(0, 100) }
  const effectGrowth = optional(number(0, 1000))
  const icons = ['bolt', 'burst', 'slam', 'eclipse', 'dash', 'well', 'hex', 'storm', 'hook', 'shield', 'star', 'shatter']
  const skillGrowth = {
    stun: effectGrowth, slow: effectGrowth, slowTicks: effectGrowth, pull: effectGrowth,
    vuln: effectGrowth, vulnTicks: effectGrowth, shield: effectGrowth, shieldTicks: effectGrowth,
    boost: effectGrowth, boostTicks: effectGrowth, haste: effectGrowth, hasteTicks: effectGrowth,
    heal: effectGrowth,
  }
  for (const [id, s] of Object.entries(l.skills))
    check('skill ' + id, s, {
      name,
      ...hit,
      range: radius,
      radius: number(0.01, 100),
      shape: (v) => ['line', 'circle', 'self', 'dash'].includes(v),
      description: optional((v) => typeof v === 'string' && v.length <= 180),
      icon: optional((v) => icons.includes(v)),
      stun: optional(int),
      slow: optional(percent),
      slowTicks: optional(int),
      pull: optional(number(0, 10)),
      vuln: optional(number(0, 200)),
      vulnTicks: optional(int),
      shield: optional(int),
      shieldTicks: optional(int),
      boost: optional(int),
      boostTicks: optional(int),
      haste: optional(number(0, 200)),
      hasteTicks: optional(int),
      heal: optional(int),
      maxRank: positive,
      unlockLevel: positive,
      rankLevelStep: optional(positive),
      growth: (v) => (check('skill ' + id + ' growth', v, {
        attack: growth.attack, magic: growth.magic, delay: growth.delay, range: growth.range, radius: growth.radius,
        ...skillGrowth,
      }), true),
    })
  l.heroes.forEach((h, i) =>
    check('hero ' + i, h, {
      id: contentId,
      name,
      description: characterDescription,
      color,
      ...body,
      ...hit,
      size,
      growth: (v) => (check('hero ' + i + ' growth', v, {
        hp: growth.hp, attack: growth.attack, magic: growth.magic, armor: growth.armor,
      }), true),
      skills: (v) => Array.isArray(v) && v.length === 4 && v.every((id) => name(id) && Object.hasOwn(l.skills, id)),
      startingItems: (v) => v === undefined || (
        Array.isArray(v) && v.length <= 4 &&
        v.every((id) => Number.isInteger(id) && id > 0 && !!l.items[id])
      ),
    }),
  )
  const itemIcons = ['fang', 'prism', 'shell', 'moonfang', 'wardplate', 'salve', 'horn']
  l.items.forEach((s, i) => {
    check('item ' + i, s, {
      id: contentId,
      name, attack: int, magic: int, armor: percent,
      secret: (v) => v === undefined || typeof v === 'boolean',
      kind: (v) => v === undefined || ['passive', 'active', 'consumable'].includes(v),
      icon: (v) => v === undefined || itemIcons.includes(v),
      description: (v) => v === undefined || (typeof v === 'string' && v.length <= 180),
      delay: (v) => v === undefined || positive(v),
      radius: (v) => v === undefined || number(0, 10)(v),
      heal: (v) => v === undefined || int(v),
      shield: (v) => v === undefined || int(v),
      shieldTicks: (v) => v === undefined || int(v),
      boost: (v) => v === undefined || int(v),
      boostTicks: (v) => v === undefined || int(v),
      haste: (v) => v === undefined || number(0, 200)(v),
      hasteTicks: (v) => v === undefined || int(v),
    })
    const kind = s.kind ?? 'passive'
    const effect = (s.heal ?? 0) + (s.shield ?? 0) + (s.boost ?? 0) + (s.haste ?? 0)
    if (i === 0 && (kind !== 'passive' || s.attack || s.magic || s.armor || effect || s.delay !== undefined))
      throw Error('Invalid item 0')
    if (kind === 'passive' && (effect || s.delay !== undefined || s.radius !== undefined))
      throw Error('Passive item ' + i + ' cannot use active fields')
    if (kind === 'active' && (!(s.delay > 0) || !effect))
      throw Error('Active item ' + i + ' needs delay and an effect')
    if (kind === 'consumable' && !effect)
      throw Error('Consumable item ' + i + ' needs an effect')
  })
  check('exploration', exploration, {
    sight: number(0.5, 10),
    treasures: (v) => {
      if (!record(v) || !Object.keys(v).length || Object.keys(v).length > 32) return false
      for (const [id, treasure] of Object.entries(v)) {
        if (!/^[a-z0-9][a-z0-9-]*$/i.test(id) || id.length > 24 || !record(treasure)) return false
        if (typeof treasure.name !== 'string' || !treasure.name.trim() || treasure.name.length > 24) return false
        if (typeof treasure.text !== 'string' || !treasure.text.trim() || treasure.text.length > 180) return false
        if (treasure.weight !== undefined && !number(0.1, 10)(treasure.weight)) return false
        if (treasure.kind === 'item') {
          if (!Number.isInteger(treasure.item) || treasure.item <= 0 || !l.items[treasure.item]) return false
          if (Object.keys(treasure).some(key => !['name', 'kind', 'text', 'item', 'weight'].includes(key))) return false
        } else if (treasure.kind === 'buff') {
          if (!record(treasure.buffs) || !Object.keys(treasure.buffs).length) return false
          if (Object.keys(treasure).some(key => !['name', 'kind', 'text', 'buffs', 'weight'].includes(key))) return false
          if (Object.entries(treasure.buffs).some(([key, value]) =>
            !['build', 'strike', 'coin', 'vision', 'range'].includes(key) ||
            !Number.isFinite(value) || value <= 0)) return false
        } else if (treasure.kind === 'gold') {
          if (!Number.isInteger(treasure.gold) || treasure.gold <= 0) return false
          if (Object.keys(treasure).some(key => !['name', 'kind', 'text', 'gold', 'weight'].includes(key))) return false
        } else return false
      }
      return true
    },
  })
  for (const t of terrain) {
    check('terrain', t, { id: contentId, name, color, speed: number(0.01, 1), range: radius, count: positive })
  }
}
if (import.meta.main) {
  readCatalog()
  console.log('Config valid')
}
