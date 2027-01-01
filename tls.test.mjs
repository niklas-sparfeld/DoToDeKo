import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, verify, X509Certificate } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AcmeError, createCsr, detectPublicIp, ensureCertificate, LETS_ENCRYPT, loadEnvFile, needsRenewal,
  normalizeHost, obtainCertificate, parseEnv, readStoredCertificate,
} from './cert.mjs'
import { createInternetBs, InternetBsError, upsertAddressRecord } from './internetbs.mjs'

const root = fileURLToPath(new URL('.', import.meta.url))
const hasOpenssl = spawnSync('openssl', ['version']).status === 0

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.setEncoding('utf8')
    req.on('data', chunk => { body += chunk })
    req.on('end', () => {
      try { resolve(body) } catch (error) { reject(error) }
    })
    req.on('error', reject)
  })
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function closeServer(server) {
  return new Promise(resolve => server.close(resolve))
}

test('parseEnv handles comments, export, quotes and existing environment values', () => {
  const parsed = parseEnv([
    '# comment',
    'INTERNET_BS_API_KEY=abc123',
    'export QUOTED="hello world"',
    "SINGLE='value'",
    'IGNORED LINE',
    'EMPTY=',
  ].join('\r\n'))
  assert.deepEqual(parsed, {
    INTERNET_BS_API_KEY: 'abc123',
    QUOTED: 'hello world',
    SINGLE: 'value',
    EMPTY: '',
  })
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-env-'))
  try {
    const file = join(dir, '.env')
    writeFileSync(file, 'A=from-file\nB="also file"\n')
    const env = { A: 'from-process' }
    loadEnvFile(file, env)
    assert.equal(env.A, 'from-process')
    assert.equal(env.B, 'also file')
    assert.deepEqual(loadEnvFile(join(dir, 'missing'), env), {})
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('hostname validation rejects traversal and malformed names', () => {
  assert.equal(normalizeHost(' Bramblewatch.Sparfeld.EU. '), 'bramblewatch.sparfeld.eu')
  assert.throws(() => normalizeHost('../etc/passwd'), /Invalid hostname/)
  assert.throws(() => normalizeHost('localhost'), /Invalid hostname/)
  assert.throws(() => normalizeHost('bad_label.example.com'), /Invalid hostname/)
  assert.throws(() => normalizeHost(''), /Invalid hostname/)
  assert.equal(needsRenewal(new Date(Date.now() + 29 * 86400000), Date.now()), true)
  assert.equal(needsRenewal(new Date(Date.now() + 31 * 86400000), Date.now()), false)
  assert.equal(needsRenewal('nonsense', Date.now()), true)
})

test('createCsr produces a verifiable PKCS#10 request with the DNS SAN', t => {
  if (!hasOpenssl) return t.skip('openssl CLI is not available')
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-csr-'))
  try {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
    const der = createCsr('bramblewatch.sparfeld.eu', privateKey)
    const file = join(dir, 'req.der')
    writeFileSync(file, der)
    const output = execFileSync('openssl', ['req', '-inform', 'DER', '-in', file, '-verify', '-noout', '-text'], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    assert.match(output, /CN\s*=\s*bramblewatch\.sparfeld\.eu/)
    assert.match(output, /DNS:bramblewatch\.sparfeld\.eu/)
    assert.match(output, /ecdsa-with-SHA256/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('detectPublicIp uses an override, validates IPv4 and falls back between services', async () => {
  assert.equal(await detectPublicIp({ env: { BRAMBLEWATCH_PUBLIC_IP: '203.0.113.7' } }), '203.0.113.7')
  await assert.rejects(() => detectPublicIp({ env: { BRAMBLEWATCH_PUBLIC_IP: '2001:db8::1' } }), /IPv4/)
  const calls = []
  const fetchImpl = async url => {
    calls.push(url)
    if (calls.length === 1) return new Response('not-an-ip', { status: 200 })
    if (calls.length === 2) return new Response('2001:db8::1', { status: 200 })
    return new Response('198.51.100.42\n', { status: 200 })
  }
  assert.equal(await detectPublicIp({ env: {}, fetchImpl, urls: ['https://one', 'https://two', 'https://three'] }), '198.51.100.42')
  assert.equal(calls.length, 3)
  await assert.rejects(() => detectPublicIp({
    env: {}, urls: ['https://one'],
    fetchImpl: async () => { throw new Error('offline') },
  }), /Could not detect public IPv4/)
})

test('internet.bs client adds, keeps, updates and disambiguates DNS records', async () => {
  const requests = []
  let records = []
  let failure = null
  const api = http.createServer(async (req, res) => {
    const body = await readJson(req)
    const fields = Object.fromEntries(new URLSearchParams(body))
    requests.push({ path: req.url, fields })
    assert.equal(fields.apiKey, 'key-1')
    assert.equal(fields.password, 'pass-1')
    assert.equal(fields.ResponseFormat, 'JSON')
    if (failure) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(failure))
      return
    }
    if (req.url === '/Domain/DnsRecord/List') {
      res.end(JSON.stringify({ status: 'SUCCESS', total_records: records.length, records }))
    } else if (req.url === '/Domain/DnsRecord/Add') {
      records.push({ name: fields.fullrecordname, type: fields.type, value: fields.value, ttl: Number(fields.ttl) })
      res.end(JSON.stringify({ transactid: 't1', status: 'SUCCESS' }))
    } else if (req.url === '/Domain/DnsRecord/Update') {
      const index = records.findIndex(r => r.name === fields.fullrecordname && r.type === fields.type && r.value === fields.currentvalue)
      assert.ok(index >= 0)
      records[index] = { ...records[index], value: fields.newvalue, ttl: Number(fields.newttl) }
      res.end(JSON.stringify({ status: 'SUCCESS' }))
    } else if (req.url === '/Domain/DnsRecord/Remove') {
      records = records.filter(r => !(r.name === fields.fullrecordname && r.type === fields.type &&
        (fields.value === undefined || r.value === fields.value)))
      res.end(JSON.stringify({ status: 'SUCCESS' }))
    } else {
      res.writeHead(404)
      res.end('{}')
    }
  })
  const port = await listen(api)
  try {
    const client = createInternetBs({ apiKey: 'key-1', apiPassword: 'pass-1', baseUrl: `http://127.0.0.1:${port}` })

    records.push({ name: 'www.example.com', type: 'CNAME', value: 'elsewhere.example', ttl: 3600 })
    let result = await upsertAddressRecord(client, { host: 'bramblewatch.sparfeld.eu', zone: 'sparfeld.eu', ip: '198.51.100.10', ttl: 300 })
    assert.deepEqual(result, { action: 'added', ip: '198.51.100.10' })
    let add = requests.at(-1)
    assert.equal(add.path, '/Domain/DnsRecord/Add')
    assert.equal(add.fields.fullrecordname, 'bramblewatch.sparfeld.eu')
    assert.equal(add.fields.type, 'A')
    assert.equal(add.fields.value, '198.51.100.10')
    assert.equal(add.fields.ttl, '300')

    const countBefore = requests.length
    result = await upsertAddressRecord(client, { host: 'bramblewatch.sparfeld.eu', zone: 'sparfeld.eu', ip: '198.51.100.10', ttl: 300 })
    assert.deepEqual(result, { action: 'unchanged', ip: '198.51.100.10' })
    assert.equal(requests.length, countBefore + 1)
    assert.equal(requests.at(-1).path, '/Domain/DnsRecord/List')
    assert.equal(requests.at(-1).fields.Domain, 'sparfeld.eu')
    assert.equal(requests.at(-1).fields.FilterType, 'A')

    result = await upsertAddressRecord(client, { host: 'bramblewatch.sparfeld.eu', zone: 'sparfeld.eu', ip: '198.51.100.11', ttl: 300 })
    assert.deepEqual(result, { action: 'updated', ip: '198.51.100.11', previous: '198.51.100.10' })
    const update = requests.at(-1)
    assert.equal(update.path, '/Domain/DnsRecord/Update')
    assert.equal(update.fields.currentvalue, '198.51.100.10')
    assert.equal(update.fields.currentttl, '300')
    assert.equal(update.fields.newvalue, '198.51.100.11')
    assert.equal(update.fields.newttl, '300')

    records.push({ name: 'bramblewatch.sparfeld.eu', type: 'A', value: '198.51.100.99', ttl: 3600 })
    await assert.rejects(
      () => upsertAddressRecord(client, { host: 'bramblewatch.sparfeld.eu', zone: 'sparfeld.eu', ip: '198.51.100.11' }),
      /Multiple A records/,
    )

    await client.addRecord({ name: '_acme-challenge.bramblewatch.sparfeld.eu', type: 'TXT', value: 'token-value', ttl: 300 })
    await client.removeRecord({ name: '_acme-challenge.bramblewatch.sparfeld.eu', type: 'TXT', value: 'token-value' })
    assert.equal(records.some(r => r.type === 'TXT'), false)
    assert.equal(requests.at(-1).path, '/Domain/DnsRecord/Remove')
    assert.equal(requests.at(-1).fields.value, 'token-value')

    failure = { transactid: 'bad', status: 'FAILURE', message: 'Invalid API key and/or Password', code: 107002 }
    await assert.rejects(() => client.listRecords('sparfeld.eu'), error => {
      assert.ok(error instanceof InternetBsError)
      assert.equal(error.code, 107002)
      assert.match(error.message, /Invalid API key/)
      return true
    })
  } finally {
    await closeServer(api)
  }
})

function makeOpensslCa(dir) {
  const key = join(dir, 'ca.key')
  const cert = join(dir, 'ca.pem')
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-keyout', key, '-out', cert, '-days', '3650', '-subj', '/CN=Bramblewatch Test CA',
  ], { stdio: 'ignore' })
  return { key, cert }
}

function signCsr(ca, csrDer, host, dir) {
  const csr = join(dir, 'request.der')
  const ext = join(dir, 'request.ext')
  const leaf = join(dir, 'leaf.pem')
  writeFileSync(csr, csrDer)
  writeFileSync(ext, `basicConstraints=CA:FALSE\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:${host}\n`)
  execFileSync('openssl', [
    'x509', '-req', '-inform', 'DER', '-in', csr, '-CA', ca.cert, '-CAkey', ca.key,
    '-CAcreateserial', '-days', '90', '-extfile', ext, '-out', leaf,
  ], { stdio: 'ignore' })
  return readFileSync(leaf, 'utf8') + readFileSync(ca.cert, 'utf8')
}

// Local ACME v2 server that verifies JWS signatures, nonces and DNS-01 TXT
// records, and signs the finalize CSR with a temporary OpenSSL CA.
async function createFakeAcme({ host, tempDir, dnsRecords }) {
  const ca = makeOpensslCa(tempDir)
  const base = { url: '' }
  const nonces = new Set()
  const state = {
    accountJwk: null,
    accountKey: null,
    authzStatus: 'pending',
    orderStatus: 'pending',
    challengeToken: randomBytes(12).toString('base64url'),
    orders: 0,
    challenges: 0,
    certChain: null,
    expectedTxt: null,
    host,
  }
  const freshNonce = () => {
    const nonce = randomBytes(12).toString('hex')
    nonces.add(nonce)
    return nonce
  }
  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, {
      'Replay-Nonce': freshNonce(),
      ...(typeof body === 'string' ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  }
  const problem = (res, status, detail) =>
    send(res, status, { type: 'urn:ietf:params:acme:error:malformed', detail }, { 'Content-Type': 'application/problem+json' })

  const server = http.createServer(async (req, res) => {
    const url = base.url + req.url
    if (req.method === 'GET' && req.url === '/directory') {
      send(res, 200, {
        newNonce: base.url + '/new-nonce',
        newAccount: base.url + '/new-account',
        newOrder: base.url + '/new-order',
      })
      return
    }
    if (req.url === '/new-nonce' && (req.method === 'HEAD' || req.method === 'GET')) {
      res.writeHead(200, { 'Replay-Nonce': freshNonce() })
      res.end()
      return
    }
    if (req.method !== 'POST') return problem(res, 404, 'not found')
    let jws
    try {
      jws = JSON.parse(await readJson(req))
    } catch {
      return problem(res, 400, 'bad JWS body')
    }
    let header, payload
    try {
      header = JSON.parse(Buffer.from(jws.protected, 'base64url').toString())
      assert.equal(header.alg, 'ES256')
      assert.equal(header.url, url)
      assert.ok(nonces.delete(header.nonce), 'nonce must be fresh and single-use')
      const signingInput = Buffer.from(jws.protected + '.' + jws.payload)
      const signature = Buffer.from(jws.signature, 'base64url')
      if (req.url === '/new-account') {
        assert.equal(header.kid, undefined)
        assert.ok(header.jwk)
        state.accountJwk = header.jwk
        state.accountKey = createPublicKey({ key: header.jwk, format: 'jwk' })
        state.expectedTxt = createHash('sha256')
          .update(state.challengeToken + '.' + createHash('sha256')
            .update(JSON.stringify({ crv: header.jwk.crv, kty: header.jwk.kty, x: header.jwk.x, y: header.jwk.y }))
            .digest('base64url'))
          .digest('base64url')
      } else {
        assert.equal(header.kid, base.url + '/acct/1')
        assert.equal(header.jwk, undefined)
      }
      assert.equal(verify('sha256', signingInput, { key: state.accountKey, dsaEncoding: 'ieee-p1363' }, signature), true)
      payload = jws.payload === '' ? null : JSON.parse(Buffer.from(jws.payload, 'base64url').toString())
    } catch (error) {
      return problem(res, 400, 'JWS verification failed: ' + error.message)
    }

    const origin = base.url
    if (req.url === '/new-account') {
      if (!payload?.termsOfServiceAgreed) return problem(res, 400, 'terms not agreed')
      return send(res, 201, { status: 'valid' }, { Location: origin + '/acct/1' })
    }
    if (req.url === '/new-order') {
      if (payload?.identifiers?.length !== 1 || payload.identifiers[0].value !== host || payload.identifiers[0].type !== 'dns')
        return problem(res, 400, 'unexpected identifiers')
      state.orders++
      state.authzStatus = 'pending'
      state.orderStatus = 'pending'
      state.certChain = null
      return send(res, 201, {
        status: 'pending',
        identifiers: payload.identifiers,
        authorizations: [origin + '/authz/1'],
        finalize: origin + '/finalize/1',
      }, { Location: origin + '/order/1' })
    }
    if (req.url === '/authz/1') {
      if (payload !== null) return problem(res, 400, 'authz must use POST-as-GET')
      return send(res, 200, {
        status: state.authzStatus,
        identifier: { type: 'dns', value: host },
        challenges: [{
          type: 'dns-01',
          url: origin + '/challenge/1',
          token: state.challengeToken,
          status: state.authzStatus === 'valid' ? 'valid' : 'pending',
          ...(state.authzStatus === 'invalid' ? { error: { type: 'urn:ietf:params:acme:error:unauthorized', detail: 'TXT was wrong' } } : {}),
        }],
      })
    }
    if (req.url === '/challenge/1') {
      if (payload === null || Object.keys(payload).length !== 0) return problem(res, 400, 'challenge expects {}')
      state.challenges++
      const values = dnsRecords.get('_acme-challenge.' + host)
      if (!values?.has(state.expectedTxt)) {
        state.authzStatus = 'invalid'
        return send(res, 200, { type: 'dns-01', status: 'invalid', url: origin + '/challenge/1', token: state.challengeToken })
      }
      state.authzStatus = 'valid'
      state.orderStatus = 'ready'
      return send(res, 200, { type: 'dns-01', status: 'valid', url: origin + '/challenge/1', token: state.challengeToken })
    }
    if (req.url === '/order/1') {
      if (payload !== null) return problem(res, 400, 'order must use POST-as-GET')
      return send(res, 200, {
        status: state.orderStatus,
        identifiers: [{ type: 'dns', value: host }],
        authorizations: [origin + '/authz/1'],
        finalize: origin + '/finalize/1',
        ...(state.orderStatus === 'valid' ? { certificate: origin + '/cert/1' } : {}),
      })
    }
    if (req.url === '/finalize/1') {
      if (state.orderStatus !== 'ready') return problem(res, 403, 'order is not ready')
      if (typeof payload?.csr !== 'string') return problem(res, 400, 'missing csr')
      try {
        state.certChain = signCsr(ca, Buffer.from(payload.csr, 'base64url'), host, tempDir)
      } catch (error) {
        return problem(res, 400, 'could not sign CSR: ' + error.message)
      }
      state.orderStatus = 'valid'
      return send(res, 200, { status: 'processing', finalize: origin + '/finalize/1' })
    }
    if (req.url === '/cert/1') {
      if (payload !== null) return problem(res, 400, 'cert must use POST-as-GET')
      if (!state.certChain) return problem(res, 404, 'no certificate yet')
      return send(res, 200, state.certChain, { 'Content-Type': 'application/pem-certificate-chain' })
    }
    return problem(res, 404, 'unknown route ' + req.url)
  })
  const port = await listen(server)
  base.url = `http://127.0.0.1:${port}`
  return { server, baseUrl: base.url, state }
}

function createFakeDns({ failWait = false } = {}) {
  const records = new Map()
  const log = { adds: [], removes: [], waits: [] }
  return {
    records,
    log,
    provider: {
      async addTxt(name, value) {
        if (!records.has(name)) records.set(name, new Set())
        records.get(name).add(value)
        log.adds.push({ name, value })
      },
      async removeTxt(name, value) {
        log.removes.push({ name, value })
        records.get(name)?.delete(value)
        if (records.get(name)?.size === 0) records.delete(name)
      },
      async waitTxt(name, value) {
        log.waits.push({ name, value })
        if (failWait) throw new Error('TXT record did not propagate')
        assert.ok(records.get(name)?.has(value), 'TXT record must be present while waiting')
      },
    },
  }
}

test('ACME DNS-01 issuance, reuse and renewal work end to end', async t => {
  if (!hasOpenssl) return t.skip('openssl CLI is not available')
  const tempDir = mkdtempSync(join(tmpdir(), 'bramblewatch-acme-'))
  const certDir = join(tempDir, 'certs')
  const host = 'game.example.test'
  const dns = createFakeDns()
  const fake = await createFakeAcme({ host, tempDir, dnsRecords: dns.records })
  try {
    const result = await ensureCertificate({
      host,
      zone: 'example.test',
      certDir,
      directoryUrl: fake.baseUrl + '/directory',
      email: 'ops@example.test',
      dns: dns.provider,
      pollIntervalMs: 5,
      authTimeoutMs: 2000,
      orderTimeoutMs: 2000,
      log: () => {},
    })
    assert.equal(result.renewed, true)
    assert.equal(fake.state.orders, 1)
    assert.equal(fake.state.challenges, 1)
    assert.equal(dns.log.adds.length, 1)
    assert.equal(dns.log.removes.length, 1)
    assert.equal(dns.records.size, 0)
    assert.equal(dns.log.adds[0].name, '_acme-challenge.' + host)
    assert.equal(dns.log.adds[0].value, fake.state.expectedTxt)
    assert.ok(result.notAfter.getTime() > Date.now() + 80 * 86400000)

    const leaf = new X509Certificate(result.cert)
    assert.ok(leaf.checkHost(host))
    assert.equal(leaf.checkPrivateKey(createPrivateKey(result.key)), true)
    const paths = join(certDir, host)
    assert.ok(existsSync(join(paths, 'privkey.pem')))
    assert.ok(existsSync(join(paths, 'fullchain.pem')))
    assert.equal(statSync(join(paths, 'privkey.pem')).mode & 0o777, 0o600)
    assert.equal(statSync(certDir).mode & 0o777, 0o700)
    assert.match(readFileSync(join(certDir, 'account.key'), 'utf8'), /BEGIN PRIVATE KEY/)
    assert.match(readFileSync(join(paths, 'meta.json'), 'utf8'), new RegExp(fake.baseUrl.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

    const stored = await readStoredCertificate({ certDir, host, directoryUrl: fake.baseUrl + '/directory' })
    assert.ok(stored)
    assert.equal(stored.notAfter.toISOString(), result.notAfter.toISOString())

    const reused = await ensureCertificate({
      host,
      zone: 'example.test',
      certDir,
      directoryUrl: fake.baseUrl + '/directory',
      dns: { addTxt() { throw new Error('should not touch DNS') } },
      log: () => {},
    })
    assert.equal(reused.renewed, false)
    assert.equal(fake.state.orders, 1)
    assert.equal(reused.cert, result.cert)

    const renewed = await ensureCertificate({
      host,
      zone: 'example.test',
      certDir,
      directoryUrl: fake.baseUrl + '/directory',
      dns: dns.provider,
      renewDays: 365,
      pollIntervalMs: 5,
      authTimeoutMs: 2000,
      orderTimeoutMs: 2000,
      log: () => {},
    })
    assert.equal(renewed.renewed, true)
    assert.equal(fake.state.orders, 2)
    assert.equal(dns.records.size, 0)
    assert.notEqual(renewed.key, result.key)
    assert.ok(new X509Certificate(renewed.cert).checkHost(host))
  } finally {
    await closeServer(fake.server)
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('failed DNS propagation still removes the challenge TXT record', async t => {
  if (!hasOpenssl) return t.skip('openssl CLI is not available')
  const tempDir = mkdtempSync(join(tmpdir(), 'bramblewatch-acme-fail-'))
  const certDir = join(tempDir, 'certs')
  const host = 'game.example.test'
  const dns = createFakeDns({ failWait: true })
  const fake = await createFakeAcme({ host, tempDir, dnsRecords: dns.records })
  try {
    await assert.rejects(() => obtainCertificate({
      host,
      zone: 'example.test',
      certDir,
      directoryUrl: fake.baseUrl + '/directory',
      dns: dns.provider,
      pollIntervalMs: 5,
      authTimeoutMs: 2000,
      orderTimeoutMs: 2000,
      log: () => {},
    }), /did not propagate/)
    assert.equal(fake.state.orders, 1)
    assert.equal(fake.state.challenges, 0)
    assert.equal(dns.log.adds.length, 1)
    assert.equal(dns.log.removes.length, 1)
    assert.equal(dns.records.size, 0)
    assert.equal(existsSync(join(certDir, host, 'fullchain.pem')), false)
  } finally {
    await closeServer(fake.server)
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('ACME reports authorization failures and cleans up', async t => {
  if (!hasOpenssl) return t.skip('openssl CLI is not available')
  const tempDir = mkdtempSync(join(tmpdir(), 'bramblewatch-acme-reject-'))
  const certDir = join(tempDir, 'certs')
  const host = 'game.example.test'
  // The fake ACME server checks the TXT record at challenge time. Presenting
  // it to waitTxt but dropping it before the challenge triggers a rejection.
  const records = new Map()
  const fake = await createFakeAcme({ host, tempDir, dnsRecords: records })
  const provider = {
    async addTxt(name, value) {
      if (!records.has(name)) records.set(name, new Set())
      records.get(name).add(value)
    },
    async waitTxt(name, value) {
      assert.ok(records.get(name)?.has(value))
      records.delete(name)
    },
    async removeTxt() {},
  }
  try {
    await assert.rejects(() => obtainCertificate({
      host,
      zone: 'example.test',
      certDir,
      directoryUrl: fake.baseUrl + '/directory',
      dns: provider,
      pollIntervalMs: 5,
      authTimeoutMs: 2000,
      orderTimeoutMs: 2000,
      log: () => {},
    }), error => {
      assert.ok(error instanceof AcmeError)
      assert.match(error.message, /authorization invalid/)
      assert.match(error.message, /TXT was wrong/)
      return true
    })
  } finally {
    await closeServer(fake.server)
    rmSync(tempDir, { recursive: true, force: true })
  }
})

function makeSelfSigned(host, dir) {
  const key = join(dir, 'test.key')
  const cert = join(dir, 'test.pem')
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
    '-nodes', '-keyout', key, '-out', cert, '-days', '365', '-subj', `/CN=${host}`,
    '-addext', `subjectAltName=DNS:${host}`,
  ], { stdio: 'ignore' })
  return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') }
}

function httpsRequest(port, { method = 'GET', path = '/', host, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: '127.0.0.1',
      port,
      method,
      path,
      servername: host,
      rejectUnauthorized: false,
      headers: { Host: `${host}:${port}`, ...headers },
    }, res => {
      res.setEncoding('utf8')
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
    })
    req.on('error', reject)
    if (body !== undefined) req.write(body)
    req.end()
  })
}

function connectHttps(port, host, { cookie, run, seat }) {
  return new Promise((resolve, reject) => {
    const state = { seat: null, token: null }
    let ready = false, buffer = ''
    const query = new URLSearchParams({ run })
    if (seat != null) query.set('seat', String(seat))
    const req = https.request({
      host: '127.0.0.1',
      port,
      path: '/events?' + query.toString(),
      servername: host,
      rejectUnauthorized: false,
      headers: { Host: `${host}:${port}`, Cookie: cookie },
    }, res => {
      if (res.statusCode !== 200) return reject(new Error('SSE status ' + res.statusCode))
      res.setEncoding('utf8')
      res.on('data', chunk => {
        buffer += chunk
        let end
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end)
          buffer = buffer.slice(end + 2)
          let event = 'message', data = ''
          for (const line of block.split('\n')) {
            if (line.startsWith('event: ')) event = line.slice(7)
            else if (line.startsWith('data: ')) data += line.slice(6)
          }
          if (!data) continue
          if (event === 'seat') state.seat = Number(data)
          else if (event === 'session') state.token = data
          if (event === 'message' && (ready || state.token)) {
            ready = true
            resolve({
              get seat() { return state.seat },
              get token() { return state.token },
              close() { req.destroy(); res.destroy() },
            })
          }
        }
      })
    })
    req.on('error', error => { if (!ready) reject(error) })
    req.end()
  })
}

test('server --https serves TLS, accepts only https origins and creates the A record', async t => {
  if (!hasOpenssl) return t.skip('openssl CLI is not available')
  const dir = mkdtempSync(join(tmpdir(), 'bramblewatch-https-'))
  const host = 'game.example.test'
  const zone = 'example.test'
  const certDir = join(dir, 'certs')
  const stateFile = join(dir, 'world.json')
  const { key, cert } = makeSelfSigned(host, dir)
  const hostDir = join(certDir, host)
  mkdirSync(hostDir, { recursive: true })
  writeFileSync(join(hostDir, 'privkey.pem'), key)
  writeFileSync(join(hostDir, 'fullchain.pem'), cert)
  writeFileSync(join(hostDir, 'meta.json'), JSON.stringify({ host, directory: LETS_ENCRYPT }))

  const apiRequests = []
  let records = []
  const api = http.createServer(async (req, res) => {
    const fields = Object.fromEntries(new URLSearchParams(await readJson(req)))
    apiRequests.push({ path: req.url, fields })
    if (req.url === '/Domain/DnsRecord/List') {
      res.end(JSON.stringify({ status: 'SUCCESS', total_records: records.length, records }))
    } else if (req.url === '/Domain/DnsRecord/Add') {
      records.push({ name: fields.fullrecordname, type: fields.type, value: fields.value, ttl: Number(fields.ttl) })
      res.end(JSON.stringify({ transactid: 't', status: 'SUCCESS' }))
    } else {
      res.end(JSON.stringify({ transactid: 't', status: 'SUCCESS' }))
    }
  })
  const apiPort = await listen(api)
  let child, tab
  const output = { text: '' }
  try {
    const ready = new Promise((resolve, reject) => {
      child = spawn(process.execPath, ['server.mjs', '--https'], {
        cwd: root,
        env: {
          ...process.env,
          PORT: '0',
          BRAMBLEWATCH_STATE: stateFile,
          BRAMBLEWATCH_ENV_FILE: join(dir, 'missing.env'),
          BRAMBLEWATCH_HOST: host,
          BRAMBLEWATCH_ZONE: zone,
          BRAMBLEWATCH_CERTS: certDir,
          BRAMBLEWATCH_PUBLIC_IP: '203.0.113.55',
          BRAMBLEWATCH_IP_SYNC_MS: '0',
          BRAMBLEWATCH_CERT_CHECK_MS: '0',
          BRAMBLEWATCH_PASSWORD: 'https-test-password',
          INTERNET_BS_API_KEY: 'test-key',
          INTERNET_BS_API_PASSWORD: 'test-pass',
          INTERNET_BS_API_BASE: `http://127.0.0.1:${apiPort}`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      const timer = setTimeout(() => reject(new Error('HTTPS server start timed out: ' + output.text)), 5000)
      child.stdout.setEncoding('utf8')
      child.stderr.setEncoding('utf8')
      child.stdout.on('data', chunk => {
        output.text += chunk
        const match = output.text.match(/Bramblewatch at https:\/\/game\.example\.test:(\d+)/)
        if (match) { clearTimeout(timer); resolve(Number(match[1])) }
      })
      child.stderr.on('data', chunk => { output.text += chunk })
      child.once('exit', code => {
        clearTimeout(timer)
        reject(new Error('HTTPS server exited with ' + code + ': ' + output.text))
      })
    })
    const port = await ready

    const page = await httpsRequest(port, { path: '/', host })
    assert.equal(page.status, 200)
    assert.match(page.text, /<html/i)
    assert.match(page.text, /name="password"/)
    const login = await httpsRequest(port, {
      method: 'POST',
      path: '/login',
      host,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password: 'https-test-password' }).toString(),
    })
    assert.equal(login.status, 303)
    const setCookie = Array.isArray(login.headers['set-cookie'])
      ? login.headers['set-cookie'][0] : login.headers['set-cookie']
    const cookie = setCookie.split(';')[0]
    assert.match(setCookie, /; Secure/)
    const app = await httpsRequest(port, { path: '/', host, headers: { Cookie: cookie } })
    assert.equal(app.status, 200)
    assert.ok(app.text.includes('/client.js?v='))
    assert.match(output.text, /A record game\.example\.test -> 203\.0\.113\.55 \(added\)/)
    assert.match(output.text, /Using stored certificate for game\.example\.test/)
    const addRequest = apiRequests.find(r => r.path === '/Domain/DnsRecord/Add')
    assert.ok(addRequest)
    assert.equal(addRequest.fields.fullrecordname, host)
    assert.equal(addRequest.fields.value, '203.0.113.55')
    assert.equal(addRequest.fields.type, 'A')
    const created = await httpsRequest(port, {
      method: 'POST',
      path: '/runs',
      host,
      headers: {
        Cookie: cookie,
        Origin: `https://${host}:${port}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'campaign' }),
    })
    assert.equal(created.status, 201)
    const run = JSON.parse(created.text)

    tab = await connectHttps(port, host, { cookie, run: run.id })
    assert.ok(tab.seat >= 1 && tab.token)
    assert.equal(run.stage, 'map')
    const payload = JSON.stringify({
      token: tab.token, revision: run.transition, kind: 'launch', destination: 'ravine',
    })
    const accepted = await httpsRequest(port, {
      method: 'POST',
      path: '/action',
      host,
      headers: { Cookie: cookie, Origin: `https://${host}:${port}`, 'Content-Type': 'application/json' },
      body: payload,
    })
    assert.equal(accepted.status, 204)
    const rejected = await httpsRequest(port, {
      method: 'POST',
      path: '/action',
      host,
      headers: { Cookie: cookie, Origin: `http://${host}:${port}`, 'Content-Type': 'application/json' },
      body: payload,
    })
    assert.equal(rejected.status, 403)
    const event = await new Promise((resolve, reject) => {
      const req = https.request({
        host: '127.0.0.1', port, path: '/events?v=stale&run=' + run.id, servername: host, rejectUnauthorized: false,
        headers: { Host: `${host}:${port}`, Cookie: cookie },
      }, res => {
        res.setEncoding('utf8')
        res.once('data', chunk => { req.destroy(); res.destroy(); resolve(chunk) })
      })
      req.on('error', error => { if (error.code !== 'ECONNRESET') reject(error) })
      req.end()
    })
    assert.match(event, /event: reload/)
  } finally {
    tab?.close()
    if (child && child.exitCode == null) {
      await new Promise(resolve => {
        child.once('exit', resolve)
        child.kill('SIGTERM')
      })
    }
    await closeServer(api)
    rmSync(dir, { recursive: true, force: true })
  }
})
