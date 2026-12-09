import { describe, expect, it } from 'vitest'
import { createCatalogDomain } from './domains/catalog.js'
import { createProfilesDomain } from './domains/profiles.js'
import { createReviewsDomain } from './domains/reviews.js'
import type { Transport, TransportRequest } from './transport/index.js'

describe('BATCH-LOOKUP-01 micro-batch lookup coalescing', () => {
  it('coalesces 20 concurrent course/teacher summary cards into a single batch HTTP request within 10ms', async () => {
    const requests: TransportRequest[] = []
    const transport: Transport = async (req) => {
      requests.push(req)
      const url = new URL(`https://stuhelper.invalid${req.url}`)
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean)
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        json: {
          items: ids
            .filter((id) => id !== 'course-missing')
            .map((id) => ({
              id,
              school_id: 'buaa',
              kind: 'course',
              name: `Course ${id}`,
              status: 'active',
              revision: 1,
            })),
          missing_ids: ids.includes('course-missing') ? ['course-missing'] : [],
        },
      }
    }

    const catalog = createCatalogDomain({ transport })
    const batcher = catalog.createObjectBatcher({ windowMs: 10, maxBatchSize: 100 })

    const ids = [...Array.from({ length: 19 }, (_, idx) => `course-${idx + 1}`), 'course-missing', 'course-1']
    const results = await Promise.all(ids.map((id) => batcher.fetch(id)))

    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toContain('/api/v1/catalog/objects/lookup?ids=')
    expect(results[0]?.name).toBe('Course course-1')
    expect(results[18]?.name).toBe('Course course-19')
    expect(results[19]).toBeNull()
    expect(results[20]?.name).toBe('Course course-1')
  })

  it('coalesces review summaries and public profile lookups and splits batches larger than 100', async () => {
    const reviewRequests: TransportRequest[] = []
    const reviewTransport: Transport = async (req) => {
      reviewRequests.push(req)
      const url = new URL(`https://stuhelper.invalid${req.url}`)
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean)
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        json: {
          items: ids.map((id) => ({
            target_id: id,
            kind: 'course',
            review_count: 5,
            dimensions: [],
            recommendation: { recommended: true },
          })),
          policy: {},
          generated_at: '2026-12-09T12:00:00Z',
        },
      }
    }

    const reviews = createReviewsDomain({ transport: reviewTransport })
    const summaryBatcher = reviews.createSummaryBatcher('course', { windowMs: 10, maxBatchSize: 100 })
    const summaryResults = await Promise.all(
      Array.from({ length: 105 }, (_, i) => summaryBatcher.fetch(`c-${i}`)),
    )
    expect(reviewRequests).toHaveLength(2)
    expect(summaryResults[0]?.target_id).toBe('c-0')
    expect(summaryResults[104]?.target_id).toBe('c-104')

    const profileRequests: TransportRequest[] = []
    const profileTransport: Transport = async (req) => {
      profileRequests.push(req)
      const url = new URL(`https://stuhelper.invalid${req.url}`)
      const ids = (url.searchParams.get('ids') ?? '').split(',').filter(Boolean)
      return {
        status: 200,
        headers: { 'content-type': 'application/json' },
        json: {
          items: ids.map((id) => ({ id, nickname: `User ${id}` })),
          missing_ids: [],
        },
      }
    }

    const profiles = createProfilesDomain({ transport: profileTransport })
    const profileBatcher = profiles.createProfileBatcher({ windowMs: 10 })
    const [p1, p2] = await Promise.all([
      profileBatcher.fetch('00000000-0000-4000-8000-000000000001'),
      profileBatcher.fetch('00000000-0000-4000-8000-000000000002'),
    ])
    expect(profileRequests).toHaveLength(1)
    expect(p1?.nickname).toBe('User 00000000-0000-4000-8000-000000000001')
    expect(p2?.nickname).toBe('User 00000000-0000-4000-8000-000000000002')
  })

  it('never issues an empty batch HTTP request when the sole waiter is aborted inside the window', async () => {
    let calls = 0
    const transport: Transport = async () => {
      calls++
      return { status: 200, headers: { 'content-type': 'application/json' }, json: { items: [], missing_ids: [] } }
    }
    const catalog = createCatalogDomain({ transport })
    const batcher = catalog.createObjectBatcher({ windowMs: 15 })
    const pending = batcher.fetch('course-abort')
    batcher.abort()
    await expect(pending).rejects.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(calls).toBe(0)
  })
})
