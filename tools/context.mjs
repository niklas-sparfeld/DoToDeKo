#!/usr/bin/env node
// Read-only navigation for sources, symbols, tests and the development index.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  analyzeJavaScript, findDeclarations, findIndexRowsForFeature, listProjectFiles,
  loadDevelopmentIndex, lookupTestsForPath, outlineDeclarations, readProject,
  repoPath, resolveProjectPath, worldDetails,
} from './lib.mjs'

const HELP = `Usage: node tools/context.mjs <command> [arguments]

Read-only lookups over project sources, tests, configuration and docs.
Vendor files, secrets, generated baselines/reports and runtime data are skipped.

Commands:
  outline <file> [--limit N] [--full]
      Show file line ranges for functions (including nested ones) and top-level declarations.
  symbol <name> [file] [--lines N] [--full]
      Show one declaration with numbered source lines. Duplicate matches are reported.
  refs <name> [--file <path>] [--limit N] [--full] [-i]
      List live references. Default limit 100; truncation is always explicit.
  world <id> [--limit N]
      Show config, index rows, inferred source references and focused tests for a world.
  feature <name>
      Find development index rows and their focused checks.
  tests <path>
      Resolve focused tests from the development index and live test imports.

Options:
  --limit N   Limit outline entries, ref matches or inferred world references.
  --lines N   Limit numbered source lines printed by symbol (default 120).
  --full      Disable the selected command's output limit.
  --help      Show this help.
`

process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0)
  throw error
})

function fail(message, code = 2) {
  process.stderr.write(message + (message.endsWith('\n') ? '' : '\n'))
  process.exitCode = code
}

function parseNumber(value, option) {
  if (!/^\d+$/.test(String(value ?? '')) || Number(value) < 1) {
    throw new Error(`${option} expects a positive integer`)
  }
  return Number(value)
}

function readSourceFile(input) {
  const direct = isAbsolute(input) ? input : resolveProjectPath(input)?.abs
  const abs = direct && existsSync(direct) ? direct : null
  if (!abs) return null
  if (statSync(abs).isDirectory()) return { error: `${input} is a directory` }
  const rel = repoPath(abs)
  if (!listProjectFiles().includes(rel)) return { error: 'Not a searchable project file: ' + input }
  return { rel, text: readFileSync(abs, 'utf8') }
}

function parseOptions(args, allowed) {
  const positional = []
  const options = {}
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (!arg.startsWith('-') || arg === '-') { positional.push(arg); continue }
    if (arg === '--help' || arg === '-h') { options.help = true; continue }
    if (arg === '--full') { options.full = true; continue }
    if (arg === '-i' || arg === '--ignore-case') { options.ignoreCase = true; continue }
    if (!allowed.includes(arg)) throw new Error('Unknown option: ' + arg)
    const value = args[++i]
    if (value === undefined) throw new Error(`${arg} expects a value`)
    if (arg === '--limit' || arg === '--lines') options[arg === '--limit' ? 'limit' : 'lines'] = parseNumber(value, arg)
    else if (arg === '--file') options.file = value
    else options[arg.slice(2)] = value
  }
  return { positional, options }
}

function formatRange(item) {
  return item.uncertain ? `${item.startLine}-?` : `${item.startLine}-${item.endLine}`
}

function printNumbered(lines, startLine, endLine, { limit, full, label }) {
  const total = endLine - startLine + 1
  const max = full ? total : Math.min(limit, total)
  const width = String(endLine).length
  for (let offset = 0; offset < max; offset++) {
    const lineNo = startLine + offset
    const text = lines[lineNo - 1] ?? ''
    const shown = text.length > 400 && !full
      ? text.slice(0, 400) + ' … [line truncated; use --full]'
      : text
    process.stdout.write(`${String(lineNo).padStart(width)}: ${shown}\n`)
  }
  if (max < total) {
    const firstOmitted = startLine + max
    process.stdout.write(`... truncated: ${label} lines ${firstOmitted}-${endLine} omitted; ` +
      `use --lines N or --full to expand (range ${startLine}-${endLine})\n`)
  }
}

