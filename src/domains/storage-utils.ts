import type { Client } from 'openapi-fetch'
import * as v from 'valibot'
import { ApiError } from '../errors.js'
import type { components as ContributionComponents, paths as ContributionPaths } from '../generated/contribution.gen.js'
import type { components as StorageComponents, paths as StoragePaths } from '../generated/storage.gen.js'

export {
  defaultQuotaUnit,
  formatBytes,
  formatQuotaInput,
  parseQuotaBytes,
  type QuotaUnit,
} from './capacity.js'

const IDENTIFIER_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/
const IDEMPOTENCY_KEY_PATTERN = /^[ -~]{1,128}$/
const RESERVED_CONTRIBUTION_PATHS = /* @__PURE__ */ new Set(['policy', 'statistics', 'options', 'operations'])
const MAX_MIN_REQUIRED_BYTES = 70_368_744_177_664

// ---------------------------------------------------------------------------
// Storage Contributions (Valibot schemas + openapi-fetch client)
// ---------------------------------------------------------------------------

export type Contribution = ContributionComponents['schemas']['Contribution']
export type OwnerContribution = ContributionComponents['schemas']['OwnerContribution']
export type OwnerPage = ContributionComponents['schemas']['OwnerPage']
export type ProviderCapacity = ContributionComponents['schemas']['ProviderCapacity']
export type Policy = ContributionComponents['schemas']['Policy']
export type ContributionPolicy = Policy
export type Statistics = ContributionComponents['schemas']['Statistics']
export type ContributionStatistics = Statistics
export type MetricsSnapshot = ContributionComponents['schemas']['MetricsSnapshot']
export type ContributionMetricsSnapshot = MetricsSnapshot
export type Page = ContributionComponents['schemas']['Page']
export type ContributionPage = Page
export type Candidates = ContributionComponents['schemas']['Candidates']
export type Conditions = ContributionComponents['schemas']['Conditions']
export type Command = ContributionComponents['schemas']['CommandRequest']
export type Create = ContributionComponents['schemas']['CreateRequest']
export type ErrorDetailCode = NonNullable<ContributionComponents['schemas']['Error']['detail_code']>

export type ContributionOperationReason = NonNullable<
  NonNullable<ContributionPaths['/api/v1/storage-contributions/operations']['get']['parameters']['query']>['reason']
>

export interface OperationsFilter {
  state?: Contribution['state']
  reason?: ContributionOperationReason
  adapter?: string
}

export type Operation =
  | { kind: 'create'; key: string; body: Create }
  | { kind: 'command'; key: string; id: string; body: Command }
  | { kind: 'retry'; key: string; id: string; body: ContributionComponents['schemas']['RetryRequest'] }

export type ContributionErrorCode =
  | 'conflict'
  | 'forbidden'
  | 'incompatible'
  | 'invalid'
  | 'network'
  | 'not_found'
  | 'unauthenticated'
  | 'unavailable'

export class ContributionError extends Error {
  readonly code: ContributionErrorCode
  readonly uncertain: boolean
  readonly detailCode?: ErrorDetailCode
  readonly minRequiredBytes?: number

  constructor(
    code: ContributionErrorCode,
    uncertain = false,
    detailCode?: ErrorDetailCode,
    minRequiredBytes?: number,
  ) {
    super(code)
    this.name = 'ContributionError'
    this.code = code
    this.uncertain = uncertain
    this.detailCode = detailCode
    this.minRequiredBytes = minRequiredBytes
  }
}

const CONTRIBUTION_DETAIL_CODES = [
  'revision_conflict',
  'idempotency_mismatch',
  'owner_quota_exceeded',
  'registry_full',
  'already_bound',
  'instance_not_eligible',
  'limit_below_occupied',
  'invalid_state_transition',
  'terms_version_mismatch',
  'limit_out_of_range',
  'term_out_of_range',
  'limit_exceeds_provider_capacity',
  'provider_capacity_unavailable',
] as const satisfies readonly ErrorDetailCode[]

const defaultProviderCapacity: ProviderCapacity = {
  total_bytes: null,
  used_bytes: null,
  remaining_bytes: null,
  observed_at: null,
  status: 'not_read',
}

