import { describe, expect, it, vi } from 'vitest'
import { guardCategoryForRequest, guardPassHeader } from '../guard.js'
import { textEncodingHeader, textEncodingVersion } from '../text-encoding.js'
import {
  clientHeader,
  EtagMemoryCache,
  unwrapApiResponse,
  type Transport,
  type TransportRequest,
  type TransportResponse,
} from '../transport/index.js'
import { createWechatTransport } from '../transport/wechat.js'
import { createSdkClient } from './client.js'

describe('guardCategoryForRequest', () => {
  it('maps protected reading endpoints and leaves non-guard endpoints undefined', () => {
    expect(guardCategoryForRequest('/api/v1/catalog/directory?kind=course', 'GET')).toBe('catalog.list')
    expect(guardCategoryForRequest('/api/v1/catalog/directory?kind=teacher', 'GET')).toBe('teacher.list')
    expect(guardCategoryForRequest('/api/v1/catalog/objects/lookup?ids=c1,c2', 'GET')).toBe('catalog.detail')
    expect(guardCategoryForRequest('/api/v1/reviews?target_id=c1', 'GET')).toBe('review.read')
    expect(guardCategoryForRequest('/api/v1/resources/items/r1/download', 'GET')).toBe('resource.download')
    expect(guardCategoryForRequest('/api/v1/media/archives/manifest', 'POST')).toBe('resource.meta')
    expect(guardCategoryForRequest('/api/v1/media/archives/content', 'POST')).toBe('resource.download')
    expect(guardCategoryForRequest('/api/v1/search?q=math', 'GET')).toBe('search')

    expect(guardCategoryForRequest('/api/v1/auth/session', 'GET')).toBeUndefined()
    expect(guardCategoryForRequest('/api/v1/notifications', 'GET')).toBeUndefined()
    expect(guardCategoryForRequest('/api/v1/reviews', 'POST')).toBeUndefined()
    expect(guardCategoryForRequest('/api/v1/guard/challenges/verify', 'POST')).toBeUndefined()
    expect(guardCategoryForRequest('/api/v1/open-platform/data/catalog', 'GET')).toBeUndefined()
    expect(guardCategoryForRequest('/api/v1/open-platform/data/public_reviews', 'GET')).toBeUndefined()
  })
})

