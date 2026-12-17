import { sectorStart, x } from './world.js'
import { rules } from './config.js'
import { chapter, pending, towerLimit, levelLimit, ruinTile } from './expedition.js'

const $ = id => document.getElementById(id)
const drawings = [
  'M126 72L131 39H169L174 72M131 42L171 68M169 42L128 68M122 39H178V24H122ZM118 24L149 6L182 24ZM131 29V36M141 29V36M151 29V36M161 29V36M171 29V36',
  'M132 72L140 29H161L170 72ZM135 29H166V20H135ZM132 20L150 2L169 20ZM149 38V45M143 52V59M157 61V68M150 3H173L166 8L173 12H150',
  'M106 71V36L148 16L190 36V71ZM111 34H185M160 21V6H174V28M156 6H178M118 70V57Q118 43 132 43Q146 43 146 57V70M157 70V45H180V70M160 49L177 67M177 49L160 67M125 68L129 55L134 64L137 60L140 68',
  'M149 74Q113 63 113 20L149 8L185 20Q185 63 149 74ZM149 66Q123 56 121 26L149 15L177 26Q175 56 149 66ZM149 24V57M136 39L149 24L162 39M134 49L149 35L164 49',
  'M98 71V25H108V34H118V25H128V71M172 71V25H182V34H192V25H202V71M128 42H172M137 71V61Q150 37 163 61V71M150 42V4L178 9L170 16L180 22L150 19M113 46V56M186 46V56',
  'M150 6V72M120 22L180 56M120 56L180 22M139 12L150 22L161 12M139 66L150 56L161 66',
  'M114 72V10L146 17L114 26M186 72V10L154 17L186 26M114 40Q150 65 186 40',
  'M119 60Q129 53 130 31A20 20 0 0 1 170 31Q171 53 181 60ZM142 60Q150 79 158 60M150 11V3',
  'M119 70H181L170 55H130ZM130 55V22H170V55M123 22L150 6L177 22ZM150 51Q134 42 152 27Q149 36 156 39Q162 48 150 51',
  'M103 68H197M112 60H188L177 47V24L150 9L123 24V47ZM128 32H172M137 28V40M150 28V40M163 28V40',
  'M118 72V15L182 9V72ZM150 12V72M118 43H182M123 37L143 19M132 37L143 27',
]
const pine = 'M0 0V-12M-9 -5L-3 -14H-7L-2 -23H-5L0 -36L5 -23H2L7 -14H3L9 -5Z'
function sketch(page) {
  const trees = [38, 57, 78, 221, 240, 260].map((x, i) =>
    '<path transform="translate(' + x + ' 71) scale(' + [0.6,1.1,0.84][i%3] + ')" d="' + pine + '"/>')
  $('etching').innerHTML = '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">' +
    trees.join('') + '<path d="M12 73Q76 68 141 72T288 71M62 78L121 76M168 79L236 77M124 82H159' +
    drawings[page-1] + '"/></g>'
}

export function createJournal(app, view, focus, send, toast) {
  const book = $('journal'), marker = $('ruin'), copy = $('copyPlan')
  let page, plans, requested
  function render() {
    const g = app.g, entry = rules.journal[page - 1]
    $('entry').hidden = plans
    $('planList').hidden = !plans
    $('storyTab').setAttribute('aria-pressed', !plans)
    $('plansTab').setAttribute('aria-pressed', plans)
    $('older').disabled = plans || page <= 1
    $('newer').disabled = plans || page >= chapter(g)
    $('entryDate').textContent = 'Day ' + entry.day + '   ·   ' + entry.site
    $('entryTitle').textContent = entry.title
    $('entryText').textContent = entry.text
    $('entryReward').textContent = entry.reward
    $('entryHint').textContent = entry.hint
    sketch(page)
    const active = !plans && pending(g) && page === g.frontier && g.hero.active
    copy.textContent = active ? page === 4 ? 'Meet the Wardens' : 'Copy plans' : 'Close'
    copy.onclick = async () => {
      if (!active) return book.close()
      requested = page
      copy.disabled = true
      await send('discover', app.site, { slot: page })
      copy.disabled = false
    }
    if (plans) {
      const list = $('planList')
      list.replaceChildren()
      rules.towers.forEach((tower, i) => {
        const card = document.createElement('p')
        if (i >= towerLimit(g)) card.textContent = '◇   Undiscovered plan'
        else {
          const origin = i === 3 ? rules.journal[5] : rules.journal.find(e => e.towers > i)
          const levels = tower.levels.slice(0, levelLimit(g))
          const title = document.createElement('strong')
          title.textContent = tower.name + ' · ' + (origin?.title ?? 'The Wardens')
          card.append(title, document.createElement('br'), tower.description ?? '')
          levels.forEach((l, rank) => card.append(document.createElement('br'),
            'Lv ' + (rank + 1) + '  ·  ' + l.cost + 'g  ·  ' + (l.attack || l.magic) + ' damage  ·  ' + l.range + ' range'))
        }
        list.append(card)
      })
    }
  }
  function open() {
    page = chapter(app.g)
    plans = false
    app.keys.clear()
    app.arrows.clear()
    app.pointer = null
    render()
    if (!book.open) book.showModal()
  }
  $('openBook').onclick = () => { $('menu').close(); open() }
  $('shutBook').onclick = () => book.close()
  $('older').onclick = () => { page--; render() }
  $('newer').onclick = () => { page++; render() }
  $('plansTab').onclick = () => { plans = true; render() }
  $('storyTab').onclick = () => { plans = false; render() }
  marker.onclick = () => {
    if (app.site != null) focus(app.site)
    open()
  }
  function update(previous) {
    const g = app.g
    $('openBook').hidden = !chapter(g)
    const seeking = pending(g) && g.hero.active && !g.reward
    marker.hidden = !seeking
    app.site = seeking && g.frontier <= 3 ? ruinTile(g, g.frontier) : null
    if (previous?.seed !== g.seed || previous?.frontier !== g.frontier) requested = null
    if (!chapter(g) || g.reward || g.phase === 'lost' || previous?.seed !== g.seed) book.close()
    if (!chapter(g) || g.reward || g.phase === 'lost') return
    if (seeking) {
      marker.textContent = '✦  ' + rules.journal[g.frontier - 1].site
      if (!previous?.hero.active || previous.reward || previous.frontier !== g.frontier) {
        if (app.site != null) focus(app.site)
        else open()
      }
    }
    if (g.light && previous && (previous.reward || !previous.gates && g.gates)) open()
    if (g.camp && !previous?.camp && g.frontier === 5) open()
    if (previous?.seed === g.seed && g.discovered > previous.discovered) {
      if (g.hero.active && g.frontier <= 3) {
        let road = sectorStart(g)
        while (x(road, g.width) < 18 && g.next[road] >= 0) road = g.next[road]
        focus(road)
      }
      if (requested === g.discovered) book.close()
      else if (book.open) render()
      else if (g.hero.active && !$('deploy').open) open()
      toast(rules.journal[g.discovered - 1].reward)
    }
  }
  function position() {
    if (marker.hidden) return
    let x = view.w / 2, y = view.h / 2
    if (app.site != null) {
      const [a, b] = view.surfaceCenter(app.site, app.g)
      x += (a - view.a) * view.z
      y += (b - view.b - 44) * view.z
    }
    marker.style.left = Math.max(108, Math.min(view.w - 108, x)) + 'px'
    marker.style.top = Math.max(160, Math.min(view.h - 125, y)) + 'px'
  }
  return { update, position }
}