function buildStorageSchemas() {
  const safeNonNegInt = v.pipe(v.number(), v.safeInteger(), v.minValue(0))
  const safePosInt = v.pipe(v.number(), v.safeInteger(), v.minValue(1))
  const boundedText = (max = 512) => v.pipe(v.string(), v.maxLength(max))
  const rfc3339Pattern = /^\d{4}-\d{2}-\d{2}[Tt](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:[Zz]|[+-]\d{2}:\d{2})$/
  const boundedDate = v.pipe(
    v.string(),
    v.maxLength(512),
    v.regex(rfc3339Pattern),
    v.check((value) => {
      const day = new Date(value.slice(0, 10)).getUTCDate()
      return day === Number(value.slice(8, 10)) && Number.isFinite(Date.parse(value))
    }),
  )
  const sha256HexSchema = v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/))
  const httpsNoAuthUrlSchema = v.pipe(
    v.string(),
    v.maxLength(512),
    v.check((raw) => {
      try {
        const parsed = new URL(raw)
        return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      } catch {
        return false
      }
    }),
  )

  const contributionErrorDetailsSchema = v.object({
    detail_code: v.optional(v.picklist(CONTRIBUTION_DETAIL_CODES)),
    min_required_bytes: v.optional(safeNonNegInt),
  })

  const termsSchema = v.object({
    version: boundedText(512),
    digest: sha256HexSchema,
    url: httpsNoAuthUrlSchema,
  })

  const contributionPolicySchema = v.pipe(
    v.object({
      terms: termsSchema,
      adapters: v.pipe(v.array(boundedText(128)), v.maxLength(100)),
      min_bytes: safePosInt,
      max_bytes: safeNonNegInt,
      min_term_seconds: safePosInt,
      max_term_seconds: safeNonNegInt,
      exit_target_seconds: safeNonNegInt,
      max_per_owner: safeNonNegInt,
      observation_max_age_seconds: safeNonNegInt,
      renewal_notice_seconds: safePosInt,
    }),
    v.check((p) => p.max_bytes >= p.min_bytes && p.max_term_seconds >= p.min_term_seconds),
  )

  const observationSchema = v.object({
    observed_at: v.nullable(boundedDate),
    authorization_expires_at: boundedDate,
    quota_expires_at: boundedDate,
    authorized: v.boolean(),
    used_bytes: safeNonNegInt,
    reserved_bytes: safeNonNegInt,
    available_bytes: safeNonNegInt,
    remaining_replicas: safeNonNegInt,
  })

  const displayLabelSchema = v.pipe(
    boundedText(128),
    v.check((label) => [...label].length <= 32),
  )

  const contributionSchema = v.pipe(
    v.object({
      id: boundedText(128),
      adapter: boundedText(128),
      revision: safeNonNegInt,
      control_revision: safePosInt,
      applied_revision: safeNonNegInt,
      desired_state: v.picklist(['active', 'paused', 'exiting', 'revoked']),
      state: v.picklist(['pending', 'active', 'paused', 'exiting', 'blocked', 'exited', 'revoked']),
      reason: boundedText(512),
      conditions: v.object({
        limit_bytes: safePosInt,
        personal_reserve: safeNonNegInt,
        until: boundedDate,
      }),
      consent: termsSchema,
      accepted_at: boundedDate,
      created_at: boundedDate,
      updated_at: boundedDate,
      warnings: v.optional(
        v.pipe(
          v.array(v.picklist(['consent_expiring_soon', 'authorization_expiring_soon'])),
          v.maxLength(100),
        ),
      ),
      exit_requested_at: v.optional(boundedDate),
      exit_target_at: v.optional(boundedDate),
      account_hint: v.optional(boundedText(256)),
      display_label: v.optional(displayLabelSchema),
      exit_initial_replicas: v.optional(safeNonNegInt),
      exit_initial_used_bytes: v.optional(safeNonNegInt),
      observation: v.optional(observationSchema),
      verified_active_seconds: v.optional(safeNonNegInt),
      verified_available_byte_hours: v.optional(safeNonNegInt),
      verified_used_byte_hours: v.optional(safeNonNegInt),
      job_state: v.optional(v.picklist(['pending', 'running', 'blocked', 'complete'])),
      attempts: v.optional(safeNonNegInt),
      max_attempts: v.optional(safePosInt),
      available_at: v.optional(boundedDate),
    }),
    v.check((c) => c.control_revision <= c.revision && c.applied_revision <= c.control_revision),
  )

  const countMapSchema = v.pipe(
    v.record(boundedText(128), safeNonNegInt),
    v.check((map) => Object.keys(map).length <= 100),
  )

  const contributionMetricsSnapshotSchema = v.object({
    by_state: countMapSchema,
    by_reason: countMapSchema,
    by_job_state: countMapSchema,
    exit_overdue: safeNonNegInt,
    cleanup_unconfirmed: safeNonNegInt,
    generated_at: boundedDate,
  })

  const providerCapacityObjectSchema = v.pipe(
    v.object({
      total_bytes: v.nullable(safeNonNegInt),
      used_bytes: v.nullable(safeNonNegInt),
      remaining_bytes: v.nullable(safeNonNegInt),
      observed_at: v.nullable(boundedDate),
      status: v.picklist(['available', 'not_read', 'read_failed', 'expired']),
      recovery: v.optional(v.picklist(['waiting_retry', 'waiting_scan', 'credentials_required'])),
    }),
    v.check((cap) => {
      if (cap.status === 'available') {
        return (
          cap.observed_at !== null
          && cap.total_bytes !== null
          && cap.used_bytes !== null
          && cap.remaining_bytes !== null
          && cap.recovery === undefined
        )
      }
      if (cap.total_bytes !== null || cap.used_bytes !== null || cap.remaining_bytes !== null) {
        return false
      }
      if (cap.recovery !== undefined && cap.status !== 'read_failed') {
        return false
      }
      return true
    }),
  )

  const providerCapacitySchema = v.union([
    v.pipe(
      v.undefined(),
      v.transform((): ProviderCapacity => ({ ...defaultProviderCapacity })),
    ),
    providerCapacityObjectSchema,
  ])

  const contributionPageSchema = v.object({
    items: v.pipe(v.array(contributionSchema), v.maxLength(100)),
    next_cursor: boundedText(128),
  })

  const ownerContributionSchema = v.pipe(
    v.intersect([
      contributionSchema,
      v.object({
        provider_capacity: v.optional(providerCapacitySchema),
      }),
    ]),
    v.transform((item): OwnerContribution => ({
      ...item,
      provider_capacity: item.provider_capacity ?? { ...defaultProviderCapacity },
    })),
  )

  const ownerContributionPageSchema = v.object({
    items: v.pipe(v.array(ownerContributionSchema), v.maxLength(100)),
    next_cursor: boundedText(128),
  })

  const candidateRawSchema = v.pipe(
    v.object({
      id: boundedText(128),
      adapter: boundedText(128),
      account_hint: v.optional(boundedText(256)),
      available_bytes: safeNonNegInt,
      authorization_expires_at: boundedDate,
      quota_expires_at: v.optional(boundedDate),
      reason: v.optional(boundedText(512)),
      provider_capacity: v.optional(providerCapacitySchema),
      safety_margin_bytes: v.optional(safeNonNegInt),
      max_contributable_bytes: v.optional(v.nullable(safeNonNegInt)),
    }),
    v.check((item) => {
      const legacy = item.provider_capacity === undefined
        && item.safety_margin_bytes === undefined
        && item.max_contributable_bytes === undefined
      if (!legacy && (item.safety_margin_bytes === undefined || item.max_contributable_bytes === undefined)) {
        return false
      }
      const capacity = item.provider_capacity ?? defaultProviderCapacity
      const safetyMargin = legacy ? 0 : item.safety_margin_bytes!
      const maxContributable = legacy || item.max_contributable_bytes === null ? null : item.max_contributable_bytes!
      const expectedLimit = capacity.remaining_bytes === null ? null : Math.max(0, capacity.remaining_bytes - safetyMargin)
      return maxContributable === expectedLimit
    }),
    v.transform((item): Candidates['items'][number] => {
      const capacity = item.provider_capacity ?? { ...defaultProviderCapacity }
      const legacy = item.provider_capacity === undefined
        && item.safety_margin_bytes === undefined
        && item.max_contributable_bytes === undefined
      const safetyMargin = legacy ? 0 : item.safety_margin_bytes!
      const maxContributable = legacy || item.max_contributable_bytes === null ? null : item.max_contributable_bytes!
      return {
        id: item.id,
        adapter: item.adapter,
        ...(item.account_hint === undefined ? {} : { account_hint: item.account_hint }),
        available_bytes: item.available_bytes,
        authorization_expires_at: item.authorization_expires_at,
        ...(item.quota_expires_at === undefined ? {} : { quota_expires_at: item.quota_expires_at }),
        ...(item.reason === undefined ? {} : { reason: item.reason }),
        provider_capacity: capacity,
        safety_margin_bytes: safetyMargin,
        max_contributable_bytes: maxContributable,
      }
    }),
  )

  const contributionCandidatesSchema = v.object({
    items: v.pipe(v.array(candidateRawSchema), v.maxLength(100)),
    next_cursor: boundedText(128),
  })

  const contributionStatisticsSchema = v.object({
    declared_bytes: safeNonNegInt,
    available_bytes: safeNonNegInt,
    used_bytes: safeNonNegInt,
    reserved_bytes: safeNonNegInt,
    contributions: safeNonNegInt,
    fresh_observations: safeNonNegInt,
    status: v.picklist(['current', 'partial']),
    generated_at: boundedDate,
  })

  const custodyBindingSchema = v.pipe(
    v.object({
      id: boundedText(128),
      adapter: v.picklist(['bhpan']),
      account_hint: v.optional(boundedText(256)),
      revision: safePosInt,
      state: v.picklist(['pending', 'ready', 'blocked', 'credentials_required']),
      authorization_expires_at: boundedDate,
      request_id: boundedText(128),
      can_withdraw: v.optional(v.boolean()),
      last_error: v.picklist(custodyLastErrors),
    }),
    v.check((item) => {
      if (item.request_id === '' && item.state !== 'ready' && item.state !== 'credentials_required') {
        return false
      }
      return true
    }),
    v.transform((item): CustodyBinding => ({
      id: item.id,
      adapter: item.adapter,
      ...(item.account_hint === undefined ? {} : { account_hint: item.account_hint }),
      revision: item.revision,
      state: item.state,
      authorization_expires_at: item.authorization_expires_at,
      request_id: item.request_id,
      ...(item.can_withdraw === true ? { can_withdraw: true } : {}),
      last_error: item.last_error,
    })),
  )

  const custodyPageSchema = v.object({
    items: v.pipe(v.array(custodyBindingSchema), v.maxLength(100)),
    next_cursor: boundedText(128),
  })

  const custodyPolicySchema = v.object({
    version: boundedText(128),
    digest: sha256HexSchema,
    url: httpsNoAuthUrlSchema,
    max_term_seconds: v.pipe(v.number(), v.safeInteger(), v.minValue(3600), v.maxValue(366 * 86_400)),
  })

  return {
    contributionErrorDetailsSchema,
    contributionPolicySchema,
    contributionSchema,
    contributionMetricsSnapshotSchema,
    providerCapacitySchema,
    contributionPageSchema,
    ownerContributionSchema,
    ownerContributionPageSchema,
    contributionCandidatesSchema,
    contributionStatisticsSchema,
    custodyBindingSchema,
    custodyPageSchema,
    custodyPolicySchema,
  }
}