function commandOutline(args) {
  const { positional, options } = parseOptions(args, ['--limit'])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length !== 1) throw new Error('outline expects one file path')
  const file = readSourceFile(positional[0])
  if (!file) { fail(`Unknown file: ${positional[0]}`, 1); return }
  if (file.error) { fail(file.error, 2); return }
  if (!/\.(?:js|mjs|cjs)$/i.test(file.rel)) throw new Error('outline supports .js, .mjs and .cjs files')
  const all = outlineDeclarations(file.rel, file.text)
  const limit = options.full ? Infinity : (options.limit ?? 200)
  const shown = all.slice(0, limit)
  process.stdout.write(`${file.rel} (${all.length} declarations, ${file.text.split(/\r?\n/).length} lines)\n`)
  for (const item of shown) {
    const indent = '  '.repeat(item.indent ?? 0)
    process.stdout.write(`${indent}${formatRange(item)} ${item.kind} ${item.name}` +
      `${item.uncertain ? ' [uncertain boundary]' : ''}\n`)
  }
  if (shown.length < all.length) {
    process.stdout.write(`... truncated: showing ${shown.length} of ${all.length} declarations; ` +
      'use --limit N or --full to expand\n')
  }
}

function commandSymbol(args) {
  const { positional, options } = parseOptions(args, ['--lines', '--limit'])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length < 1 || positional.length > 2) throw new Error('symbol expects a name and optional file')
  const [name, fileArg] = positional
  let matches
  if (fileArg) {
    const file = readSourceFile(fileArg)
    if (!file) { fail(`Unknown file: ${fileArg}`, 1); return }
    if (file.error) { fail(file.error, 2); return }
    if (!/\.(?:js|mjs|cjs)$/i.test(file.rel)) throw new Error('symbol supports .js, .mjs and .cjs files')
    const analysisText = file.text
    const analysis = analyzeJavaScript(analysisText, file.rel)
    matches = analysis.declarations.filter((item) => item.name === name)
      .map((item) => ({ ...item, text: analysisText, analysis }))
  } else {
    matches = findDeclarations(name)
  }
  if (!matches.length) {
    fail(`No declaration named "${name}" found${fileArg ? ' in ' + fileArg : ''}.\n` +
      `Try: node tools/context.mjs refs ${name}`, 1)
    return
  }
  if (matches.length > 1) {
    const shown = matches.slice(0, options.full ? matches.length : (options.limit ?? 100))
    process.stdout.write(`ambiguous: ${matches.length} declarations named "${name}"\n`)
    for (const item of shown) {
      process.stdout.write(`  ${item.file}:${formatRange(item)} ${item.kind} ${item.name}` +
        `${item.uncertain ? ' [uncertain boundary]' : ''}\n`)
    }
    if (shown.length < matches.length) {
      process.stdout.write(`... truncated: showing ${shown.length} of ${matches.length} matches; ` +
        'use a file argument or --limit N to narrow\n')
    }
    process.stdout.write(`Use \`node tools/context.mjs symbol ${name} <file>\` or \`refs ${name}\` to narrow.\n`)
    process.exitCode = 1
    return
  }
  const item = matches[0]
  const lines = item.text.split(/\r?\n/)
  const limit = options.full ? Infinity : (options.lines ?? 120)
  if (item.uncertain) {
    const start = Math.max(1, item.startLine - 1)
    const boundedEnd = Math.min(lines.length, item.startLine + (options.full ? lines.length : limit) - 1)
    process.stdout.write(`${item.file}:${item.startLine}-? ${item.kind} ${item.name} [uncertain boundary; numbered context]\n`)
    printNumbered(lines, start, boundedEnd, {
      limit: boundedEnd - start + 1, full: true, label: 'uncertain context',
    })
    if (boundedEnd < lines.length) {
      process.stdout.write(`... context stops at line ${boundedEnd} of ${lines.length}; ` +
        'use --lines N or --full to expand\n')
    }
    return
  }
  process.stdout.write(`${item.file}:${item.startLine}-${item.endLine} ${item.kind} ${item.name}\n`)
  printNumbered(lines, item.startLine, item.endLine, { limit, full: options.full, label: 'symbol' })
}

