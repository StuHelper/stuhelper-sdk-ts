import { describe, expect, it, vi } from 'vitest'
import { createCatalogDomain } from './domains/catalog.js'
import { createGuardDomain } from './domains/guard.js'
import { ApiError } from './errors.js'
import { createGuardCoordinator } from './guard.js'
import { HttpClient, unwrapApiResponse, type Transport, type TransportRequest, type TransportResponse } from './transport/index.js'

function challenge403Body(nonce = 'chg_019', category = 'review.read', level: 'L1' | 'L2' | 'L3' = 'L2') {
  return {
    type: 'https://stuhelper.com/problems/challenge-required',
    title: '需要完成安全验证',
    status: 403,
    code: 'forbidden',
    subcode: 'challenge_required',
    request_id: 'req_019',
    challenge: {
      nonce,
      provider: 'tencent_captcha',
      level,
      captcha_app_id: '1900000001',
      category,
      expires_at: '2099-12-09T12:10:00Z',
    },
  }
}

describe('GUARD-REPLAY-01 403 challenge_required suspend and replay coordinator', () => {
  it('opens a single challenge modal for 4 concurrent 403 responses and replays immutable payload with original Idempotency-Key', async () => {
    const onDenied = vi.fn()
    let resolveModal!: (value: { ticket: string; randstr: string }) => void
    let markModalOpened!: () => void
    const modalOpened = new Promise<void>((resolve) => { markModalOpened = resolve })
    const onChallenge = vi.fn(() => new Promise<{ ticket: string; randstr: string }>((resolve) => {
      resolveModal = resolve
      markModalOpened()
    }))
    let passIssued = false

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.url.startsWith('/api/v1/guard/challenges/verify')) {
        passIssued = true
        return {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          json: {
            pass_token: 'gp_valid_token',
            expires_at: '2099-12-09T12:10:00Z',
            remaining_quota: 30,
          },
        }
      }
      if (!passIssued || req.headers['X-Guard-Pass'] !== 'gp_valid_token') {
        return {
          status: 403,
          headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
          json: challenge403Body(),
        }
      }
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        json: {
          ok: true,
          url: req.url,
          key: req.headers['Idempotency-Key'] ?? null,
          body: typeof req.body === 'string' ? JSON.parse(req.body) : null,
        },
      }
    }

    const guardDomain = createGuardDomain({ transport })
    const coordinator = createGuardCoordinator({
      onChallenge,
      verifyChallenge: (input, signal) => guardDomain.verifyChallenge(input, signal),
    })
    const http = new HttpClient(transport, { guard: coordinator, onDenied })

    const mutablePayload = { answer: 1 }
    const pending = Promise.all([
      http.json('/api/v1/reviews/1', (v) => v as { ok: boolean; url: string }),
      http.json('/api/v1/reviews/2', (v) => v as { ok: boolean; url: string }),
      http.json('/api/v1/reviews/3', (v) => v as { ok: boolean; url: string }),
      http.json('/api/v1/reviews', (v) => v as { ok: boolean; key: string; body: { answer: number } }, {
        method: 'POST',
        body: mutablePayload,
        key: 'idem-preserve-me',
      }),
    ])

    await modalOpened
    // Mutating caller draft while suspended must never alter the replayed payload.
    mutablePayload.answer = 2
    resolveModal({ ticket: 't_ok', randstr: '@rand' })

    const results = await pending
    expect(onChallenge).toHaveBeenCalledTimes(1)
    expect(onDenied).not.toHaveBeenCalled()
    expect(results[3]).toEqual({
      ok: true,
      url: '/api/v1/reviews',
      key: 'idem-preserve-me',
      body: { answer: 1 },
    })
    expect(coordinator.inFlight).toBe(false)
    expect(coordinator.queueSize).toBe(0)
    expect(coordinator.getPassToken('review.read')).toBe('gp_valid_token')
  })

  it('cancels in-flight challenges synchronously on clearPass so account switch never replays stale writes', async () => {
    let activeAuth = 'Bearer acct-a'
    const sentAuths: string[] = []
    let resolveModal!: (value: { ticket: string; randstr: string }) => void
    let markModalOpened!: () => void
    const modalOpened = new Promise<void>((resolve) => { markModalOpened = resolve })
    const coordinator = createGuardCoordinator({
      onChallenge: () => new Promise((resolve) => {
        resolveModal = resolve
        markModalOpened()
      }),
      verifyChallenge: async () => ({
        pass_token: 'gp_stale',
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 30,
      }),
    })

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      sentAuths.push(req.headers.Authorization ?? '')
      if (req.headers['X-Guard-Pass']) {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { ok: true } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body() }
    }
    const http = new HttpClient(transport, {
      guard: coordinator,
      defaultHeaders: () => ({ Authorization: activeAuth }),
    })

    const writePromise = http.raw('/api/v1/reviews', { method: 'POST', body: { text: 'a' }, key: 'k-a' })
    await modalOpened
    expect(coordinator.inFlight).toBe(true)

    // User switches account while challenge modal is open.
    activeAuth = 'Bearer acct-b'
    coordinator.clearPass()
    expect(coordinator.inFlight).toBe(false)

    await expect(writePromise).rejects.toMatchObject({ code: 'cancelled' })
    resolveModal({ ticket: 't_late', randstr: '@late' })
    await Promise.resolve()
    expect(coordinator.getPassToken('review.read')).toBeUndefined()
    expect(sentAuths).toEqual(['Bearer acct-a'])
  })

  it('handles mixed challenge categories and low pass quota cleanly without stacking modals or losing requests', async () => {
    let concurrentModals = 0
    let maxConcurrentModals = 0
    let seq = 0
    const passQuota = new Map<string, { category: string; remaining: number }>()

    const coordinator = createGuardCoordinator({
      onChallenge: async (challenge) => {
        concurrentModals++
        maxConcurrentModals = Math.max(maxConcurrentModals, concurrentModals)
        await Promise.resolve()
        concurrentModals--
        return { ticket: `t_${challenge.category}_${++seq}`, randstr: '@r' }
      },
      verifyChallenge: async (input) => {
        const category = input.ticket.includes('catalog.detail') ? 'catalog.detail' : 'review.read'
        const token = `gp_${category}_${seq}`
        passQuota.set(token, { category, remaining: 2 })
        return { pass_token: token, expires_at: '2099-12-09T12:10:00Z', remaining_quota: 2 }
      },
    })

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      const category = req.url.includes('/catalog/') ? 'catalog.detail' : 'review.read'
      const token = req.headers['X-Guard-Pass']
      const slot = token ? passQuota.get(token) : undefined
      if (slot && slot.category === category && slot.remaining > 0) {
        slot.remaining--
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { url: req.url } }
      }
      return {
        status: 403,
        headers: { 'content-type': 'application/problem+json' },
        json: challenge403Body(`chg_${category}`, category, 'L2'),
      }
    }

    const http = new HttpClient(transport, { guard: coordinator })
    // 4 concurrent requests: 2 review.read + 2 catalog.detail, plus 2 extra review.read to exhaust quota=2.
    const mixed = await Promise.all([
      http.json('/api/v1/reviews/1', (v) => v as { url: string }),
      http.json('/api/v1/reviews/2', (v) => v as { url: string }),
      http.json('/api/v1/reviews/3', (v) => v as { url: string }),
      http.json('/api/v1/reviews/4', (v) => v as { url: string }),
      http.json('/api/v1/catalog/objects/c1', (v) => v as { url: string }),
      http.json('/api/v1/catalog/objects/c2', (v) => v as { url: string }),
    ])

    expect(maxConcurrentModals).toBe(1)
    expect(mixed.map((item) => item.url)).toEqual([
      '/api/v1/reviews/1',
      '/api/v1/reviews/2',
      '/api/v1/reviews/3',
      '/api/v1/reviews/4',
      '/api/v1/catalog/objects/c1',
      '/api/v1/catalog/objects/c2',
    ])
  })

  it('settles immediately when the sole waiter aborts and bypasses verify path even with query string', async () => {
    // Modal never resolves on its own even when signal aborts (worst-case sluggish host widget).
    let modalCalls = 0
    let markFirstModalOpened!: () => void
    const firstModalOpened = new Promise<void>((resolve) => { markFirstModalOpened = resolve })
    const coordinator = createGuardCoordinator({
      maxWaitMs: 60_000,
      onChallenge: (_challenge, _signal) => {
        modalCalls++
        if (modalCalls === 1) {
          markFirstModalOpened()
          return new Promise(() => {})
        }
        return Promise.resolve({ ticket: 't_second', randstr: '@ok' })
      },
      verifyChallenge: async (input) => {
        // Verify via HttpClient with query params must NOT deadlock on guard interceptor.
        return http.json('/api/v1/guard/challenges/verify?locale=zh', (v) => v as { pass_token: string; expires_at: string; remaining_quota: number }, {
          method: 'POST',
          body: input,
        })
      },
    })

    let allowNext = false
    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.url.startsWith('/api/v1/guard/challenges/verify')) {
        allowNext = true
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          json: { pass_token: 'gp_verify_ok', expires_at: '2099-12-09T12:10:00Z', remaining_quota: 5 },
        }
      }
      if (allowNext || req.headers['X-Guard-Pass'] === 'gp_verify_ok') {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { ok: true } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body() }
    }
    const http = new HttpClient(transport, { guard: coordinator })

    const ac = new AbortController()
    const p1 = http.raw('/api/v1/reviews/1', { signal: ac.signal })
    await firstModalOpened
    ac.abort()
    await expect(p1).rejects.toMatchObject({ code: 'cancelled' })
    // Synchronously cleared without blocking subsequent requests for 60s.
    expect(coordinator.inFlight).toBe(false)
    expect(coordinator.queueSize).toBe(0)

    const p2 = await http.json('/api/v1/reviews/2', (v) => v as { ok: boolean })
    expect(p2.ok).toBe(true)
    expect(modalCalls).toBe(2)
  })

  it('cleanly rejects all suspended callers with challenge_cancelled when user closes modal and enforces queue cap', async () => {
    const onDenied = vi.fn()
    let modalCalls = 0
    const coordinator = createGuardCoordinator({
      maxQueueSize: 2,
      onChallenge: async () => {
        modalCalls++
        if (modalCalls === 1) return null
        return { ticket: 't_retry', randstr: '@ok' }
      },
      verifyChallenge: async () => ({
        pass_token: 'gp_after_retry',
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 30,
      }),
    })

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.headers['X-Guard-Pass'] === 'gp_after_retry') {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { id: 'c1', school_id: 's1', kind: 'course', name: 'Math', status: 'active', revision: 1 } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body() }
    }

    const catalog = createCatalogDomain({ transport, guard: coordinator, onDenied })
    const settled = await Promise.allSettled([
      catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } } }),
      catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c2' } } }),
    ])

    for (const outcome of settled) {
      expect(outcome.status).toBe('rejected')
      if (outcome.status === 'rejected') {
        expect(outcome.reason).toBeInstanceOf(ApiError)
        expect(outcome.reason.code).toBe('challenge_cancelled')
        expect(outcome.reason.denied).toBe(false)
      }
    }
    expect(onDenied).not.toHaveBeenCalled()
    expect(coordinator.inFlight).toBe(false)

    const nextRes = await catalog.client.GET('/api/v1/catalog/objects/{id}', { params: { path: { id: 'c1' } } })
    expect(unwrapApiResponse(nextRes).id).toBe('c1')
    expect(modalCalls).toBe(2)
  })

  it('tracks escalated same-category levels, preserves FIFO modal order on cancel, enforces capacity before modal creation, and overrides stale X-Guard-Pass', async () => {
    // 1. L1 + L3 same category -> queueSize counts both and clearPass cancels both synchronously.
    let openedA!: () => void
    const aOpened = new Promise<void>((resolve) => { openedA = resolve })
    let resolveA!: (value: { ticket: string; randstr: string }) => void
    const events: string[] = []
    const coordinator = createGuardCoordinator({
      onChallenge: (challenge) => {
        events.push(`open:${challenge.category}:${challenge.level}`)
        if (challenge.level === 'L1') {
          openedA()
          return new Promise((resolve) => { resolveA = resolve })
        }
        return new Promise(() => {})
      },
      verifyChallenge: async () => ({
        pass_token: 'gp_fresh',
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 5,
      }),
    })

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.url === '/api/v1/l1') {
        return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body('n1', 'review.read', 'L1') }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body('n3', 'review.read', 'L3') }
    }
    const http = new HttpClient(transport, { guard: coordinator })
    const pL1 = http.raw('/api/v1/l1')
    await aOpened
    const pL3 = http.raw('/api/v1/l3')
    await Promise.resolve()
    await Promise.resolve()
    expect(coordinator.queueSize).toBe(2)
    coordinator.clearPass()
    await expect(pL1).rejects.toMatchObject({ code: 'cancelled' })
    await expect(pL3).rejects.toMatchObject({ code: 'cancelled' })
    expect(coordinator.queueSize).toBe(0)
    expect(coordinator.inFlight).toBe(false)
    resolveA({ ticket: 'late', randstr: '@r' })

    // 2. FIFO modal lock: A open, B queued and cancelled, C must NOT open while A is still open.
    const modalLog: string[] = []
    let resolveFirst!: (v: { ticket: string; randstr: string }) => void
    let firstReady!: () => void
    const firstOpened = new Promise<void>((resolve) => { firstReady = resolve })
    const coordFifo = createGuardCoordinator({
      onChallenge: (ch) => {
        modalLog.push(ch.category)
        if (ch.category === 'cat.a') {
          firstReady()
          return new Promise((resolve) => { resolveFirst = resolve })
        }
        return Promise.resolve({ ticket: `t_${ch.category}`, randstr: '@ok' })
      },
      verifyChallenge: async (input) => ({
        pass_token: `gp_${input.ticket}`,
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 5,
      }),
    })
    const fifoTransport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      const cat = req.url.slice('/api/v1/'.length)
      if (req.headers['X-Guard-Pass'] === `gp_t_${cat}` || (cat === 'cat.a' && req.headers['X-Guard-Pass'] === 'gp_t_a')) {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { cat } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body(`n_${cat}`, cat, 'L1') }
    }
    const fifoHttp = new HttpClient(fifoTransport, { guard: coordFifo })
    const pA = fifoHttp.raw('/api/v1/cat.a')
    await firstOpened
    const abortB = new AbortController()
    const pB = fifoHttp.raw('/api/v1/cat.b', { signal: abortB.signal })
    await Promise.resolve()
    const pC = fifoHttp.raw('/api/v1/cat.c')
    await Promise.resolve()
    abortB.abort()
    await expect(pB).rejects.toMatchObject({ code: 'cancelled' })
    await Promise.resolve()
    // C must still be waiting behind A while A is open.
    expect(modalLog).toEqual(['cat.a'])
    resolveFirst({ ticket: 't_a', randstr: '@ok' })
    await Promise.all([pA, pC])
    expect(modalLog).toEqual(['cat.a', 'cat.c'])

    // 3. Capacity check before modal creation & stale X-Guard-Pass override.
    let overflowModals = 0
    const capCoord = createGuardCoordinator({
      maxQueueSize: 1,
      onChallenge: () => {
        overflowModals++
        return new Promise((resolve) => setTimeout(() => resolve({ ticket: 't_new', randstr: '@ok' }), 15))
      },
      verifyChallenge: async () => ({
        pass_token: 'gp_new_token',
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 5,
      }),
    })
    const seenPass: string[] = []
    const capTransport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      seenPass.push(req.headers['X-Guard-Pass'] ?? '')
      if (req.headers['X-Guard-Pass'] === 'gp_new_token') {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { ok: true } }
      }
      const cat = req.url.endsWith('/1') ? 'c1' : 'c2'
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body(`n_${cat}`, cat, 'L1') }
    }
    const capHttp = new HttpClient(capTransport, { guard: capCoord })
    const firstReq = capHttp.raw('/api/v1/1', { headers: { 'X-Guard-Pass': 'gp_stale_token' } })
    await Promise.resolve()
    await Promise.resolve()
    await expect(capHttp.raw('/api/v1/2')).rejects.toMatchObject({ code: 'rate_limited', status: 429 })
    expect((await firstReq).status).toBe(200)
    expect(overflowModals).toBe(1)
    expect(seenPass).toContain('gp_stale_token')
    expect(seenPass).toContain('gp_new_token')

    // 4. Cumulative per-call maxWaitMs caps total wait across multi-round quota rollover.
    let round = 0
    const quota = new Map<string, number>()
    const deadlineCoord = createGuardCoordinator({
      maxWaitMs: 85,
      onChallenge: () => new Promise((resolve) => setTimeout(() => resolve({ ticket: `t_${++round}`, randstr: '@r' }), 55)),
      verifyChallenge: async (input) => {
        const token = `gp_${input.ticket}`
        quota.set(token, 1)
        return { pass_token: token, expires_at: '2099-12-09T12:10:00Z', remaining_quota: 1 }
      },
    })
    const deadlineTransport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      const token = req.headers['X-Guard-Pass']
      const left = token ? (quota.get(token) ?? 0) : 0
      if (token && left > 0) {
        quota.set(token, left - 1)
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { ok: true } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body(`n_${round}`, 'review.read', 'L1') }
    }
    const deadlineHttp = new HttpClient(deadlineTransport, { guard: deadlineCoord })
    const outcomes = await Promise.allSettled([
      deadlineHttp.raw('/api/v1/r1'),
      deadlineHttp.raw('/api/v1/r2'),
    ])
    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled')
    const rejected = outcomes.filter((o) => o.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ code: 'challenge_timeout', status: 403 })
  })

  it('supports wechat_miniprogram captcha proof without randstr and forwards client_type', async () => {
    const verifyInputs: unknown[] = []
    const coordinator = createGuardCoordinator({
      onChallenge: async () => ({ ticket: 't_mini_official', clientType: 'wechat_miniprogram' }),
      verifyChallenge: async (input) => {
        verifyInputs.push(input)
        return {
          pass_token: 'gp_mini_ok',
          expires_at: '2099-12-09T12:10:00Z',
          remaining_quota: 5,
        }
      },
    })
    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.headers['X-Guard-Pass'] === 'gp_mini_ok') {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { ok: true } }
      }
      return { status: 403, headers: { 'content-type': 'application/problem+json' }, json: challenge403Body('chg_mini_1', 'review.read', 'L1') }
    }
    const http = new HttpClient(transport, { guard: coordinator })
    const res = await http.json('/api/v1/reviews/1', (v) => v as { ok: boolean })
    expect(res.ok).toBe(true)
    expect(verifyInputs).toEqual([
      {
        nonce: 'chg_mini_1',
        ticket: 't_mini_official',
        client_type: 'wechat_miniprogram',
      },
    ])
  })

  it('shows one fresh challenge when a previous call left a rejected cached pass', async () => {
    let prompts = 0
    const guard = createGuardCoordinator({
      onChallenge: async () => ({ ticket: String(++prompts), randstr: 'fixture' }),
      verifyChallenge: async () => ({ pass_token: 'fresh-' + prompts, expires_at: '2099-12-09T12:10:00Z', remaining_quota: 4 }),
    })
    let attempts = 0
    const http = new HttpClient(async () => ++attempts % 2 === 1
      ? { status: 403, headers: {}, json: challenge403Body('challenge-' + attempts, 'review.read', 'L1') }
      : { status: 200, headers: {}, json: { ok: true } }, { guard })
    for (const url of ['/api/v1/reviews/1', '/api/v1/reviews/2']) {
      await expect(http.json(url, value => value)).resolves.toEqual({ ok: true })
    }
    expect(prompts).toBe(2)
  })

  it('trips replay breaker when server rejects a pass with remaining_quota === 1', async () => {
    let challengeCount = 0
    const coordinator = createGuardCoordinator({
      maxReplayAttempts: 1,
      onChallenge: async () => {
        challengeCount++
        return { ticket: `t_q1_${challengeCount}`, randstr: `r_q1_${challengeCount}` }
      },
      verifyChallenge: async () => ({
        pass_token: `gp_q1_${challengeCount}`,
        expires_at: '2099-12-09T12:10:00Z',
        remaining_quota: 1,
      }),
    })
    const transport: Transport = async (): Promise<TransportResponse> => ({
      status: 403,
      headers: { 'content-type': 'application/problem+json' },
      json: challenge403Body('chg_q1', 'review.read', 'L1'),
    })
    const http = new HttpClient(transport, { guard: coordinator })
    await expect(http.json('/api/v1/reviews/1', (v) => v)).rejects.toMatchObject({
      code: 'challenge_required',
      status: 403,
    })
    expect(challengeCount).toBe(1)
  })
})
