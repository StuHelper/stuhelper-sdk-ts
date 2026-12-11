import { describe, expect, it } from 'vitest'
import { CommunityClient, communityMediaUrl, type BoyaMaterialInput } from './community.js'
import { normalizeCode } from './errors.js'
import { HttpClient, type TransportRequest } from './transport/index.js'

const base = '/api/v1/community'
const school = 'sample-school'
const receipt = { id: 'synthetic-entry', revision: 1, state: 'published' }
const report = { reason: '合成举报' }

describe('CommunityClient', () => {
  it('sends the exact image bytes, scoped school and abort signal to QR decode', async () => {
    const requests: TransportRequest[] = []
    const sdk = new CommunityClient(new HttpClient(async (request) => {
      requests.push(request)
      return {
        status: 200,
        headers: {},
        json: requests.length === 1 ? { matched: true, qr_payload: 'fixture-code' } : { matched: false },
      }
    }), school)
    const bytes = new Uint8Array([0, 10, 255, 0]).subarray(1, 3)
    const signal = new AbortController().signal
    await expect(sdk.decodeBoyaQrCode(bytes, 'image/png', signal))
      .resolves.toEqual({ matched: true, qr_payload: 'fixture-code' })
    const buffer = new ArrayBuffer(2 * 1024 * 1024)
    await expect(sdk.decodeBoyaQrCode(buffer, 'application/octet-stream')).resolves.toEqual({ matched: false })

    expect(requests).toHaveLength(2)
    expect(requests[0]).toMatchObject({
      url: base + '/boya/qr-decode?school_id=sample-school',
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
    })
    expect(requests[0]?.body).toEqual(new Uint8Array([10, 255]))
    expect((requests[1]?.body as Uint8Array).byteLength).toBe(2 * 1024 * 1024)
    expect(requests[0]?.headers['Idempotency-Key']).toBeUndefined()
  })

  it('rejects invalid QR image inputs before calling the transport', async () => {
    const sdk = new CommunityClient(new HttpClient(async () => {
      throw Error('unexpected transport request')
    }), school)
    await expect(sdk.decodeBoyaQrCode(new Uint8Array(1), 'text/plain')).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(sdk.decodeBoyaQrCode(new Uint8Array(0), 'image/jpeg')).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(sdk.decodeBoyaQrCode(new ArrayBuffer(2 * 1024 * 1024 + 1), 'image/gif'))
      .rejects.toMatchObject({ code: 'invalid_input' })
  })

  it.each([
    ['non-boolean matched', { matched: 'true' }],
    ['null payload', { matched: true, qr_payload: null }],
    ['control character', { matched: true, qr_payload: 'cmd\u0080code' }],
    ['unsafe payload', { matched: true, qr_payload: ' JaVaScRiPt:alert(1)' }],
    ['oversized payload', { matched: true, qr_payload: '码'.repeat(683) }],
    ['payload with no match', { matched: false, qr_payload: 'unexpected-code' }],
    ['unexpected property', { matched: false, extra: true }],
  ])('rejects a malformed QR decode response with %s', async (_name, json) => {
    const sdk = new CommunityClient(new HttpClient(async () => ({ status: 200, headers: {}, json })), school)
    await expect(sdk.decodeBoyaQrCode(new Uint8Array(1), 'image/webp'))
      .rejects.toMatchObject({ code: 'write_response_unrecognized' })
  })

  it('sends scoped pagination and encodes identifiers as a single path segment', async () => {
    const requests: TransportRequest[] = []
    const sdk = new CommunityClient(new HttpClient(async (request) => {
      requests.push(request)
      return { status: 200, headers: {}, json: { items: [], next_cursor: 'next/+cursor' } }
    }), school)

    await expect(sdk.listPosts({ zone: 'mutual_aid', channel: 'boya', cursor: 'next/+cursor' })).resolves
      .toEqual({ items: [], next_cursor: 'next/+cursor' })
    await sdk.listComments('post/segment')
    await sdk.listBoyaCourses({ campus: '校园 A', semester: '合成学期' })
    await sdk.listBoyaMaterials('course/segment', { limit: 10 })

    expect(requests.map((request) => request.url)).toEqual([
      base + '/posts?zone=mutual_aid&channel=boya&cursor=next%2F%2Bcursor&school_id=sample-school',
      base + '/posts/post%2Fsegment/comments?school_id=sample-school',
      base + '/boya/courses?campus=%E6%A0%A1%E5%9B%AD%20A&semester=%E5%90%88%E6%88%90%E5%AD%A6%E6%9C%9F&school_id=sample-school',
      base + '/boya/courses/course%2Fsegment/materials?limit=10&school_id=sample-school',
    ])
  })

  it('writes posts, reactions, comments, material references and all report kinds', async () => {
    const requests: TransportRequest[] = []
    const sdk = new CommunityClient(new HttpClient(async (request) => {
      requests.push(request)
      if (/\/(like|collect)\?/.test(request.url)) {
        return { status: 200, headers: {}, json: { active: request.method === 'PUT', count: 1 } }
      }
      if (request.method === 'DELETE') return { status: 204, headers: {} }
      return { status: 201, headers: {}, json: receipt }
    }), school)

    await sdk.createPost({ zone: 'square', channel: 'campus', title: '合成标题', body: '合成正文' }, 'p1')
    await sdk.updatePost('post', { revision: 2, linked_target: null }, 'p2')
    await sdk.deletePost('post', 3, 'p3')
    await sdk.setLike('post', true, 'l1')
    await sdk.setLike('post', false, 'l2')
    await sdk.setCollect('post', true, 'c1')
    await sdk.setCollect('post', false, 'c2')
    await sdk.createComment('post', { body: '合成评论', anonymous: true }, 'c3')
    await sdk.deleteComment('comment', 3, 'c4')
    const material = {
      attendance_tags: [
        { method: 'qr', stages: ['check_in', 'check_out'], has_location: true },
        { method: 'roll_call', stages: ['check_in'] },
      ],
      check_in_attachment: { qr_payload: 'fixture-code' },
      check_out_attachment: { image: 'uploaded-file' },
    } satisfies BoyaMaterialInput
    await sdk.createBoyaMaterial('course', material, 'm1')
    await sdk.deleteBoyaMaterial('material', 5, 'm2')
    await sdk.reportPost('post', report, 'r1')
    await sdk.reportComment('comment', report, 'r2')
    await sdk.reportBoyaMaterial('material', report, 'r3')

    expect(requests.map((request) => [request.method, request.url.slice(base.length), request.headers['Idempotency-Key']])).toEqual([
      ['POST', '/posts?school_id=sample-school', 'p1'],
      ['PATCH', '/posts/post?school_id=sample-school', 'p2'],
      ['DELETE', '/posts/post?school_id=sample-school&revision=3', 'p3'],
      ['PUT', '/posts/post/like?school_id=sample-school', 'l1'],
      ['DELETE', '/posts/post/like?school_id=sample-school', 'l2'],
      ['PUT', '/posts/post/collect?school_id=sample-school', 'c1'],
      ['DELETE', '/posts/post/collect?school_id=sample-school', 'c2'],
      ['POST', '/posts/post/comments?school_id=sample-school', 'c3'],
      ['DELETE', '/comments/comment?school_id=sample-school&revision=3', 'c4'],
      ['POST', '/boya/courses/course/materials?school_id=sample-school', 'm1'],
      ['DELETE', '/boya/materials/material?school_id=sample-school&revision=5', 'm2'],
      ['POST', '/posts/post/reports?school_id=sample-school', 'r1'],
      ['POST', '/comments/comment/reports?school_id=sample-school', 'r2'],
      ['POST', '/boya/materials/material/reports?school_id=sample-school', 'r3'],
    ])
    expect(requests[1]?.body).toBe(JSON.stringify({ revision: 2, linked_target: null }))
    expect(requests[9]?.body).toBe(JSON.stringify(material))
  })

  it('submits attendance alone and reads separate attendance groups with report counts', async () => {
    const noImage = {
      attendance_tags: [{ method: 'self', stages: ['check_in', 'check_out'] }, { method: 'signature', stages: ['check_in'] }],
    } satisfies BoyaMaterialInput
    const contributions = [
      { ...receipt, boya_course_id: 'course', school_id: school, ...noImage, title: '' },
      {
        ...receipt,
        id: 'scan',
        boya_course_id: 'course',
        school_id: school,
        attendance_tags: [
          { method: 'qr', stages: ['check_out'], has_location: false },
          { method: 'roll_call', stages: ['check_in'] },
        ],
        check_out_attachment: { image: 'ref-fixture-image' },
      },
    ]
    const course = {
      id: 'course',
      school_id: school,
      external_id: '101',
      course_name: '合成课程',
      material_image_count: 1,
      post_count: 0,
      report_count: 2,
      synced_at: '2026-12-07T00:00:00Z',
      default_sign_type: 'regular',
      select_type: 'direct',
      category_name: '安全健康',
      category_full_name: '博雅课程-安全健康',
      contact_name: '合成组织者',
      contact_phone: '+1 202-555-0147',
      description: '合成简介',
      description_html: '<p>合成简介</p>',
      description_images: ['https://fixture.invalid/course.png'],
      audience_group: '本科生',
      audience_term: '全年级',
      audience_college: '全院系',
      has_homework: true,
      homework_requirement: '合成要求',
      homework_start_at: '2026-12-07T00:00:00Z',
      homework_end_at: '2026-12-09T00:00:00Z',
      attendance_tags: [
        { method: 'self', stages: ['check_in', 'check_out'] },
        { method: 'signature', stages: ['check_in'] },
        { method: 'qr', stages: ['check_out'], has_location: false },
        { method: 'roll_call', stages: ['check_in'] },
      ],
    }
    const requests: TransportRequest[] = []
    const sdk = new CommunityClient(new HttpClient(async (request) => {
      requests.push(request)
      if (request.method === 'POST') return { status: 201, headers: {}, json: receipt }
      const isList = request.url.includes('/courses?')
      const isMaterials = request.url.includes('/materials?')
      const json = isList ? { items: [course] } : isMaterials ? { items: contributions } : course
      return { status: 200, headers: {}, json }
    }), school)
    await sdk.createBoyaMaterial('course', noImage, 'attendance')
    expect(requests[0]?.body).toBe(JSON.stringify(noImage))
    await expect(sdk.getBoyaCourse('course')).resolves.toEqual(course)
    await expect(sdk.listBoyaCourses()).resolves.toEqual({ items: [course] })
    await expect(sdk.listBoyaMaterials('course')).resolves.toEqual({ items: contributions })
  })

  it.each([
    { default_sign_type: 'qr' },
    { category_full_name: '类'.repeat(256) },
    { contact_name: '合成\n联系人' },
    { contact_phone: '0'.repeat(65) },
    { contact_phone: 1234 },
    { select_type: 'unknown' },
    { description_html: [] },
    { description_images: ['data:fixture'] },
    { description_images: ['https://fixture.invalid/image', 'https://fixture.invalid/image'] },
    { has_homework: 'true' },
  ])('rejects invalid public course metadata %j', async (extra) => {
    const sdk = new CommunityClient(new HttpClient(async () => ({
      status: 200,
      headers: {},
      json: {
        id: 'course',
        school_id: school,
        external_id: '101',
        course_name: '合成课程',
        material_image_count: 0,
        post_count: 0,
        report_count: 0,
        synced_at: '2026-12-07T00:00:00Z',
        attendance_tags: [],
        ...extra,
      },
    })), school)
    await expect(sdk.getBoyaCourse('course')).rejects.toMatchObject({ code: 'incompatible' })
  })

  it('rejects course aggregates and contributions that break the attendance contract', async () => {
    const sdk = new CommunityClient(new HttpClient(async (request) => {
      const json = request.url.includes('/materials?')
        ? {
            items: [{
              ...receipt,
              boya_course_id: 'course',
              school_id: school,
              attendance_tags: [{ method: 'self', has_location: true }],
            }],
          }
        : {
            id: 'course',
            school_id: school,
            external_id: '101',
            course_name: '合成课程',
            material_image_count: 0,
            post_count: 0,
            report_count: 1,
            synced_at: '2026-12-07T00:00:00Z',
            attendance_tags: [{ method: 'signature', stages: [], has_location: false }],
          }
      return { status: 200, headers: {}, json }
    }), school)
    await expect(sdk.getBoyaCourse('course')).rejects.toMatchObject({ code: 'incompatible' })
    await expect(sdk.listBoyaMaterials('course')).rejects.toMatchObject({ code: 'incompatible' })
  })

  it.each([
    ['a legacy attendance report', { attendance_tags: undefined, attendance_methods: ['qr'] }],
    ['an empty attendance tag list', { attendance_tags: [] }],
    ['a repeated method', { attendance_tags: [{ method: 'qr', stages: ['check_in'], has_location: true }, { method: 'qr', stages: ['check_out'], has_location: false }] }],
    ['a tag with omitted stages', { attendance_tags: [{ method: 'roll_call' }] }],
    ['a tag with empty stages', { attendance_tags: [{ method: 'roll_call', stages: [] }] }],
    ['a legacy image list', { images: ['image-ref'] }],
    ['an attachment without a selected scan method', {
      attendance_tags: [{ method: 'self', stages: ['check_in'] }],
      check_in_attachment: { image: 'image-ref' },
    }],
    ['an attachment for an unselected stage', { check_out_attachment: { image: 'image-ref' } }],
    ['an attachment for a phase selected only for a different method', {
      attendance_tags: [{ method: 'qr', stages: ['check_in'] }, { method: 'roll_call', stages: ['check_out'] }],
      check_out_attachment: { image: 'image-ref' },
    }],
    ['both fields in one attachment', { check_in_attachment: { qr_payload: 'fixture-code', image: 'image-ref' } }],
    ['the same image for both stages', {
      attendance_tags: [{ method: 'qr', stages: ['check_in', 'check_out'] }],
      check_in_attachment: { image: 'image-ref' },
      check_out_attachment: { image: 'image-ref' },
    }],
    ['an unsafe payload', { check_in_attachment: { qr_payload: 'javascript:alert(1)' } }],
    ['an oversized UTF-8 payload', { check_in_attachment: { qr_payload: '码'.repeat(683) } }],
  ])('rejects %s', async (_name, extra) => {
    const item = {
      ...receipt,
      boya_course_id: 'course',
      school_id: school,
      attendance_tags: [{ method: 'qr', stages: ['check_in'] }],
      ...extra,
    }
    const sdk = new CommunityClient(new HttpClient(async () => ({
      status: 200,
      headers: {},
      json: { items: [item] },
    })), school)
    await expect(sdk.listBoyaMaterials('course')).rejects.toMatchObject({ code: 'incompatible' })
  })

  it('preserves HTTP errors and treats a missing write receipt as an unknown result', async () => {
    const unavailable = new CommunityClient(new HttpClient(async () => ({
      status: 503,
      headers: { 'Content-Type': 'application/problem+json' },
      json: { code: 'community_unavailable' },
    })), school)
    await expect(unavailable.getPost('post')).rejects.toMatchObject({ status: 503, uncertain: false })
    await expect(unavailable.getBoyaCourse('course')).rejects.toMatchObject({ status: 503, uncertain: false })
    const malformed = new CommunityClient(new HttpClient(async () => ({
      status: 201,
      headers: {},
      json: { id: 'synthetic-entry' },
    })), school)
    await expect(malformed.reportBoyaMaterial('material', report, 'report-retry')).rejects
      .toMatchObject({ code: 'write_response_unrecognized', uncertain: true })
  })

  it('normalizes community access codes while keeping community_content_blocked intact and formats media URL', () => {
    expect(normalizeCode('community_unauthenticated')).toBe('unauthenticated')
    expect(normalizeCode('community_forbidden')).toBe('forbidden')
    expect(normalizeCode('community_rate_limited')).toBe('rate_limited')
    expect(normalizeCode('community_content_blocked')).toBe('community_content_blocked')
    expect(communityMediaUrl('ref-1/2')).toBe('/api/v1/community/media/ref-1%2F2')
  })
})
