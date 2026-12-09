import { describe, expect, it } from 'vitest'
import { ApiError } from './errors.js'
import { Mutation, setIdGenerator, snapshot } from './mutation.js'

describe('Mutation utilities', () => {
  it('reuses original body and idempotency key after an uncertain failure', async () => {
    let seq = 0
    setIdGenerator(() => `key-${++seq}`)
    const mutation = new Mutation()
    const draft = { title: 'first' }
    const sent: Array<{ body: unknown; key: string }> = []
    let attempt = 0
    const send = async (body: unknown, key: string) => {
      attempt++
      sent.push({ body, key })
      if (attempt === 1) throw new ApiError('timeout', true)
      return 'ok'
    }

    await expect(
      mutation.run('POST /api/v1/reviews', draft, send),
    ).rejects.toMatchObject({ code: 'timeout', uncertain: true })

    draft.title = 'mutated-later'
    await expect(mutation.run('DELETE /api/v1/other', {}, async () => 'no')).rejects.toMatchObject({ code: 'retry_required' })

    const res = await mutation.run('POST /api/v1/reviews', { title: 'ignored' }, send)
    expect(res).toBe('ok')
    expect(sent).toEqual([
      { body: { title: 'first' }, key: 'key-1' },
      { body: { title: 'first' }, key: 'key-1' },
    ])
    expect(mutation.uncertain).toBe(false)
    expect(snapshot({ a: 1, b: undefined })).toEqual({ a: 1 })
  })
})
