#!/usr/bin/env node
// Quiet verification wrapper. Runs the raw Node tools, preserves their status
// and stderr, and prints bounded failure details with a full local log path.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  ROOT, rootTestFiles, lookupTestsForFeature, lookupTestsForPath, resolveProjectPath, worldDetails,
} from './lib.mjs'

const HELP = `Usage: node tools/check.mjs [options]
       node tools/check.mjs <test-or-source-path...>
       node tools/check.mjs --feature <name> | --world <id> | --file <path>
       node tools/check.mjs --changed [--base <rev>]
       node tools/check.mjs catalog
       node tools/check.mjs balance [balance/cli.mjs options]

Default: run regular Node tests. Name journey-playthrough.test.mjs explicitly
for the full campaign. Performance runs are separate commands.
Focused runs select test files through docs/development.md and live test imports.
An empty or unknown selection fails instead of reporting success.

Options:
  --file <path>       Run focused tests for a source, config, directory or test path
  --feature <name>    Run the focused tests for a development index feature row
  --world <id>        Run tests mapped to a world's index rows and references
  --changed           Run tests mapped to current changed and untracked files
  --base <rev>        With --changed, compare a revision instead of HEAD/worktree
  --log <path>        Write the full child log to this path (kept on failure)
  --full              Also print the full successful log
  --help              Show this help

Raw commands remain available: node --test, node catalog.mjs, node balance/cli.mjs.
`

process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0)
  throw error
})

function fail(message, code = 2) {
  process.stderr.write('check: ' + message + (message.endsWith('\n') ? '' : '\n'))
  process.exitCode = code
}

function stripAnsi(text) {
  return String(text ?? '').replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
}

function formatSeconds(ms) {
  return (ms / 1000).toFixed(1) + 's'
}

function bounded(text, { lines = 80, chars = 6000 } = {}) {
  const clean = stripAnsi(text).trimEnd()
  if (!clean) return ''
  const all = clean.split(/\r?\n/)
  let out = all.slice(0, lines).join('\n')
  let truncated = all.length > lines
  if (out.length > chars) {
    out = out.slice(0, chars)
    truncated = true
  }
  if (truncated) out += '\n... bounded output truncated; see full log for the rest'
  return out
}

function makeLogPath(explicit) {
  if (explicit) {
    const abs = isAbsolute(explicit) ? explicit : resolve(process.cwd(), explicit)
    mkdirSync(dirname(abs), { recursive: true })
    return { dir: null, file: abs }
  }
  const dir = mkdtempSync(join(tmpdir(), 'bramble-check-'))
  return { dir, file: join(dir, 'run.log') }
}

function removeLog(log) {
  if (!log.dir) return
  try { rmSync(log.dir, { recursive: true, force: true }) } catch {}
}

function runChild(args, { log, label }) {
  const started = performance.now()
  // Do not leak an outer node:test worker context into the child runner.
  const env = { ...process.env }
  delete env.NODE_TEST_CONTEXT
  const result = spawnSync(process.execPath, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env,
  })
  const elapsedMs = performance.now() - started
  const stdout = result.stdout ?? ''
  const stderr = result.stderr ?? ''
  const logText = [
    `$ node ${args.join(' ')}`,
    stdout,
    ...(stderr ? ['--- stderr ---', stderr] : []),
  ].join('\n')
  try {
    writeFileSync(log.file, logText)
  } catch (error) {
    // Preserve failure evidence even if the requested destination is unwritable.
    const fallback = makeLogPath()
    writeFileSync(fallback.file, logText)
    fail(`cannot write ${log.file}: ${error.message}\nfull log: ${fallback.file}`, result.status || 1)
    if (stderr) process.stderr.write(stderr)
    return { ...result, error }
  }
  if (result.error) {
    fail(`failed to start ${label}: ${result.error.message}`, 1)
    process.stderr.write(`full log: ${log.file}\n`)
    return { ...result, stdout, stderr, elapsedMs, logText }
  }
  // Preserve the child's stderr stream. Test runs normally keep it empty.
  if (stderr) process.stderr.write(stderr)
  return { ...result, stdout, stderr, elapsedMs, logText }
}

