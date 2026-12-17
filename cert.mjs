// Built-in HTTPS provisioning: public IPv4 detection, internet.bs A-record
// upkeep, and Let's Encrypt DNS-01 certificates using only Node built-ins.

import {
  createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, X509Certificate,
} from 'node:crypto'
import { readFileSync } from 'node:fs'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { isIP } from 'node:net'
import { Resolver, resolve4, resolve6, resolveNs, resolveTxt } from 'node:dns/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInternetBs, upsertAddressRecord } from './internetbs.mjs'

export const LETS_ENCRYPT = 'https://acme-v02.api.letsencrypt.org/directory'
export const LETS_ENCRYPT_STAGING = 'https://acme-staging-v02.api.letsencrypt.org/directory'
const defaultEnvFile = fileURLToPath(new URL('.env', import.meta.url))
const defaultCertsDir = fileURLToPath(new URL('.certs', import.meta.url))
const DAY_MS = 24 * 60 * 60 * 1000

export class AcmeError extends Error {
  constructor(message, problem) {
    super(message)
    this.name = 'AcmeError'
    this.problem = problem
  }
}

// ---------- environment and config ----------

export function parseEnv(text) {
  const values = {}
  for (const rawLine of String(text).split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('export ')) line = line.slice(7).trim()
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue
    let value = line.slice(eq + 1).trim()
    if (value.length >= 2 &&
        ((value[0] === '"' && value.at(-1) === '"') || (value[0] === "'" && value.at(-1) === "'")))
      value = value.slice(1, -1)
    values[key] = value
  }
  return values
}

export function loadEnvFile(file = defaultEnvFile, env = process.env) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw error
  }
  const parsed = parseEnv(text)
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined) env[key] = value
  }
  return parsed
}

const NAME_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/

export function normalizeHost(value) {
  const host = String(value ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (!NAME_RE.test(host)) throw new Error('Invalid hostname: ' + JSON.stringify(value ?? ''))
  return host
}

function positiveInt(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback
}

// ---------- tiny DER encoder for PKCS#10 (ECDSA P-256) ----------

function derLength(length) {
  if (length < 0x80) return Buffer.from([length])
  const bytes = []
  for (let n = length; n > 0; n = Math.floor(n / 256)) bytes.unshift(n & 0xff)
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

function der(tag, ...parts) {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body])
}

const derSequence = (...parts) => der(0x30, ...parts)
const derSet = (...parts) => der(0x31, ...parts)
const derOctet = data => der(0x04, data)
const derUtf8 = text => der(0x0c, Buffer.from(text, 'utf8'))
const derBitString = data => der(0x03, Buffer.concat([Buffer.from([0]), data]))

function derInteger(value) {
  const bytes = []
  let n = value
  do {
    bytes.unshift(n & 0xff)
    n = Math.floor(n / 256)
  } while (n > 0)
  if (bytes[0] & 0x80) bytes.unshift(0)
  return der(0x02, Buffer.from(bytes))
}

function derOid(dotted) {
  const parts = dotted.split('.').map(Number)
  const bytes = [parts[0] * 40 + parts[1]]
  for (const part of parts.slice(2)) {
    const group = [part & 0x7f]
    for (let n = Math.floor(part / 128); n > 0; n = Math.floor(n / 128))
      group.unshift((n & 0x7f) | 0x80)
    bytes.push(...group)
  }
  return der(0x06, Buffer.from(bytes))
}

export function createCsr(host, privateKey) {
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
  const san = der(0x82, Buffer.from(host, 'ascii'))
  const extension = derSequence(derOid('2.5.29.17'), derOctet(derSequence(san)))
  const extensionRequest = derSequence(
    derOid('1.2.840.113549.1.9.14'),
    derSet(derSequence(extension)),
  )
  const attributes = der(0xa0, extensionRequest)
  const subject = derSequence(derSet(derSequence(derOid('2.5.4.3'), derUtf8(host))))
  const info = derSequence(derInteger(0), subject, spki, attributes)
  const algorithm = derSequence(derOid('1.2.840.10045.4.3.2'))
  const signature = sign('sha256', info, privateKey)
  return derSequence(info, algorithm, derBitString(signature))
}

// ---------- certificate storage ----------