let cachedSchemas: ReturnType<typeof buildStorageSchemas> | undefined

function storageSchemas(): ReturnType<typeof buildStorageSchemas> {
  cachedSchemas ??= buildStorageSchemas()
  return cachedSchemas
}

function parseContributionSchema<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  schema: TSchema,
  value: unknown,
  uncertain = false,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, value)
  if (!result.success) {
    throw new ContributionError('incompatible', uncertain)
  }
  return result.output
}

export function parsePolicy(value: unknown): Policy {
  return parseContributionSchema(storageSchemas().contributionPolicySchema, value)
}

export function parseContribution(value: unknown): Contribution {
  return parseContributionSchema(storageSchemas().contributionSchema, value)
}

export function parseMetricsSnapshot(value: unknown): MetricsSnapshot {
  return parseContributionSchema(storageSchemas().contributionMetricsSnapshotSchema, value)
}

export function parsePage(value: unknown): Page {
  return parseContributionSchema(storageSchemas().contributionPageSchema, value)
}

export function parseOwnerContribution(value: unknown): OwnerContribution {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ContributionError('incompatible')
  }
  return parseContributionSchema(storageSchemas().ownerContributionSchema, value)
}

export function parseOwnerPage(value: unknown): OwnerPage {
  return parseContributionSchema(storageSchemas().ownerContributionPageSchema, value)
}

