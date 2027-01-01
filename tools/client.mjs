import { retainedCampaign } from './remote/retained.mjs'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
import { startServer, stopServer } from '../tests/server.mjs'
import { stats } from './remote/scenario.mjs'
import { scenarios, save, report, treeReport } from './client/scenarios.mjs'
import { CLAY_PREFERENCE } from '../public/graphics-settings.js'

const { values: opts } = parseArgs({ options: {
  scenario: { type: 'string', default: 'rockets' }, browser: { type: 'string', default: 'chrome' },
  seconds: { type: 'string', default: '10' }, limit: { type: 'string', default: '250' },
  p95: { type: 'string', default: '50' },
  clay: { type: 'string', default: 'default' }, switches: { type: 'boolean' },
  'no-cloud': { type: 'boolean' }, trace: { type: 'string' }, headed: { type: 'boolean' }, json: { type: 'boolean' },
} })
const seconds = Number(opts.seconds), limit = Number(opts.limit), p95 = Number(opts.p95)
assert.ok(Number.isInteger(seconds) && seconds >= 5 && seconds <= 120)
assert.ok(Number.isFinite(p95) && p95 > 0)
assert.ok(Number.isFinite(limit) && limit > 0)
assert.ok(opts.scenario === 'all' || scenarios.includes(opts.scenario), scenarios.join(', '))
assert.ok(['chrome', 'chromium', 'firefox'].includes(opts.browser))
assert.ok(['default', 'on', 'off'].includes(opts.clay), '--clay expects default, on or off')
assert.ok(!opts.trace || opts.browser !== 'firefox', 'Chrome tracing requires Chromium')
assert.ok(!opts['no-cloud'] || opts.scenario === 'trees', '--no-cloud requires --scenario trees')
const require = createRequire(import.meta.url)
let playwright
try {
  playwright = require('playwright')
} catch (cause) {
  throw new Error('Set NODE_PATH to the external Playwright node_modules directory. See docs/development.md#client-rendering-performance', { cause })
}
const probe = readFileSync(new URL('./client/probe.js', import.meta.url), 'utf8')

async function measure({ name, seconds }) {
  const p = window.probe
  const { app, net } = p
  p.tick = app.g.tick
  p.ticks = 0
  p.trees = name === 'trees'
  const crown = { yaw: app.g.hero.yaw, pitch: app.g.hero.pitch }
  if (name === 'hero' && app.g.hero.type !== 0) throw Error('missing hero')
  const gl = document.querySelector('#world').getContext('webgl2')
  if (!gl || gl.isContextLost()) throw Error('WebGL2 unavailable')
  if (name === 'camp' && !app.g.camp) throw Error('missing Camp')
  if (['camera', 'watches', 'forest'].includes(name) && !app.g.towers.length)
    throw Error('missing towers')
  const zoom = new Set()
  const action = async (kind, data) => {
    const reply = await net.send(kind, null, data, { result: true })
    if (!reply.ok) throw Error(kind + ': ' + reply.error)
  }
  p.key = name === 'grenades' ? 'grenadeBursts' : 'rocketBursts'
  p.start = performance.now()
  await new Promise(resolve => requestAnimationFrame(resolve))
  performance.mark('measurement')
  let next = 0, press = 0
  while (performance.now() - p.start < seconds * 1000) {
    const elapsed = performance.now() - p.start
    if (name === 'camera') {
      zoom.add(p.view.z)
      document.querySelector('#map').dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, clientX: 640, clientY: 400, deltaY: Math.floor(elapsed / 1500) % 2 ? -100 : 100,
      }))
    }
    // Leave time for the last projectile, delayed snapshots and worker reply.
    const firing = !p.trees || elapsed < seconds * 1000 - 1200
    if (app.g.range && firing && elapsed >= next) {
      if (p.trees && press === 3) {
        await action('reset')
        press = 0
        next = elapsed + 900
        continue
      }
      if (name === 'grenades') await action('select', { slot: 4 })
      const aim = { yaw: Math.PI / 2 + [0, .15, -.15, .3][press % 4],
        pitch: press % 2 ? -.32 : 0, press: ++press }
      if (p.trees) Object.assign(aim, crown)
      await action('rangerTrigger', { ...aim, down: true })
      await action('rangerTrigger', { ...aim, down: false })
      next = performance.now() - p.start + (name === 'grenades' ? 4500 : 1150)
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const { frames, snapshots, impacts, tasks, heap } = p
  if (!p.last || performance.now() - p.start - p.last.at >= 250) throw Error('render loop stopped')
  if (name === 'camera' && zoom.size < 2) throw Error('camera did not zoom')
  if (gl.isContextLost()) throw Error('WebGL2 context lost')
  p.start = null
  return { frames, snapshots, impacts, tasks, heap, ticks: p.ticks, hits: p.hits }
}

