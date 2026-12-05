import { describe, expect, it } from 'vitest'
import { decodeField, decodeReviewResponse, encodeField, encodeReviewResponse, fromBase64Url, toBase64Url } from './text-encoding.js'

const nonce = 'AAECAwQFBgcICQoLDA0ODw'
const vectors: [string, string, 'title' | 'body' | 'append', string, string][] = [
  [nonce, 'review-1', 'title', '课程评价', 'xRWf4WA60J4qWJrd'],
  [nonce, 'reply-7', 'body', '你好 👩🏽‍💻', 'K77w8OG3adLTlPmJzryq1YeNPD2ing'],
  [nonce, 'append-9', 'append', 'العربية 中文 🧪', 'ccictFjbhLbywZzWwen_eLThGhGWVqD8z-U'],
  [nonce, 'reply-7', 'title', '', ''],
  ['__79_Pv6-fj39vX08_Lx8A', 'reply-7', 'body', '你好 👩🏽‍💻', '01kPDx5Ili0rcwZ2MUNVKliKA8JigQ'],
  [nonce, 'review-1', 'body', '\ufeff正文\nline', '0lkb2GVNW5857sg7u-Y'],
]

describe('text-encoding v1 (pure JS)', () => {
  it.each(vectors)('decodes and encodes shared vector %#', (seed, id, role, plain, encoded) => {
    expect(decodeField(encoded, seed, id, role)).toBe(plain)
    expect(encodeField(plain, seed, id, role)).toBe(encoded)
  })

  it('decodes a page with reply previews and appends, and drops root marker', () => {
    const plain = {
      items: [{
        id: 'r1', title: '标题', body: '正文',
        appends: [{ id: 'a1', body: '追评' }],
        reply_preview: [{ id: 'p1', title: '', body: '回复 🧪' }],
      }],
      next: 'n',
    }
    const encoded = encodeReviewResponse(plain, nonce) as { items: { body: string }[]; text_encoding: string }
    expect(encoded.text_encoding).toBe('v1')
    expect(encoded.items[0]!.body).not.toBe('正文')
    expect(decodeReviewResponse(encoded)).toEqual(plain)
  })

  it('rejects unknown marker, bad nonce, invalid base64url, and invalid UTF-8 bytes', () => {
    expect(() => decodeReviewResponse({ text_encoding: 'v2', nonce, items: [] })).toThrow()
    expect(() => decodeReviewResponse({ text_encoding: 'v1', nonce: 'AAEC', items: [] })).toThrow()
    expect(() => decodeReviewResponse({ text_encoding: 'v1', items: [] })).toThrow()
    expect(() => decodeReviewResponse({ text_encoding: 'v1', nonce, id: 'r', title: 'not base64!', body: '' })).toThrow()

    const key = fromBase64Url(encodeField('\0', nonce, 'r', 'body'))[0]!
    const invalid = toBase64Url(new Uint8Array([key ^ 0xff]))
    expect(() => decodeField(invalid, nonce, 'r', 'body')).toThrow()
  })
})
