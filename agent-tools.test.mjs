import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, realpathSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  analyzeJavaScript, loadDevelopmentIndex, lookupTestsForPath, worldDetails,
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

test('context identifies multiline declarations and flags incomplete input', () => {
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

test('context CLI finds nested symbols, disambiguates files and clips long output', t => {
  // Exercise the real CLI against a tiny checkout so unrelated game refactors
  // cannot rename a fixture or accidentally introduce another matching symbol.
  const dir = mkdtempSync(join(tmpdir(), 'bramble-context-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(join(root, 'tools'), join(dir, 'tools'), { recursive: true })
  const cli = realpathSync(join(dir, 'tools/context.mjs'))
  writeFileSync(join(dir, 'one.js'), [
    'export function runTask() {',
    '  function nestedTask() {',
    '    return 42',
    '  }',
    '  return nestedTask()',
    '}',
  ].join('\n'))
  writeFileSync(join(dir, 'two.js'), 'export function runTask() {}\n')
  writeFileSync(join(dir, 'data.json'), JSON.stringify({ padding: 'x'.repeat(500), needle: 42 }))
  const nested = run(cli, ['symbol', 'nestedTask'])
  assert.equal(nested.status, 0, nested.stderr)
  assert.match(nested.stdout, /one\.js:2-4/)
  assert.match(nested.stdout, /return 42/)
  assert.doesNotMatch(nested.stdout, /return nestedTask\(\)/)
  const ambiguous = run(cli, ['symbol', 'runTask'])
  assert.notEqual(ambiguous.status, 0)
  assert.match(ambiguous.stdout, /one\.js/)
  assert.match(ambiguous.stdout, /two\.js/)
  const clipped = run(cli, ['symbol', 'runTask', 'one.js', '--lines', '2'])
  assert.equal(clipped.status, 0, clipped.stderr)
  assert.match(clipped.stdout, /truncated/)
  assert.doesNotMatch(clipped.stdout, /return 42/)
  const outline = run(cli, ['outline', 'one.js', '--limit', '1'])
  assert.equal(outline.status, 0, outline.stderr)
  assert.match(outline.stdout, /runTask/)
  assert.doesNotMatch(outline.stdout, /nestedTask/)
  assert.match(outline.stdout, /truncated/)
  const refs = run(cli, ['refs', 'needle', '--file', 'data.json'])
  assert.equal(refs.status, 0, refs.stderr)
  assert.match(refs.stdout, /data\.json:1: .*needle.*42/)
  assert.ok(!refs.stdout.includes('x'.repeat(500)))
  const missing = run(cli, ['symbol', 'missingTask'])
  assert.notEqual(missing.status, 0)
  assert.match(missing.stderr, /No declaration named/)
})

test('context locates forest and server test families and rejects missing paths', () => {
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
  assert.ok(world.tests.includes('greatwood.test.mjs'))
  assert.ok(world.tests.includes('greatwood-map.test.mjs'))
  assert.ok(world.tests.includes('greatwood-lifecycle.test.mjs'))

  const missingTests = run(contextCli, ['tests', 'public/no-such-file.js'])
  assert.notEqual(missingTests.status, 0)
  assert.match(missingTests.stderr, /Unknown path/)
})

test('development index resolves test files and maps split owners', () => {
  const excluded = run(contextCli, ['outline', process.execPath])
  assert.notEqual(excluded.status, 0)
  assert.match(excluded.stderr, /Not a searchable project file/)

  for (const row of loadDevelopmentIndex()) {
    for (const token of row.testTokens) {
      if (!/[*?]/.test(token))
        assert.ok(row.tests.includes(token.replace(/(\.test\.mjs)?$/, '.test.mjs')), row.heading + ' → ' + token)
    }
  }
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