function certPaths(certDir, host) {
  const dir = join(certDir, host)
  return {
    dir,
    key: join(dir, 'privkey.pem'),
    cert: join(dir, 'fullchain.pem'),
    meta: join(dir, 'meta.json'),
  }
}

async function ensurePrivateDir(dir) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await chmod(dir, 0o700)
}

async function atomicWrite(path, data, mode = 0o600) {
  const temp = `${path}.${randomBytes(6).toString('hex')}.tmp`
  await writeFile(temp, data, { mode })
  await rename(temp, path)
}

export function needsRenewal(notAfter, now = Date.now(), renewDays = 30) {
  const remaining = new Date(notAfter).getTime() - now
  return !Number.isFinite(remaining) || remaining <= renewDays * DAY_MS
}

export async function readStoredCertificate({ certDir, host, directoryUrl }) {
  const paths = certPaths(certDir, host)
  let key, cert, metaText
  try {
    ;[key, cert, metaText] = await Promise.all([
      readFile(paths.key, 'utf8'),
      readFile(paths.cert, 'utf8'),
      readFile(paths.meta, 'utf8'),
    ])
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
  try {
    const meta = JSON.parse(metaText)
    if (meta.host !== host || meta.directory !== directoryUrl) return null
    const leaf = new X509Certificate(cert)
    if (!leaf.checkHost(host)) return null
    if (!leaf.checkPrivateKey(createPrivateKey(key))) return null
    return {
      key,
      cert,
      meta,
      notBefore: new Date(leaf.validFrom),
      notAfter: new Date(leaf.validTo),
    }
  } catch {
    return null
  }
}

async function saveCertificate({ certDir, host, directoryUrl, key, cert, notAfter }) {
  const paths = certPaths(certDir, host)
  await ensurePrivateDir(paths.dir)
  await atomicWrite(paths.key, key, 0o600)
  await atomicWrite(paths.cert, cert, 0o644)
  await atomicWrite(paths.meta, JSON.stringify({
    host,
    directory: directoryUrl,
    notAfter: notAfter.toISOString(),
  }, null, 2) + '\n', 0o644)
}

async function loadOrCreateAccountKey(certDir) {
  await ensurePrivateDir(certDir)
  const path = join(certDir, 'account.key')
  let pem = null
  try {
    pem = await readFile(path, 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  if (pem !== null) return createPrivateKey(pem)
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  await atomicWrite(path, privateKey.export({ type: 'pkcs8', format: 'pem' }), 0o600)
  return privateKey
}

// ---------- public IPv4 lookup ----------

const IP_URLS = ['https://api.ipify.org', 'https://ipv4.icanhazip.com', 'https://ifconfig.me/ip']

export async function detectPublicIp({ env = process.env, fetchImpl = fetch, urls = IP_URLS } = {}) {
  if (env.BRAMBLEWATCH_PUBLIC_IP) {
    const fixed = env.BRAMBLEWATCH_PUBLIC_IP.trim()
    if (isIP(fixed) !== 4) throw new Error('BRAMBLEWATCH_PUBLIC_IP must be an IPv4 address')
    return fixed
  }
  let lastError
  for (const url of urls) {
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error('HTTP ' + response.status)
      const ip = (await response.text()).trim()
      if (isIP(ip) === 4) return ip
      throw new Error('response was not an IPv4 address')
    } catch (error) {
      lastError = error
    }
  }
  throw new Error('Could not detect public IPv4 address: ' + (lastError?.message ?? 'no lookup service'))
}

// ---------- DNS propagation check ----------

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function authoritativeServers(zone) {
  let names
  try {
    names = await resolveNs(zone)
  } catch {
    return []
  }
  const servers = new Set()
  for (const name of names) {
    const results = await Promise.allSettled([resolve4(name), resolve6(name)])
    for (const result of results) {
      if (result.status === 'fulfilled') for (const address of result.value) servers.add(address)
    }
  }
  return [...servers]
}

async function txtAt(server, name) {
  const resolver = new Resolver({ timeout: 3000, tries: 1 })
  resolver.setServers([server])
  const rows = await resolver.resolveTxt(name)
  return rows.map(parts => parts.join(''))
}

// Check the zone's authoritative servers directly (no negative caching), with
// a fallback to the system resolver for networks that block direct port 53.
export async function waitForTxt(name, value, {
  zone,
  timeoutMs = 120000,
  intervalMs = 3000,
  log = () => {},
} = {}) {
  const deadline = Date.now() + timeoutMs
  let servers = await authoritativeServers(zone)
  let lastReason = ''
  for (;;) {
    let found = false
    let answered = false
    if (servers.length) {
      const results = await Promise.allSettled(servers.map(server => txtAt(server, name)))
      let ok = true
      for (const result of results) {
        if (result.status === 'fulfilled') {
          answered = true
          if (!result.value.includes(value)) ok = false
        } else {
          lastReason = result.reason?.code || result.reason?.message || lastReason
        }
      }
      if (answered) found = ok
    }
    if (!found && !answered) {
      try {
        const rows = await resolveTxt(name)
        if (rows.map(parts => parts.join('')).includes(value)) found = true
      } catch (error) {
        lastReason = error.code || error.message
      }
    }
    if (found) return
    if (Date.now() >= deadline)
      throw new Error(`Timed out waiting for TXT ${name} to propagate` + (lastReason ? ` (${lastReason})` : ''))
    log(`Waiting for TXT ${name} to propagate…`)
    await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())))
  }
}