function finishSignal(result) {
  if (!result.signal) return false
  try { process.kill(process.pid, result.signal) } catch {}
  return true
}

function parseTestTotals(stdout) {
  // A test can itself print reporter output. Only trust the final summary.
  const output = stripAnsi(stdout)
  const clean = output.slice(output.lastIndexOf('ℹ tests '))
  const totals = {}
  for (const name of ['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo']) {
    const match = clean.match(new RegExp(`^ℹ ${name} (\\d+)$`, 'm'))
    if (match) totals[name] = Number(match[1])
  }
  const duration = clean.match(/^ℹ duration_ms ([\d.]+)$/m)
  if (duration) totals.durationMs = Number(duration[1])
  totals.found = Number.isFinite(totals.tests)
  return totals
}

function testFailureDetails(stdout, stderr) {
  const clean = stripAnsi(stdout)
  const summaryAt = clean.lastIndexOf('ℹ tests ')
  const prefix = summaryAt >= 0 ? clean.slice(0, summaryAt) : ''
  const prefixDiagnostics = prefix.split(/\r?\n/).filter((line) =>
    line.trim() && !/^\s*[✔✖]/.test(line)).join('\n')
  const marker = clean.search(/^✖ failing tests:\s*$/m)
  let details = marker >= 0
    ? clean.slice(marker)
    : clean.split(/\r?\n/).filter((line) => /✖|AssertionError|Error:|failing tests/.test(line)).join('\n')
  details = [details, prefixDiagnostics].filter((part) => part.trim()).join('\n')
  if (!details.trim() && stderr.trim()) details = stderr
  return bounded(details)
}

function runTests(tests, { full, explicitLog, focused }) {
  if (focused && !tests.length) {
    fail('no tests selected; refusing to report an empty run as passing', 2)
    return
  }
  if (focused) {
    process.stdout.write(`selected ${tests.length} test${tests.length === 1 ? '' : 's'}: ${tests.join(', ')}\n`)
  }
  const args = ['--test', '--test-reporter=spec', ...(focused ? tests : regularTests(rootTestFiles()))]
  const log = makeLogPath(explicitLog)
  const result = runChild(args, { log, label: 'node --test' })
  if (result.error) return
  if (finishSignal(result)) return
  const totals = parseTestTotals(result.stdout)
  const status = result.status
  const code = status == null ? 1 : status
  const summary = totals.found
    ? `${totals.tests ?? 0} total, ${totals.pass ?? 0} passed, ${totals.fail ?? 0} failed, ` +
      `${totals.cancelled ?? 0} cancelled, ${totals.skipped ?? 0} skipped, ${totals.todo ?? 0} todo`
    : 'no test summary'
  const elapsed = formatSeconds(totals.durationMs ?? result.elapsedMs)
  const failed = code !== 0 || !totals.found || (totals.tests ?? 0) === 0 || (totals.fail ?? 0) > 0
  if (!failed) {
    process.stdout.write(`tests ok: ${summary} in ${elapsed}\n`)
    if (full) process.stdout.write(stripAnsi(result.stdout))
    else if (explicitLog) process.stdout.write(`full log: ${log.file}\n`)
    else removeLog(log)
    process.exitCode = 0
    return
  }
  process.stdout.write(`tests failed: ${summary} in ${elapsed}\n`)
  const details = testFailureDetails(result.stdout, result.stderr)
  if (details) process.stdout.write(details + '\n')
  else if (totals.found && (totals.fail ?? 0) === 0) process.stdout.write(bounded(result.stdout) + '\n')
  if ((totals.tests ?? 0) === 0) process.stdout.write('no tests ran\n')
  process.stdout.write(`full log: ${log.file}\n`)
  process.exitCode = code || 1
}

