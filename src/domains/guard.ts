import type { Client } from 'openapi-fetch'
import type { components as GuardComponents, paths as GuardPaths } from '../generated/guard.gen.js'
import { createApiClient, unwrapApiResponse, type ApiClientOptions } from '../transport/index.js'
import { guardPassReceiptSchema, guardVerifyRequestSchema, parseWith, type GuardPassReceipt, type GuardVerifyInput } from '../validators.js'

export type { GuardComponents, GuardPaths }

export interface GuardDomain {
  client: Client<GuardPaths>
  /**
   * Submit a Tencent Captcha proof to POST /api/v1/guard/challenges/verify and return
   * a validated GuardPassReceipt (used by GuardChallengeCoordinator.verifyChallenge).
   */
  verifyChallenge: (input: GuardVerifyInput, signal?: AbortSignal) => Promise<GuardPassReceipt>
}

export function createGuardDomain(options: ApiClientOptions): GuardDomain {
  const client = createApiClient<GuardPaths>(options)
  return {
    client,
    async verifyChallenge(input, signal) {
      const body = parseWith(guardVerifyRequestSchema, input, 'invalid_input')
      const result = await client.POST('/api/v1/guard/challenges/verify', {
        body: { ...body, client_type: body.client_type ?? 'web' },
        signal,
      })
      const data = unwrapApiResponse(result, { write: true })
      return parseWith(guardPassReceiptSchema, data, 'incompatible')
    },
  }
}