function createInternetBsDns({ api, zone, ttl = 300, check = waitForTxt, log, timeoutMs, intervalMs }) {
  return {
    addTxt: (name, value) => api.addRecord({ name, type: 'TXT', value, ttl }),
    removeTxt: (name, value) => api.removeRecord({ name, type: 'TXT', value }),
    waitTxt: (name, value) => check(name, value, {
      zone, log,
      ...(timeoutMs ? { timeoutMs } : {}),
      ...(intervalMs ? { intervalMs } : {}),
    }),
  }
}

// ---------- ACME v2 ----------

const b64url = value => Buffer.from(value).toString('base64url')

function jwkOf(key) {
  const jwk = createPublicKey(key).export({ format: 'jwk' })
  return { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }
}

function jwkThumbprint(jwk) {
  return createHash('sha256')
    .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
    .digest('base64url')
}

function signJws(privateKey, protectedHeader, payload) {
  const protected64 = b64url(JSON.stringify(protectedHeader))
  const payload64 = payload === null ? '' : b64url(JSON.stringify(payload))
  const data = Buffer.from(protected64 + '.' + payload64)
  const signature = sign('sha256', data, { key: privateKey, dsaEncoding: 'ieee-p1363' })
  return JSON.stringify({ protected: protected64, payload: payload64, signature: signature.toString('base64url') })
}

