// Objective briefing glyphs. Strokes use currentColor so the card tone can
// recolor the whole mark without swapping assets.
export const objectiveIcons = {
  flag: '<path d="M6 21V3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 4.5h10.5l-2.4 4 2.4 4H7z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="6" cy="21" r="1.4" fill="currentColor"/>',
  path: '<path d="M4.5 20c2.2-4 5.5-3.2 6.5-7s-2.2-5 1-8 5.8-1.2 7.5-1.2" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-dasharray="2.5 2.6"/><circle cx="4.5" cy="20" r="1.7" fill="currentColor"/><path d="M19.5 2.5l1.8 1.8-1.8 1.8-1.8-1.8z" fill="currentColor"/>',
  tower: '<path d="M4 21h16M8 21V9.5h8V21M6.5 9.5h11L16 5.5H8zM10 5.5V2.5h4v3M11 21v-5h2v5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  shield: '<path d="M12 2.2l7.6 2.8v6c0 4.6-3.4 7.6-7.6 10.1-4.2-2.5-7.6-5.5-7.6-10.1v-6z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M8.7 11.8l2.3 2.3 4.4-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  flame: '<path d="M12.4 2.2c.7 4 4.8 5.5 4.8 10.4a5.2 5.2 0 0 1-10.4 0c0-2.1 1.1-3.3 2.4-4.3.1 2 1 2.9 2 3.1-.2-4.1 1.2-6.3 1.2-9.2z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 14.2c1.1 1.4 1.8 2.2 1.8 3.3a1.8 1.8 0 0 1-3.6 0c0-1.1.8-1.9 1.8-3.3z" fill="currentColor"/>',
  compass: '<circle cx="12" cy="12" r="8.7" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M15.6 8.4l-2 5.2-5.2 2 2-5.2z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="12" cy="12" r="1" fill="#101920"/>',
  check: '<circle cx="12" cy="12" r="8.8" fill="none" stroke="currentColor" stroke-width="2"/><path d="M7.4 12.5l3 3 6.1-7.1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
}
// Shared inline SVG art for HUD controls, tooltips and stat cells.
export const skillIcons = {
  bolt: '<path fill="#80ffeb" d="M1 22L14 7l-4-1L23 1l-5 13-1-5z"/><path fill="#fff" d="M3 19L21 3 6 19z"/>',
  burst: '<circle cx="12" cy="12" r="9" stroke="#ad8cff" stroke-width="2" fill="#573e94"/><path fill="#ffe5ff" d="M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/>',
  slam: '<path fill="#ff9858" d="M1 20l5-12 3 7 4-13 3 12 4-6 3 12z"/><path fill="#fff5aa" d="M7 20l6-9 4 9z"/>',
  eclipse: '<circle cx="12" cy="12" r="10" fill="#ffd47a"/><circle cx="15" cy="9" r="8" fill="#543362"/>',
  dash: '<path fill="#7fe9ff" d="M2 4l8 8-8 8v-5l4-3-4-3z"/><path fill="#fff" d="M12 4l8 8-8 8v-5l4-3-4-3z"/>',
  well: '<circle cx="12" cy="12" r="10" fill="#2c1d46" stroke="#b58cff" stroke-width="2"/><path fill="none" stroke="#e8d0ff" stroke-width="2.2" d="M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4"/><circle cx="12" cy="12" r="2.2" fill="#fff"/>',
  hex: '<path fill="#6a3ca6" d="M12 1l10 11-10 11L2 12z"/><path fill="#ffe5ff" d="M12 6l5 6-5 6-5-6z"/><circle cx="12" cy="12" r="2" fill="#4a2178"/>',
  storm: '<path fill="#ffb86b" d="M5 1l3 5H6l1 7-4-9h2zM12 0l3 5h-2l1 9-4-10h2zM19 1l3 5h-2l1 7-4-9h2z"/><path fill="#fff3b0" d="M4 18h16l-2 5H6z"/>',
  hook: '<path fill="none" stroke="#a9ffb8" stroke-width="3" stroke-linecap="round" d="M6 3v9a6 6 0 0 0 12 0v-2"/><path fill="#e6ffe8" d="M10 3h8l-4 6z"/>',
  shield: '<path fill="#9ad7ff" stroke="#fff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#2f5f8c" d="M12 5l5 2v4c0 3-2 5-5 7z"/>',
  star: '<circle cx="12" cy="12" r="9" fill="#1d1533" stroke="#c7a5ff" stroke-width="2"/><path fill="#fff" d="M12 5l1.8 5.2L19 12l-5.2 1.8L12 19l-1.8-5.2L5 12l5.2-1.8z"/>',
  shatter: '<circle cx="12" cy="12" r="3.4" fill="#fff3b0"/><path fill="#ff9858" d="M12 0l3 7-3-2-3 2zM12 24l3-7-3 2-3-2zM0 12l7-3-2 3 2 3zM24 12l-7-3 2 3-2 3z"/>',
  mine: '<circle cx="12" cy="15" r="7.5" fill="#3a2f20" stroke="#ffd47a" stroke-width="2"/><circle cx="12" cy="15" r="3.2" fill="#80ffeb"/><path d="M5 6l3.2 3.2M19 6l-3.2 3.2M12 2v3.5" fill="none" stroke="#ffe5a8" stroke-width="2.2" stroke-linecap="round"/>',
  grenade: '<circle cx="11" cy="14" r="7" fill="#465363" stroke="#ffd47a" stroke-width="2"/><path d="M9 6.5h4l1 2.5H8z" fill="#ffd47a"/><path d="M13 4.5c2.1-.7 3.4.4 4 2.2" fill="none" stroke="#ffb86b" stroke-width="2.2" stroke-linecap="round"/><circle cx="17.5" cy="6" r="1.7" fill="#fff5b8"/><path d="M6.5 13.2c1.2-1.9 3-2.8 5-2.8" fill="none" stroke="#9fb2c6" stroke-width="1.5" stroke-linecap="round"/>',
}
// Ownership and action glyphs. Strokes/fills use currentColor so the same
// marks can carry player or crew colours in the HUD and deployment UI.
export const uiIcons = {
  crew: '<circle cx="12" cy="7" r="3.6" fill="currentColor"/><path fill="currentColor" d="M4.3 21.5c.4-5 3.6-8 7.7-8s7.3 3 7.7 8z"/>',
  swap: '<path d="M4 8h14m0 0-4-4m4 4-4 4M20 16H6m0 0 4-4m-4 4 4 4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  check: '<path d="M4.5 12.5l4.8 4.8L19.5 6.8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  enter: '<path d="M5 12h13m0 0-5-5m5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>',
  respawn: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" fill="none" stroke="currentColor" stroke-width="2.2"/>',
  plus: '<path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>',
}
export const itemIcons = {
  fang: '<path fill="#f4ead0" stroke="#4b3523" stroke-width="1.6" d="M7 2c7 1 12 6 11 16-5-2-9-6-11-11z"/><path fill="#8a5a32" stroke="#3a2415" stroke-width="1.2" d="M3 16l5 5-2 2-5-5z"/>',
  prism: '<path fill="#9fe3ff" stroke="#1e3552" stroke-width="1.5" d="M12 1l8 7-3 12-5 3-5-3L4 8z"/><path fill="#d8b5ff" d="M12 1v22l-5-3L4 8z"/><path fill="none" stroke="#fff" stroke-width="1.2" d="M12 1l5 8-5 4-5-4z"/>',
  shell: '<path fill="#b9c6cf" stroke="#fff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#566a76" d="M12 5l5 2v4c0 3-2 5-5 7z"/><path fill="none" stroke="#d8e5ea" stroke-width="1.2" d="M7 7h10M8 11h8M9 15h6"/>',
  moonfang: '<path fill="#ffe9a8" d="M15 2a9 9 0 1 0 5 15A8 8 0 0 1 15 2z"/><path fill="#d8f6ff" stroke="#3b4c60" stroke-width="1.5" d="M14 9c4 2 5 7 2 13-3-3-4-8-2-13z"/>',
  wardplate: '<path fill="#7ea9cc" stroke="#ffe7a8" stroke-width="2" d="M12 1l9 3v7c0 5-4 9-9 12-5-3-9-7-9-12V4z"/><path fill="#3d5c7a" d="M12 5l5 2v4c0 3-2 5-5 7z"/><circle cx="7" cy="7" r="1.2" fill="#fff0cd"/><circle cx="17" cy="7" r="1.2" fill="#fff0cd"/><circle cx="12" cy="17" r="1.2" fill="#fff0cd"/>',
  salve: '<path fill="#284e3b" stroke="#b9f3c7" stroke-width="1.5" d="M9 2h6v4l3 5v10H6V11l3-5z"/><path fill="#7de39a" d="M8 12h8v7H8z"/><path fill="#fff" d="M11 13h2v5h-2zM9.5 14.5h5v2h-5z"/>',
  horn: '<path fill="#e8b45a" stroke="#fff0bb" stroke-width="1.5" d="M3 11c5-4 12-5 18-2-4 1-7 4-8 9-2-4-5-5-10-7z"/><path fill="#6b3e1f" d="M3 11l3-2 2 4-3 1z"/><path fill="none" stroke="#9fe8ff" stroke-width="1.8" stroke-linecap="round" d="M5 5c1.5-1.5 3-2.3 5-2.6M3 3c1-1 2-1.7 4-2"/>',
  fallback: '<path fill="#ffd46b" stroke="#5d3c1c" stroke-width="1.5" d="M12 2l8 6-3 13H7L4 8z"/><path fill="#fff0bb" d="M12 2v19l5-13z"/>',
}
export const itemIconKey = (entry) => entry?.icon && itemIcons[entry.icon]
  ? entry.icon
  : entry?.kind === 'consumable' ? 'salve' : entry?.kind === 'active' ? 'horn' : 'fallback'