function summarizeBalance(stdout) {
  const clean = stripAnsi(stdout)
  const lines = clean.split(/\r?\n/).map((line) => line.trimEnd())
  const kept = []
  for (const line of lines) {
    if (/^Balance simulation —/.test(line) ||
        /^Completed \d+ matches?/.test(line) ||
        /^Baseline comparison:/.test(line) ||
        /^  baseline catalog /.test(line) ||
        /^No metric changes against the baseline\.?$/.test(line) ||
        /^Regressions:/.test(line) ||
        /^Improvements:/.test(line) ||
        /^(Could not read baseline|Skipping baseline comparison|No baseline file at|Updated baseline:)/.test(line) ||
        /^No history file/.test(line) ||
        /^History is empty/.test(line) ||
        /\bREGRESSION\b/.test(line)) {
      if (!kept.includes(line)) kept.push(line)
    }
  }
  return kept.join('\n')
}

function runCatalog({ full, explicitLog }) {
  const log = makeLogPath(explicitLog)
  const result = runChild(['catalog.mjs'], { log, label: 'catalog.mjs' })
  if (result.error) return
  if (finishSignal(result)) return
  const status = result.status == null ? 1 : result.status
  if (status === 0) {
    const text = stripAnsi(result.stdout).trim()
    const summary = text.length > 160
      ? text.split(/\r?\n/)[0] + ' … [summarized; see full log]'
      : text || 'valid'
    process.stdout.write(`catalog ok: ${summary} in ${formatSeconds(result.elapsedMs)}\n`)
    if (full) process.stdout.write(stripAnsi(result.stdout))
    else if (explicitLog) process.stdout.write(`full log: ${log.file}\n`)
    else removeLog(log)
    process.exitCode = 0
    return
  }
  process.stdout.write(`catalog failed: exit ${status} in ${formatSeconds(result.elapsedMs)}\n`)
  const details = bounded([result.stdout, result.stderr].filter(Boolean).join('\n'))
  if (details) process.stdout.write(details + '\n')
  process.stdout.write(`full log: ${log.file}\n`)
  process.exitCode = status || 1
}

function balanceFailureDetails(stdout, stderr) {
  const summary = summarizeBalance(stdout)
  const important = stripAnsi(stdout).split(/\r?\n/).filter((line) =>
    /\b(?:Error|error|REGRESSION|Regressions:|Could not read|No scenarios)\b/.test(line))
  const combined = [...new Set([summary, ...important].filter(Boolean))].join('\n')
  return bounded(combined || [stdout, stderr].filter(Boolean).join('\n'))
}

function runBalance(balanceArgs, { full, explicitLog }) {
  const log = makeLogPath(explicitLog)
  const result = runChild(['balance/cli.mjs', ...balanceArgs], { log, label: 'balance/cli.mjs' })
  if (result.error) return
  if (finishSignal(result)) return
  const status = result.status == null ? 1 : result.status
  if (status === 0) {
    const summary = summarizeBalance(result.stdout)
    const lines = summary ? summary.split('\n') : [stripAnsi(result.stdout).trim().split(/\r?\n/)[0] || 'ok']
    process.stdout.write(`balance ok in ${formatSeconds(result.elapsedMs)}\n`)
    for (const line of lines) if (line) process.stdout.write(`  ${line.trim()}\n`)
    if (full) process.stdout.write(stripAnsi(result.stdout))
    process.stdout.write(`full log: ${log.file}\n`)
    process.exitCode = 0
    return
  }
  process.stdout.write(`balance failed: exit ${status} in ${formatSeconds(result.elapsedMs)}\n`)
  const details = balanceFailureDetails(result.stdout, result.stderr)
  if (details) process.stdout.write(details + '\n')
  process.stdout.write(`full log: ${log.file}\n`)
  process.exitCode = status || 1
}

