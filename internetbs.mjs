// Minimal internet.bs API client used for ACME DNS-01 challenges and the
// game's A record. The registrar expects form-encoded POSTs with both the API
// key and the dedicated API password, and returns JSON when asked.

export class InternetBsError extends Error {
  constructor(message, { status, code, transactid } = {}) {
    super(message)
    this.name = 'InternetBsError'
    this.status = status
    this.code = code
    this.transactid = transactid
  }
}

export const INTERNET_BS_API = 'https://api.internet.bs'

export function createInternetBs({
  apiKey,
  apiPassword,
  baseUrl = INTERNET_BS_API,
  fetchImpl = fetch,
  timeoutMs = 30000,
} = {}) {
  if (!apiKey || !apiPassword)
    throw new Error('internet.bs needs INTERNET_BS_API_KEY and INTERNET_BS_API_PASSWORD')
  const base = baseUrl.replace(/\/+$/, '')

  async function call(path, fields) {
    const body = new URLSearchParams({
      apiKey,
      password: apiPassword,
      ResponseFormat: 'JSON',
      ...fields,
    })
    let response
    try {
      response = await fetchImpl(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new InternetBsError('internet.bs request failed: ' + error.message)
    }
    const text = await response.text()
    let data
    try {
      data = JSON.parse(text)
    } catch {
      throw new InternetBsError(`internet.bs returned HTTP ${response.status} without JSON`, {
        status: response.status,
      })
    }
    if (!response.ok || data.status !== 'SUCCESS') {
      throw new InternetBsError(
        data.message || `internet.bs request failed (HTTP ${response.status})`,
        { status: response.status, code: data.code, transactid: data.transactid },
      )
    }
    return data
  }

  return {
    async listRecords(domain, filterType) {
      const data = await call('/Domain/DnsRecord/List', {
        Domain: domain,
        ...(filterType ? { FilterType: filterType } : {}),
      })
      return Array.isArray(data.records) ? data.records : []
    },
    async addRecord({ name, type, value, ttl }) {
      await call('/Domain/DnsRecord/Add', {
        fullrecordname: name,
        type,
        value,
        ...(ttl ? { ttl: String(ttl) } : {}),
      })
    },
    async updateRecord(record, newValue, newTtl) {
      await call('/Domain/DnsRecord/Update', {
        fullrecordname: record.name,
        type: record.type,
        newvalue: newValue,
        ...(record.value !== undefined ? { currentvalue: record.value } : {}),
        ...(record.ttl !== undefined ? { currentttl: String(record.ttl) } : {}),
        ...(newTtl ? { newttl: String(newTtl) } : {}),
      })
    },
    async removeRecord({ name, type, value }) {
      await call('/Domain/DnsRecord/Remove', {
        fullrecordname: name,
        type,
        ...(value !== undefined && value !== '' ? { value } : {}),
      })
    },
  }
}

export function normalizeRecordName(name) {
  return String(name ?? '').trim().replace(/\.$/, '').toLowerCase()
}

// Keep one A record for host pointing at ip. Other records at the zone are
// left alone; ambiguous duplicates are reported instead of guessed at.
export async function upsertAddressRecord(client, { host, zone, ip, ttl = 300 }) {
  const wanted = normalizeRecordName(host)
  const records = await client.listRecords(zone, 'A')
  const matching = records.filter(record =>
    String(record.type).toUpperCase() === 'A' &&
    normalizeRecordName(record.name) === wanted)

  if (matching.length === 0) {
    await client.addRecord({ name: host, type: 'A', value: ip, ttl })
    return { action: 'added', ip }
  }
  if (matching.length > 1) {
    if (matching.every(record => String(record.value).trim() === ip))
      return { action: 'unchanged', ip }
    throw new InternetBsError(
      `Multiple A records exist for ${host} (${matching.map(r => r.value).join(', ')}); ` +
      'remove the extra records or update them in the internet.bs control panel',
    )
  }
  const current = matching[0]
  const previous = String(current.value).trim()
  if (previous === ip) return { action: 'unchanged', ip }
  await client.updateRecord(
    { name: current.name, type: 'A', value: current.value, ttl: current.ttl },
    ip,
    ttl,
  )
  return { action: 'updated', ip, previous }
}
