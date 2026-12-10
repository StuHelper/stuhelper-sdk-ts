import { describe, expect, it, vi } from 'vitest'
import { createBrowserTransport } from '../transport/browser.js'
import { createApiClient, type Transport, type TransportRequest, type TransportResponse } from '../transport/index.js'
import {
  ContributionError,
  createContributionClient,
  createCustodyClient,
  createStorageDomain,
  CustodyError,
  defaultQuotaUnit,
  formatBytes,
  formatQuotaInput,
  parseCandidates,
  parseContribution,
  parseCustodyBinding,
  parseCustodyPage,
  parseCustodyPolicy,
  parseMetricsSnapshot,
  parseOwnerContribution,
  parseOwnerPage,
  parsePage,
  parsePolicy,
  parseQuotaBytes,
  parseStatistics,
  type ContributionPaths,
  type Operation,
  type StoragePaths,
} from './storage.js'

const sampleTerms = {
  version: '2026-01',
  digest: 'a'.repeat(64),
  url: 'https://stuhelper.example.edu.cn/legal/contribution-terms',
}

const sampleContribution = {
  id: 'fixture-contribution',
  adapter: 'bhpan',
  revision: 2,
  control_revision: 2,
  applied_revision: 1,
  desired_state: 'active' as const,
  state: 'active' as const,
  reason: '',
  conditions: {
    limit_bytes: 10 * (1024 ** 3),
    personal_reserve: 2 * (1024 ** 3),
    until: '2027-01-01T00:00:00Z',
  },
  consent: sampleTerms,
  accepted_at: '2026-01-01T00:00:00Z',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  display_label: '校园网盘主账号',
  observation: {
    observed_at: '2026-01-02T00:00:00Z',
    authorization_expires_at: '2027-01-01T00:00:00Z',
    quota_expires_at: '2026-06-01T00:00:00Z',
    authorized: true,
    used_bytes: 1024,
    reserved_bytes: 512,
    available_bytes: 8 * (1024 ** 3),
    remaining_replicas: 0,
  },
}

const samplePolicy = {
  terms: sampleTerms,
  adapters: ['bhpan'],
  min_bytes: 1024 ** 3,
  max_bytes: 1024 ** 4,
  min_term_seconds: 86_400,
  max_term_seconds: 365 * 86_400,
  exit_target_seconds: 7 * 86_400,
  max_per_owner: 3,
  observation_max_age_seconds: 3600,
  renewal_notice_seconds: 14 * 86_400,
}

const sampleStatistics = {
  declared_bytes: 100 * (1024 ** 3),
  available_bytes: 80 * (1024 ** 3),
  used_bytes: 15 * (1024 ** 3),
  reserved_bytes: 5 * (1024 ** 3),
  contributions: 4,
  fresh_observations: 4,
  status: 'current' as const,
  generated_at: '2026-01-02T00:00:00Z',
}

const custodyId = '00000000-0000-4000-8000-000000000001'
const sampleCustodyBinding = {
  id: custodyId,
  adapter: 'bhpan' as const,
  revision: 1,
  state: 'pending' as const,
  authorization_expires_at: '2030-01-01T00:00:00Z',
  request_id: custodyId,
  last_error: '' as const,
}

describe('capacity utilities', () => {
  it('formats bytes and round-trips quota inputs across B, GB, and TB', () => {
    expect(formatBytes('en-US', 0)).toContain('0')
    expect(formatBytes('en-US', 1024 ** 3)).toContain('1')
    expect(defaultQuotaUnit(512)).toBe('B')
    expect(defaultQuotaUnit(1024 ** 3)).toBe('GB')
    expect(defaultQuotaUnit(2 * (1024 ** 4))).toBe('TB')

    for (const [bytes, unit] of [
      [0, 'B'],
      [12345, 'B'],
      [10 * (1024 ** 3), 'GB'],
      [10 * (1024 ** 3) + 123456, 'GB'],
      [2 * (1024 ** 4), 'TB'],
    ] as const) {
      const text = formatQuotaInput(bytes, unit)
      expect(parseQuotaBytes(text, unit)).toBe(bytes)
    }

    expect(parseQuotaBytes('-1', 'GB')).toBeUndefined()
    expect(parseQuotaBytes('0.00000000001', 'GB')).toBeUndefined()
    expect(() => formatBytes('en-US', -1)).toThrow(RangeError)
    expect(() => formatQuotaInput(Number.MAX_SAFE_INTEGER + 1, 'GB')).toThrow(RangeError)
  })
})

