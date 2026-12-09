import { describe, expect, it, vi } from 'vitest'
import { ApiError, parseRetryAfter } from '../errors.js'
import { decodeUtf8Fallback, encodeUtf8 } from '../utf8.js'
import { createBrowserTransport } from './browser.js'
import { createApiClient, EtagMemoryCache, HttpClient, type Transport, type TransportRequest, type TransportResponse } from './index.js'
import { createWechatTransport } from './wechat.js'

describe('Transport ETag/304 negotiation, binary preservation, and RFC 9457 ProblemDetails', () => {
  it('negotiates If-None-Match / 304 without mismatched concurrent hydration, honors 304 no-store, and clears on 403', async () => {
    let activeScope = 'acct-a:buaa'
    const etagCache = new EtagMemoryCache({ maxEntries: 16, scopeKey: () => activeScope })
    const onDenied = vi.fn()
    let call = 0
    let resolveDelayed304!: (res: TransportResponse) => void

    const transport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      call++
      if (call === 1) {
        return {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'private, no-cache', etag: '"v1"' },
          json: { id: 'c1', version: 1 },
        }
      }
      if (call === 2) {
        // Delayed 304 for v1 arrives AFTER call 3 writes v2.
        expect(req.headers['If-None-Match']).toBe('"v1"')
        return new Promise<TransportResponse>((resolve) => { resolveDelayed304 = resolve })
      }
      if (call === 3) {
        return {
          status: 200,
          headers: { 'content-type': 'application/json', 'cache-control': 'private, no-cache', etag: '"v2"' },
          json: { id: 'c1', version: 2 },
        }
      }
      if (call === 4) {
        expect(req.headers['If-None-Match']).toBe('"v2"')
        return {
          status: 304,
          headers: { 'cache-control': 'no-store', etag: '"v2"' },
        }
      }
      return {
        status: 403,
        headers: { 'content-type': 'application/problem+json', 'cache-control': 'no-store' },
        json: {
          type: 'https://stuhelper.com/problems/forbidden',
          title: 'Access denied',
          status: 403,
          code: 'forbidden',
          subcode: 'content_admission_required',
          request_id: 'req_123',
        },
      }
    }

    const http = new HttpClient(transport, { etagCache, onDenied })
    expect(await http.json('/api/v1/catalog/objects/c1', (v) => v as { version: number })).toEqual({ id: 'c1', version: 1 })

    const delayed = http.json('/api/v1/catalog/objects/c1', (v) => v as { version: number })
    const newer = await http.json('/api/v1/catalog/objects/c1', (v) => v as { version: number })
    expect(newer).toEqual({ id: 'c1', version: 2 })

    // Resolve delayed 304 for v1 -> must hydrate v1 (not v2) and must NOT overwrite v2 in cache!
    resolveDelayed304({ status: 304, headers: { 'cache-control': 'private, no-cache', etag: '"v1"' } })
    expect(await delayed).toEqual({ id: 'c1', version: 1 })

    // Next request must still carry v2's ETag, and 304 with no-store must evict cache.
    expect(await http.json('/api/v1/catalog/objects/c1', (v) => v as { version: number })).toEqual({ id: 'c1', version: 2 })
    expect(etagCache.size).toBe(0)

    // Scope isolation: different scopeKey does not share entries.
    activeScope = 'acct-b:buaa'
    await expect(http.json('/api/v1/catalog/objects/c1', (v) => v)).rejects.toMatchObject({
      code: 'content_admission_required',
      status: 403,
      requestId: 'req_123',
      denied: true,
    })
    expect(onDenied).toHaveBeenCalledWith(403)
  })

  it('preserves exact binary bytes through browser transport and createApiClient without UTF-8 corruption', async () => {
    const rawBytes = new Uint8Array([0xff, 0x80, 0x61])
    const browserTransport = createBrowserTransport(async () => new Response(rawBytes, {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    }))
    type BinaryPaths = {
      '/api/v1/resources/items/{id}/download': {
        get: {
          parameters: { path: { id: string } }
          responses: { 200: { content: { 'application/octet-stream': string } } }
        }
      }
    }
    const client = createApiClient<BinaryPaths>({ transport: browserTransport })
    const res = await client.GET('/api/v1/resources/items/{id}/download', {
      params: { path: { id: 'r1' } },
      parseAs: 'arrayBuffer',
    })
    expect(Array.from(new Uint8Array(res.data as unknown as ArrayBuffer))).toEqual([0xff, 0x80, 0x61])
  })

  it('marks oversized or malformed 2xx write responses uncertain and preserves 401/403 status on oversized error bodies', async () => {
    type WritePaths = {
      '/api/v1/reviews': {
        post: {
          requestBody: { content: { 'application/json': { body: string } } }
          responses: { 200: { content: { 'application/json': { id: string } } } }
        }
      }
      '/api/v1/protected': {
        get: {
          responses: { 200: { content: { 'application/json': { ok: boolean } } } }
        }
      }
    }

    const onDenied = vi.fn()
    const etagCache = new EtagMemoryCache(8)
    let mode: 'oversized-ok' | 'malformed-json' | 'oversized-403' = 'oversized-ok'
    const browserTransport = createBrowserTransport(async () => {
      if (mode === 'oversized-ok') {
        return new Response('x'.repeat(1024), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (mode === 'malformed-json') {
        return new Response('{broken', { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('e'.repeat(100 * 1024), { status: 403, headers: { 'content-type': 'application/json' } })
    })

    const client = createApiClient<WritePaths>({
      transport: browserTransport,
      maxBytes: 128,
      onDenied,
      etagCache,
    })

    await expect(
      client.POST('/api/v1/reviews', { body: { body: 'hello' } }),
    ).rejects.toMatchObject({ code: 'write_response_unrecognized', uncertain: true, status: 200 })

    mode = 'malformed-json'
    await expect(
      client.POST('/api/v1/reviews', { body: { body: 'hello' } }),
    ).rejects.toMatchObject({ code: 'write_response_unrecognized', uncertain: true, status: 200 })

    mode = 'oversized-403'
    const res403 = await client.GET('/api/v1/protected')
    expect(res403.response.status).toBe(403)
    expect(onDenied).toHaveBeenCalledWith(403)
  })

  it('enforces UTF-8 byte limits and binary arraybuffer responses in WechatTransport and parses Retry-After', async () => {
    const wechatUtf8 = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request(opts) {
        if (opts.url.endsWith('/bin')) {
          expect(opts.responseType).toBe('arraybuffer')
          opts.success({ statusCode: 200, header: { 'Content-Type': 'application/octet-stream' }, data: new Uint8Array([0xff, 0x00, 0x01]).buffer })
          return
        }
        // "中文" is 2 UTF-16 chars but 6 UTF-8 bytes.
        opts.success({ statusCode: 200, header: { 'Content-Type': 'text/plain' }, data: '中文' })
      },
    })
    const http = new HttpClient(wechatUtf8)
    await expect(http.raw('/api/v1/utf8', { jsonMaxBytes: 4 })).rejects.toMatchObject({ code: 'capacity_exceeded', status: 200 })
    const binRes = await http.raw('/api/v1/bin', { responseType: 'arraybuffer' })
    expect(Array.from(binRes.bytes ?? [])).toEqual([0xff, 0x00, 0x01])

    expect(parseRetryAfter({ retry_after_seconds: 45 }, '10')).toBe(45)
    expect(parseRetryAfter(null, '30')).toBe(30)
    const now = Date.parse('2026-12-09T12:00:00Z')
    expect(parseRetryAfter(null, 'Wed, 09 Dec 2026 12:01:30 GMT', now)).toBe(90)
    expect(new ApiError('rate_limited', false, 429, undefined, 30).isRateLimited).toBe(true)
  })

  it('prevents cross-scope ETag pollution, rejects late 304 after 401 clear, handles HEAD 200, non-JSON POST, and WeChat parseAs arrayBuffer', async () => {
    // 1. Account A delayed 200 must never overwrite Account B's ETag cache, and late 304 after 401 must not return stale body.
    let activeBearer = 'token-a'
    const etagCache = new EtagMemoryCache(16)
    let resolveDelayedA!: (res: TransportResponse) => void
    let resolveLate304!: (res: TransportResponse) => void
    const seenIfNoneMatch: Array<{ auth: string; inm: string | undefined }> = []
    let stage = 0

    const wechat = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => activeBearer },
      request(opts) {
        seenIfNoneMatch.push({ auth: opts.header.Authorization ?? '', inm: opts.header['If-None-Match'] })
        if (opts.url.endsWith('/bin')) {
          expect(opts.responseType).toBe('arraybuffer')
          opts.success({ statusCode: 200, header: { 'Content-Type': 'application/octet-stream' }, data: new Uint8Array([0xff, 0x80, 0x61]).buffer })
          return
        }
        stage++
        if (stage === 1) {
          void new Promise<TransportResponse>((resolve) => { resolveDelayedA = resolve }).then((r) => {
            opts.success({ statusCode: r.status, header: r.headers, data: JSON.stringify(r.json) })
          })
          return
        }
        if (stage === 2) {
          opts.success({
            statusCode: 200,
            header: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache', ETag: '"etag-b"' },
            data: JSON.stringify({ owner: 'B' }),
          })
          return
        }
        if (stage === 3) {
          void new Promise<TransportResponse>((resolve) => { resolveLate304 = resolve }).then((r) => {
            opts.success({ statusCode: r.status, header: r.headers, data: '' })
          })
          return
        }
        opts.success({ statusCode: 401, header: { 'Content-Type': 'application/json' }, data: JSON.stringify({ code: 'unauthenticated' }) })
      },
    })

    const http = new HttpClient(wechat, { etagCache })
    const pendingA = http.json('/api/v1/item', (v) => v as { owner: string })
    activeBearer = 'token-b'
    expect(await http.json('/api/v1/item', (v) => v as { owner: string })).toEqual({ owner: 'B' })
    resolveDelayedA({
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'private, no-cache', etag: '"etag-a"' },
      json: { owner: 'A' },
    })
    expect(await pendingA).toEqual({ owner: 'A' })
    // Next B request must send B's etag (not A's).
    const late304Promise = http.json('/api/v1/item', (v) => v as { owner: string })
    expect(seenIfNoneMatch.at(-1)).toEqual({ auth: 'Bearer token-b', inm: '"etag-b"' })

    // Trigger 401 -> clears etagCache epoch; late 304 must be rejected instead of delivering old B body.
    await expect(http.raw('/api/v1/revoke')).rejects.toMatchObject({ status: 401 })
    resolveLate304({ status: 304, headers: { 'cache-control': 'private, no-cache', etag: '"etag-b"' } })
    await expect(late304Promise).rejects.toMatchObject({ code: 'cancelled', status: 304 })

    // 2. WeChat parseAs: 'arrayBuffer' without explicit Accept header preserves exact bytes.
    type MixedPaths = {
      '/api/v1/bin': {
        get: { responses: { 200: { content: { 'application/octet-stream': string } } } }
      }
      '/api/v1/check': {
        head: { responses: { 200: { content?: never } } }
      }
      '/api/v1/create': {
        post: {
          requestBody: { content: { 'application/json': { a: number } } }
          responses: { 201: { content: { 'application/json': { id: string } } } }
        }
      }
    }
    const wechatClient = createApiClient<MixedPaths>({ transport: wechat })
    const binRes = await wechatClient.GET('/api/v1/bin', { parseAs: 'arrayBuffer' })
    expect(Array.from(new Uint8Array(binRes.data as unknown as ArrayBuffer))).toEqual([0xff, 0x80, 0x61])

    // 3. Valid HEAD 200 with JSON Content-Type and empty body succeeds; 201 text/html POST throws uncertain ApiError.
    const miscTransport: Transport = async (req: TransportRequest): Promise<TransportResponse> => {
      if (req.method === 'HEAD') {
        return { status: 200, headers: { 'content-type': 'application/json' }, text: '' }
      }
      return { status: 201, headers: { 'content-type': 'text/html' }, text: '<html>created</html>' }
    }
    const miscClient = createApiClient<MixedPaths>({ transport: miscTransport })
    const headRes = await miscClient.HEAD('/api/v1/check')
    expect(headRes.response.status).toBe(200)

    await expect(
      miscClient.POST('/api/v1/create', { body: { a: 1 } }),
    ).rejects.toMatchObject({ code: 'write_response_unrecognized', uncertain: true, status: 201 })

    // 4. Stale session A late 401 must NOT wipe session B's ETag cache or invoke onDenied.
    let staleBearer = 'tok-a'
    const onDeniedB = vi.fn()
    const cacheB = new EtagMemoryCache(8)
    let resolveLate401A!: () => void
    const staleWechat = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => staleBearer },
      request(opts) {
        if (opts.url.endsWith('/slow-a')) {
          void new Promise<void>((resolve) => { resolveLate401A = resolve }).then(() => {
            opts.success({ statusCode: 401, header: { 'Content-Type': 'application/json' }, data: JSON.stringify({ code: 'unauthenticated' }) })
          })
          return
        }
        if (opts.url.endsWith('/bin-mw')) {
          expect(opts.responseType).toBe('arraybuffer')
          opts.success({ statusCode: 200, header: { 'Content-Type': 'application/octet-stream' }, data: new Uint8Array([0xff, 0x80, 0x61]).buffer })
          return
        }
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache', ETag: '"b-v1"' },
          data: JSON.stringify({ ok: true }),
        })
      },
    })
    const staleHttp = new HttpClient(staleWechat, { etagCache: cacheB, onDenied: onDeniedB })
    const pSlowA = staleHttp.raw('/api/v1/slow-a')
    staleBearer = 'tok-b'
    await staleHttp.raw('/api/v1/item-b')
    expect(cacheB.size).toBe(1)
    resolveLate401A()
    await expect(pSlowA).rejects.toMatchObject({ code: 'cancelled', denied: false })
    expect(onDeniedB).not.toHaveBeenCalled()
    expect(cacheB.size).toBe(1)

    // 5. User middleware replacing Request preserves parseAs: 'arrayBuffer'.
    type MwPaths = {
      '/api/v1/bin-mw': { get: { responses: { 200: { content: { 'application/octet-stream': string } } } } }
    }
    const mwClient = createApiClient<MwPaths>({ transport: staleWechat })
    mwClient.use({ onRequest({ request }) { return new Request(request) } })
    const mwBin = await mwClient.GET('/api/v1/bin-mw', { parseAs: 'arrayBuffer' })
    expect(Array.from(new Uint8Array(mwBin.data as unknown as ArrayBuffer))).toEqual([0xff, 0x80, 0x61])

    // 6. Pure-JS UTF-8 fallback matches WHATWG TextDecoder on BOM & invalid continuation bytes, and encodeUtf8 encodes non-ASCII.
    expect(decodeUtf8Fallback(new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0x7d]))).toBe('{}')
    expect(decodeUtf8Fallback(new Uint8Array([0xc2, 0x41]))).toBe('\ufffdA')
    expect(decodeUtf8Fallback(new Uint8Array([0xe0, 0x80, 0xaf]))).toBe('\ufffd\ufffd\ufffd')
    expect(decodeUtf8Fallback(new Uint8Array([0xf0, 0x9f, 0x98, 0x80]))).toBe('😀')
    expect(Array.from(encodeUtf8('中文'))).toEqual([0xe4, 0xb8, 0xad, 0xe6, 0x96, 0x87])

    // 7. Same-Bearer school switch: stale POST or explicit If-None-Match GET 401 must NOT clear new school's cache or call onDenied.
    let activeSchool = 'school-a'
    const schoolCache = new EtagMemoryCache({ maxEntries: 8, scopeKey: () => activeSchool })
    const onDeniedSchool = vi.fn()
    let releaseOldPost!: () => void
    let releaseOldCond!: () => void
    const schoolWechat = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => 'same-bearer' },
      request(opts) {
        if (opts.url.endsWith('/old-post')) {
          void new Promise<void>((r) => { releaseOldPost = r }).then(() => {
            opts.success({ statusCode: 401, header: { 'Content-Type': 'application/json' }, data: JSON.stringify({ code: 'unauthenticated' }) })
          })
          return
        }
        if (opts.url.endsWith('/old-cond')) {
          void new Promise<void>((r) => { releaseOldCond = r }).then(() => {
            opts.success({ statusCode: 401, header: { 'Content-Type': 'application/json' }, data: JSON.stringify({ code: 'unauthenticated' }) })
          })
          return
        }
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache', ETag: '"school-b-v1"' },
          data: JSON.stringify({ school: 'b' }),
        })
      },
    })
    const schoolHttp = new HttpClient(schoolWechat, { etagCache: schoolCache, onDenied: onDeniedSchool })
    const pOldPost = schoolHttp.raw('/api/v1/old-post', { method: 'POST', body: { ok: 1 } })
    const pOldCond = schoolHttp.raw('/api/v1/old-cond', { headers: { 'If-None-Match': '"old"' } })
    activeSchool = 'school-b'
    await schoolHttp.raw('/api/v1/school-b-item')
    expect(schoolCache.size).toBe(1)
    releaseOldPost()
    releaseOldCond()
    await expect(pOldPost).rejects.toMatchObject({ code: 'cancelled', denied: false })
    await expect(pOldCond).rejects.toMatchObject({ code: 'cancelled', denied: false })
    expect(onDeniedSchool).not.toHaveBeenCalled()
    expect(schoolCache.size).toBe(1)
  })
})
