import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  analyzeJavaScript, loadDevelopmentIndex, lookupTestsForPath, outlineDeclarations, symbolInFile, worldDetails,
} from './tools/lib.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const node = process.execPath
const contextCli = join(root, 'tools/context.mjs')
const checkCli = join(root, 'tools/check.mjs')

function run(script, args, input = undefined) {
  return spawnSync(node, [script, ...args], {
    cwd: root, encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024,
  })
}

test('context outlines nested functions, exported constants and multiline declarations', () => {
  const inputOutline = outlineDeclarations('public/input.js', readFileSync(join(root, 'public/input.js'), 'utf8'))
  const nested = inputOutline.find((item) => item.name === 'cancelPending')
  assert.ok(nested, 'finds nested cancelPending')
  assert.equal(nested.kind, 'function')
  assert.ok(nested.indent > 0, 'nested functions are indented')
  assert.ok(nested.endLine > nested.startLine)

  const greatwood = symbolInFile('enterGreatwood', 'public/greatwood-lifecycle.js')
  assert.equal(greatwood.length, 1)
  assert.equal(greatwood[0].uncertain, false)
  const lines = greatwood[0].text.split(/\r?\n/)
  assert.match(lines[greatwood[0].startLine - 1], /export function enterGreatwood/)
  assert.equal(lines[greatwood[0].endLine - 1].trim(), '}')

  const sample = [
    'export function multiline(',
    '  a,',
    '  { b = 1 } = {},',
    ') {',
    '  return a + b',
    '}',
    'export const table = {',
    '  a: 1,',
    '}',
    'const broken = () => {',
  ].join('\n')
  const analysis = analyzeJavaScript(sample, 'sample.js')
  const fn = analysis.declarations.find((item) => item.name === 'multiline')
  assert.equal(fn.startLine, 1)
  assert.equal(fn.endLine, 6)
  assert.equal(fn.uncertain, false)
  const table = analysis.declarations.find((item) => item.name === 'table')
  assert.equal(table.startLine, 7)
  assert.equal(table.endLine, 9)
  const broken = analysis.declarations.find((item) => item.name === 'broken')
  assert.equal(broken.uncertain, true)
})

test('context CLI reports symbols, forest test families, limits and unknown names', () => {
  const nested = run(contextCli, ['symbol', 'beginCast'])
  assert.equal(nested.status, 0, nested.stderr)
  assert.match(nested.stdout, /public\/input-hero\.js:\d+-\d+ function beginCast/)

  const greatwood = run(contextCli, ['symbol', 'enterGreatwood'])
  assert.equal(greatwood.status, 0, greatwood.stderr)
  assert.match(greatwood.stdout, /public\/greatwood-lifecycle\.js:\d+-\d+ function enterGreatwood/)
  assert.match(greatwood.stdout, /^\s*\d+: export function enterGreatwood/m)

  const greatwoodTests = lookupTestsForPath('public/greatwood.js')
  for (const file of ['greatwood.test.mjs', 'greatwood-map.test.mjs', 'greatwood-lifecycle.test.mjs', 'greatwood-balance.test.mjs', 'forest-lifecycle.test.mjs'])
    assert.ok(greatwoodTests.direct.some((item) => item.file === file), file)
  const watchesTests = lookupTestsForPath('public/three-watches.js')
  for (const file of ['three-watches.test.mjs', 'three-watches-map.test.mjs', 'three-watches-lifecycle.test.mjs', 'three-watches-balance.test.mjs'])
    assert.ok(watchesTests.direct.some((item) => item.file === file), file)
  const serverTests = lookupTestsForPath('server.mjs')
  for (const file of ['server.test.mjs', 'server-runs.test.mjs', 'server-persistence.test.mjs', 'server-streams.test.mjs', 'server-catalog.test.mjs'])
    assert.ok(serverTests.direct.some((item) => item.file === file), file)

  const world = worldDetails('greatwood')
  assert.equal(world.world.id, 'greatwood')
  assert.ok(world.rows.some((row) => row.heading === 'Greatwood forest'))
  assert.ok(world.tests.includes('greatwood.test.mjs'))
  assert.ok(world.tests.includes('greatwood-map.test.mjs'))
  assert.ok(world.tests.includes('greatwood-lifecycle.test.mjs'))

  const limited = run(contextCli, ['outline', 'public/state.js', '--limit', '3'])
  assert.equal(limited.status, 0)
  assert.match(limited.stdout, /truncated: showing 3 of \d+ declarations/)
  assert.match(limited.stdout, /--limit N or --full/)

  const clippedSymbol = run(contextCli, ['symbol', 'createInput', '--lines', '3'])
  assert.equal(clippedSymbol.status, 0)
  assert.match(clippedSymbol.stdout, /truncated: symbol lines/)

  const ambiguous = run(contextCli, ['symbol', 'stand'])
  assert.notEqual(ambiguous.status, 0)
  assert.match(ambiguous.stdout, /ambiguous: \d+ declarations named "stand"/)

  const missing = run(contextCli, ['symbol', 'noSuchSymbolName'])
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /No declaration named/)
  const missingTests = run(contextCli, ['tests', 'public/no-such-file.js'])
  assert.notEqual(missingTests.status, 0)
  assert.match(missingTests.stderr, /Unknown path/)
})