describe('createSdkClient unified factory', () => {
  it('injects X-StuHelper-Client and X-Review-Text-Encoding, suspends/replays 403 challenge_required once, and does not block non-guard endpoints', async () => {
    const seenRequests: TransportRequest[] = []
    let releaseChallenge!: (proof: { ticket: string; randstr: string }) => void
    const onChallenge = vi.fn(() => new Promise<{ ticket: string; randstr: string }>((resolve) => {
      releaseChallenge = resolve
    }))

    const transport: Transport = async (req): Promise<TransportResponse> => {
      seenRequests.push(req)
      if (req.url === '/api/v1/guard/challenges/verify') {
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          json: {
            pass_token: 'pass-tok-1',
            expires_at: '2030-01-01T00:10:00Z',
            remaining_quota: 30,
          },
        }
      }
      if (req.url === '/api/v1/auth/session') {
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          json: { authenticated: true },
        }
      }
      if (req.url.startsWith('/api/v1/reviews')) {
        if (req.headers[guardPassHeader] !== 'pass-tok-1') {
          return {
            status: 403,
            headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
            json: {
              status: 403,
              code: 'forbidden',
              subcode: 'challenge_required',
              challenge: {
                nonce: 'nonce-1',
                provider: 'tencent_captcha',
                level: 'L1',
                captcha_app_id: '199999999',
                category: 'review.read',
                expires_at: '2030-01-01T00:05:00Z',
              },
            },
          }
        }
        return {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'private, no-cache', etag: '"rev-1"' },
          json: { items: [] },
        }
      }
      if (req.url.startsWith('/api/v1/search/popular')) {
        return {
          status: 429,
          headers: { 'content-type': 'application/problem+json', 'retry-after': '17' },
          json: { status: 429, code: 'search_rate_limited', request_id: 'req_429' },
        }
      }
      return { status: 200, headers: { 'content-type': 'application/json' }, json: {} }
    }

    const sdk = createSdkClient({
      transport,
      client: 'web',
      defaultHeaders: () => ({ 'Accept-Language': 'zh-CN' }),
      onChallenge,
    })

    // All expected domains are exposed on SdkClient
    expect(sdk.catalog).toBeDefined()
    expect(sdk.reviews).toBeDefined()
    expect(sdk.resources).toBeDefined()
    expect(sdk.media).toBeDefined()
    expect(sdk.storage.contributions).toBeDefined()
    expect(sdk.storage.custody).toBeDefined()
    expect(sdk.verification.qqBinding).toBeDefined()
    expect(sdk.profiles).toBeDefined()
    expect(sdk.favorites).toBeDefined()
    expect(sdk.notifications).toBeDefined()
    expect(sdk.search).toBeDefined()
    expect(sdk.groups).toBeDefined()
    expect(sdk.billing).toBeDefined()
    expect(sdk.openPlatform).toBeDefined()
    expect(sdk.legal).toBeDefined()
    expect(sdk.session).toBeDefined()
    expect(sdk.guard).toBeDefined()
    expect(sdk.admin).toBeDefined()
    expect(sdk.policies).toBe(sdk.platform.policies)

    // Trigger two concurrent review reads that hit 403 challenge_required
    const p1 = sdk.reviews.client.GET('/api/v1/reviews', { params: { query: { target_id: 'c1' } } })
    const p2 = sdk.reviews.client.GET('/api/v1/reviews', { params: { query: { target_id: 'c2' } } })

    await vi.waitFor(() => expect(onChallenge).toHaveBeenCalledTimes(1))

    // Non-guard endpoint (/api/v1/auth/session) must complete immediately without waiting for the reading challenge
    const sessionRes = await sdk.session.GET('/api/v1/auth/session')
    expect(sessionRes.response.status).toBe(200)
    const sessionReq = seenRequests.find((r) => r.url === '/api/v1/auth/session')
    expect(sessionReq?.headers[clientHeader]).toBe('web')
    expect(sessionReq?.headers['Accept-Language']).toBe('zh-CN')
    expect(sessionReq?.headers[guardPassHeader]).toBeUndefined()

    // Solve challenge -> both review reads replay with X-Guard-Pass and X-Review-Text-Encoding
    releaseChallenge({ ticket: 't-1', randstr: '@abc' })
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1.response.status).toBe(200)
    expect(r2.response.status).toBe(200)
    expect(onChallenge).toHaveBeenCalledTimes(1)

    const replayedReviewReqs = seenRequests.filter((r) => r.url.startsWith('/api/v1/reviews') && r.headers[guardPassHeader] === 'pass-tok-1')
    expect(replayedReviewReqs).toHaveLength(2)
    for (const req of replayedReviewReqs) {
      expect(req.headers[clientHeader]).toBe('web')
      expect(req.headers[textEncodingHeader]).toBe(textEncodingVersion)
    }

    // 429 Retry-After + ProblemDetails normalization directly via sdk.call
    await expect(
      sdk.call(sdk.search.GET('/api/v1/search/popular', { params: { query: { kind: 'course' } } })),
    ).rejects.toMatchObject({
      code: 'rate_limited',
      status: 429,
      requestId: 'req_429',
      retryAfter: 17,
      isRateLimited: true,
    })

    // Valid empty-body 200 HEAD response succeeds cleanly through sdk.call and sdk.unwrap,
    // even when an onResponse middleware replaces the Response with response.clone()
    const headResult = await sdk.call(sdk.reviews.client.HEAD('/api/v1/reviews', { params: { query: { target_id: 'c1' } } }))
    expect(headResult).toBeUndefined()
    const cloneMiddleware = { onResponse: ({ response }: { response: Response }) => response.clone() }
    sdk.reviews.client.use(cloneMiddleware)
    try {
      const clonedHeadRaw = await sdk.reviews.client.HEAD('/api/v1/reviews', { params: { query: { target_id: 'c1' } } })
      expect(sdk.unwrap(clonedHeadRaw)).toBeUndefined()
      expect(await sdk.call(sdk.reviews.client.HEAD('/api/v1/reviews', { params: { query: { target_id: 'c1' } } }))).toBeUndefined()
    } finally {
      sdk.reviews.client.eject(cloneMiddleware)
    }

    // HttpClient.raw binary upload deduplicates Content-Type case-insensitively
    await sdk.http.raw('/api/v1/media/uploads/u1/content', {
      method: 'PUT',
      bytes: new Uint8Array([1, 2, 3]),
      headers: { 'content-type': 'image/png' },
    })
    const uploadReq = seenRequests.find((r) => r.url === '/api/v1/media/uploads/u1/content')
    const contentTypeKeys = Object.keys(uploadReq?.headers ?? {}).filter((k) => k.toLowerCase() === 'content-type')
    expect(contentTypeKeys).toEqual(['content-type'])
    expect(uploadReq?.headers['content-type']).toBe('image/png')
  })

  it('keeps delegated open-platform reads independent of user-session Guard challenges and pass quota', async () => {
    const seen: TransportRequest[] = []
    let releaseChallenge!: (proof: { ticket: string; randstr: string }) => void
    const onChallenge = vi.fn(() => new Promise<{ ticket: string; randstr: string }>((resolve) => {
      releaseChallenge = resolve
    }))

    const transport: Transport = async (req): Promise<TransportResponse> => {
      seen.push(req)
      if (req.url === '/api/v1/guard/challenges/verify') {
        return {
          status: 200,
          headers: { 'content-type': 'application/json' },
          json: { pass_token: 'session-pass-1', expires_at: '2030-01-01T00:10:00Z', remaining_quota: 2 },
        }
      }
      if (req.url.startsWith('/api/v1/open-platform/data/catalog')) {
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { items: [] } }
      }
      if (req.url.startsWith('/api/v1/catalog/directory')) {
        if (req.headers[guardPassHeader] !== 'session-pass-1') {
          return {
            status: 403,
            headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
            json: {
              status: 403,
              code: 'forbidden',
              subcode: 'challenge_required',
              challenge: {
                nonce: 'nonce-cat',
                provider: 'tencent_captcha',
                level: 'L1',
                captcha_app_id: '199999999',
                category: 'catalog.list',
                expires_at: '2030-01-01T00:05:00Z',
              },
            },
          }
        }
        return { status: 200, headers: { 'content-type': 'application/json' }, json: { items: [] } }
      }
      return { status: 200, headers: { 'content-type': 'application/json' }, json: {} }
    }

    const sdk = createSdkClient({ transport, client: 'web', onChallenge })
    const userCatalogReq = sdk.catalog.client.GET('/api/v1/catalog/directory', { params: { query: { kind: 'course' } } })
    await vi.waitFor(() => expect(onChallenge).toHaveBeenCalledTimes(1))

    // Delegated read must execute immediately without waiting for the catalog.list challenge
    const delegatedDuring = await sdk.http.raw('/api/v1/open-platform/data/catalog?kind=course')
    expect(delegatedDuring.status).toBe(200)

    releaseChallenge({ ticket: 't-cat', randstr: '@cat' })
    expect((await userCatalogReq).response.status).toBe(200)

    // Delegated read after pass issuance must NOT receive X-Guard-Pass or consume remaining quota
    await sdk.http.raw('/api/v1/open-platform/data/catalog?kind=course')
    const delegatedReqs = seen.filter((r) => r.url.startsWith('/api/v1/open-platform/data/catalog'))
    expect(delegatedReqs).toHaveLength(2)
    for (const req of delegatedReqs) {
      expect(req.headers[guardPassHeader]).toBeUndefined()
    }
    // User session's remaining 1 pass slot is still intact for the next user catalog request
    expect(sdk.guardCoordinator?.getPassToken('catalog.list')).toBe('session-pass-1')
  })

  it('auto-populates wechat_miniprogram client_type for ticket-only native captcha proofs and deduplicates WeChat headers', async () => {
    const verifyBodies: unknown[] = []
    const observedHeaders: Array<Record<string, string>> = []
    let reviewAttempt = 0
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => 'wx-tok-1' },
      defaultHeaders: {
        'x-stuhelper-client': 'stale-client',
        authorization: 'Bearer stale-tok',
      },
      request(opts) {
        observedHeaders.push({ ...opts.header })
        if (opts.url.endsWith('/api/v1/guard/challenges/verify')) {
          verifyBodies.push(JSON.parse(String(opts.data)))
          opts.success({
            statusCode: 200,
            header: { 'Content-Type': 'application/json' },
            data: JSON.stringify({
              pass_token: 'wx-pass-1',
              expires_at: '2030-01-01T00:10:00Z',
              remaining_quota: 10,
            }),
          })
          return
        }
        reviewAttempt++
        if (reviewAttempt === 1) {
          opts.success({
            statusCode: 403,
            header: { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' },
            data: JSON.stringify({
              status: 403,
              code: 'forbidden',
              subcode: 'challenge_required',
              challenge: {
                nonce: 'wx-nonce',
                provider: 'tencent_captcha',
                level: 'L1',
                captcha_app_id: '199999999',
                category: 'review.read',
                expires_at: '2030-01-01T00:05:00Z',
              },
            }),
          })
          return
        }
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ items: [] }),
        })
      },
    })

    const sdk = createSdkClient({
      transport,
      client: 'wechat_miniprogram',
      defaultHeaders: () => ({ Authorization: 'Bearer active-tok' }),
      onChallenge: async () => ({ ticket: 'wx-native-ticket' }),
    })

    const data = await sdk.call(sdk.reviews.client.GET('/api/v1/reviews', { params: { query: { target_id: 'c1' } } }))
    expect(data).toEqual({ items: [] })
    expect(verifyBodies).toEqual([{
      nonce: 'wx-nonce',
      ticket: 'wx-native-ticket',
      client_type: 'wechat_miniprogram',
    }])

    // Each single-valued header must appear exactly once with SDK override precedence
    for (const hdr of observedHeaders) {
      const clientKeys = Object.keys(hdr).filter((k) => k.toLowerCase() === 'x-stuhelper-client')
      const authKeys = Object.keys(hdr).filter((k) => k.toLowerCase() === 'authorization')
      expect(clientKeys).toHaveLength(1)
      expect(hdr[clientKeys[0]!]).toBe('wechat_miniprogram')
      expect(authKeys).toHaveLength(1)
      expect(hdr[authKeys[0]!]).toBe('Bearer active-tok')
    }
  })

  it('does not backfill user-session X-Guard-Pass onto delegated open-platform reads in WeChat transport guardPassStore', async () => {
    const capturedByPath: Array<{ url: string; header: Record<string, string> }> = []
    let heldPass: string | undefined = 'wx-session-pass-1'
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => 'wx-user-token' },
      guardPassStore: {
        getPassToken: (category) => (category === 'catalog.list' ? heldPass : undefined),
      },
      request(opts) {
        capturedByPath.push({ url: opts.url, header: { ...opts.header } })
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ items: [] }),
        })
      },
    })

    const sdk = createSdkClient({ transport, client: 'wechat_miniprogram' })
    await sdk.call(sdk.catalog.client.GET('/api/v1/catalog/directory', { params: { query: { kind: 'course' } } }))
    await sdk.http.raw('/api/v1/open-platform/data/catalog?kind=course', {
      headers: { Authorization: 'Bearer delegated-oauth-token' },
    })

    expect(capturedByPath).toHaveLength(2)
    expect(capturedByPath[0]?.header[guardPassHeader]).toBe('wx-session-pass-1')
    expect(capturedByPath[1]?.header.Authorization).toBe('Bearer delegated-oauth-token')
    expect(capturedByPath[1]?.header[guardPassHeader]).toBeUndefined()
    heldPass = undefined
  })

  it('works with WeChat transport and EtagMemoryCache for 304 hydration', async () => {
    let calls = 0
    let token = 'opaque-wx-token'
    const etagCache = new EtagMemoryCache({ maxEntries: 16 })
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => token },
      request(opts) {
        calls++
        expect(opts.header[clientHeader]).toBe('wechat_miniprogram')
        expect(opts.header.Authorization).toBe(`Bearer ${token}`)
        if (calls === 1) {
          opts.success({
            statusCode: 200,
            header: {
              'Content-Type': 'application/json',
              'Cache-Control': 'private, no-cache',
              ETag: '"c1-r3"',
            },
            data: JSON.stringify({ id: 'c1', name: '高等数学', revision: 3 }),
          })
          return
        }
        expect(opts.header['If-None-Match']).toBe('"c1-r3"')
        opts.success({
          statusCode: 304,
          header: { 'Cache-Control': 'private, no-cache', ETag: '"c1-r3"' },
          data: '',
        })
      },
    })

    const sdk = createSdkClient({
      transport,
      client: 'wechat_miniprogram',
      etagCache,
    })

    const first = unwrapApiResponse(await sdk.catalog.client.GET('/api/v1/catalog/objects/{id}', {
      params: { path: { id: 'c1' } },
    }))
    const second = unwrapApiResponse(await sdk.catalog.client.GET('/api/v1/catalog/objects/{id}', {
      params: { path: { id: 'c1' } },
    }))
    expect(first).toEqual({ id: 'c1', name: '高等数学', revision: 3 })
    expect(second).toEqual(first)
    expect(calls).toBe(2)

    token = 'other-user-token'
    expect(etagCache.getEtag('GET', '/api/v1/catalog/objects/c1', {}, transport.getScopeKey?.())).toBeUndefined()
  })
})