function createAcme({ directoryUrl, accountKey, fetchImpl = fetch, timeoutMs = 30000 }) {
  const accountJwk = jwkOf(accountKey)
  let directoryPromise = null
  let nonce = null
  let kid = null

  function getDirectory() {
    if (!directoryPromise) {
      directoryPromise = (async () => {
        let response
        try {
          response = await fetchImpl(directoryUrl, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(timeoutMs),
          })
        } catch (error) {
          throw new AcmeError('Could not reach ACME directory: ' + error.message)
        }
        if (!response.ok)
          throw new AcmeError(`ACME directory request failed (HTTP ${response.status})`)
        const fresh = response.headers.get('replay-nonce')
        if (fresh) nonce = fresh
        let directory
        try {
          directory = await response.json()
        } catch {
          throw new AcmeError('ACME directory did not return JSON')
        }
        for (const key of ['newNonce', 'newAccount', 'newOrder']) {
          if (!directory[key]) throw new AcmeError(`ACME directory is missing ${key}`)
        }
        return directory
      })()
    }
    return directoryPromise
  }

  async function freshNonce() {
    if (nonce) {
      const value = nonce
      nonce = null
      return value
    }
    const directory = await getDirectory()
    let response = await fetchImpl(directory.newNonce, {
      method: 'HEAD',
      signal: AbortSignal.timeout(timeoutMs),
    })
    let header = response.headers.get('replay-nonce')
    if (!header) {
      response = await fetchImpl(directory.newNonce, {
        method: 'GET',
        signal: AbortSignal.timeout(timeoutMs),
      })
      header = response.headers.get('replay-nonce')
    }
    if (!header) throw new AcmeError('ACME server did not return a replay nonce')
    return header
  }

  async function request(url, payload, { useJwk = false, headers = {} } = {}) {
    const directory = await getDirectory()
    for (let attempt = 0; ; attempt++) {
      if (!useJwk && !kid) throw new AcmeError('ACME account is not registered')
      const currentNonce = await freshNonce()
      const protectedHeader = {
        alg: 'ES256',
        nonce: currentNonce,
        url,
        ...(useJwk ? { jwk: accountJwk } : { kid }),
      }
      let response
      try {
        response = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/jose+json', ...headers },
          body: signJws(accountKey, protectedHeader, payload),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (error) {
        throw new AcmeError('ACME request failed: ' + error.message)
      }
      const fresh = response.headers.get('replay-nonce')
      if (fresh) nonce = fresh
      const text = await response.text()
      let data = null
      if (text) {
        try {
          data = JSON.parse(text)
        } catch {
          data = null
        }
      }
      if (response.ok) {
        return { status: response.status, headers: response.headers, data, text, location: response.headers.get('location') }
      }
      const problem = data ?? {}
      if (problem.type?.endsWith(':badNonce') && attempt < 2) continue
      const kind = problem.type ? problem.type.replace(/^urn:ietf:params:acme:error:/, 'ACME ') : 'ACME error'
      const detail = problem.detail || text.slice(0, 200) || `HTTP ${response.status}`
      throw new AcmeError(`${kind} (${response.status}): ${detail}`, problem)
    }
  }

  return {
    get directory() { return getDirectory() },
    thumbprint: jwkThumbprint(accountJwk),
    async register(email) {
      const directory = await getDirectory()
      const payload = { termsOfServiceAgreed: true }
      if (email) payload.contact = ['mailto:' + email]
      const response = await request(directory.newAccount, payload, { useJwk: true })
      if (response.status !== 200 && response.status !== 201)
        throw new AcmeError(`ACME account registration failed (HTTP ${response.status})`)
      kid = response.location
      if (!kid) throw new AcmeError('ACME account response did not include a Location header')
      return kid
    },
    async createOrder(host) {
      const directory = await getDirectory()
      const response = await request(directory.newOrder, {
        identifiers: [{ type: 'dns', value: host }],
      })
      const order = response.data
      if (!order?.finalize || !Array.isArray(order.authorizations) || !response.location)
        throw new AcmeError('ACME server returned an incomplete order')
      return { order, orderUrl: response.location }
    },
    get: (url, headers = {}) => request(url, null, { headers }),
    post: (url, payload) => request(url, payload),
  }
}

function challengeError(authz) {
  const failed = authz.challenges?.find(challenge => challenge.error)
  if (failed) {
    const error = failed.error
    return [error.type?.replace(/^urn:ietf:params:acme:error:/, ''), error.detail].filter(Boolean).join(': ')
  }
  return `challenge status ${authz.status}`
}

function orderError(order) {
  const failed = order.error
  if (failed) return [failed.type?.replace(/^urn:ietf:params:acme:error:/, ''), failed.detail].filter(Boolean).join(': ')
  return `order status ${order.status}`
}

async function poll(check, { timeoutMs, intervalMs, label }) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const result = await check()
    if (result !== null && result !== undefined) return result
    if (Date.now() >= deadline) throw new AcmeError(`Timed out waiting for ${label}`)
    await sleep(Math.min(intervalMs, Math.max(0, deadline - Date.now())))
  }
}