function commandRefs(args) {
  const { positional, options } = parseOptions(args, ['--file', '--limit'])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length < 1 || positional.length > 2) throw new Error('refs expects a name and optional file')
  const name = positional[0]
  const scopeArg = options.file ?? positional[1]
  let files = listProjectFiles({ includeDocs: true, includeTests: true })
  if (scopeArg) {
    const resolved = resolveProjectPath(scopeArg)
    if (!resolved?.exists) { fail(`Unknown file or directory: ${scopeArg}`, 1); return }
    if (statSync(resolved.abs).isDirectory()) {
      const prefix = resolved.rel.replace(/\/?$/, '/')
      files = files.filter((rel) => rel.startsWith(prefix))
    } else {
      files = files.filter((rel) => rel === resolved.rel)
    }
    if (!files.length) { fail(`No searchable project files under ${scopeArg}`, 1); return }
  }
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const flags = options.ignoreCase ? 'gi' : 'g'
  const pattern = /^[A-Za-z_$][\w$]*$/.test(name)
    ? new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`, flags)
    : new RegExp(escaped, flags)
  const matches = []
  const matchingFiles = new Set()
  for (const rel of files) {
    const text = readProject(rel)
    const lines = text.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      pattern.lastIndex = 0
      const line = lines[i].trim()
      const match = pattern.exec(line)
      if (!match) continue
      let snippet = line
      if (!options.full && line.length > 240) {
        // Minified configuration often has the entire catalog on one line.
        const start = Math.max(0, Math.min(match.index - 80, line.length - 240))
        const end = Math.max(start + 240, match.index + match[0].length)
        snippet = (start ? '… ' : '') + line.slice(start, end) +
          (end < line.length ? ' …' : '') + ' [line truncated; use --full]'
      }
      matches.push({ file: rel, line: i + 1, text: snippet })
      matchingFiles.add(rel)
    }
  }
  if (!matches.length) {
    fail(`No references to "${name}" in searched project files.`, 1)
    return
  }
  const limit = options.full ? Infinity : (options.limit ?? 100)
  const shown = matches.slice(0, limit)
  process.stdout.write(`refs "${name}": ${matches.length} matching lines in ${matchingFiles.size} files\n`)
  for (const item of shown) {
    process.stdout.write(`${item.file}:${item.line}: ${item.text}\n`)
  }
  if (shown.length < matches.length) {
    process.stdout.write(`... truncated: showing ${shown.length} of ${matches.length} matching lines; ` +
      'narrow with --file <path> or expand with --limit N / --full\n')
  }
}

function printIndexRow(row) {
  process.stdout.write(`  index row: ${row.heading} (docs/development.md:${row.line})\n`)
  const sources = row.start.paths.length ? row.start.paths.join(', ') : row.start.tokens.join(', ')
  const related = row.related.paths.length ? row.related.paths.join(', ') : row.related.tokens.join(', ')
  if (sources) process.stdout.write(`    sources: ${sources}\n`)
  if (related) process.stdout.write(`    related: ${related}\n`)
  if (row.tests.length) process.stdout.write(`    focused tests: ${row.tests.join(', ')}\n`)
}

function commandWorld(args) {
  const { positional, options } = parseOptions(args, ['--limit'])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length !== 1) throw new Error('world expects one world id or name')
  const details = worldDetails(positional[0])
  if (!details.world) {
    fail(`Unknown world "${positional[0]}". Known ids: ` +
      details.worlds.map((world) => world.id).join(', '), 1)
    return
  }
  const { world, rows, directTests, sourceRefs, inferredTests } = details
  process.stdout.write(`World ${world.id} — ${world.name}\n`)
  process.stdout.write(`  config: config/worlds.json (act ${world.act}, world ${world.world}, ` +
    `depth ${world.depth}, area ${world.area}, progressionIndex ${world.progressionIndex}, ` +
    `blueprint ${world.blueprint ? 'yes' : 'no'}` +
    `${(world.aliases ?? []).length ? ', aliases ' + world.aliases.join(', ') : ''})\n`)
  if (rows.length) {
    for (const row of rows) printIndexRow(row)
  } else {
    process.stdout.write('  index rows: none matched (inferred relationships only)\n')
  }
  if (directTests.length) process.stdout.write(`  focused tests (index): ${directTests.join(', ')}\n`)
  const limit = options.full ? Infinity : (options.limit ?? 20)
  if (sourceRefs.length) {
    const shown = sourceRefs.slice(0, limit)
    const list = shown.map((item) => `${item.file}(${item.count})`).join(', ')
    process.stdout.write(`  inferred source refs (${sourceRefs.length} files): ${list}` +
      `${shown.length < sourceRefs.length ? `; truncated, showing ${shown.length} (use --limit N or --full)` : ''}\n`)
  }
  if (inferredTests.length) {
    const shown = inferredTests.slice(0, limit)
    process.stdout.write(`  inferred tests (${inferredTests.length}): ` +
      shown.map((item) => item.file).join(', ') +
      `${shown.length < inferredTests.length ? `; truncated, showing ${shown.length} (use --limit N or --full)` : ''}\n`)
  }
  if (!directTests.length && !inferredTests.length) process.stdout.write('  focused tests: none mapped\n')
}

function commandFeature(args) {
  const { positional, options } = parseOptions(args, ['--limit'])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length < 1) throw new Error('feature expects a name')
  const query = positional.join(' ')
  const rows = findIndexRowsForFeature(query)
  if (!rows.length) {
    const available = loadDevelopmentIndex().map((row) => row.heading)
    fail(`No development index feature matches "${query}".\n` +
      `Known rows: ${available.join('; ')}\n` +
      'Try a shorter word, or `node tools/context.mjs refs <name>`.', 1)
    return
  }
  const limit = options.full ? Infinity : (options.limit ?? 5)
  const shown = rows.slice(0, limit)
  process.stdout.write(`Feature "${query}": ${rows.length} matching development index row(s)\n`)
  for (const row of shown) printIndexRow(row)
  if (shown.length < rows.length) {
    process.stdout.write(`... truncated: showing ${shown.length} of ${rows.length} rows; use --limit N or --full to expand\n`)
  }
}

function commandTests(args) {
  const { positional, options } = parseOptions(args, [])
  if (options.help) { process.stdout.write(HELP); return }
  if (positional.length !== 1) throw new Error('tests expects one path or test name')
  const result = lookupTestsForPath(positional[0])
  if (!result.exists) {
    fail(`Unknown path "${positional[0]}". No project file or test matched it.`, 1)
    return
  }
  if (!result.tests.length) {
    fail(`No mapped tests for ${result.target}.`, 1)
    return
  }
  process.stdout.write(`Tests for ${result.target} (${result.tests.length}):\n`)
  for (const item of result.direct) {
    process.stdout.write(`  ${item.file} — ${item.reason}\n`)
  }
  for (const item of result.inferred) {
    process.stdout.write(`  ${item.file} — inferred: ${item.reason}\n`)
  }
}

function main() {
  const [command, ...args] = process.argv.slice(2)
  if (!command || command === '--help' || command === '-h') {
    process.stdout.write(HELP)
    return
  }
  try {
    if (command === 'outline') commandOutline(args)
    else if (command === 'symbol') commandSymbol(args)
    else if (command === 'refs') commandRefs(args)
    else if (command === 'world') commandWorld(args)
    else if (command === 'feature') commandFeature(args)
    else if (command === 'tests') commandTests(args)
    else { fail(`Unknown command: ${command}\n\n${HELP}`, 2) }
  } catch (error) {
    fail('context: ' + error.message, 2)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main()
