import { describe, expect, it, vi } from 'vitest'
import { SessionApi, SessionMachine } from './session.js'
import { HttpClient, type Transport } from './transport/index.js'

describe('SessionMachine & WeChat Mini Program endpoints', () => {
  it('shares one request across 25 concurrent reloads and backs off 1/2/4/8s on 503', async () => {
    let calls = 0
    const sleeps: number[] = []
    let nowMs = 10_000
    const transport: Transport = async () => {
      calls++
      if (calls <= 4) {
        return { status: 503, headers: {}, text: JSON.stringify({ code: 'dependency_unavailable' }) }
      }
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          authenticated: true,
          expires_at: '2027-01-01T00:00:00Z',
          profile: { id: 'u1', nickname: 'Alice', revision: 1 },
        }),
      }
    }
    const machine = new SessionMachine(new SessionApi(new HttpClient(transport)), {
      now: () => nowMs,
      sleep: async (ms) => {
        sleeps.push(ms)
        nowMs += ms
      },
    })

    await Promise.all(Array.from({ length: 25 }, () => machine.reload()))
    expect(calls).toBe(1)
    expect(machine.state.unavailable).toBe(true)

    await machine.reload()
    await machine.reload()
    await machine.reload()
    await machine.reload()

    expect(sleeps).toEqual([1000, 2000, 4000, 8000])
    expect(machine.state.state).toBe('member')
    expect(machine.state.unavailable).toBe(false)
    expect(machine.state.session?.profile.nickname).toBe('Alice')
  })

  it('transitions to consent and clears private account data on 401', async () => {
    const clearSpy = vi.fn()
    let step = 0
    const transport: Transport = async () => {
      step++
      if (step === 1) {
        return { status: 200, headers: {}, text: JSON.stringify({ authenticated: true, consent_required: true, expires_at: '2027-01-01T00:00:00Z' }) }
      }
      return { status: 401, headers: {}, text: JSON.stringify({ code: 'authentication_required' }) }
    }
    const machine = new SessionMachine(new SessionApi(new HttpClient(transport)), { onClearAccountData: clearSpy })
    await machine.reload()
    expect(machine.state.state).toBe('consent')
    await machine.reload()
    expect(machine.state.state).toBe('guest')
    expect(clearSpy).toHaveBeenCalledTimes(1)
  })

  it('parses wechatMiniProgramLogin bind_required and exchange responses', async () => {
    const transport: Transport = async (req) => {
      if (req.url === '/api/v1/auth/wechat/miniprogram/login') {
        return {
          status: 200,
          headers: {},
          text: JSON.stringify({
            status: 'bind_required',
            bind_token: 'bt_123',
            bind_url: 'https://stuhelper.example.edu.cn/api/v1/auth/wechat/miniprogram/bind?token=bt_123',
            expires_at: '2026-12-05T12:05:00Z',
          }),
        }
      }
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          access_token: 'opaque_bearer_token',
          expires_at: '2027-01-04T12:00:00Z',
          consent_required: false,
        }),
      }
    }
    const api = new SessionApi(new HttpClient(transport))
    const login = await api.wechatMiniProgramLogin('wx_code_001')
    expect(login.status).toBe('bind_required')
    const exchanged = await api.wechatMiniProgramExchange('bt_123', 'ex_456')
    expect(exchanged.access_token).toBe('opaque_bearer_token')
  })
})
