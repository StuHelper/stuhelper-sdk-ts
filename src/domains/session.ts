import type { Client } from 'openapi-fetch'
import type { components as SessionComponents, paths as SessionPaths } from '../generated/session.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { SessionComponents, SessionPaths }

export function createSessionDomain(options: ApiClientOptions): Client<SessionPaths> {
  return createApiClient<SessionPaths>(options)
}

export function fetchAuthSession(client: Client<SessionPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/auth/session', { signal })
}

export function fetchAuthConsent(client: Client<SessionPaths>, signal?: AbortSignal) {
  return client.GET('/api/v1/auth/consent', { signal })
}

export function postAcceptAuthConsent(
  client: Client<SessionPaths>,
  body: { document_id: string; accepted: true; version: string; digest: string },
) {
  return client.POST('/api/v1/auth/consent', { body: body as never })
}

export function postSignOut(client: Client<SessionPaths>, all: boolean) {
  return all ? client.POST('/api/v1/auth/logout-all') : client.POST('/api/v1/auth/logout')
}

export function postWechatMiniProgramLogin(client: Client<SessionPaths>, code: string) {
  return client.POST('/api/v1/auth/wechat/miniprogram/login', { body: { code } })
}

export function postWechatMiniProgramExchange(client: Client<SessionPaths>, bind_token: string, exchange_code: string) {
  return client.POST('/api/v1/auth/wechat/miniprogram/exchange', { body: { bind_token, exchange_code } })
}

export const wechatMiniProgramBindPath = '/api/v1/auth/wechat/miniprogram/bind' as const

export function deleteWechatMiniProgramBinding(client: Client<SessionPaths>, key: string) {
  return client.DELETE('/api/v1/auth/wechat/miniprogram/binding', {
    params: { header: { 'Idempotency-Key': key } },
  })
}