describe('storage contribution Valibot boundary and openapi-fetch client', () => {
  it('strips private fields and rejects unsafe numbers, malformed dates, bad revisions, and invalid terms', () => {
    const parsed = parseContribution({
      ...sampleContribution,
      credential: 'must-not-appear',
      provider_capacity: { total_bytes: 100 },
    })
    expect(parsed).not.toHaveProperty('credential')
    expect(parsed).not.toHaveProperty('provider_capacity')

    for (const changes of [
      { revision: Number.MAX_SAFE_INTEGER + 1 },
      { updated_at: '2030-01-01' },
      { state: 'invented-success' },
      { control_revision: 3, revision: 2 },
      { applied_revision: 3, control_revision: 2, revision: 4 },
      { display_label: 'a'.repeat(33) },
    ]) {
      expect(() => parseContribution({ ...sampleContribution, ...changes })).toThrow(ContributionError)
    }

    expect(() => parsePolicy({
      ...samplePolicy,
      terms: { ...sampleTerms, url: 'javascript:alert(1)' },
    })).toThrow(ContributionError)
    expect(() => parseStatistics({ ...sampleStatistics, available_bytes: -1 })).toThrow(ContributionError)
  })

  it('preserves nullable observation.observed_at and validates owner provider_capacity & candidates', () => {
    const parsed = parseContribution({
      ...sampleContribution,
      observation: { ...sampleContribution.observation, observed_at: null },
    })
    expect(parsed.observation?.observed_at).toBeNull()

    const legacyOwner = parseOwnerContribution(sampleContribution)
    expect(legacyOwner.provider_capacity).toEqual({
      total_bytes: null,
      used_bytes: null,
      remaining_bytes: null,
      observed_at: null,
      status: 'not_read',
    })

    const ownerPage = parseOwnerPage({
      items: [{
        ...sampleContribution,
        provider_capacity: {
          total_bytes: 1000,
          used_bytes: 200,
          remaining_bytes: 800,
          observed_at: '2026-01-02T00:00:00Z',
          status: 'available',
        },
      }],
      next_cursor: '',
    })
    expect(ownerPage.items[0]?.provider_capacity.status).toBe('available')

    expect(() => parseOwnerContribution({
      ...sampleContribution,
      provider_capacity: {
        total_bytes: null,
        used_bytes: null,
        remaining_bytes: null,
        observed_at: null,
        status: 'not_read',
        recovery: 'waiting_retry',
      },
    })).toThrow(ContributionError)

    const candidates = parseCandidates({
      items: [{
        id: 'inst-1',
        adapter: 'bhpan',
        available_bytes: 500,
        authorization_expires_at: '2027-01-01T00:00:00Z',
        provider_capacity: {
          total_bytes: 1000,
          used_bytes: 200,
          remaining_bytes: 800,
          observed_at: '2026-01-02T00:00:00Z',
          status: 'available',
        },
        safety_margin_bytes: 100,
        max_contributable_bytes: 700,
      }],
      next_cursor: '',
    })
    expect(candidates.items[0]?.max_contributable_bytes).toBe(700)

    expect(() => parseCandidates({
      items: [{
        id: 'inst-1',
        adapter: 'bhpan',
        available_bytes: 500,
        authorization_expires_at: '2027-01-01T00:00:00Z',
        provider_capacity: {
          total_bytes: 1000,
          used_bytes: 200,
          remaining_bytes: 800,
          observed_at: '2026-01-02T00:00:00Z',
          status: 'available',
        },
        safety_margin_bytes: 100,
        max_contributable_bytes: 699,
      }],
      next_cursor: '',
    })).toThrow(ContributionError)

    expect(parsePage({ items: [sampleContribution], next_cursor: '' }).items).toHaveLength(1)
    expect(parseMetricsSnapshot({
      by_state: { active: 2 },
      by_reason: {},
      by_job_state: { complete: 2 },
      exit_overdue: 0,
      cleanup_unconfirmed: 0,
      generated_at: '2026-01-02T00:00:00Z',
    }).exit_overdue).toBe(0)
  })

  it('sends Idempotency-Key, validates 202/id match, and maps HTTP and network errors', async () => {
    const requests: TransportRequest[] = []
    let nextResponse: TransportResponse | Error = {
      status: 202,
      headers: { 'content-type': 'application/json' },
      json: sampleContribution,
    }
    const transport: Transport = async (req) => {
      requests.push(req)
      if (nextResponse instanceof Error) throw nextResponse
      return nextResponse
    }
    const api = createContributionClient(createApiClient<ContributionPaths>({ transport }))
    const operation: Operation = {
      kind: 'command',
      key: 'original-key',
      id: 'fixture-contribution',
      body: { action: 'pause', revision: 2 },
    }
    const accepted = await api.execute(operation, new AbortController().signal)
    expect(accepted.id).toBe('fixture-contribution')
    expect(requests[0]?.url).toBe('/api/v1/storage-contributions/fixture-contribution/commands')
    expect(requests[0]?.headers['idempotency-key'] ?? requests[0]?.headers['Idempotency-Key']).toBe('original-key')

    // 400 with detail_code and min_required_bytes
    nextResponse = {
      status: 400,
      headers: { 'content-type': 'application/json' },
      json: { detail_code: 'limit_exceeds_provider_capacity', min_required_bytes: 2048 },
    }
    await expect(api.execute(operation)).rejects.toMatchObject({
      code: 'invalid',
      uncertain: false,
      detailCode: 'limit_exceeds_provider_capacity',
      minRequiredBytes: 2048,
    })

    // 200 instead of 202 on write -> uncertain incompatible
    nextResponse = {
      status: 200,
      headers: { 'content-type': 'application/json' },
      json: sampleContribution,
    }
    await expect(api.execute(operation)).rejects.toMatchObject({ code: 'incompatible', uncertain: true })

    // Mismatched returned id -> uncertain incompatible
    nextResponse = {
      status: 202,
      headers: { 'content-type': 'application/json' },
      json: { ...sampleContribution, id: 'other-id' },
    }
    await expect(api.execute({ kind: 'retry', key: 'key', id: 'fixture-contribution', body: { revision: 2 } })).rejects.toMatchObject({
      code: 'incompatible',
      uncertain: true,
    })

    // Network loss -> uncertain on write, certain on read
    nextResponse = new Error('network down')
    await expect(api.execute(operation)).rejects.toMatchObject({ code: 'network', uncertain: true })
    await expect(api.policy()).rejects.toMatchObject({ code: 'network', uncertain: false })

    // Reserved path id rejected client-side
    await expect(api.get(undefined, 'operations')).rejects.toMatchObject({ code: 'invalid', uncertain: false })
  })

  it('handles contribution write cancellation across pre-dispatch, in-flight, and post-202 timings', async () => {
    const dispatched = vi.fn()
    let mode: 'abort-inflight' | 'abort-after-202' = 'abort-inflight'
    let currentController!: AbortController

    const transport: Transport = async (req): Promise<TransportResponse> => {
      dispatched(req.url)
      if (mode === 'abort-inflight') {
        currentController.abort()
        throw new DOMException('Aborted', 'AbortError')
      }
      currentController.abort()
      return {
        status: 202,
        headers: { 'content-type': 'application/json' },
        json: sampleContribution,
      }
    }
    const api = createContributionClient(createApiClient<ContributionPaths>({ transport }))
    const operation: Operation = {
      kind: 'command',
      key: 'abort-timing-key',
      id: 'fixture-contribution',
      body: { action: 'pause', revision: 2 },
    }

    // 1. Pre-dispatch abort (already aborted before execute): never calls transport
    const preAborted = new AbortController()
    preAborted.abort()
    await expect(api.execute(operation, preAborted.signal)).rejects.toThrow()
    expect(dispatched).not.toHaveBeenCalled()

    // 1b. Pre-dispatch async-gap abort (aborted synchronously right after execute returns Promise):
    // underlying transport is never invoked (0 calls) and failure is NOT marked uncertain: true.
    const asyncGapController = new AbortController()
    const asyncGapPromise = api.execute(operation, asyncGapController.signal)
    asyncGapController.abort()
    await expect(asyncGapPromise).rejects.toSatisfy((err: unknown) => !(err instanceof ContributionError && err.uncertain))
    expect(dispatched).not.toHaveBeenCalled()

    // 2. In-flight abort: preserves uncertain: true so caller retains Idempotency-Key
    mode = 'abort-inflight'
    currentController = new AbortController()
    await expect(api.execute(operation, currentController.signal)).rejects.toMatchObject({
      code: 'network',
      uncertain: true,
    })
    expect(dispatched).toHaveBeenCalledTimes(1)

    // 3. Post-202 abort: preserves already-accepted 202 response
    mode = 'abort-after-202'
    currentController = new AbortController()
    const accepted = await api.execute(operation, currentController.signal)
    expect(accepted.id).toBe('fixture-contribution')
  })
})

