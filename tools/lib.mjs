// Shared read-only helpers for the repository's navigation and check tools.
// Keep this dependency-free: Node's standard library only, no parser package.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const toPosix = (value) => value.split(sep).join('/')
export const repoPath = (abs) => {
  const rel = relative(ROOT, abs)
  return rel && !rel.startsWith('..') && !rel.startsWith(sep) ? toPosix(rel) : toPosix(abs)
}

const SKIP_DIRS = new Set(['public/vendor', 'public/audio', 'node_modules'])
const TEXT_EXT = new Set([
  '.js', '.mjs', '.cjs', '.json', '.md', '.css', '.html', '.sh', '.py',
  '.yaml', '.yml', '.service', '.txt', '.conf',
])
const SPECIAL_FILES = new Set(['Caddyfile', 'bramble-deploy', 'bramblewatch-sync'])
const SKIP_FILE = (rel, name) => {
  if (name.startsWith('.')) return true
  if (/(?:^|[-_.])baseline(?:[-_.]|\.json$)/i.test(name) && name.endsWith('.json')) return true
  if (/\.(?:bak|tmp|pid|log|out)$/i.test(name)) return true
  if (/report.*\.json$/i.test(name)) return true
  if (rel.startsWith('public/audio/')) return true
  return false
}

function walkProject(dir, out) {
  for (const entry of readdirSync(join(ROOT, dir || '.'), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue
    const rel = toPosix(join(dir, entry.name))
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(rel) || SKIP_DIRS.has(entry.name)) continue
      walkProject(rel, out)
      continue
    }
    if (!entry.isFile()) continue
    const ext = extname(entry.name).toLowerCase()
    if (!TEXT_EXT.has(ext) && !SPECIAL_FILES.has(entry.name)) continue
    if (SKIP_FILE(rel, entry.name)) continue
    out.push(rel)
  }
}

export function listProjectFiles({ includeDocs = true, includeTests = true, includeTools = true } = {}) {
  const all = []
  walkProject('', all)
  return all.filter((rel) => {
    if (!includeDocs && (rel.startsWith('docs/') || rel.endsWith('.md'))) return false
    if (!includeTests && (rel.startsWith('tests/') || rel.endsWith('.test.mjs'))) return false
    if (!includeTools && rel.startsWith('tools/')) return false
    return true
  }).sort()
}

export function readProject(rel) {
  return readFileSync(join(ROOT, rel), 'utf8')
}

export function rootTestFiles() {
  return readdirSync(ROOT)
    .filter((name) => name.endsWith('.test.mjs') && existsSync(join(ROOT, name)))
    .sort()
}

export function normalizeWords(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function inputPath(value) {
  if (!value) return null
  const guesses = []
  if (resolve(value) && !value.includes('\0')) guesses.push(resolve(value))
  guesses.push(resolve(ROOT, value))
  for (const guess of guesses) {
    if (existsSync(guess)) return { abs: guess, rel: repoPath(guess), exists: true }
  }
  const rel = value.replace(/^\.\//, '').replace(/\\/g, '/')
  return { abs: resolve(ROOT, rel), rel, exists: false }
}

export function resolveProjectPath(value) {
  const hit = inputPath(value)
  if (hit?.exists) return hit
  if (!value) return null
  const clean = value.replace(/^\.\//, '').replace(/\\/g, '/')
  const candidates = [
    clean,
    'public/' + clean,
    'public/' + clean.replace(/\.js$/, '') + '.js',
    'config/' + clean,
    clean.endsWith('.mjs') ? clean : clean + '.test.mjs',
  ]
  for (const candidate of candidates) {
    if (existsSync(join(ROOT, candidate))) {
      return { abs: join(ROOT, candidate), rel: candidate, exists: true }
    }
  }
  return { ...hit, exists: false }
}

// ---------- JavaScript outline and symbol lookup (deliberately small) ----------

const REGEX_AFTER_WORD = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of',
  'yield', 'await', 'else', 'do', 'new',
])

function blank(out, start, end, keepNewlines = true) {
  for (let i = start; i < end; i++) {
    if (keepNewlines && (out[i] === '\n' || out[i] === '\r')) continue
    out[i] = ' '
  }
}

function skipQuoted(src, start, quote) {
  let i = start + 1
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') { i += 2; continue }
    if (c === quote) return i + 1
    if (quote !== '`' && (c === '\n' || c === '\r')) return i
    i++
  }
  return src.length
}