export function parseCandidates(value: unknown): Candidates {
  return parseContributionSchema(storageSchemas().contributionCandidatesSchema, value)
}

export function parseStatistics(value: unknown): Statistics {
  return parseContributionSchema(storageSchemas().contributionStatisticsSchema, value)
}

function validateContributionId(value: string, allowReserved = false): string {
  if (!IDENTIFIER_PATTERN.test(value) || (!allowReserved && RESERVED_CONTRIBUTION_PATHS.has(value))) {
    throw new ContributionError('invalid', false)
  }
  return value
}

function validateCursor(after: string): string {
  if (after !== '' && !IDENTIFIER_PATTERN.test(after)) {
    throw new ContributionError('invalid', false)
  }
  return after
}

function extractContributionErrorDetails(payload: unknown): {
  detailCode?: ErrorDetailCode
  minRequiredBytes?: number
} {
  const parsed = v.safeParse(storageSchemas().contributionErrorDetailsSchema, payload)
  if (!parsed.success) return {}
  const { detail_code: detailCode, min_required_bytes: rawMin } = parsed.output
  const minRequiredBytes = rawMin !== undefined && rawMin <= MAX_MIN_REQUIRED_BYTES ? rawMin : undefined
  return { detailCode, minRequiredBytes }
}

function mapContributionFailure(
  status: number,
  errorBody: unknown,
  isWrite: boolean,
): ContributionError {
  if (status === 401) return new ContributionError('unauthenticated')
  if (status === 403) return new ContributionError('forbidden')
  if (status === 400 || status === 404 || status === 409) {
    const { detailCode, minRequiredBytes } = extractContributionErrorDetails(errorBody)
    const code: ContributionErrorCode = status === 400 ? 'invalid' : status === 404 ? 'not_found' : 'conflict'
    return new ContributionError(code, false, detailCode, minRequiredBytes)
  }
  return new ContributionError('unavailable', isWrite)
}

