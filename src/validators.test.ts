import { describe, expect, it } from 'vitest'
import { ApiError } from './errors.js'
import {
  batchIdsSchema,
  calendarDateSchema,
  dateRangeSchema,
  guardPassReceiptSchema,
  guardVerifyRequestSchema,
  paginationSchema,
  parseCalendarDate,
  parseWith,
  policyReasonSchema,
  shortCodeSchema,
} from './validators.js'

describe('Valibot validators', () => {
  it('validates strict calendar dates and date ranges', () => {
    expect(parseCalendarDate('2026-02-28')?.toISOString()).toBe('2026-02-28T00:00:00.000Z')
    expect(parseCalendarDate('2024-02-29')?.toISOString()).toBe('2024-02-29T00:00:00.000Z')
    expect(parseCalendarDate('2026-02-29')).toBeUndefined()
    expect(parseCalendarDate('2026-02-30')).toBeUndefined()

    expect(parseWith(calendarDateSchema, '2026-12-09')).toBe('2026-12-09')
    expect(() => parseWith(calendarDateSchema, '2026-02-30')).toThrow(ApiError)
    expect(parseWith(dateRangeSchema, { from: '2026-09-01', to: '2026-12-31' })).toEqual({
      from: '2026-09-01',
      to: '2026-12-31',
    })
    expect(() => parseWith(dateRangeSchema, { from: '2026-12-31', to: '2026-09-01' })).toThrow(ApiError)
  })

  it('validates short codes, pagination, batch IDs, policy reasons, and guard receipts', () => {
    expect(parseWith(shortCodeSchema, '  course_101  ')).toBe('course_101')
    expect(() => parseWith(shortCodeSchema, '../escape')).toThrow(ApiError)

    expect(parseWith(paginationSchema, { limit: 50, cursor: 'abc' })).toEqual({ limit: 50, cursor: 'abc' })
    expect(() => parseWith(paginationSchema, { limit: 101 })).toThrow(ApiError)

    expect(parseWith(batchIdsSchema, ['c1', 'c2'])).toEqual(['c1', 'c2'])
    expect(() => parseWith(batchIdsSchema, [])).toThrow(ApiError)
    expect(() => parseWith(batchIdsSchema, Array.from({ length: 101 }, (_, i) => `c${i}`))).toThrow(ApiError)

    expect(parseWith(policyReasonSchema, '  调整选课高峰配额  ')).toBe('调整选课高峰配额')
    expect(parseWith(policyReasonSchema, 'a'.repeat(501))).toBe('a'.repeat(501))
    expect(parseWith(policyReasonSchema, '😀😀😀😀')).toBe('😀😀😀😀')
    expect(() => parseWith(policyReasonSchema, '   ab   ')).toThrow(ApiError)
    expect(() => parseWith(policyReasonSchema, 'a b c')).toThrow(ApiError)
    expect(() => parseWith(policyReasonSchema, '😀😀')).toThrow(ApiError)
    expect(() => parseWith(policyReasonSchema, 'ab\ncd')).toThrow(ApiError)
    expect(() => parseWith(policyReasonSchema, 'abc\u0081d')).toThrow(ApiError)
    expect(() => parseWith(policyReasonSchema, '中'.repeat(200))).toThrow(ApiError)

    expect(parseWith(guardVerifyRequestSchema, { nonce: 'chg_1', ticket: 't_1', randstr: '@abc' })).toEqual({
      nonce: 'chg_1',
      ticket: 't_1',
      randstr: '@abc',
    })
    expect(parseWith(guardVerifyRequestSchema, { nonce: 'chg_2', ticket: 't_mini', client_type: 'wechat_miniprogram' })).toEqual({
      nonce: 'chg_2',
      ticket: 't_mini',
      client_type: 'wechat_miniprogram',
    })
    expect(() => parseWith(guardVerifyRequestSchema, { nonce: 'chg_3', ticket: 't_web' })).toThrow(ApiError)
    expect(() => parseWith(guardVerifyRequestSchema, { nonce: 'chg_4', ticket: 't_web', client_type: 'web' })).toThrow(ApiError)
    expect(parseWith(guardPassReceiptSchema, {
      pass_token: 'gp_123',
      expires_at: '2026-12-09T12:10:00Z',
      remaining_quota: 30,
    })).toEqual({
      pass_token: 'gp_123',
      expires_at: '2026-12-09T12:10:00Z',
      remaining_quota: 30,
    })
    expect(() => parseWith(guardPassReceiptSchema, {
      pass_token: 'gp_123',
      expires_at: 'not-a-date',
      remaining_quota: 30,
    }, 'incompatible')).toThrow(ApiError)
    expect(() => parseWith(guardPassReceiptSchema, {
      pass_token: 'gp_123',
      expires_at: '2026-12-09T12:10:00Z',
      remaining_quota: 0,
    }, 'incompatible')).toThrow(ApiError)
  })
})
