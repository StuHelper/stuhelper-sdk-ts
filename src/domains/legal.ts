import type { Client } from 'openapi-fetch'
import type { components as LegalComponents, paths as LegalPaths } from '../generated/legal.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { LegalComponents, LegalPaths }

export function createLegalDomain(options: ApiClientOptions): Client<LegalPaths> {
  return createApiClient<LegalPaths>(options)
}

export function fetchLegalDocument(client: Client<LegalPaths>, slug: string, locale?: string, signal?: AbortSignal) {
  return client.GET('/api/v1/legal/documents/{slug}', {
    params: { path: { slug }, query: (locale ? { locale } : undefined) as never },
    signal,
  })
}

export function fetchLegalReadingConfirmation(client: Client<LegalPaths>, slug: string, locale: string, signal?: AbortSignal) {
  return client.GET('/api/v1/legal/documents/{slug}/reading-confirmation', {
    params: { path: { slug }, query: { locale } as never },
    signal,
  })
}

export function postLegalReadingConfirmation(client: Client<LegalPaths>, slug: string, locale: string, signal?: AbortSignal) {
  return client.POST('/api/v1/legal/documents/{slug}/reading-confirmation', {
    params: { path: { slug }, query: { locale } } as never,
    signal,
  })
}

export function putLegalReadingConfirmation(client: Client<LegalPaths>, slug: string, body: Record<string, unknown>, signal?: AbortSignal) {
  return client.PUT('/api/v1/legal/documents/{slug}/reading-confirmation', {
    params: { path: { slug } } as never,
    body: body as never,
    signal,
  })
}
