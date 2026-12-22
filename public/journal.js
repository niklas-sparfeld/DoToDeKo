import { sectorStart, x, y, elevationAt } from './world.js'
import { rules } from './config.js'
import { chapter, pending, towerLimit, levelLimit, ruinTile, ruinFootprint } from './expedition.js'
import { towerStatChips } from './towerInfo.js'
import { statGrid } from './statView.js'
import { t, content } from './i18n.js'

const $ = id => document.getElementById(id)
const drawings = [
  'M109 68V40Q132 48 155 40V69M104 39Q132 48 160 39V35Q132 42 104 35ZM112 36V23L130 12L152 23V36M105 25L130 10L160 25ZM118 37L119 24L142 37L145 24M132 13V2L154 6L150 10L155 13L132 9M113 49H137M143 50H155M125 49V56M110 56H135M116 56V64M110 64H137M132 70L138 38M141 71L147 38M137 44H146M136 50H145M135 56H144M134 62H143M157 69V63H190V70M161 63L166 53L170 59L177 46L182 59L185 55L187 63',
  'M98 70L102 57H115V64H130V70M115 57V51H124V61H130M126 68H176V62H126ZM130 62L134 55H168L172 62M151 15A22 22 0 1 1 150.9 15M151 27L161 37L151 47L141 37ZM132 25C110 47 147 67 172 49C189 33 151 12 132 25ZM128 43C136 19 179 16 173 35C166 55 123 61 128 43ZM183 67V6M167 13H199L193 9V17L199 13M168 9L175 13L168 17ZM178 67H205V56H191V63H178Z',
  'M112 71V37H181V71M104 38L145 10L190 38ZM118 34L145 16L173 34M145 15V37M158 19V7H173V27M156 7V3H175V7ZM158 12H173M131 70V55Q145 36 159 55V70M117 46L128 51V68L117 71ZM117 52L128 56M117 65L128 63M135 69L141 57L144 64L150 54L154 69M164 70V61H197V70M173 60V47H189V60M170 47H192V43H170ZM170 60H192V56H170ZM178 51H184M181 48V55',
  'M149 74Q113 63 113 20L149 8L185 20Q185 63 149 74ZM149 66Q123 56 121 26L149 15L177 26Q175 56 149 66ZM149 24V57M136 39L149 24L162 39M134 49L149 35L164 49',
  'M98 71V25H108V34H118V25H128V71M172 71V25H182V34H192V25H202V71M128 42H172M137 71V61Q150 37 163 61V71M150 42V4L178 9L170 16L180 22L150 19M113 46V56M186 46V56',
  'M150 6V72M120 22L180 56M120 56L180 22M139 12L150 22L161 12M139 66L150 56L161 66',
  'M114 72V10L146 17L114 26M186 72V10L154 17L186 26M114 40Q150 65 186 40',
  'M119 60Q129 53 130 31A20 20 0 0 1 170 31Q171 53 181 60ZM142 60Q150 79 158 60M150 11V3',
  'M119 70H181L170 55H130ZM130 55V22H170V55M123 22L150 6L177 22ZM150 51Q134 42 152 27Q149 36 156 39Q162 48 150 51',
  'M103 68H197M112 60H188L177 47V24L150 9L123 24V47ZM128 32H172M137 28V40M150 28V40M163 28V40',
  'M118 72V15L182 9V72ZM150 12V72M118 43H182M123 37L143 19M132 37L143 27',
]
// Small working drawings on the copied plans, separate from the ruin views.
const plansByStructure = {
  deck: 'M6 48H58V54H6ZM9 48V26H55V48M5 26H59V20H5ZM10 20V14H54V20M14 30H22V40H14ZM27 30H35V40H27ZM41 22V54M50 22V54M41 28H50M41 34H50M41 40H50M41 46H50',
  rune: 'M5 54H59V48H5ZM10 48V37H21V48M43 48V37H54V48M6 37H25V33H6ZM39 37H58V33H39ZM10 33Q4 26 14 15L15 22L20 9Q29 28 20 33M43 33Q37 26 47 15L48 22L53 9Q62 28 53 33M26 44L32 39L38 44L32 49Z',
  solid: 'M11 55H53V51H11ZM15 51V36H49V51M10 36H54L32 21ZM26 16L32 10L38 16L32 22ZM32 10V2M18 6H46L41 3V9L46 6M18 3L24 6L18 9ZM21 40V47M32 40V47M43 40V47',
  frost: 'M7 54H57V48H7ZM11 48V37H23V48M41 48V37H53V48M7 37H27V31H7ZM37 37H57V31H37ZM11 31L9 16L14 20L17 7L23 22V31ZM41 31L39 16L44 20L47 7L53 22V31ZM17 31L15 34L18 37M47 31L45 34L48 37',
}
const pine = 'M0 0V-12M-9 -5L-3 -14H-7L-2 -23H-5L0 -36L5 -23H2L7 -14H3L9 -5Z'
function sketch(page) {
  const trees = [38, 57, 78, 221, 240, 260].map((x, i) =>
    '<path transform="translate(' + x + ' 71) scale(' + [0.6,1.1,0.84][i%3] + ')" d="' + pine + '"/>')
  $('etching').innerHTML = '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">' +
    trees.join('') + '<path d="M12 73Q76 68 141 72T288 71M62 78L121 76M168 79L236 77M124 82H159' +
    drawings[page-1] + '"/></g>'
}

