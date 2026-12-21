import { objectiveHudFor } from './objectives.js'
import { objectiveIcons, svgWrap, uiIcons } from './icons.js'
import { t, localeVersion } from './i18n.js'

const $ = id => document.getElementById(id)

function stateLabel(state) {
  if (state === 'done') return t('objectiveHud.done')
  if (state === 'active') return t('objectiveHud.inProgress')
  if (state === 'danger') return t('objectiveHud.atRisk')
  return t('objectiveHud.pending')
}

function renderBar({ label, value, max, tone = '' }, className) {
  const clamped = Math.max(0, Math.min(max, value))
  const box = document.createElement('div')
  box.className = className + (tone ? ' ' + tone : '')
  const head = document.createElement('div')
  head.className = 'checklist-meter-head'
  const name = document.createElement('span')
  name.textContent = label
  const count = document.createElement('b')
  count.textContent = clamped + ' / ' + max
  head.append(name, count)
  const track = document.createElement('div')
  track.className = 'checklist-track'
  track.setAttribute('role', 'progressbar')
  track.setAttribute('aria-label', label)
  track.setAttribute('aria-valuemin', '0')
  track.setAttribute('aria-valuemax', String(max))
  track.setAttribute('aria-valuenow', String(clamped))
  const fill = document.createElement('i')
  fill.style.width = (max > 0 ? (clamped / max) * 100 : 0) + '%'
  track.append(fill)
  box.append(head, track)
  return box
}

function renderScores(scores) {
  const box = document.createElement('div')
  box.className = 'checklist-scores'
  for (const score of scores) {
    const clamped = Math.max(0, Math.min(score.max, score.value))
    const row = document.createElement('div')
    row.className = 'checklist-score'
    row.dataset.tone = score.tone
    const name = document.createElement('span')
    name.textContent = score.label
    const value = document.createElement('b')
    value.textContent = score.remaining ? t('objectives.leftCount', { count: clamped }) : clamped + '/' + score.max
    const track = document.createElement('span')
    track.className = 'checklist-bar'
    track.setAttribute('role', 'progressbar')
    track.setAttribute('aria-label', t(score.remaining ? 'objectiveHud.ticketsLeftAria' : 'objectiveHud.scoreAria', { label: score.label }))
    track.setAttribute('aria-valuemin', '0')
    track.setAttribute('aria-valuemax', String(score.max))
    track.setAttribute('aria-valuenow', String(clamped))
    const fill = document.createElement('i')
    fill.style.width = (score.max > 0 ? (clamped / score.max) * 100 : 0) + '%'
    track.append(fill)
    row.append(name, value, track)
    box.append(row)
  }
  return box
}

// Persistent bottom-corner checklist. Reflects the current objective tasks and
// checks them off as the shared snapshot advances.
export function createObjectiveHud(app) {
  const root = $('objectiveChecklist')
  let key = ''

  function reset() {
    key = ''
    if (!root) return
    root.hidden = true
    root.replaceChildren()
  }

  function update() {
    if (!root) return
    const g = app.g
    if (!g) return reset()
    const view = objectiveHudFor(g)
    if (!view) return reset()
    const nextKey = JSON.stringify([localeVersion(), view])
    if (nextKey === key && !root.hidden) return
    key = nextKey
    root.hidden = false
    root.dataset.tone = view.tone
    root.title = view.detail ?? ''

    const head = document.createElement('div')
    head.className = 'checklist-head'
    const icon = document.createElement('span')
    icon.className = 'checklist-icon'
    icon.setAttribute('aria-hidden', 'true')
    icon.innerHTML = svgWrap(objectiveIcons[view.icon] ?? objectiveIcons.flag)
    const heading = document.createElement('div')
    heading.className = 'checklist-heading'
    const kicker = document.createElement('span')
    kicker.className = 'checklist-kicker'
    kicker.textContent = t('objectiveHud.objective')
    const title = document.createElement('strong')
    title.className = 'checklist-title'
    title.textContent = view.title
    heading.append(kicker, title)
    if (view.status) {
      const status = document.createElement('span')
      status.className = 'checklist-status'
      status.textContent = view.status
      heading.append(status)
    }
    head.append(icon, heading)

    const list = document.createElement('ul')
    list.className = 'checklist-items'
    for (const item of view.items) {
      const row = document.createElement('li')
      row.className = 'checklist-item'
      row.dataset.state = item.state
      row.setAttribute('aria-label', t('objectiveHud.itemAria', {
        label: item.label, state: stateLabel(item.state),
        note: item.note ? t('objectiveHud.noteSuffix', { note: item.note }) : '',
      }))
      if (item.title) row.title = item.title
      const box = document.createElement('span')
      box.className = 'checklist-box'
      box.setAttribute('aria-hidden', 'true')
      if (item.state === 'done') box.innerHTML = svgWrap(uiIcons.check)
      else if (item.state === 'danger') box.textContent = '!'
      const label = document.createElement('span')
      label.className = 'checklist-label'
      label.textContent = item.label
      row.append(box, label)
      if (item.note) {
        const note = document.createElement('small')
        note.className = 'checklist-note'
        note.textContent = item.note
        row.append(note)
      }
      list.append(row)
    }

    root.replaceChildren(head)
    if (view.scores?.length) root.append(renderScores(view.scores))
    root.append(list)
    if (view.meter) root.append(renderBar(view.meter, 'checklist-meter'))
  }

  return { update, reset }
}