function changedFiles(base) {
  const changed = new Set()
  const diff = spawnSync('git', ['diff', '--name-only', '-z', base || 'HEAD', '--'], {
    cwd: ROOT, encoding: 'utf8',
  })
  if (diff.error || diff.status !== 0)
    throw new Error('git diff failed: ' + (diff.stderr || diff.error?.message || 'unknown error').trim())
  for (const item of diff.stdout.split('\0')) if (item) changed.add(item)
  const untracked = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '-z'], {
    cwd: ROOT, encoding: 'utf8',
  })
  if (untracked.error || untracked.status !== 0)
    throw new Error('git ls-files failed: ' + (untracked.stderr || untracked.error?.message || 'unknown error').trim())
  for (const item of untracked.stdout.split('\0')) if (item) changed.add(item)
  return [...changed].sort()
}

function parseArgs(argv) {
  const options = {
    files: [], features: [], worlds: [], changed: false, base: null,
    full: false, log: null, help: false, tests: [], mode: 'tests',
  }
  if (argv[0] === 'catalog') {
    options.mode = 'catalog'
    const rest = argv.slice(1)
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]
      if (arg === '--help' || arg === '-h') options.help = true
      else if (arg === '--full') options.full = true
      else if (arg === '--log') {
        options.log = rest[++i]
        if (!options.log) throw new Error('--log expects a value')
      } else throw new Error('Unknown option: ' + arg)
    }
    return options
  }
  if (argv[0] === 'balance') {
    options.mode = 'balance'
    const rest = argv.slice(1)
    const forwarded = []
    for (let i = 0; i < rest.length; i++) {
      const arg = rest[i]
      if (arg === '--full' && options.mode === 'balance') { options.full = true; continue }
      if (arg === '--log') { options.log = rest[++i]; if (!options.log) throw new Error('--log expects a value'); continue }
      if (arg === '--help' || arg === '-h') { options.help = true; continue }
      forwarded.push(arg)
    }
    options.rest = forwarded
    return options
  }
  if (argv[0] === 'world') {
    if (!argv[1]) throw new Error('world expects an id')
    options.worlds.push(argv[1])
    return parseArgsInto(options, argv.slice(2))
  }
  if (argv[0] === 'feature') {
    if (!argv[1]) throw new Error('feature expects a name')
    const words = []
    for (let i = 1; i < argv.length; i++) {
      const arg = argv[i]
      if (arg === '--help' || arg === '-h') options.help = true
      else if (arg === '--full') options.full = true
      else if (arg === '--log') {
        options.log = argv[++i]
        if (!options.log) throw new Error('--log expects a value')
      } else if (arg.startsWith('--')) throw new Error('Unknown option: ' + arg)
      else words.push(arg)
    }
    if (!words.length) throw new Error('feature expects a name')
    options.features.push(words.join(' '))
    return options
  }
  if (argv[0] === 'tests') {
    if (!argv[1]) throw new Error('tests expects a path')
    options.files.push(argv[1])
    return parseArgsInto(options, argv.slice(2))
  }
  return parseArgsInto(options, argv)
}

function parseArgsInto(options, argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') { options.help = true; continue }
    if (arg === '--full') { options.full = true; continue }
    if (arg === '--changed') { options.changed = true; continue }
    if (arg === '--file' || arg === '--feature' || arg === '--world' || arg === '--base' || arg === '--log') {
      const value = argv[++i]
      if (value === undefined || (arg !== '--log' && value.startsWith('--'))) {
        throw new Error(`${arg} expects a value`)
      }
      if (arg === '--file') options.files.push(value)
      else if (arg === '--feature') options.features.push(value)
      else if (arg === '--world') options.worlds.push(value)
      else if (arg === '--base') options.base = value
      else options.log = value
      continue
    }
    if (arg.startsWith('--')) throw new Error('Unknown option: ' + arg)
    options.files.push(arg)
  }
  return options
}

