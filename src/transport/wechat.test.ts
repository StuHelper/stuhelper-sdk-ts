import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../errors.js'
import { HttpClient } from './index.js'
import { createWechatTransport, type WechatRequestOptions } from './wechat.js'

describe('WechatTransport', () => {
  it('injects Bearer token, strips Cookie/CSRF, and parses JSON responses', async () => {
    let captured: WechatRequestOptions | undefined
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn/',
      tokenStore: { getToken: () => 'mp_session_token_123' },
      request(opts) {
        captured = opts
        opts.success({
          statusCode: 200,
          header: { 'Content-Type': 'application/json' },
          data: JSON.stringify({ api_version: 1, capabilities: ['catalog.read'] }),
        })
      },
    })
    const http = new HttpClient(transport)
    const res = await http.json('/api/v1/system/capabilities', (v) => v as { api_version: number }, {
      method: 'POST',
      headers: { Cookie: 'bad=1', 'X-CSRF-Token': 'bad' },
      key: 'idem-1',
      body: { ok: true },
    })
    expect(res.api_version).toBe(1)
    expect(captured?.url).toBe('https://stuhelper.example.edu.cn/api/v1/system/capabilities')
    expect(captured?.header.Authorization).toBe('Bearer mp_session_token_123')
    expect(captured?.header['Idempotency-Key']).toBe('idem-1')
    expect(captured?.header.Cookie).toBeUndefined()
    expect(captured?.header['X-CSRF-Token']).toBeUndefined()
    expect(transport.getScopeKey?.()).not.toContain('mp_session_token_123')
    expect(transport.getScopeKey?.()).toBe('wechat:s1')
  })

  it('changes opaque scope key when bearer token rotates or clears without leaking token', () => {
    let token = ''
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      tokenStore: { getToken: () => token },
      request(opts) {
        opts.success({ statusCode: 200, data: '{}' })
      },
    })
    expect(transport.getScopeKey?.()).toBe('wechat:anon')
    token = 'secret_token_a'
    const scopeA = transport.getScopeKey?.()
    expect(scopeA).toBe('wechat:s1')
    expect(transport.getScopeKey?.()).toBe(scopeA)
    token = 'secret_token_b'
    const scopeB = transport.getScopeKey?.()
    expect(scopeB).toBe('wechat:s2')
    expect(scopeB).not.toContain('secret_token')
    token = ''
    expect(transport.getScopeKey?.()).toBe('wechat:anon')
    token = 'secret_token_a'
    expect(transport.getScopeKey?.()).toBe('wechat:s3')
  })

  it('maps 401/503/429 and timeout/abort failures to ApiError and hooks', async () => {
    const onDenied = vi.fn()
    const onUnavailable = vi.fn()
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request(opts) {
        if (opts.url.endsWith('/401')) {
          opts.success({ statusCode: 401, data: JSON.stringify({ code: 'authentication_required' }) })
        } else if (opts.url.endsWith('/503')) {
          opts.success({ statusCode: 503, data: JSON.stringify({ code: 'dependency_unavailable' }) })
        } else if (opts.url.endsWith('/429')) {
          opts.success({ statusCode: 429, header: { 'Retry-After': '15' }, data: JSON.stringify({ code: 'rate_limited' }) })
        } else {
          opts.fail({ errMsg: 'request:fail timeout' })
        }
      },
    })
    const http = new HttpClient(transport, { onDenied, onUnavailable })

    await expect(http.raw('/api/v1/401')).rejects.toMatchObject({ code: 'unauthenticated', status: 401 })
    expect(onDenied).toHaveBeenCalledWith(401)

    await expect(http.raw('/api/v1/503')).rejects.toMatchObject({ code: 'unavailable', status: 503 })
    expect(onUnavailable).toHaveBeenCalledTimes(1)

    await expect(http.raw('/api/v1/429')).rejects.toMatchObject({ code: 'rate_limited', retryAfter: 15 })
    await expect(http.raw('/api/v1/write', { method: 'POST', body: {} })).rejects.toMatchObject({
      code: 'timeout',
      uncertain: true,
    })
  })

  it('aborts the underlying wx.request task when AbortSignal fires', async () => {
    const abort = vi.fn()
    const transport = createWechatTransport({
      baseUrl: 'https://stuhelper.example.edu.cn',
      request() {
        return { abort }
      },
    })
    const controller = new AbortController()
    const http = new HttpClient(transport)
    const promise = http.raw('/api/v1/slow', { signal: controller.signal })
    controller.abort()
    await expect(promise).rejects.toBeInstanceOf(ApiError)
    await expect(promise).rejects.toMatchObject({ code: 'cancelled' })
    expect(abort).toHaveBeenCalledTimes(1)
  })
})