test('compact references show the matching wave and focused checks cover split owners', () => {
  const excluded = run(contextCli, ['outline', process.execPath])
  assert.notEqual(excluded.status, 0)
  assert.match(excluded.stderr, /Not a searchable project file/)

  for (const row of loadDevelopmentIndex()) {
    for (const token of row.testTokens) {
      if (!/[*?]/.test(token))
        assert.ok(row.tests.includes(token.replace(/(\.test\.mjs)?$/, '.test.mjs')), row.heading + ' → ' + token)
    }
  }
  const refs = run(contextCli, ['refs', 'first-banner', '--file', 'config/wave.json'])
  assert.equal(refs.status, 0, refs.stderr)
  assert.match(refs.stdout, /wave.json:1: .*first-banner.*interval.*line truncated/)
  for (const [file, tests] of [
    ['config/wave.json', ['greatwood-balance', 'three-watches-balance']],
    ['config/loadouts.json', ['hero', 'inventory']],
    ['config/exploration.json', ['explore']],
    ['config/terrain.json', ['worldgen']],
    ['public/locales/de/commands.js', ['i18n']],
    ['public/locales/de/notices.js', ['notices']],
    ['public/client-runs.js', ['client-startup']],
  ]) {
    const mapped = lookupTestsForPath(file).tests
    for (const name of tests) assert.ok(mapped.includes(name + '.test.mjs'), file + ' → ' + name)
  }
})

test('check wrapper preserves success, failure, invalid and empty outcomes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bramble-tools-test-'))
  try {
    const pass = join(dir, 'pass.test.mjs')
    writeFileSync(pass, "import test from 'node:test'\ntest('passes', () => console.log('ℹ tests 0'))\n")
    const ok = run(checkCli, [pass])
    assert.equal(ok.status, 0, ok.stderr)
    assert.match(ok.stdout, /tests ok: 1 total, 1 passed, 0 failed/)

    const badLog = run(checkCli, [pass, '--log', dir])
    assert.notEqual(badLog.status, 0)
    assert.match(badLog.stderr, /cannot write/)
    const fallback = badLog.stderr.match(/full log: (.+)/)[1]
    assert.match(readFileSync(fallback, 'utf8'), /ℹ pass 1/)

    const fail = join(dir, 'fail.test.mjs')
    writeFileSync(fail, [
      "import test from 'node:test'",
      "import assert from 'node:assert/strict'",
      "console.log('noise\\n'.repeat(100))",
      "test('deliberate failure', () => assert.equal(1, 2))",
      '',
    ].join('\n'))
    const failed = run(checkCli, [fail])
    assert.equal(failed.status, 1)
    assert.match(failed.stdout, /tests failed: 1 total, 0 passed, 1 failed/)
    assert.match(failed.stdout, /AssertionError/)
    const logMatch = failed.stdout.match(/full log: (.+)/)
    assert.ok(logMatch, 'failure exposes a full local log path')
    assert.match(readFileSync(logMatch[1].trim(), 'utf8'), /AssertionError/)

    const broken = join(dir, 'broken.test.mjs')
    writeFileSync(broken, 'import test from "node:test"\nthis is not valid js\n')
    const crashed = run(checkCli, [broken])
    assert.equal(crashed.status, 1)
    assert.match(crashed.stdout, /tests failed:/)
    assert.match(crashed.stdout, /SyntaxError/)
    assert.match(crashed.stdout, /full log: /)

    const invalid = run(checkCli, ['--no-such-option'])
    assert.notEqual(invalid.status, 0)
    assert.match(invalid.stderr, /Unknown option/)
    const unknown = run(checkCli, ['public/no-such-file.js'])
    assert.notEqual(unknown.status, 0)
    assert.match(unknown.stderr, /unknown path/)
    const unmapped = join(dir, 'unmapped.txt')
    writeFileSync(unmapped, 'not a test target\n')
    const empty = run(checkCli, [unmapped])
    assert.notEqual(empty.status, 0)
    assert.match(empty.stderr, /no mapped tests/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('routine and inferred checks omit the campaign unless named directly', async () => {
  const { regularTests } = await import('./tools/check.mjs')
  const tests = ['journey.test.mjs', 'journey-playthrough.test.mjs']
  assert.deepEqual(regularTests(tests), [tests[0]])
  assert.deepEqual(regularTests(tests, ['public/state.js']), [tests[0]])
  assert.deepEqual(regularTests(tests, [tests[1]]), tests)
})