export interface ContributionClient {
  policy: (signal?: AbortSignal) => Promise<Policy>
  statistics: (signal?: AbortSignal) => Promise<Statistics>
  metrics: (signal?: AbortSignal) => Promise<MetricsSnapshot>
  options: (signal?: AbortSignal, after?: string) => Promise<Candidates>
  list: {
    (signal?: AbortSignal, after?: string, admin?: false): Promise<OwnerPage>
    (signal: AbortSignal | undefined, after: string | undefined, admin: true, filter?: OperationsFilter): Promise<Page>
    (signal?: AbortSignal, after?: string, admin?: boolean, filter?: OperationsFilter): Promise<Page | OwnerPage>
  }
  get: (signal: AbortSignal | undefined, id: string) => Promise<OwnerContribution>
  execute: (operation: Operation, signal?: AbortSignal) => Promise<Contribution>
}

export function createContributionClient(client: Client<ContributionPaths>): ContributionClient {
  async function invoke<TData>(
    run: () => Promise<{ data?: TData; error?: unknown; response: Response }>,
    signal: AbortSignal | undefined,
    isWrite: boolean,
  ): Promise<{ data: unknown; response: Response }> {
    signal?.throwIfAborted()
    let result: { data?: TData; error?: unknown; response: Response }
    try {
      result = await run()
    } catch (error) {
      if (error instanceof ApiError && (error.code === 'incompatible' || error.code === 'write_response_unrecognized')) {
        throw new ContributionError('incompatible', isWrite)
      }
      if (error instanceof ApiError && error.code === 'cancelled' && !error.uncertain) {
        // Cancelled before the underlying transport dispatched the request -> outcome is certain.
        signal?.throwIfAborted()
        throw new ContributionError('network', false)
      }
      if (isWrite) {
        // Once a write request has been dispatched, any mid-flight abort or transport failure has an
        // uncertain server outcome so callers must retain the Idempotency-Key for safe recovery.
        throw new ContributionError('network', true)
      }
      signal?.throwIfAborted()
      throw new ContributionError('network', false)
    }
    if (!result.response.ok) {
      throw mapContributionFailure(result.response.status, result.error, isWrite)
    }
    if (isWrite && result.response.status !== 202) {
      throw new ContributionError('incompatible', true)
    }
    return { data: result.data, response: result.response }
  }

  function listContributions(signal?: AbortSignal, after?: string, admin?: false): Promise<OwnerPage>
  function listContributions(
    signal: AbortSignal | undefined,
    after: string | undefined,
    admin: true,
    filter?: OperationsFilter,
  ): Promise<Page>
  function listContributions(
    signal?: AbortSignal,
    after?: string,
    admin?: boolean,
    filter?: OperationsFilter,
  ): Promise<Page | OwnerPage>
  async function listContributions(
    signal?: AbortSignal,
    after = '',
    admin = false,
    filter?: OperationsFilter,
  ): Promise<Page | OwnerPage> {
    const cursor = validateCursor(after)
    if (admin) {
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/operations', {
          params: {
            query: {
              limit: 25,
              after: cursor,
              ...(filter?.state ? { state: filter.state } : {}),
              ...(filter?.reason ? { reason: filter.reason } : {}),
              ...(filter?.adapter ? { adapter: filter.adapter } : {}),
            },
          },
          signal,
        }),
        signal,
        false,
      )
      return parsePage(data)
    }
    const { data } = await invoke(
      () => client.GET('/api/v1/storage-contributions', {
        params: { query: { limit: 25, after: cursor } },
        signal,
      }),
      signal,
      false,
    )
    return parseOwnerPage(data)
  }

  return {
    async policy(signal) {
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/policy', { signal }),
        signal,
        false,
      )
      return parsePolicy(data)
    },
    async statistics(signal) {
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/statistics', { signal }),
        signal,
        false,
      )
      return parseStatistics(data)
    },
    async metrics(signal) {
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/operations/metrics', { signal }),
        signal,
        false,
      )
      return parseMetricsSnapshot(data)
    },
    async options(signal, after = '') {
      const cursor = validateCursor(after)
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/options', {
          params: { query: { limit: 25, after: cursor } },
          signal,
        }),
        signal,
        false,
      )
      return parseCandidates(data)
    },
    list: listContributions,
    async get(signal, id) {
      const safeId = validateContributionId(id)
      const { data } = await invoke(
        () => client.GET('/api/v1/storage-contributions/{id}', {
          params: { path: { id: safeId } },
          signal,
        }),
        signal,
        false,
      )
      return parseOwnerContribution(data)
    },
    async execute(operation, signal) {
      signal?.throwIfAborted()
      if (!IDEMPOTENCY_KEY_PATTERN.test(operation.key)) {
        throw new ContributionError('invalid')
      }
      let payload: unknown
      if (operation.kind === 'create') {
        const res = await invoke(
          () => client.POST('/api/v1/storage-contributions', {
            params: { header: { 'Idempotency-Key': operation.key } },
            body: operation.body,
            signal,
          }),
          signal,
          true,
        )
        payload = res.data
      } else if (operation.kind === 'retry') {
        const safeId = validateContributionId(operation.id, true)
        const res = await invoke(
          () => client.POST('/api/v1/storage-contributions/operations/{id}/retry', {
            params: {
              path: { id: safeId },
              header: { 'Idempotency-Key': operation.key },
            },
            body: operation.body,
            signal,
          }),
          signal,
          true,
        )
        payload = res.data
      } else {
        const safeId = validateContributionId(operation.id)
        const res = await invoke(
          () => client.POST('/api/v1/storage-contributions/{id}/commands', {
            params: {
              path: { id: safeId },
              header: { 'Idempotency-Key': operation.key },
            },
            body: operation.body,
            signal,
          }),
          signal,
          true,
        )
        payload = res.data
      }
      const parsed = parseContributionSchema(storageSchemas().contributionSchema, payload, true)
      if (operation.kind !== 'create' && parsed.id !== operation.id) {
        throw new ContributionError('incompatible', true)
      }
      return parsed
    },
  }
}