function skipTemplate(src, start) {
  let i = start + 1
  while (i < src.length) {
    const c = src[i]
    if (c === '\\') { i += 2; continue }
    if (c === '`') return i + 1
    if (c === '$' && src[i + 1] === '{') {
      let depth = 1
      i += 2
      while (i < src.length && depth > 0) {
        const ch = src[i]
        if (ch === '\\') { i += 2; continue }
        if (ch === "'" || ch === '"') { i = skipQuoted(src, i, ch); continue }
        if (ch === '`') { i = skipTemplate(src, i); continue }
        if (ch === '/' && src[i + 1] === '/') {
          i += 2
          while (i < src.length && src[i] !== '\n') i++
          continue
        }
        if (ch === '/' && src[i + 1] === '*') {
          i += 2
          const close = src.indexOf('*/', i)
          i = close < 0 ? src.length : close + 2
          continue
        }
        if (ch === '{') depth++
        else if (ch === '}') depth--
        i++
      }
      continue
    }
    i++
  }
  return src.length
}

// Replace comments, strings, templates and regex bodies with spaces while
// keeping one sentinel at both ends of each literal. Newlines inside literals
// disappear from the mask so expression scans do not mistake them for ASI.
// Indexes stay aligned with the original source for line lookup.
export function maskJavaScript(src) {
  const out = src.split('')
  const n = src.length
  let i = 0
  let prevSig = ''
  let prevWord = ''
  const canStartRegex = () => {
    if (!prevSig) return true
    if (/[A-Za-z0-9_$]/.test(prevSig)) return REGEX_AFTER_WORD.has(prevWord)
    return /[([{,:;=!?&|+\-*%^~<>]/.test(prevSig)
  }
  const literal = (start, end) => {
    if (end <= start) return
    blank(out, start, end, false)
    out[start] = 'S'
    if (end - 1 > start) out[end - 1] = 'S'
  }
  while (i < n) {
    const c = src[i]
    if (c === '/' && src[i + 1] === '/') {
      let j = i + 2
      while (j < n && src[j] !== '\n') j++
      blank(out, i, j, true)
      i = j
      continue
    }
    if (c === '/' && src[i + 1] === '*') {
      const close = src.indexOf('*/', i + 2)
      const end = close < 0 ? n : close + 2
      blank(out, i, end, true)
      i = end
      continue
    }
    if (c === "'" || c === '"') {
      const end = skipQuoted(src, i, c)
      literal(i, end)
      i = end
      prevSig = 'S'
      prevWord = ''
      continue
    }
    if (c === '`') {
      const end = skipTemplate(src, i)
      literal(i, end)
      i = end
      prevSig = 'S'
      prevWord = ''
      continue
    }
    if (c === '/' && canStartRegex()) {
      let j = i + 1
      let inClass = false
      let found = false
      while (j < n && src[j] !== '\n' && src[j] !== '\r') {
        const ch = src[j]
        if (ch === '\\') { j += 2; continue }
        if (ch === '[') inClass = true
        else if (ch === ']') inClass = false
        else if (ch === '/' && !inClass) { found = true; break }
        j++
      }
      if (found) {
        let end = j + 1
        while (end < n && /[a-z]/i.test(src[end])) end++
        literal(i, end)
        i = end
        prevSig = 'S'
        prevWord = ''
        continue
      }
    }
    if (/\s/.test(c)) { i++; continue }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1
      while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++
      prevWord = src.slice(i, j)
      prevSig = src[j - 1]
      i = j
      continue
    }
    prevSig = c
    prevWord = ''
    i++
  }
  return out.join('')
}

export function makeLineLookup(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return {
    lineAt(index) {
      let lo = 0, hi = starts.length - 1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (starts[mid] <= index) lo = mid + 1
        else hi = mid - 1
      }
      return Math.max(1, hi + 1)
    },
    lines: text.split(/\r?\n/),
  }
}

function pairMaps(masked) {
  const pairs = new Map()
  const stack = []
  const openFor = { ')': '(', ']': '[', '}': '{' }
  for (let i = 0; i < masked.length; i++) {
    const c = masked[i]
    if (c === '(' || c === '[' || c === '{') stack.push(i)
    else if (openFor[c]) {
      for (let k = stack.length - 1; k >= 0; k--) {
        if (masked[stack[k]] === openFor[c]) {
          const open = stack[k]
          stack.length = k
          pairs.set(open, i)
          pairs.set(i, open)
          break
        }
      }
    }
  }
  return pairs
}

function nextNonSpace(masked, index) {
  let j = index
  while (j < masked.length && /\s/.test(masked[j])) j++
  return j
}

function wordBefore(masked, endExclusive) {
  let j = endExclusive - 1
  while (j >= 0 && /\s/.test(masked[j])) j--
  if (j < 0 || !/[A-Za-z0-9_$]/.test(masked[j])) return ''
  let start = j
  while (start > 0 && /[A-Za-z0-9_$]/.test(masked[start - 1])) start--
  return masked.slice(start, j + 1)
}

const CONTINUE_AFTER = new Set(['=', '+', '-', '*', '/', '%', '&', '|', '^', '~', '!', '<', '>', '?', ',', ':', '.'])
const CONTINUE_BEFORE = new Set(['.', '?', ':', ',', '+', '-', '*', '/', '%', '&', '|', '^', '=', '<', '>'])
const CONTINUE_WORDS = new Set([
  'return', 'throw', 'case', 'delete', 'void', 'typeof', 'instanceof', 'in', 'of',
  'yield', 'await', 'else', 'do', 'new', 'function', 'class', 'extends',
])

function continuesLine(masked, lastSig, nextIdx) {
  if (lastSig < 0) return false
  const prev = masked[lastSig]
  if (CONTINUE_AFTER.has(prev)) return true
  if (prev === '>' && masked.slice(Math.max(0, lastSig - 1), lastSig + 1) === '=>') return true
  if (CONTINUE_WORDS.has(wordBefore(masked, lastSig + 1))) return true
  if (nextIdx >= masked.length) return false
  const next = masked[nextIdx]
  if (CONTINUE_BEFORE.has(next)) return true
  if (next === ')' || next === ']' || next === '}') return false
  const rest = masked.slice(nextIdx)
  if (/^(?:instanceof|in|of)\b/.test(rest)) return true
  return false
}

function initializerEnd(masked, start) {
  let i = start
  while (i < masked.length && /\s/.test(masked[i])) i++
  let paren = 0, bracket = 0, brace = 0
  let lastSig = -1
  for (; i < masked.length; i++) {
    const c = masked[i]
    if (c === '\n' || c === '\r') {
      if (paren === 0 && bracket === 0 && brace === 0) {
        const next = nextNonSpace(masked, i)
        if (!continuesLine(masked, lastSig, next)) {
          return { end: lastSig < 0 ? start : lastSig + 1, uncertain: lastSig < 0 }
        }
      }
      continue
    }
    if (c === ' ' || c === '\t') continue
    if (c === '(') paren++
    else if (c === ')') { paren--; if (paren < 0) return { end: lastSig + 1, uncertain: true } }
    else if (c === '[') bracket++
    else if (c === ']') { bracket--; if (bracket < 0) return { end: lastSig + 1, uncertain: true } }
    else if (c === '{') brace++
    else if (c === '}') { brace--; if (brace < 0) return { end: lastSig + 1, uncertain: true } }
    else if (c === ';' && paren === 0 && bracket === 0 && brace === 0) {
      return { end: lastSig < 0 ? start : lastSig + 1, uncertain: false }
    }
    lastSig = i
  }
  return { end: lastSig < 0 ? start : lastSig + 1, uncertain: paren !== 0 || bracket !== 0 || brace !== 0 }
}

export function analyzeJavaScript(text, rel = '<source>') {
  const masked = maskJavaScript(text)
  const lookup = makeLineLookup(text)
  const pairs = pairMaps(masked)
  const depths = new Uint16Array(masked.length + 1)
  let depth = 0
  for (let i = 0; i < masked.length; i++) {
    depths[i] = depth
    if (masked[i] === '{') depth++
    else if (masked[i] === '}') depth = Math.max(0, depth - 1)
  }
  depths[masked.length] = depth
  const declarations = []
  const add = (item) => declarations.push({ file: rel, ...item })

  const fnRe = /(?<![\w$.])(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/g
  for (const match of masked.matchAll(fnRe)) {
    const name = match[1]
    const openParen = match.index + match[0].lastIndexOf('(')
    const closeParen = pairs.get(openParen)
    const startIndex = match.index
    const startLine = lookup.lineAt(startIndex)
    if (closeParen == null) {
      add({ name, kind: 'function', startIndex, endIndex: startIndex + match[0].length, startLine, endLine: startLine, uncertain: true, depth: depths[startIndex] })
      continue
    }
    const openBrace = nextNonSpace(masked, closeParen + 1)
    if (masked[openBrace] !== '{' || pairs.get(openBrace) == null) {
      add({ name, kind: 'function', startIndex, endIndex: closeParen + 1, startLine, endLine: lookup.lineAt(closeParen), uncertain: true, depth: depths[startIndex] })
      continue
    }
    const endIndex = pairs.get(openBrace) + 1
    add({ name, kind: 'function', startIndex, endIndex, startLine, endLine: lookup.lineAt(endIndex - 1), uncertain: false, depth: depths[startIndex] })
  }

  const varRe = /(?<![\w$.])(export\s+)?(const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g
  for (const match of masked.matchAll(varRe)) {
    const name = match[3]
    const startIndex = match.index
    const startLine = lookup.lineAt(startIndex)
    const equals = startIndex + match[0].length - 1
    const result = initializerEnd(masked, equals + 1)
    const endIndex = Math.max(startIndex + match[0].length, result.end)
    add({
      name, kind: match[2], startIndex, endIndex,
      startLine, endLine: lookup.lineAt(Math.max(startIndex, endIndex - 1)),
      uncertain: result.uncertain, depth: depths[startIndex],
    })
  }

  const classRe = /(?<![\w$.])(?:export\s+(?:default\s+)?)?class\s+([A-Za-z_$][\w$]*)/g
  for (const match of masked.matchAll(classRe)) {
    const name = match[1]
    const startIndex = match.index
    const startLine = lookup.lineAt(startIndex)
    const openBrace = nextNonSpace(masked, startIndex + match[0].length)
    const closeBrace = masked[openBrace] === '{' ? pairs.get(openBrace) : null
    if (closeBrace == null) {
      add({ name, kind: 'class', startIndex, endIndex: startIndex + match[0].length, startLine, endLine: startLine, uncertain: true, depth: depths[startIndex] })
    } else {
      const endIndex = closeBrace + 1
      add({ name, kind: 'class', startIndex, endIndex, startLine, endLine: lookup.lineAt(endIndex - 1), uncertain: false, depth: depths[startIndex] })
    }
  }

  declarations.sort((a, b) => a.startIndex - b.startIndex || b.endIndex - a.endIndex)
  const stack = []
  const byStart = declarations.slice().sort((a, b) => a.startIndex - b.startIndex || b.endIndex - a.endIndex)
  for (const item of byStart) {
    while (stack.length && stack[stack.length - 1].endIndex <= item.startIndex) stack.pop()
    const parent = stack.findLast((candidate) => candidate.endIndex >= item.endIndex)
    item.parent = parent ?? null
    item.nesting = parent ? (parent.nesting ?? 0) + 1 : 0
    if (item.kind === 'function' || item.kind === 'class' || (item.kind === 'const' && !item.uncertain)) {
      // A top-level expression usually ends before the next declaration. Only
      // push ranges that actually enclose later declarations.
      stack.push(item)
    }
  }
  return { masked, lookup, declarations }
}

export function outlineDeclarations(rel, text) {
  const analysis = analyzeJavaScript(text, rel)
  return analysis.declarations
    .filter((item) => item.kind === 'function' || item.depth === 0)
    .map((item) => ({
      ...item,
      indent: Math.max(0, item.nesting ?? 0),
    }))
}

export function findDeclarations(name) {
  const files = listProjectFiles({ includeDocs: false })
    .filter((rel) => /\.(?:js|mjs|cjs)$/.test(rel))
  const found = []
  for (const rel of files) {
    const text = readProject(rel)
    const analysis = analyzeJavaScript(text, rel)
    for (const item of analysis.declarations) if (item.name === name) found.push({ ...item, text, analysis })
  }
  return found
}

export function symbolInFile(name, file) {
  const text = readProject(file)
  const analysis = analyzeJavaScript(text, file)
  return analysis.declarations.filter((item) => item.name === name).map((item) => ({ ...item, text, analysis }))
}

// ---------- Development index lookups ----------

function stripMarkdown(value) {
  return value
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractCell(cell) {
  const tokens = []
  const paths = []
  const labels = []
  const addPath = (abs) => {
    if (!existsSync(abs)) return
    const rel = repoPath(abs)
    if (!paths.includes(rel)) paths.push(rel)
  }
  let rest = cell
  for (const match of cell.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const target = match[2].split('#')[0]
    if (target && !/^[a-z]+:/i.test(target)) {
      const abs = resolve(ROOT, 'docs', target)
      addPath(abs)
      labels.push(match[1].trim())
    }
  }
  rest = rest.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
  for (const match of rest.matchAll(/`([^`]+)`/g)) {
    const token = match[1].trim()
    if (token) tokens.push(token)
  }
  rest = rest.replace(/`([^`]+)`/g, ' ')
  for (const part of rest.split(',')) {
    const token = part.trim()
    if (!token) continue
    // Only single-token list entries are source names; prose such as
    // "German copy in" is a label for the linked path in the same cell.
    if (/^[A-Za-z0-9_./-]+$/.test(token)) tokens.push(token)
  }
  for (const token of tokens) {
    const clean = token.replace(/\/$/, '')
    const pathLike = token.endsWith('/') || token.includes('/') || /\.[a-z0-9]+$/i.test(token)
    const candidates = pathLike
      ? [resolve(ROOT, token)]
      : [resolve(ROOT, 'public', clean + '.js'), resolve(ROOT, token)]
    for (const candidate of candidates) {
      if (existsSync(candidate)) { addPath(candidate); break }
    }
  }
  return {
    raw: cell.trim(),
    tokens: [...new Set(tokens)],
    labels: [...new Set(labels)],
    paths,
  }
}

function expandTestToken(token) {
  const clean = token.trim().replace(/^`|`$/g, '')
  if (!clean) return []
  if (clean.includes('*') || clean.includes('?')) {
    const re = new RegExp('^' + clean.replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*').replace(/\?/g, '.') + '$')
    return rootTestFiles().filter((file) => re.test(file))
  }
  if (clean.endsWith('.test.mjs')) {
    return existsSync(join(ROOT, clean)) ? [clean] : []
  }
  const name = clean.endsWith('.mjs') ? clean : clean + '.test.mjs'
  return existsSync(join(ROOT, name)) && name.endsWith('.test.mjs') ? [name] : []
}

let cachedIndex = null
export function loadDevelopmentIndex() {
  if (cachedIndex) return cachedIndex
  const text = readProject('docs/development.md')
  const lines = text.split(/\r?\n/)
  const rows = []
  let inTable = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\|\s*Change\s*\|/i.test(line)) { inTable = true; continue }
    if (!inTable) continue
    if (!line.startsWith('|')) {
      if (rows.length) break
      continue
    }
    if (/^\|\s*-+/.test(line)) continue
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim())
    if (cells.length < 4) continue
    const heading = stripMarkdown(cells[0])
    const start = extractCell(cells[1])
    const related = extractCell(cells[2])
    const testTokens = cells[3].split(',').map((item) => item.trim().replace(/^`|`$/g, '')).filter(Boolean)
    const tests = [...new Set(testTokens.flatMap(expandTestToken))].sort()
    const sourceText = normalizeWords([
      heading, cells[1], cells[2],
      ...start.paths.map((p) => basename(p)),
      ...related.paths.map((p) => basename(p)),
    ].join(' '))
    rows.push({
      heading,
      line: i + 1,
      start,
      related,
      testTokens,
      tests,
      paths: [...new Set([...start.paths, ...related.paths])],
      sourceText,
      text: normalizeWords([
        heading, cells[1], cells[2], cells[3],
        ...start.paths.map((p) => basename(p)),
        ...related.paths.map((p) => basename(p)),
      ].join(' ')),
    })
  }
  cachedIndex = rows
  return rows
}

export function findIndexRowsForFeature(query) {
  const rows = loadDevelopmentIndex()
  const q = normalizeWords(query)
  if (!q) return []
  const qTokens = q.split(' ').filter(Boolean)
  const scored = []
  for (const row of rows) {
    const heading = normalizeWords(row.heading)
    const words = row.text.split(' ').filter(Boolean)
    let score = 0
    if (heading === q) score += 100
    else if (heading.includes(q)) score += 60
    if (row.text.includes(q)) score += 30
    const every = qTokens.every((token) =>
      words.some((word) => word === token || (token.length >= 3 && word.startsWith(token))))
    if (!every) continue
    score += 20 + qTokens.length
    scored.push({ row, score })
  }
  return scored.sort((a, b) => b.score - a.score || a.row.line - b.row.line).map((item) => item.row)
}

export function loadWorlds() {
  try {
    const list = JSON.parse(readProject('config/worlds.json'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export function findWorld(query) {
  const worlds = loadWorlds()
  const q = normalizeWords(query)
  if (!q) return null
  const exact = worlds.find((world) =>
    normalizeWords(world.id) === q ||
    normalizeWords(world.name) === q ||
    (world.aliases ?? []).some((alias) => normalizeWords(alias) === q) ||
    String(world.world) === String(query).trim() ||
    `${world.act}:${world.world}` === String(query).trim())
  return exact ?? worlds.find((world) =>
    normalizeWords(world.id).includes(q) || normalizeWords(world.name).includes(q)) ?? null
}

function rowsMatchingNeedles(rows, needles) {
  const clean = needles.map(normalizeWords).filter((value) => value.length >= 3)
  return rows.filter((row) => clean.some((needle) => {
    const words = ' ' + row.sourceText + ' '
    if (words.includes(' ' + needle + ' ')) return true
    // Match word prefixes for aliases such as "watches" and "camp".
    return needle.split(' ').every((part) => row.sourceText.split(' ').some((word) =>
      word === part || (part.length >= 4 && word.startsWith(part))))
  }))
}

export function rowsForWorld(world) {
  const rows = loadDevelopmentIndex()
  const title = String(world.name ?? '').replace(/^The\s+/i, '')
  const primary = rowsMatchingNeedles(rows, [world.id, title])
  if (primary.length) return primary
  return rowsMatchingNeedles(rows, world.aliases ?? [])
}

function resolveImport(fromRel, specifier) {
  if (!specifier || !specifier.startsWith('.')) return null
  const base = resolve(ROOT, dirname(fromRel), specifier)
  const candidates = [base, base + '.js', base + '.mjs', base + '.json']
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return repoPath(candidate)
  }
  return null
}

export function testsReferencingPath(targetRel) {
  const matches = []
  for (const testFile of rootTestFiles()) {
    const text = readProject(testFile)
    let found = null
    for (const match of text.matchAll(/(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g)) {
      if (resolveImport(testFile, match[1]) === targetRel) { found = 'imports ' + targetRel; break }
    }
    if (!found) {
      const needles = [
        targetRel,
        './' + targetRel,
        '../' + targetRel,
        JSON.stringify(targetRel),
      ]
      if (needles.some((needle) => text.includes(needle))) found = 'references ' + targetRel
    }
    if (found) matches.push({ file: testFile, reason: found })
  }
  return matches
}

export function lookupTestsForPath(input) {
  const resolved = resolveProjectPath(input)
  if (!resolved?.exists) return { target: resolved?.rel ?? input, exists: false, direct: [], inferred: [], tests: [] }
  const rel = resolved.rel
  const isDir = statSync(resolved.abs).isDirectory()
  if (!isDir && rel.endsWith('.test.mjs')) {
    return {
      target: rel, exists: true, direct: [{ file: rel, reason: 'test file' }], inferred: [], tests: [rel],
    }
  }
  const rows = loadDevelopmentIndex()
  const rowMatches = rows.filter((row) => isDir
    ? row.paths.some((path) => path === rel.replace(/\/$/, '') || path.startsWith(rel.replace(/\/?$/, '/')))
    : row.paths.includes(rel))
  const directMap = new Map()
  for (const row of rowMatches) {
    for (const test of row.tests) {
      if (!directMap.has(test)) directMap.set(test, [])
      directMap.get(test).push(row.heading)
    }
  }
  const direct = [...directMap.entries()].map(([file, headings]) => ({
    file, reason: 'index: ' + headings.join('; '),
  }))
  const inferred = []
  if (!isDir) {
    for (const hit of testsReferencingPath(rel)) {
      if (!directMap.has(hit.file)) inferred.push(hit)
    }
  }
  const tests = [...new Set([...direct.map((item) => item.file), ...inferred.map((item) => item.file)])].sort()
  return { target: rel, exists: true, rows: rowMatches, direct, inferred, tests }
}

export function worldDetails(query) {
  const world = findWorld(query)
  if (!world) return { world: null, worlds: loadWorlds() }
  const rows = rowsForWorld(world)
  const directTests = new Set()
  for (const row of rows) for (const test of row.tests) directTests.add(test)
  const pattern = new RegExp(`(?<![A-Za-z0-9_$])${world.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_$])`)
  const sourceRefs = []
  for (const rel of listProjectFiles({ includeDocs: false, includeTests: false })) {
    if (!/\.(?:js|mjs|json)$/.test(rel)) continue
    if (rel === 'config/worlds.json') continue
    const text = readProject(rel)
    const count = (text.match(new RegExp(pattern.source, 'g')) ?? []).length
    if (count) sourceRefs.push({ file: rel, count })
  }
  const inferredTests = []
  for (const test of rootTestFiles()) {
    if (directTests.has(test)) continue
    const text = readProject(test)
    if (pattern.test(text) || text.includes(world.name)) inferredTests.push({ file: test, reason: 'references ' + world.id })
  }
  return {
    world,
    rows,
    directTests: [...directTests].sort(),
    sourceRefs,
    inferredTests,
    tests: directTests.size
      ? [...directTests].sort()
      : inferredTests.map((item) => item.file).sort(),
  }
}

export function lookupTestsForFeature(query) {
  const rows = findIndexRowsForFeature(query)
  const direct = []
  const seen = new Set()
  for (const row of rows) {
    for (const test of row.tests) {
      if (seen.has(test)) continue
      seen.add(test)
      direct.push({ file: test, reason: 'index: ' + row.heading })
    }
  }
  return { rows, direct, tests: direct.map((item) => item.file).sort() }
}