describe('storage custody Valibot boundary and openapi-fetch client', () => {
  it('enforces allowlisted fields and validates policy & binding constraints', () => {
    expect(parseCustodyBinding({ ...sampleCustodyBinding, password: 'secret', root: '/private' })).toEqual(sampleCustodyBinding)
    for (const change of [
      { revision: 1.2 },
      { state: 'enabled' },
      { authorization_expires_at: '2030-01-01' },
      { request_id: '', state: 'pending' },
    ]) {
      expect(() => parseCustodyBinding({ ...sampleCustodyBinding, ...change })).toThrow(CustodyError)
    }
    expect(parseCustodyBinding({ ...sampleCustodyBinding, state: 'ready', request_id: '' }).request_id).toBe('')
    expect(parseCustodyBinding({ ...sampleCustodyBinding, authorization_expires_at: '2030-01-01t00:00:00z' }).authorization_expires_at).toBe('2030-01-01t00:00:00z')
    expect(() => parseCustodyBinding({ ...sampleCustodyBinding, authorization_expires_at: '2030-02-30T00:00:00Z' })).toThrow(CustodyError)
    expect(parseContribution({ ...sampleContribution, updated_at: '2026-01-02t00:00:00z' }).updated_at).toBe('2026-01-02t00:00:00z')
    expect(() => parseContribution({ ...sampleContribution, updated_at: '2026-02-30T00:00:00Z' })).toThrow(ContributionError)
    expect(parseCustodyPage({ items: [sampleCustodyBinding], next_cursor: '' }).items).toHaveLength(1)
    expect(() => parseCustodyPolicy({
      version: 'v1',
      digest: 'a'.repeat(64),
      url: 'http://example.invalid',
      max_term_seconds: 86_400,
    })).toThrow(CustodyError)
    expect(parseCustodyPolicy({
      version: 'v1',
      digest: 'a'.repeat(64),
      url: 'https://stuhelper.example.edu.cn/legal/custody',
      max_term_seconds: 86_400,
    }).version).toBe('v1')
  })

  it('handles uncertain mutation mismatches, Retry-After extraction, and requestStatus recovery', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...sampleCustodyBinding, request_id: 'wrong' }, { status: 202 }))
      .mockRejectedValueOnce(new Error('fixture network loss'))
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ retry_after_seconds: 45 }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ retry_after_seconds: 45 }, { status: 200 }))
      .mockResolvedValueOnce(new Response('<html>busy</html>', { status: 200, headers: { 'Content-Type': 'text/html', 'Retry-After': '30' } }))
      .mockResolvedValueOnce(Response.json(sampleCustodyBinding, { status: 200 }))

    const storage = createStorageDomain({ transport: createBrowserTransport(fetcher) })
    const custody = createCustodyClient(storage.storage as ReturnType<typeof createApiClient<StoragePaths>>)
    const signal = new AbortController().signal

    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'incompatible',
      uncertain: true,
    })
    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'network',
      uncertain: true,
    })
    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'forbidden',
      uncertain: false,
    })
    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'unavailable',
      uncertain: true,
      retryAfterSeconds: 45,
    })
    // Unexpected 200 JSON on 202 mutation -> unavailable + uncertain + retry_after_seconds preserved
    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'unavailable',
      uncertain: true,
      retryAfterSeconds: 45,
    })
    // Unexpected 200 HTML on 202 mutation -> unavailable + uncertain + Retry-After header preserved
    await expect(custody.resume(parseCustodyBinding(sampleCustodyBinding), signal)).rejects.toMatchObject({
      code: 'unavailable',
      uncertain: true,
      retryAfterSeconds: 30,
    })

    const recovered = await custody.requestStatus(custodyId, signal)
    expect(recovered).toEqual(sampleCustodyBinding)
    expect(fetcher.mock.calls[6]?.[0]).toBe(`/api/v1/storage/custody/requests/${custodyId}`)
  })
})