export async function obtainCertificate({
  host,
  zone,
  directoryUrl = LETS_ENCRYPT,
  certDir = defaultCertsDir,
  email,
  dns,
  fetchImpl = fetch,
  log = console.log,
  pollIntervalMs = 2000,
  authTimeoutMs = 120000,
  orderTimeoutMs = 60000,
  requestTimeoutMs = 30000,
}) {
  const accountKey = await loadOrCreateAccountKey(certDir)
  const acme = createAcme({ directoryUrl, accountKey, fetchImpl, timeoutMs: requestTimeoutMs })
  await acme.register(email)
  const { order, orderUrl } = await acme.createOrder(host)

  const challenges = []
  for (const authzUrl of order.authorizations) {
    const authz = (await acme.get(authzUrl)).data
    if (authz.status === 'valid') continue
    if (authz.status !== 'pending')
      throw new AcmeError(`ACME authorization is ${authz.status}: ${challengeError(authz)}`)
    const challenge = authz.challenges?.find(item => item.type === 'dns-01')
    if (!challenge) throw new AcmeError('ACME server offered no dns-01 challenge for ' + host)
    const keyAuthorization = challenge.token + '.' + acme.thumbprint
    challenges.push({
      authzUrl,
      challengeUrl: challenge.url,
      name: '_acme-challenge.' + host,
      value: createHash('sha256').update(keyAuthorization).digest('base64url'),
    })
  }

  const added = []
  try {
    for (const item of challenges) {
      await dns.addTxt(item.name, item.value)
      added.push(item)
      log(`Added DNS TXT record ${item.name}`)
    }
    for (const item of challenges) await dns.waitTxt(item.name, item.value)
    for (const item of challenges) await acme.post(item.challengeUrl, {})
    for (const item of challenges) {
      await poll(async () => {
        const authz = (await acme.get(item.authzUrl)).data
        if (authz.status === 'valid') return authz
        if (['invalid', 'expired', 'deactivated', 'revoked'].includes(authz.status))
          throw new AcmeError(`ACME authorization ${authz.status}: ${challengeError(authz)}`)
        return null
      }, { timeoutMs: authTimeoutMs, intervalMs: pollIntervalMs, label: `DNS-01 validation for ${host}` })
    }
  } finally {
    for (const item of added) {
      try {
        await dns.removeTxt(item.name, item.value)
      } catch (error) {
        log(`Warning: could not remove DNS TXT record ${item.name}: ${error.message}`)
      }
    }
  }

  const ready = await poll(async () => {
    const current = (await acme.get(orderUrl)).data
    if (current.status === 'ready' || current.status === 'valid') return current
    if (current.status === 'invalid') throw new AcmeError('ACME order is invalid: ' + orderError(current))
    return null
  }, { timeoutMs: orderTimeoutMs, intervalMs: pollIntervalMs, label: `order for ${host} to become ready` })

  const { privateKey: certificateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const csr = createCsr(host, certificateKey)
  const finalized = (await acme.post(ready.finalize, { csr: csr.toString('base64url') })).data
  let issuedOrder = finalized
  if (finalized.status !== 'valid') {
    issuedOrder = await poll(async () => {
      const current = (await acme.get(orderUrl)).data
      if (current.status === 'valid') return current
      if (current.status === 'invalid') throw new AcmeError('ACME order is invalid: ' + orderError(current))
      return null
    }, { timeoutMs: orderTimeoutMs, intervalMs: pollIntervalMs, label: `certificate issuance for ${host}` })
  }
  if (!issuedOrder.certificate) throw new AcmeError('ACME order did not include a certificate URL')
  const chain = (await acme.get(issuedOrder.certificate, {
    Accept: 'application/pem-certificate-chain',
  })).text.trim() + '\n'

  let leaf
  try {
    leaf = new X509Certificate(chain)
  } catch (error) {
    throw new AcmeError('ACME server returned an invalid certificate: ' + error.message)
  }
  if (!leaf.checkHost(host)) throw new AcmeError(`Issued certificate does not cover ${host}`)
  if (!leaf.checkPrivateKey(certificateKey))
    throw new AcmeError('Issued certificate does not match the generated private key')

  return {
    host,
    key: certificateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: chain,
    notAfter: new Date(leaf.validTo),
    directory: directoryUrl,
  }
}

export async function ensureCertificate({
  host,
  zone,
  certDir = defaultCertsDir,
  directoryUrl = LETS_ENCRYPT,
  email,
  api,
  dns,
  ttl = 300,
  dnsCheck = waitForTxt,
  log = console.log,
  now = () => Date.now(),
  renewDays = 30,
  ...options
}) {
  const stored = await readStoredCertificate({ certDir, host, directoryUrl })
  if (stored && !needsRenewal(stored.notAfter, now(), renewDays))
    return { ...stored, renewed: false, directory: directoryUrl }

  const reason = stored
    ? `expires ${stored.notAfter.toISOString()}`
    : 'no usable certificate stored'
  log(`Requesting Let's Encrypt certificate for ${host} (${reason})`)
  const provider = dns ?? createInternetBsDns({ api, zone, ttl, check: dnsCheck, log })
  const issued = await obtainCertificate({
    host,
    zone,
    certDir,
    directoryUrl,
    email,
    dns: provider,
    log,
    ...options,
  })
  await saveCertificate({ certDir, host, directoryUrl, ...issued })
  return { ...issued, renewed: true }
}

// Startup entry point used by server.mjs. Keeps an existing valid certificate
// and returns closures for the periodic A-record and renewal checks.
export async function prepareTls({
  host: rawHost,
  zone: rawZone,
  env = process.env,
  staging = false,
  log = console.log,
  fetchImpl = fetch,
  dnsCheck,
} = {}) {
  loadEnvFile(env.BRAMBLEWATCH_ENV_FILE || defaultEnvFile, env)
  const host = normalizeHost(rawHost ?? env.BRAMBLEWATCH_HOST)
  const zone = normalizeHost(rawZone ?? env.BRAMBLEWATCH_ZONE)
  if (host !== zone && !host.endsWith('.' + zone))
    throw new Error(`Host ${host} is not inside internet.bs zone ${zone}`)

  const directoryUrl = env.BRAMBLEWATCH_ACME_DIRECTORY ||
    (staging ? LETS_ENCRYPT_STAGING : LETS_ENCRYPT)
  const certDir = resolve(env.BRAMBLEWATCH_CERTS || defaultCertsDir)
  const ttl = positiveInt(env.BRAMBLEWATCH_DNS_TTL, 300)
  const renewDays = positiveInt(env.BRAMBLEWATCH_RENEW_DAYS, 30)
  const api = createInternetBs({
    apiKey: env.INTERNET_BS_API_KEY,
    apiPassword: env.INTERNET_BS_API_PASSWORD,
    baseUrl: env.INTERNET_BS_API_BASE || undefined,
    fetchImpl,
  })
  const dns = createInternetBsDns({
    api,
    zone,
    ttl,
    check: dnsCheck ?? waitForTxt,
    log,
    timeoutMs: positiveInt(env.BRAMBLEWATCH_DNS_TIMEOUT_MS, 120000),
    intervalMs: positiveInt(env.BRAMBLEWATCH_DNS_INTERVAL_MS, 3000),
  })
  const email = env.BRAMBLEWATCH_ACME_EMAIL || undefined

  async function syncAddress() {
    const ip = await detectPublicIp({ env, fetchImpl })
    const result = await upsertAddressRecord(api, { host, zone, ip, ttl })
    return result
  }

  let address = null
  try {
    address = await syncAddress()
    log(`A record ${host} -> ${address.ip} (${address.action}${address.previous ? ' from ' + address.previous : ''})`)
  } catch (error) {
    log(`Warning: could not update A record for ${host}: ${error.message}`)
  }

  const certificate = await ensureCertificate({
    host,
    zone,
    certDir,
    directoryUrl,
    email,
    api,
    dns,
    ttl,
    log,
    renewDays,
    fetchImpl,
    pollIntervalMs: positiveInt(env.BRAMBLEWATCH_ACME_POLL_MS, 2000),
    authTimeoutMs: positiveInt(env.BRAMBLEWATCH_ACME_TIMEOUT_MS, 120000),
  })
  if (certificate.renewed)
    log(`Certificate for ${host} issued; valid until ${certificate.notAfter.toISOString()}`)
  else
    log(`Using stored certificate for ${host}; valid until ${certificate.notAfter.toISOString()}`)

  return {
    host,
    zone,
    directoryUrl,
    certDir,
    key: certificate.key,
    cert: certificate.cert,
    notAfter: certificate.notAfter,
    address,
    syncAddress,
    async renewCertificate() {
      const updated = await ensureCertificate({
        host,
        zone,
        certDir,
        directoryUrl,
        email,
        api,
        dns,
        ttl,
        log,
        renewDays,
        fetchImpl,
        pollIntervalMs: positiveInt(env.BRAMBLEWATCH_ACME_POLL_MS, 2000),
        authTimeoutMs: positiveInt(env.BRAMBLEWATCH_ACME_TIMEOUT_MS, 120000),
      })
      if (updated.renewed)
        log(`Certificate for ${host} renewed; valid until ${updated.notAfter.toISOString()}`)
      return updated
    },
  }
}