async function run(browser, name) {
  const dir = mkdtempSync(join(tmpdir(), 'bramble-render-'))
  let server, page
  try {
    const state = join(dir, 'state.json')
    writeFileSync(state, JSON.stringify({ version: 5, runs: [
      { id: 'perf', active: true, serial: 2, ...save(name) },
    ].map(retainedCampaign) }))
    server = await startServer(state, {}, [])
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
    page.on('console', message => {
      if (/WebGL shader failed|clay shader failed/.test(message.text())) errors.push(message.text())
    })
    await page.addInitScript(({ key, style }) => {
      if (style !== 'default') localStorage.setItem(key, JSON.stringify(style === 'on'))
      localStorage.setItem('bramblewatch.profile', JSON.stringify({ nickname: 'Perf' }))
      sessionStorage.setItem('bramblewatch.run', 'perf')
      sessionStorage.setItem('bramblewatch.seat.perf', '1')
    }, { key: CLAY_PREFERENCE, style: opts.clay })
    await page.route(/\/client\.js(\?|$)/, async route => {
      const response = await route.fetch()
      const body = (await response.text())
        .replaceAll('requestAnimationFrame(render)', 'requestAnimationFrame(measuredRender)')
        .replace('onSnapshot: handleSnapshot', 'onSnapshot: measuredSnapshot')
      await route.fulfill({ response, body: body + '\n' + probe })
    })
    if (name === 'trees') await page.route(/\/scene\.js(\?|$)/, async route => {
      const response = await route.fetch()
      let body = (await response.text()).replace('group.installed.set(owner.id,',
        'window.probe.mesh(group.rangeGeneration, owner); group.installed.set(owner.id,')
      if (opts['no-cloud']) {
        assert.ok(body.includes('drawRangeBlasts(g.range)'))
        body = body.replace('drawRangeBlasts(g.range)', 'drawRangeBlasts(null)')
      }
      await route.fulfill({ response, body })
    })
    await page.goto('http://127.0.0.1:' + server.port)
    await page.waitForFunction(() => window.probe?.app.g?.hero?.type != null, null, { timeout: 10000 })
    await page.waitForTimeout(1500)
    await page.mouse.click(640, 400, { button: 'middle' })
    let session, events = []
    if (opts.trace) {
      session = await page.context().newCDPSession(page)
      session.on('Tracing.dataCollected', data => events.push(...data.value))
      await session.send('Tracing.start', { categories: 'v8,gc,devtools.timeline,blink.user_timing,gpu' })
    }
    const watchdog = setTimeout(() => page.close().catch(() => {}), (seconds + 15) * 1000)
    const data = await page.evaluate(measure, { name, seconds }).finally(() => clearTimeout(watchdog))
    const graphics = await page.evaluate(() => window.probe.graphics())
    assert.equal(graphics.clay, opts.clay !== 'off', 'requested style must render')
    if (session) {
      const done = new Promise(resolve => session.once('Tracing.tracingComplete', resolve))
      await session.send('Tracing.end')
      await done
      writeFileSync(opts.trace + '-' + name + '.json', JSON.stringify({ traceEvents: events }))
    }
    const minimum = name === 'trees' ? Math.floor(seconds / 2)
      : name === 'rockets' ? Math.max(3, Math.floor(seconds / 3))
      : name === 'grenades' ? Math.floor(seconds / 5) : 0
    const result = report(data, limit, minimum, p95)
    if (name === 'trees') {
      const { failures, ...tree } = treeReport(data, minimum)
      result.failures.push(...failures)
      result.tree = { ...tree, cloud: !opts['no-cloud'] }
    }
    if (session) {
      const mark = events.find(e => e.name === 'measurement')
      result.gc = stats(events.filter(e => (e.name === 'MinorGC' || e.name === 'MajorGC') &&
        e.pid === mark?.pid && e.tid === mark.tid && e.dur).map(e => e.dur / 1000))
    }
    const switches = opts.switches ? await page.evaluate(async () => {
      const field = document.getElementById('clayEnabled')
      const reports = []
      for (let i = 0; i < 8; i++) {
        const enabled = !window.probe.graphics().clay
        const start = performance.now()
        field.checked = enabled
        field.dispatchEvent(new Event('change'))
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const graphics = window.probe.graphics()
        if (graphics.clay !== enabled) throw Error('graphics toggle missed next frame')
        reports.push({ ms: Math.round(performance.now() - start), ...graphics })
      }
      return reports
    }) : undefined
    result.failures.push(...errors)
    return { name, ...result, graphics, switches }
  } finally {
    await page?.close()
    if (server) await stopServer(server)
    rmSync(dir, { recursive: true, force: true })
  }
}

const browser = await (opts.browser === 'firefox' ? playwright.firefox : playwright.chromium).launch({
  channel: opts.browser === 'chrome' ? 'chrome' : undefined, headless: !opts.headed,
})
try {
  const results = []
  for (const name of opts.scenario === 'all' ? scenarios : [opts.scenario]) {
    const r = await run(browser, name)
    results.push(r)
    if (r.failures.length) process.exitCode = 1
    if (!opts.json && r.tree) console.log('cloud', r.tree.cloud, 'removed', r.tree.removed,
      'mesh ms', r.tree.meshMs, 'impact frame ms', r.tree.impactGap)
    if (!opts.json) console.log(name, r.failures.length ? r.failures : 'PASS',
      'frame ms', r.gaps, 'render ms', r.render, 'snapshot ms', r.snapshot, 'impacts', r.impacts.length, ...(r.gc ? ['GC ms', r.gc] : []))
  }
  if (opts.json) console.log(JSON.stringify({ browser: opts.browser, version: browser.version(), seconds, limit, p95, results }))
} finally {
  await browser.close()
}