// ---------------------------------------------------------------------------
// Storage Custody (Valibot schemas + openapi-fetch client)
// ---------------------------------------------------------------------------

export type CustodyBinding = StorageComponents['schemas']['CustodyBinding']
export type CustodyPage = StorageComponents['schemas']['CustodyPage']
export type CustodyPolicy = StorageComponents['schemas']['CustodyPolicy']
export type CustodyRequest = StorageComponents['schemas']['CustodyRequest']

export type CustodyErrorCode =
  | 'conflict'
  | 'forbidden'
  | 'incompatible'
  | 'invalid'
  | 'network'
  | 'not_found'
  | 'unauthenticated'
  | 'unavailable'

export class CustodyError extends Error {
  readonly code: CustodyErrorCode
  readonly uncertain: boolean
  readonly retryAfterSeconds?: number

  constructor(code: CustodyErrorCode, uncertain = false, retryAfterSeconds?: number) {
    super(code)
    this.name = 'CustodyError'
    this.code = code
    this.uncertain = uncertain
    if (retryAfterSeconds !== undefined) this.retryAfterSeconds = retryAfterSeconds
  }
}

const custodyLastErrors = [
  '',
  'authorization_rejected',
  'interactive_verification_required',
  'dependency_unavailable',
  'result_unknown',
  'conflict',
  'attempts_exhausted',
  'credentials_required',
] as const

