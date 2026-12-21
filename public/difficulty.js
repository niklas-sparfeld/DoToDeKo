// Per-world difficulty prompt and compact HUD control.
import { rules, difficultyAvailable, difficultyKey, worldNumber } from './config.js'
import { t, localeVersion, content } from './i18n.js'

const $ = (id) => document.getElementById(id)
const label = (key) => key[0].toUpperCase() + key.slice(1)
const difficultyName = key => t('difficulty.name.' + key, undefined, label(key))
const percent = (value) => Math.round((value ?? 1) * 100) + '%'

export function createDifficulty(app, { send }) {
  const dialog = $('difficulty')
  const list = $('difficultyChoices')
  const where = $('difficultyWhere')
  const button = $('difficultyButton')
  let lastWorld = null, buttonKey = ''

  function render(snapshot) {
    if (!list) return
    const active = difficultyKey(snapshot)
    list.replaceChildren()
    for (const [key, stats] of Object.entries(rules.wave.difficulties ?? {})) {
      const option = document.createElement('button')
      option.type = 'button'
      option.dataset.difficulty = key
      option.setAttribute('aria-pressed', String(key === active))
      const name = document.createElement('strong')
      name.textContent = difficultyName(key)
      const detail = document.createElement('small')
      detail.textContent = t('difficulty.optionDetail', {
        health: percent(stats.health).replace('%', ''),
        damage: percent(stats.attack).replace('%', ''),
      })
      option.append(name, detail)
      option.onclick = () => {
        if (!app.g || !difficultyAvailable(app.g)) return
        if (app.online) send('difficulty', null, { difficulty: key })
        if (dialog?.open) dialog.close()
      }
      list.append(option)
    }
    if (where) {
      where.textContent = snapshot.mode === 'journey'
        ? t('difficulty.frontier', { frontier: snapshot.frontier ?? 1 })
        : snapshot.run?.worldId
          ? content('world', snapshot.run.worldId, 'name', snapshot.run.worldName ?? snapshot.run.name ?? '')
          : snapshot.run?.worldName ?? snapshot.run?.name ?? t('difficulty.world', { world: worldNumber(snapshot) })
    }
  }

  function open() {
    if (!app.g || !difficultyAvailable(app.g)) return
    render(app.g)
    if (dialog && !dialog.open) dialog.showModal()
  }

  function update(snapshot, { reopen = true } = {}) {
    const available = snapshot?.run?.active !== false && difficultyAvailable(snapshot)
    if (button) {
      const key = available ? t('difficulty.button', { name: difficultyName(difficultyKey(snapshot)) }) : ''
      const signature = key + '|' + localeVersion()
      if (buttonKey !== signature) {
        buttonKey = signature
        button.hidden = !available
        if (available) {
          button.textContent = key
          button.title = t('difficulty.titleChoose')
        }
      }
    }
    if (!available) {
      if (dialog?.open) dialog.close()
      lastWorld = null
      return
    }
    const worldKey = [snapshot.mode, snapshot.seed, snapshot.area, snapshot.branch ?? '', worldNumber(snapshot)].join('|')
    if (lastWorld === worldKey) return
    lastWorld = worldKey
    render(snapshot)
    if (reopen && app.online && dialog && !dialog.open) dialog.showModal()
  }

  function close() {
    if (dialog?.open) dialog.close()
    lastWorld = null
  }

  function refreshLanguage() {
    lastWorld = null
    buttonKey = ''
    if (app.g) update(app.g, { reopen: false })
  }
  if (button) button.onclick = open
  dialog?.addEventListener('cancel', (event) => event.preventDefault())
  return { update, open, close, refreshLanguage }
}