export function createJournal(app, view, send, toast, { onOpen = null, onClose = null } = {}) {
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
    $('entryDate').textContent = t('journal.daySite', {
      day: entry.day, site: content('journal', entry.id, 'site', entry.site),
    })
    $('entryTitle').textContent = content('journal', entry.id, 'title', entry.title)
    $('entryText').textContent = content('journal', entry.id, 'text', entry.text)
    $('entryReward').textContent = content('journal', entry.id, 'reward', entry.reward)
    $('entryHint').textContent = content('journal', entry.id, 'hint', entry.hint)
    sketch(page)
    const active = !plans && pending(g) && page === g.frontier && g.hero.active
    copy.textContent = t(active ? page === 4 ? 'journal.meetWardens' : 'journal.copyPlans' : 'common.close')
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
        if (i >= towerLimit(g)) card.textContent = t('journal.undiscoveredPlan')
        else {
          const origin = i === 3 ? rules.journal[5] : rules.journal.find(e => e.towers > i)
          const levels = tower.levels.slice(0, levelLimit(g))
          const key = levels[0]?.slow ? 'frost' : tower.structure
          const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
          drawing.setAttribute('viewBox', '0 0 64 64')
          drawing.setAttribute('aria-hidden', 'true')
          drawing.innerHTML = '<path d="' + plansByStructure[key] + '"/>'
          card.append(drawing)
          const title = document.createElement('strong')
          const originTitle = origin
            ? content('journal', origin.id, 'title', origin.title)
            : t('journal.wardensTitle')
          title.textContent = content('tower', tower.id, 'name', tower.name) + ' · ' + originTitle
          card.append(title, document.createElement('br'), content('tower', tower.id, 'description', tower.description ?? ''))
          levels.forEach((l, rank) => {
            const row = document.createElement('div')
            row.className = 'plan-level'
            const label = document.createElement('b')
            label.textContent = t('common.lvCompact', { level: rank + 1 })
            row.append(label, statGrid([
              { icon: 'gold', label: t('journal.cost'), value: l.cost },
              ...towerStatChips(l),
            ], { inline: true, compact: true, focusable: false }))
            card.append(row)
          })
        }
        list.append(card)
      })
    }
  }
  function open(source = 'auto') {
    if (book.open) return
    if (source === 'auto' && document.querySelector('dialog[open]')) return
    onOpen?.(source)
    page = chapter(app.g)
    plans = false
    app.keys.clear()
    app.arrows.clear()
    app.pointer = null
    render()
    if (!book.open) book.showModal()
  }
  $('openBook').onclick = () => open('button')
  $('shutBook').onclick = () => book.close()
  $('older').onclick = () => { page--; render() }
  $('newer').onclick = () => { page++; render() }
  $('plansTab').onclick = () => { plans = true; render() }
  $('storyTab').onclick = () => { plans = false; render() }
  book.addEventListener('close', () => onClose?.())
  function focusSite() {
    const g = app.g
    const offset = ruinFootprint(g, g.frontier).length === 4 ? 0.5 : 0
    const zoom = Math.min(Math.max(1.7, view.z), Math.max(1.7, (view.h - 270) / 130))
    view.guideTo(x(app.site, g.width) - offset, y(app.site, g.width) - offset,
      zoom, (offset ? 38 : 20) * Math.cos(view.tilt))
  }
  marker.onclick = () => open('marker')
  function update(previous) {
    const g = app.g
    $('openBook').hidden = !chapter(g)
    $('journalButton').hidden = !chapter(g)
    const seeking = pending(g) && g.hero.active
    marker.hidden = !seeking
    app.site = seeking && g.frontier <= 3 ? ruinTile(g, g.frontier) : null
    if (previous?.seed !== g.seed || previous?.frontier !== g.frontier) requested = null
    if (!chapter(g) || g.phase === 'lost' || previous?.seed !== g.seed) book.close()
    if (!chapter(g) || g.phase === 'lost') return
    if (seeking) {
      const entry = rules.journal[g.frontier - 1]
      marker.textContent = t('journal.marker', { site: content('journal', entry.id, 'site', entry.site) })
      if (!previous?.hero.active || previous.frontier !== g.frontier) {
        if (app.site != null) focusSite()
        else open()
      }
    }
    if (g.light && previous && (!previous.gates && g.gates)) open()
    if (g.camp && !previous?.camp && g.frontier === 5) open()
    if (previous?.seed === g.seed && g.discovered > previous.discovered) {
      if (g.hero.active && g.frontier <= 3) {
        let road = sectorStart(g)
        while (x(road, g.width) < 18 && g.next[road] >= 0) road = g.next[road]
        view.guideTo(x(road, g.width), y(road, g.width), Math.max(1.7, view.z))
      }
      if (requested === g.discovered) book.close()
      else if (book.open) render()
      else if (g.hero.active && !$('deploy').open) open()
      const entry = rules.journal[g.discovered - 1]
      toast(content('journal', entry.id, 'reward', entry.reward))
    }
  }
  function position() {
    if (marker.hidden) return
    let left = view.w / 2, top = view.h / 2
    if (app.site != null) {
      const g = app.g
      const offset = ruinFootprint(g, g.frontier).length === 4 ? 0.5 : 0
      const [a, b] = view.project(x(app.site, g.width) - offset, y(app.site, g.width) - offset,
        elevationAt(g, app.site) + (offset ? 2.85 : 1.5))
      left += (a - view.a) * view.z
      top += (b - view.b) * view.z - 10
    }
    marker.style.left = Math.max(108, Math.min(view.w - 108, left)) + 'px'
    marker.style.top = Math.max(160, Math.min(view.h - 125, top)) + 'px'
  }
  function refreshLanguage() {
    const g = app.g
    if (!g) return
    if (book.open) render()
    if (g.hero.active && pending(g) && g.frontier <= 3) {
      const entry = rules.journal[g.frontier - 1]
      if (entry) marker.textContent = t('journal.marker', { site: content('journal', entry.id, 'site', entry.site) })
    }
  }
  return { update, position, refreshLanguage, open, close: () => book.close(), isOpen: () => book.open }
}
