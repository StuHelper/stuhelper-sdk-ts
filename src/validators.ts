import * as v from 'valibot'
import { ApiError } from './errors.js'
import { utf8ByteLength } from './utf8.js'

const calendarDatePattern = /^\d{4}-\d{2}-\d{2}$/
const rfc3339Pattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/
const shortCodePattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

/** Parse a strict YYYY-MM-DD calendar date into UTC Date, returning undefined on overflow like Feb 30. */
export function parseCalendarDate(value: string): Date | undefined {
  if (!calendarDatePattern.test(value)) return undefined
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined
}

export const calendarDateSchema = v.pipe(
  v.string(),
  v.check((value) => parseCalendarDate(value) !== undefined, 'invalid_calendar_date'),
)

export const rfc3339Schema = v.pipe(
  v.string(),
  v.regex(rfc3339Pattern, 'invalid_rfc3339'),
  v.check((value) => {
    const day = new Date(value.slice(0, 10)).getUTCDate()
    return day === Number(value.slice(8, 10)) && Number.isFinite(Date.parse(value))
  }, 'invalid_rfc3339'),
)

export const dateRangeSchema = v.pipe(
  v.object({
    from: calendarDateSchema,
    to: calendarDateSchema,
  }),
  v.check((range) => range.from <= range.to, 'invalid_date_range'),
)

export const shortCodeSchema = v.pipe(
  v.string(),
  v.trim(),
  v.regex(shortCodePattern, 'invalid_short_code'),
)

export const paginationSchema = v.object({
  limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(100))),
  cursor: v.optional(v.pipe(v.string(), v.maxLength(512))),
  after: v.optional(v.pipe(v.string(), v.maxLength(512))),
})

export const batchIdsSchema = v.pipe(
  v.array(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(128))),
  v.minLength(1),
  v.maxLength(100),
)

const unicodeControlPattern = /\p{Cc}/u
const unicodeWhitespacePattern = /\s/u

function countNonWhitespaceCodePoints(value: string): number {
  let count = 0
  for (const ch of value) {
    if (!unicodeWhitespacePattern.test(ch)) count++
  }
  return count
}

export const policyReasonSchema = v.pipe(
  v.string(),
  v.check((value) => !unicodeControlPattern.test(value), 'reason_control_characters'),
  v.transform((value) => value.trim()),
  v.check((value) => countNonWhitespaceCodePoints(value) >= 4, 'reason_too_short'),
  v.check((value) => utf8ByteLength(value) <= 512, 'reason_too_long'),
)

export const guardClientTypeSchema = v.picklist(['web', 'wechat_miniprogram'])

export const guardVerifyRequestSchema = v.pipe(
  v.object({
    nonce: v.pipe(v.string(), v.minLength(1), v.maxLength(128)),
    ticket: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
    randstr: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(256))),
    client_type: v.optional(guardClientTypeSchema),
  }),
  v.check(
    (value) => value.client_type === 'wechat_miniprogram' || (typeof value.randstr === 'string' && value.randstr.length > 0),
    'randstr_required',
  ),
)

export const guardPassReceiptSchema = v.object({
  pass_token: v.pipe(v.string(), v.minLength(1), v.maxLength(2048)),
  expires_at: rfc3339Schema,
  remaining_quota: v.pipe(v.number(), v.integer(), v.minValue(1)),
})

export const reviewInputSchema = v.object({
  kind: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  target_id: shortCodeSchema,
  title: v.optional(v.pipe(v.string(), v.maxLength(200))),
  body: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(20000)),
  ratings: v.optional(v.record(v.string(), v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(5)))),
  term_id: v.optional(shortCodeSchema),
  teacher_ids: v.optional(v.pipe(v.array(shortCodeSchema), v.maxLength(20))),
  disclosure: v.optional(v.pipe(v.string(), v.maxLength(64))),
})

export const profileUpdateSchema = v.object({
  nickname: v.optional(v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(64))),
  bio: v.optional(v.pipe(v.string(), v.maxLength(500))),
  revision: v.pipe(v.number(), v.integer(), v.minValue(0)),
})

export type DateRangeInput = v.InferOutput<typeof dateRangeSchema>
export type PaginationInput = v.InferOutput<typeof paginationSchema>
export type GuardVerifyInput = v.InferOutput<typeof guardVerifyRequestSchema>
export type GuardPassReceipt = v.InferOutput<typeof guardPassReceiptSchema>

/** Validate untrusted input or response payloads with Valibot, mapping failures to ApiError. */
export function parseWith<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  schema: TSchema,
  value: unknown,
  errorCode: 'invalid_input' | 'incompatible' = 'invalid_input',
): v.InferOutput<TSchema> {
  const result = v.safeParse(schema, value)
  if (!result.success) {
    throw new ApiError(errorCode)
  }
  return result.output
}

/** Validate without throwing, returning typed Valibot SafeParseResult. */
export function safeParseWith<TSchema extends v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>>(
  schema: TSchema,
  value: unknown,
) {
  return v.safeParse(schema, value)
}

/** The former public URL has no number. Retained signed content has a display-only label. */
export function closedAccountNumber(value: string | undefined): string | undefined {
  if (value === '已注销用户') return ''
  return value?.match(/^已注销用户#([0-9]+)$/)?.[1]
}
