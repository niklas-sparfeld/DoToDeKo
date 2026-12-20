// Cosmetic player skins. Pure data and lookup helpers shared by the browser,
// server persistence and model builders.
export const DEFAULT_SKIN = 'classic'

export const SKINS = Object.freeze([
  Object.freeze({ id: 'classic', name: 'Classic', hint: 'The original role outfit.' }),
  Object.freeze({ id: 'santa', name: 'Santa', hint: 'Red coat, white fur, long beard and Santa hat.' }),
  Object.freeze({ id: 'frost', name: 'Frost', hint: 'Pale ice-blue coat with a crystal crown.' }),
  Object.freeze({ id: 'royal', name: 'Royal', hint: 'Purple and gold with a jewelled crown.' }),
  Object.freeze({ id: 'ember', name: 'Ember', hint: 'Charred dark coat with forge-orange trim.' }),
])

export const SKIN_IDS = Object.freeze(SKINS.map(skin => skin.id))
const valid = new Set(SKIN_IDS)

export const SKIN_LOOKS = Object.freeze({
  santa: Object.freeze({
    coat: '#b51f2b', coatDark: '#7e1620', trim: '#f6f2e8', hair: '#f3f0e8', beard: '#f3f0e8',
    beardLight: '#ffffff', skin: '#eab08b', leather: '#1d2026', darkLeather: '#121418',
    cloth: '#8e1b24', metal: '#e8b84f', hat: '#c42632', eye: '#2a2630', nose: '#d36b58',
  }),
  frost: Object.freeze({
    coat: '#76c7e6', coatDark: '#3e8fb0', trim: '#f2fcff', hair: '#dff6ff',
    beard: '#eef9ff', beardLight: '#ffffff',
    skin: '#efc6ab', leather: '#316b82', darkLeather: '#224957', cloth: '#4aa1c4',
    metal: '#c8f4ff', hat: '#a7e6fb', eye: '#17313d', nose: '#e68878',
  }),
  royal: Object.freeze({
    coat: '#6f3f9e', coatDark: '#4a286c', trim: '#ffd76a', hair: '#f0d7a0',
    beard: '#e8d9b0', beardLight: '#f6e8c4',
    skin: '#e8b58a', leather: '#3a214f', darkLeather: '#281637', cloth: '#57307f',
    metal: '#ffd76a', hat: '#8a54bd', eye: '#241a36', nose: '#d78d7b',
  }),
  ember: Object.freeze({
    coat: '#7a2d22', coatDark: '#4e1a14', trim: '#ffb347', hair: '#3b2320',
    beard: '#2b1a18', beardLight: '#4a2a22',
    skin: '#d99a6c', leather: '#2d1915', darkLeather: '#1c0f0d', cloth: '#5c231a',
    metal: '#ff9d45', hat: '#9c3a24', eye: '#1b1010', nose: '#d38a70',
  }),
})

export function normalizeSkin(value) {
  return valid.has(value) ? value : DEFAULT_SKIN
}

export function skinName(value) {
  return SKINS.find(skin => skin.id === normalizeSkin(value))?.name ?? 'Classic'
}

export function skinForSeat(g, seat) {
  if (!Number.isInteger(seat)) return DEFAULT_SKIN
  const member = Array.isArray(g?.run?.roster) ? g.run.roster.find(p => p.seat === seat) : null
  return normalizeSkin(member?.skin)
}