function parseCustodySchema<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  schema: TSchema,
  value: unknown,
  uncertain = false,
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, value)
  if (!result.success) {
    throw new CustodyError('incompatible', uncertain)
  }
  return result.output
}

export function parseCustodyBinding(value: unknown): CustodyBinding {
  return parseCustodySchema(storageSchemas().custodyBindingSchema, value)
}

export function parseCustodyPage(value: unknown): CustodyPage {
  return parseCustodySchema(storageSchemas().custodyPageSchema, value)
}

export function parseCustodyPolicy(value: unknown): CustodyPolicy {
  return parseCustodySchema(storageSchemas().custodyPolicySchema, value)
}

function extractCustodyRetryAfter(res: Response, payload: unknown): number | undefined {
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const raw = (payload as Record<string, unknown>).retry_after_seconds
    if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1 && raw <= 86_400) {
      return raw
    }
  }
  const header = res.headers.get('Retry-After')
  if (header && /^\d{1,5}$/.test(header)) {
    const parsed = Number(header)
    if (parsed >= 1 && parsed <= 86_400) return parsed
  }
  return undefined
}

export interface CustodyClient {
  policy: (signal?: AbortSignal) => Promise<CustodyPolicy>
  list: (signal?: AbortSignal, after?: string, admin?: boolean) => Promise<CustodyPage>
  requestStatus: (key: string, signal?: AbortSignal) => Promise<CustodyBinding>
  submit: (key: string, body: CustodyRequest, signal?: AbortSignal, id?: string) => Promise<CustodyBinding>
  resume: (item: CustodyBinding, signal?: AbortSignal, admin?: boolean) => Promise<CustodyBinding>
  remove: (id: string, key: string, signal?: AbortSignal) => Promise<CustodyBinding>
}