export function regularTests(tests, files = []) {
  const campaign = 'journey-playthrough.test.mjs'
  if (files.some(file => resolveProjectPath(file)?.rel === campaign))
    return tests
  return tests.filter(test => test !== campaign)
}

function selectTests(options) {
  const tests = new Set()
  const warnings = []
  const notes = []
  if (options.files.length) {
    for (const input of options.files) {
      const resolved = resolveProjectPath(input)
      if (!resolved?.exists) throw new Error(`unknown path: ${input}`)
      const result = lookupTestsForPath(input)
      if (!result.tests.length) {
        throw new Error(`no mapped tests for ${input}`)
      }
      for (const test of result.tests) tests.add(test)
      notes.push(`${input}: ${result.tests.length} mapped`)
    }
  }
  for (const name of options.features) {
    const result = lookupTestsForFeature(name)
    if (!result.rows.length) throw new Error(`no development index feature matches "${name}"`)
    if (!result.tests.length) throw new Error(`feature "${name}" has no mapped tests`)
    for (const test of result.tests) tests.add(test)
    notes.push(`feature "${name}": ${result.tests.length} mapped`)
  }
  for (const id of options.worlds) {
    const result = worldDetails(id)
    if (!result.world) throw new Error(`unknown world "${id}"`)
    if (!result.tests.length) throw new Error(`world "${id}" has no mapped tests`)
    for (const test of result.tests) tests.add(test)
    notes.push(`world ${id}: ${result.tests.length} mapped`)
  }
  if (options.changed) {
    const paths = changedFiles(options.base)
    if (!paths.length) throw new Error('no changed files to map')
    let mapped = 0
    for (const rel of paths) {
      // Deleted paths must not resolve to a similarly named module or test.
      if (!existsSync(join(ROOT, rel))) {
        warnings.push(`deleted changed path: ${rel}`)
        continue
      }
      const result = lookupTestsForPath(rel)
      const target = result.target || rel
      if (!result.exists) {
        warnings.push(`unknown changed path: ${rel}`)
        continue
      }
      if (!result.tests.length) {
        const why = rel.endsWith('.test.mjs') ? '' : ` (${target})`
        warnings.push(`no mapped tests for changed file: ${rel}${why}`)
        continue
      }
      mapped++
      for (const test of result.tests) tests.add(test)
    }
    notes.push(`changed files: ${mapped}/${paths.length} mapped`)
  }
  if (warnings.length) {
    process.stderr.write('check: explained skipped paths:\n' + warnings.map((line) => '  ' + line).join('\n') + '\n')
  }
  if (options.files.length || options.features.length || options.worlds.length || options.changed) {
    if (notes.length) process.stderr.write('check: selection: ' + notes.join('; ') + '\n')
  }
  return regularTests([...tests].sort(), options.files)
}

function main() {
  const argv = process.argv.slice(2)
  if (!argv.length) {
    runTests([], { full: false, explicitLog: null, focused: false })
    return
  }
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    fail(error.message + '\n\n' + HELP, 2)
    return
  }
  if (options.help) {
    process.stdout.write(HELP)
    return
  }
  if (options.mode === 'catalog') {
    runCatalog({ full: options.full, explicitLog: options.log })
    return
  }
  if (options.mode === 'balance') {
    runBalance(options.rest, { full: options.full, explicitLog: options.log })
    return
  }
  if (!options.files.length && !options.features.length && !options.worlds.length && !options.changed) {
    // An explicit empty-focused flag pair still rejects; bare call runs regular tests.
    runTests([], { full: options.full, explicitLog: options.log, focused: false })
    return
  }
  let tests
  try {
    tests = selectTests(options)
  } catch (error) {
    fail(error.message, 2)
    return
  }
  runTests(tests, { full: options.full, explicitLog: options.log, focused: true })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
