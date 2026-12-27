// Material properties for rigid structural voxels. Color is shading only and
// never selects armor or durability. Values are deterministic integers so
// combat batches can be replayed at 20 Hz without floating-point drift.

export const STRUCTURE_MATERIALS = Object.freeze({
  timber: Object.freeze({
    durability: 60,
    armor: 1,
    vulnerability: 1000,
    weight: 1,
    innerColor: '#b68655',
  }),
  stone: Object.freeze({
    durability: 150,
    armor: 4,
    vulnerability: 800,
    weight: 2,
    innerColor: '#9a958c',
  }),
  foliage: Object.freeze({
    durability: 12,
    armor: 0,
    vulnerability: 1500,
    weight: 1,
    innerColor: '#4d7634',
  }),
  iron: Object.freeze({
    durability: 90,
    armor: 6,
    vulnerability: 600,
    weight: 1,
    innerColor: '#5b6678',
  }),
})

export const STRUCTURE_META = Object.freeze({
  stone: Object.freeze({ material: 'stone', role: 'structure', priority: 2 }),
  timber: Object.freeze({ material: 'timber', role: 'structure', priority: 2 }),
  iron: Object.freeze({ material: 'iron', role: 'structure', priority: 2 }),
  foliage: Object.freeze({ material: 'foliage', role: 'foliage', priority: 1 }),
  trim: Object.freeze({ material: 'timber', role: 'trim', priority: 1 }),
  stoneTrim: Object.freeze({ material: 'stone', role: 'trim', priority: 1 }),
})

export function materialFor(name) {
  const material = STRUCTURE_MATERIALS[name]
  if (!material) throw Error('Unknown structure material: ' + name)
  return material
}

export function parseStructureColor(color) {
  if (typeof color === 'number' && Number.isFinite(color)) {
    const value = Math.max(0, Math.min(0xffffff, Math.trunc(color)))
    return {
      r: (value >> 16) & 255,
      g: (value >> 8) & 255,
      b: value & 255,
    }
  }
  if (typeof color !== 'string') return null
  let value = color.trim()
  if (/^#[0-9a-f]$/i.test(value)) value = '#' + value.slice(1).repeat(3)
  if (/^#[0-9a-f]{3}$/i.test(value)) value = '#' + [...value.slice(1)].map(c => c + c).join('')
  if (!/^#[0-9a-f]{6}$/i.test(value)) return null
  return {
    r: parseInt(value.slice(1, 3), 16),
    g: parseInt(value.slice(3, 5), 16),
    b: parseInt(value.slice(5, 7), 16),
  }
}

export function normalizeStructureColor(color) {
  const parsed = parseStructureColor(color)
  if (!parsed) throw Error('Invalid structure color: ' + String(color))
  return '#' + [parsed.r, parsed.g, parsed.b].map(v => v.toString(16).padStart(2, '0')).join('')
}