function tryParseJsonText(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

export function createCustodyClient(client: Client<StoragePaths>): CustodyClient {
  async function invoke(
    run: () => Promise<{ data?: unknown; error?: unknown; response: Response }>,
    expectedStatus: 200 | 202,
    isMutation: boolean,
  ): Promise<unknown> {
    let result: { data?: unknown; error?: unknown; response: Response }
    try {
      result = await run()
    } catch (error) {
      if (error instanceof ApiError && (error.code === 'incompatible' || error.code === 'write_response_unrecognized')) {
        throw new CustodyError('incompatible', isMutation)
      }
      throw new CustodyError('network', isMutation)
    }
    const { response, error, data } = result
    if (response.status === 401) throw new CustodyError('unauthenticated')
    if (response.status === 403) throw new CustodyError('forbidden')
    if (response.status === 404) throw new CustodyError('not_found')
    if (response.status === 409) throw new CustodyError('conflict')
    if (response.status === 400 || response.status === 413) throw new CustodyError('invalid')
    if (response.status !== expectedStatus) {
      const retryPayload = error !== undefined ? tryParseJsonText(error) : tryParseJsonText(data)
      throw new CustodyError('unavailable', isMutation, extractCustodyRetryAfter(response, retryPayload))
    }
    if (typeof data === 'string') {
      try {
        return JSON.parse(data)
      } catch {
        throw new CustodyError('incompatible', isMutation)
      }
    }
    return data
  }

  async function invokeBinding(
    run: () => Promise<{ data?: unknown; error?: unknown; response: Response }>,
    expectedStatus: 200 | 202,
    expected: { id?: string; request?: string },
  ): Promise<CustodyBinding> {
    const raw = await invoke(run, expectedStatus, true)
    const parsed = parseCustodySchema(storageSchemas().custodyBindingSchema, raw, true)
    if (
      (expected.id !== undefined && expected.id !== parsed.id)
      || (expected.request !== undefined && expected.request !== parsed.request_id)
    ) {
      throw new CustodyError('incompatible', true)
    }
    return parsed
  }

  return {
    async policy(signal) {
      const data = await invoke(
        () => client.GET('/api/v1/storage/custody/policy', { signal, parseAs: 'text' }),
        200,
        false,
      )
      return parseCustodyPolicy(data)
    },
    async list(signal, after = '', admin = false) {
      const data = await invoke(
        () => (admin
          ? client.GET('/api/v1/storage/custody/operations', {
              params: { query: { limit: 20, after } },
              signal,
              parseAs: 'text',
            })
          : client.GET('/api/v1/storage/custody', {
              params: { query: { limit: 20, after } },
              signal,
              parseAs: 'text',
            })),
        200,
        false,
      )
      return parseCustodyPage(data)
    },
    async requestStatus(key, signal) {
      const data = await invoke(
        () => client.GET('/api/v1/storage/custody/requests/{id}', {
          params: { path: { id: key } },
          signal,
          parseAs: 'text',
        }),
        200,
        false,
      )
      return parseCustodyBinding(data)
    },
    submit(key, body, signal, id) {
      return invokeBinding(
        () => (id
          ? client.POST('/api/v1/storage/custody/{id}/reauthorize', {
              params: {
                path: { id },
                header: { 'Idempotency-Key': key },
              },
              body,
              signal,
              parseAs: 'text',
            })
          : client.POST('/api/v1/storage/custody', {
              params: { header: { 'Idempotency-Key': key } },
              body,
              signal,
              parseAs: 'text',
            })),
        202,
        { id: id ?? key, request: key },
      )
    },
    resume(item, signal, admin = false) {
      return invokeBinding(
        () => (admin
          ? client.POST('/api/v1/storage/custody/operations/{id}/resume', {
              params: { path: { id: item.id } },
              body: { request_id: item.request_id, revision: item.revision },
              signal,
              parseAs: 'text',
            })
          : client.POST('/api/v1/storage/custody/{id}/resume', {
              params: { path: { id: item.id } },
              body: { request_id: item.request_id, revision: item.revision },
              signal,
              parseAs: 'text',
            })),
        202,
        { id: item.id, request: item.request_id },
      )
    },
    remove(id, key, signal) {
      return invokeBinding(
        () => client.DELETE('/api/v1/storage/custody/{id}', {
          params: {
            path: { id },
            header: { 'Idempotency-Key': key },
          },
          signal,
          parseAs: 'text',
        }),
        200,
        { id },
      )
    },
  }
}