export const towerIcons = {
  deck: '<path fill="#815332" d="M3 8h18v14h-4V12H7v10H3z"/><path fill="currentColor" d="M1 7l11-6 11 6v3H1z"/><path stroke="#ffda91" stroke-width="2" d="M8 14h8m-8 4h8m-8 4h8"/>',
  rune: '<path fill="currentColor" d="M13 1Q15 7 19 10L20 6Q26 23 12 23Q0 22 5 10L8 13Q13 8 13 1"/><path fill="#fff2a1" d="M13 11Q23 22 12 22Q6 21 13 11"/>',
  solid:
    '<path fill="currentColor" d="M12 0l8 9-8 12L4 9z"/><path fill="#dcffff" d="M12 0v9H4z"/><path fill="#32516b" d="M20 9h-8v12z"/><path fill="#d2a266" d="M4 20h16v3H4z"/>',
  frost: '<path stroke="currentColor" stroke-width="2" fill="none" d="M12 1V23M2 6L22 18M2 18L22 6M8 3L12 7L16 3M8 21L12 17L16 21"/>',
}
export const statIcons = {
  attack: '<path fill="#ffb584" d="M22 2l-2 7-10 9-4-4L15 4z"/><path stroke="#ffe0a2" stroke-width="2.5" d="M4 12l8 8m-4-4-6 6"/>',
  magic: '<path fill="#c6a0ff" d="M12 0l3 9 8 3-8 3-3 9-3-9-8-3 8-3z"/><path fill="white" d="M19 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/>',
  armor: '<path fill="#b9c6cf" stroke="#fff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#566a76" d="M12 5v13c3-2 5-5 5-8V6z"/>',
  resist: '<path fill="#7d5cc0" stroke="#e4d5ff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#c6a0ff" d="M12 5l1.5 4.5L18 11l-4.5 1.5L12 17l-1.5-4.5L6 11l4.5-1.5z"/>',
  hp: '<path fill="#ff6b7a" stroke="#ffd0d5" stroke-width="1.5" d="M12 21C6 17 2 13 2 8.5 2 5.5 4.5 3 7.5 3c2 0 3.6 1 4.5 2.5C12.9 4 14.5 3 16.5 3 19.5 3 22 5.5 22 8.5c0 4.5-4 8.5-10 12.5z"/>',
  shield: '<path fill="#9ad7ff" stroke="#fff" stroke-width="1.5" d="M12 1l8 3v7c0 5-4 8-8 11-4-3-8-6-8-11V4z"/><path fill="#2f5f8c" d="M12 5l5 2v4c0 3-2 5-5 7z"/>',
  heal: '<circle cx="12" cy="12" r="10" fill="#2f7a55" stroke="#a7f3c5" stroke-width="2"/><path fill="#eafff0" d="M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5z"/>',
  boost: '<path fill="#ffb584" d="M12 1l5 7h-3v9h-4V8H7z"/><path stroke="#ffe0a2" stroke-width="3" d="M5 20h14"/>',
  haste: '<path fill="none" stroke="#9fe8ff" stroke-width="2" stroke-linecap="round" d="M3 8h10a3 3 0 1 0-3-3M2 13h16a3 3 0 1 1-3 3M5 18h8"/>',
  stun: '<circle cx="12" cy="12" r="9" fill="#3b2a18" stroke="#ffe27a" stroke-width="2"/><path fill="none" stroke="#fff3b0" stroke-width="2" stroke-linecap="round" d="M12 7a5 5 0 1 1-5 5"/><path fill="#ffe27a" d="M12 9l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/>',
  slow: '<g stroke="#8fe6ff" stroke-width="2" stroke-linecap="round" fill="none"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17"/><path d="M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4 1-1-4M20 14l-4-1 1 4M20 10l-4 1 1-4M4 14l4-1-1 4"/></g>',
  vuln: '<path fill="#b1414d" stroke="#ffc4c9" stroke-width="1.6" d="M12 2l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V5z"/><path fill="none" stroke="#fff0f0" stroke-width="2" stroke-linejoin="round" d="M12 5l-2 5 3 2-2 5"/>',
  pull: '<path fill="none" stroke="#ff9b6b" stroke-width="4" d="M6 4v8a6 6 0 0 0 12 0V4"/><path fill="#ffd0a8" d="M4 3h4v4H4zM16 3h4v4h-4z"/>',
  range: '<g stroke="#86ddf7" fill="none" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 0v8m0 8v8M0 12h8m8 0h8"/></g><circle cx="12" cy="12" r="2" fill="white"/>',
  radius: '<g stroke="#ff9662" fill="none" stroke-width="2"><ellipse cx="12" cy="16" rx="11" ry="6"/><ellipse cx="12" cy="16" rx="5" ry="2.5"/><path d="M12 1v9M4 4l4 5m12-5-4 5"/></g>',
  delay: '<g stroke="#addf9d" fill="none" stroke-width="2"><circle cx="12" cy="14" r="8.5"/><path d="M9 2h6m-3 0v3m0 3v6l4 2m2-9 3-3"/></g>',
  gold: '<circle cx="12" cy="12" r="10" fill="#f3bd55" stroke="#96582f" stroke-width="2"/><circle cx="12" cy="12" r="6.5" fill="#ffe49a"/><path fill="#96582f" d="M12 7l4 5-4 5-4-5z"/>',
  xp: '<circle cx="12" cy="12" r="10" fill="#1b4763" stroke="#8fe1ff" stroke-width="2"/><path fill="#eaf9ff" d="M12 5l1.8 5.2L19 12l-5.2 1.8L12 19l-1.8-5.2L5 12l5.2-1.8z"/>',
  walk: '<path fill="none" stroke="#9fe8bb" stroke-width="2" stroke-linejoin="round" d="M4 21V5l8-3v19M4 5l8-3M12 7l8 3v11M12 4v17"/><path stroke="#9fe8bb" stroke-width="2" d="M2 21h20"/>',
  block: '<path fill="#ff9b8a" stroke="#ffd0c8" stroke-width="1.5" d="M3 5h18v14H3z"/><path stroke="#7a2d26" stroke-width="1.5" d="M3 10h18M3 15h18M9 5v5M15 10v5M9 15v4M15 5v5"/>',
}
export const statIconByLabel = {
  Attack: 'attack',
  'Physical damage': 'attack',
  Magic: 'magic',
  'Magic damage': 'magic',
  Armor: 'armor',
  Resistance: 'resist',
  'Base health': 'hp',
  Health: 'hp',
  Shield: 'shield',
  Healing: 'heal',
  'Attack boost': 'boost',
  'Move speed': 'haste',
  Stun: 'stun',
  Slow: 'slow',
  'Damage taken': 'vuln',
  Pull: 'pull',
  Range: 'range',
  'Splash radius': 'radius',
  Radius: 'radius',
  'Line half-width': 'radius',
  'Attack interval': 'delay',
  Cooldown: 'delay',
  Cost: 'gold',
  Reward: 'gold',
  Experience: 'xp',
}
export function skillIconKey(base, slot = 0) {
  if (base?.icon && skillIcons[base.icon]) return base.icon
  return slot === 3 ? 'eclipse' : ({ line: 'bolt', circle: 'burst', self: 'slam', dash: 'dash' }[base?.shape] ?? 'burst')
}
export function svgWrap(markup) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24">' + (markup ?? '') + '</svg>'
}
// Small bust portraits for inspected enemies. The main silhouette uses
// currentColor so the card can tint it with the unit's catalog colour.
export function enemyAvatarMarkup(unit, stats = {}) {
  const style = stats.heroFinish ? 'crown' : unit?.structure ? (unit.structure === 'Nexus' ? 'nexus' : 'tower')
    : stats.armor ? 'guard' : stats.resist ? 'swift' : 'plain'
  const art = {
    plain:
      '<path fill="currentColor" d="M3.5 22.5c.4-4.2 3.6-6.8 8.5-6.8s8.1 2.6 8.5 6.8z"/>' +
      '<path fill="#f4dfb8" d="M7.7 16.2L12 18.4l4.3-2.2v1.5L12 20l-4.3-2.3z"/>' +
      '<path fill="#493535" d="M7.2 8.2h9.6v6.2a4.8 4.8 0 0 1-9.6 0z"/>' +
      '<path fill="currentColor" d="M5.8 10.5C5.8 6.2 8.4 3 12 3s6.2 3.2 6.2 7.5l-2.2-1.8L12 12.2 8 8.7z"/>' +
      '<path fill="#302b30" d="M9.8 15.1h4.4v1H9.8z" opacity=".55"/>' +
      '<path fill="#fff29d" d="M9.4 11.2h1.6v1.4H9.4zM13 11.2h1.6v1.4H13z"/>',
    swift:
      '<path fill="currentColor" d="M3.5 22.5c.4-4.2 3.6-6.8 8.5-6.8s8.1 2.6 8.5 6.8z"/>' +
      '<path fill="#f4dfb8" d="M7.6 16.3L12 18.5l4.4-2.2v1.4L12 20l-4.4-2.3z"/>' +
      '<path fill="#493535" d="M7.4 8h9.2v6.4a4.6 4.6 0 0 1-9.2 0z"/>' +
      '<path fill="currentColor" d="M5.4 10.2C5.4 5.8 8.2 2.6 12 2.6s6.6 3.2 6.6 7.6L12 8z"/>' +
      '<path fill="#f4dfb8" d="M6.2 9.6h11.6v1.8H6.2z"/>' +
      '<path fill="#ffe27a" d="M17.2 9.7l3.4-2.3-.6 3.1-2.8 1z"/>' +
      '<path fill="#fff29d" d="M9.4 12h1.6v1.3H9.4zM13 12h1.6v1.3H13z"/>',
    guard:
      '<path fill="#839299" d="M2.8 22.6c.4-4 3-6.2 6-6.8l3.2 2 3.2-2c3 .6 5.6 2.8 6 6.8z"/>' +
      '<path fill="currentColor" d="M5.6 14.6l3.4-1.2 3 1.8 3-1.8 3.4 1.2-1.1 3-2.3-1.1-1.2 2.8h-3.6l-1.2-2.8-2.3 1.1z"/>' +
      '<path fill="#abb8ba" d="M7.2 8.3C7.2 4.9 9.3 2.7 12 2.7s4.8 2.2 4.8 5.6v5.2a4.8 4.8 0 0 1-9.6 0z"/>' +
      '<path fill="currentColor" d="M8.4 3.4c1.1.8 2.3 1.2 3.6 1.2s2.5-.4 3.6-1.2l1 2.2c-1.3.8-2.9 1.2-4.6 1.2s-3.3-.4-4.6-1.2z"/>' +
      '<path fill="#302b30" d="M8 10.2h8v3.4H8z"/>' +
      '<path fill="#ffe27a" d="M9.2 11.3h2.2v1.2H9.2zM12.6 11.3h2.2v1.2h-2.2z"/>' +
      '<path fill="#d6e4ef" d="M8.2 15.2h7.6v1.2H8.2z" opacity=".8"/>',
    crown:
      '<path fill="currentColor" d="M2.8 22.6c.4-4.4 3.6-7 8-7.4L12 17l1.2-1.8c4.4.4 7.6 3 8 7.4z"/>' +
      '<path fill="#943638" d="M6.4 12.8c1.2 2.2 3.2 3.2 5.6 3.2s4.4-1 5.6-3.2v6.4H6.4z"/>' +
      '<path fill="#493535" d="M7.6 8.4h8.8v6.1a4.4 4.4 0 0 1-8.8 0z"/>' +
      '<path fill="#2a2024" d="M6.4 10.2C6.4 6.2 8.8 3 12 3s5.6 3.2 5.6 7.2l-2.1-1.3L12 11.5 8.5 8.9z"/>' +
      '<path fill="#e3b45e" d="M6.6 5.4L8 8.6l1.6-4 2.4 3.4 2.4-3.4 1.6 4 1.4-3.2.6 5.2H6z"/>' +
      '<circle cx="12" cy="8.4" r="1.1" fill="#ca3942"/>' +
      '<path fill="#fff29d" d="M9.4 11.4h1.6v1.4H9.4zM13 11.4h1.6v1.4H13z"/>' +
      '<path fill="#e3b45e" d="M8.6 15.3h6.8v1.3H8.6z" opacity=".8"/>',
    tower:
      '<path fill="currentColor" d="M5.5 22.5V8h2.8V4.6h2.2V8h3V4.6h2.2V8h2.8v14.5z"/>' +
      '<path fill="#101920" d="M10.2 22.5v-4.2h3.6v4.2z"/>' +
      '<path fill="#e3b45e" d="M7.4 10.2h9.2v1.5H7.4z"/>' +
      '<path fill="#f4dfb8" d="M9.6 13h4.8v2H9.6z" opacity=".75"/>',
    nexus:
      '<path fill="currentColor" d="M3.5 22.5V11L12 4l8.5 7v11.5z"/>' +
      '<path fill="#101920" d="M9.4 22.5v-4.6h5.2v4.6z"/>' +
      '<path fill="#ffe27a" d="M12 8.2l2.6 3.5-2.6 4.4-2.6-4.4z"/>' +
      '<path fill="#fff6c2" d="M12 9.8l1.1 1.9-1.1 2-1.1-2z"/>' +
      '<path fill="#e3b45e" d="M6.4 18.7h11.2v1.4H6.4z" opacity=".75"/>',
  }
  const immuneKind = unit?.immune ?? unit?.immunity ?? (Array.isArray(unit?.immunities) ? unit.immunities[0] : null)
  const immune = immuneKind === 'ice' || unit?.iceImmune === true
    ? '<g aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17" stroke="#9fe8ff" stroke-width="1.8" fill="none"/><path d="M9.2 4.2L12 6l2.8-1.8M9.2 19.8L12 18l2.8 1.8M4.2 9.2L6 12l-1.8 2.8M19.8 9.2L18 12l1.8 2.8" stroke="#9fe8ff" stroke-width="1.6" fill="none"/><path d="M14 8l5 3" stroke="#101920" stroke-width="2.6"/></g>'
    : immuneKind === 'plant' || unit?.plantImmune === true
      ? '<g aria-hidden="true"><path d="M4 19c4-1 6-4 8-8 2-4 5-6 8-7M8 14c2 1 4 1 6-1M11 10c1 2 3 3 5 3" stroke="#8ee06f" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M13 11l5 5" stroke="#101920" stroke-width="2.6"/></g>'
      : ''
  return svgWrap(art[style] + immune)
}
