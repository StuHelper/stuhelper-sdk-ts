import {
  communityMediaUrl,
  createCommunityDomain,
  deleteBoyaMaterial,
  deleteCommunityComment,
  deleteCommunityPost,
  deleteCommunityPostCollect,
  deleteCommunityPostLike,
  fetchBoyaCourse,
  fetchBoyaCourses,
  fetchBoyaMaterials,
  fetchCommunityAdminEntry,
  fetchCommunityComments,
  fetchCommunityPost,
  fetchCommunityPosts,
  patchCommunityPost,
  postBoyaMaterial,
  postBoyaMaterialReport,
  postBoyaQrDecode,
  postCommunityComment,
  postCommunityCommentReport,
  postCommunityPost,
  postCommunityPostReport,
  putCommunityPostCollect,
  putCommunityPostLike,
  type CommunityComponents,
  type CommunityOperations,
} from './domains/community.js'
import { ApiError } from './errors.js'
import {
  unwrapApiResponse,
  unwrapValidated,
  type HttpClient,
  type Validator,
} from './transport/index.js'
import { utf8ByteLength } from './utf8.js'

type Schemas = CommunityComponents['schemas']

export type CommunityZone = Schemas['Zone']
export type CommunityChannel = Schemas['Channel']
export type CommunityState = Schemas['State']
export type CommunityAuthor = Schemas['Author']
export type CommunityPost = Schemas['Post']
export type CommunityComment = Schemas['Comment']
export type CommunityAdminEntry = Schemas['AdminEntry']
export type CommunityPostPage = Schemas['PostPage']
export type CommunityCommentPage = Schemas['CommentPage']
export type CommunityPostInput = Schemas['CreatePost']
export type CommunityPostUpdate = Schemas['UpdatePost']
export type CommunityCommentInput = Schemas['CreateComment']
export type CommunityReactionReceipt = Schemas['ReactionReceipt']
export type CommunityContentReceipt = Schemas['ContentReceipt']
export type CommunityReportInput = Schemas['ReportInput']
export type CommunityReportReceipt = Schemas['ReportReceipt']
export type BoyaAttendanceMethod = Schemas['BoyaAttendanceMethod']
export type BoyaAttendanceStage = Schemas['BoyaAttendanceStage']
export type BoyaAttendanceTag = Schemas['BoyaAttendanceTag']
export type BoyaDefaultSignType = Schemas['BoyaDefaultSignType']
export type BoyaSelectType = Schemas['BoyaSelectType']
export type BoyaQrDecodeResult = Schemas['BoyaQrDecodeResult']
type Attachment = Schemas['BoyaQrAttachment']
export type BoyaQrAttachment =
  | (Required<Pick<Attachment, 'qr_payload'>> & { image?: never })
  | (Required<Pick<Attachment, 'image'>> & { qr_payload?: never })
type BoyaStageAttachments = {
  check_in_attachment?: BoyaQrAttachment
  check_out_attachment?: BoyaQrAttachment
}
export type BoyaCourse = Schemas['BoyaCourse']
export type BoyaCoursePage = Schemas['BoyaCoursePage']
export type BoyaMaterial = Omit<Schemas['BoyaMaterial'], keyof BoyaStageAttachments> & BoyaStageAttachments
export type BoyaMaterialPage = Omit<Schemas['BoyaMaterialPage'], 'items'> & { items: BoyaMaterial[] }
export type BoyaMaterialInput = Omit<Schemas['CreateBoyaMaterial'], keyof BoyaStageAttachments> & BoyaStageAttachments

type QueryOf<Operation extends keyof CommunityOperations> = Omit<
  NonNullable<CommunityOperations[Operation]['parameters']['query']>,
  'school_id'
>
export type CommunityPostQuery = QueryOf<'listPosts'>
export type CommunityPageQuery = QueryOf<'listComments'>
export type BoyaCourseQuery = QueryOf<'listBoyaCourses'>

const boyaQrImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/octet-stream'])
const maxBoyaQrImageBytes = 2 * 1024 * 1024

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function integer(value: unknown, minimum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

const state = (value: unknown): value is CommunityState =>
  value === 'pending_review' || value === 'published' || value === 'restricted' || value === 'removed' || value === 'deleted'

const attendanceMethod = (value: unknown): value is BoyaAttendanceMethod =>
  value === 'self' || value === 'qr' || value === 'signature' || value === 'roll_call'

const attendanceStage = (value: unknown): value is BoyaAttendanceStage => value === 'check_in' || value === 'check_out'

function uniqueArray(value: unknown, min: number, max: number, check: (entry: unknown) => boolean): value is unknown[] {
  return Array.isArray(value) && value.length >= min && value.length <= max
    && new Set(value).size === value.length && value.every(check)
}

function validQrLocation(value: unknown, hasQr: boolean): boolean {
  return value === undefined || (hasQr && typeof value === 'boolean')
}

function attendanceTag(value: unknown): value is BoyaAttendanceTag {
  return record(value) && attendanceMethod(value.method)
    && uniqueArray(value.stages, 1, 2, attendanceStage)
    && validQrLocation(value.has_location, value.method === 'qr')
}

const payloadEdgeSpace = /[ \u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/u

function validBoyaQrPayload(value: unknown): value is string {
  if (!nonempty(value) || value.length > 2048 || /^(javascript|data|vbscript):/i.test(value)
    || payloadEdgeSpace.test(value.charAt(0)) || payloadEdgeSpace.test(value.charAt(value.length - 1))) {
    return false
  }
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code <= 0x1f || code === 0x7f || (character.length === 1 && code >= 0xd800 && code <= 0xdfff)) return false
  }
  return utf8ByteLength(value) <= 2048
}

function parseQrDecodeResult(value: unknown): BoyaQrDecodeResult {
  if (!record(value) || typeof value.matched !== 'boolean'
    || Object.keys(value).some((key) => key !== 'matched' && key !== 'qr_payload')) {
    throw new ApiError('incompatible')
  }
  if (!('qr_payload' in value)) return { matched: value.matched }
  if (!value.matched || !validBoyaQrPayload(value.qr_payload) || /[\u0080-\u009f]/u.test(value.qr_payload)) {
    throw new ApiError('incompatible')
  }
  return { matched: true, qr_payload: value.qr_payload }
}

function validBoyaAttachment(value: unknown, allowed: boolean): value is BoyaQrAttachment | undefined {
  if (value === undefined) return true
  if (!allowed || !record(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== 1) return false
  if (keys[0] === 'qr_payload') return validBoyaQrPayload(value.qr_payload)
  return keys[0] === 'image' && typeof value.image === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value.image)
}

function boundedText(value: unknown, max: number): value is string {
  return typeof value === 'string' && (value.length <= max || (value.length <= 2 * max && Array.from(value).length <= max))
}

function optionalText(value: unknown, max: number): boolean {
  return value === undefined || boundedText(value, max)
}

function optionalCourseLabel(value: unknown, max: number): boolean {
  if (value === undefined) return true
  if (!boundedText(value, max)) return false
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false
  }
  return true
}

function validBoyaCourseMetadata(item: Record<string, unknown>): boolean {
  return (item.default_sign_type === undefined || item.default_sign_type === 'regular' || item.default_sign_type === 'self')
    && (item.select_type === undefined || item.select_type === 'direct' || item.select_type === 'lottery')
    && optionalCourseLabel(item.category_full_name, 255)
    && optionalCourseLabel(item.contact_name, 128)
    && optionalCourseLabel(item.contact_phone, 64)
    && optionalText(item.description_html, 32000)
    && (item.description_images === undefined || uniqueArray(item.description_images, 0, 20,
      (image) => boundedText(image, 2048) && /^https?:\/\/[^/\s]/i.test(image)))
    && optionalText(item.audience_group, 255)
    && optionalText(item.audience_term, 255)
    && optionalText(item.audience_college, 500)
    && (item.has_homework === undefined || typeof item.has_homework === 'boolean')
    && optionalText(item.homework_requirement, 4000)
    && (item.homework_start_at === undefined || nonempty(item.homework_start_at))
    && (item.homework_end_at === undefined || nonempty(item.homework_end_at))
}

function identified<T extends { id: string }>(check: (item: Record<string, unknown>) => boolean): Validator<T> {
  return (value) => {
    if (!record(value) || !nonempty(value.id) || !check(value)) throw new ApiError('incompatible')
    return value as T
  }
}

function page<T>(item: Validator<T>): Validator<{ items: T[]; next_cursor?: string }> {
  return (value) => {
    if (!record(value) || !Array.isArray(value.items) || (value.next_cursor !== undefined && !nonempty(value.next_cursor))) {
      throw new ApiError('incompatible')
    }
    return { items: value.items.map(item), ...(value.next_cursor === undefined ? {} : { next_cursor: value.next_cursor }) }
  }
}

const parsePost = identified<CommunityPost>((item) => nonempty(item.school_id) && nonempty(item.zone) && nonempty(item.channel)
  && state(item.state) && integer(item.revision, 1) && nonempty(item.created_at) && nonempty(item.updated_at))
const parseComment = identified<CommunityComment>((item) => nonempty(item.post_id) && nonempty(item.school_id) && nonempty(item.body)
  && typeof item.anonymous === 'boolean' && (item.is_post_author === undefined || typeof item.is_post_author === 'boolean')
  && record(item.author) && state(item.state) && integer(item.revision, 1) && nonempty(item.created_at))
const parseAdminEntry = identified<CommunityAdminEntry>((item) => (item.kind === 'community_post' || item.kind === 'community_comment' || item.kind === 'boya_material')
  && nonempty(item.school_id) && typeof item.anonymous === 'boolean' && record(item.author)
  && state(item.state) && integer(item.revision, 1) && nonempty(item.created_at) && nonempty(item.updated_at))
const parseCourse = identified<BoyaCourse>((item) => nonempty(item.school_id) && nonempty(item.external_id) && nonempty(item.course_name)
  && integer(item.material_image_count, 0) && integer(item.post_count, 0) && integer(item.report_count, 0)
  && Array.isArray(item.attendance_tags) && item.attendance_tags.every(attendanceTag) && nonempty(item.synced_at)
  && validBoyaCourseMetadata(item))
const parseMaterial = identified<BoyaMaterial>((item) => {
  const tags = item.attendance_tags
  if (!Array.isArray(tags) || tags.length < 1 || tags.length > 4 || !tags.every(attendanceTag)
    || new Set(tags.map((tag) => tag.method)).size !== tags.length) return false

  const qrStages = tags.find((tag) => tag.method === 'qr')?.stages
  const checkIn = item.check_in_attachment
  const checkOut = item.check_out_attachment
  return nonempty(item.boya_course_id) && nonempty(item.school_id) && !('images' in item)
    && validBoyaAttachment(checkIn, qrStages?.includes('check_in') === true)
    && validBoyaAttachment(checkOut, qrStages?.includes('check_out') === true)
    && (checkIn?.image === undefined || checkIn.image !== checkOut?.image)
    && (item.title === undefined || typeof item.title === 'string')
    && integer(item.revision, 1) && state(item.state)
})

const receipt = identified<CommunityContentReceipt>((item) => integer(item.revision, 1) && state(item.state))
const reportReceipt = identified<CommunityReportReceipt>((item) => integer(item.revision, 1))

function reactionReceipt(value: unknown): CommunityReactionReceipt {
  if (!record(value) || typeof value.active !== 'boolean' || !integer(value.count, 0)) throw new ApiError('incompatible')
  return { active: value.active, count: value.count }
}

function assertDeleted(result: { data?: unknown; error?: unknown; response: Response }): void {
  if (result.response.status === 204) return
  if (result.response.ok) {
    throw new ApiError('write_response_unrecognized', true, result.response.status)
  }
  unwrapApiResponse(result, { write: true })
}

export class CommunityClient {
  private readonly client: ReturnType<typeof createCommunityDomain>

  constructor(http: HttpClient, private readonly schoolId: string) {
    this.client = createCommunityDomain(http.apiClientOptions())
  }

  async listPosts(query: CommunityPostQuery = {}, signal?: AbortSignal): Promise<CommunityPostPage> {
    return unwrapValidated(
      await fetchCommunityPosts(this.client, { ...query, school_id: this.schoolId }, signal),
      page(parsePost),
    )
  }

  async getPost(id: string, signal?: AbortSignal): Promise<CommunityPost> {
    return unwrapValidated(await fetchCommunityPost(this.client, id, this.schoolId, signal), parsePost)
  }

  async createPost(body: CommunityPostInput, key: string, signal?: AbortSignal): Promise<CommunityContentReceipt> {
    return unwrapValidated(
      await postCommunityPost(this.client, this.schoolId, body, key, signal),
      receipt,
      { write: true },
    )
  }

  async updatePost(id: string, body: CommunityPostUpdate, key: string, signal?: AbortSignal): Promise<CommunityContentReceipt> {
    return unwrapValidated(
      await patchCommunityPost(this.client, id, this.schoolId, body, key, signal),
      receipt,
      { write: true },
    )
  }

  async deletePost(id: string, revision: number, key: string, signal?: AbortSignal): Promise<void> {
    assertDeleted(await deleteCommunityPost(this.client, id, this.schoolId, revision, key, signal))
  }

  async setLike(id: string, active: boolean, key: string, signal?: AbortSignal): Promise<CommunityReactionReceipt> {
    const res = active
      ? await putCommunityPostLike(this.client, id, this.schoolId, key, signal)
      : await deleteCommunityPostLike(this.client, id, this.schoolId, key, signal)
    return unwrapValidated(res, reactionReceipt, { write: true })
  }

  async setCollect(id: string, active: boolean, key: string, signal?: AbortSignal): Promise<CommunityReactionReceipt> {
    const res = active
      ? await putCommunityPostCollect(this.client, id, this.schoolId, key, signal)
      : await deleteCommunityPostCollect(this.client, id, this.schoolId, key, signal)
    return unwrapValidated(res, reactionReceipt, { write: true })
  }

  async listComments(id: string, query: CommunityPageQuery = {}, signal?: AbortSignal): Promise<CommunityCommentPage> {
    return unwrapValidated(
      await fetchCommunityComments(this.client, id, { ...query, school_id: this.schoolId }, signal),
      page(parseComment),
    )
  }

  async createComment(id: string, body: CommunityCommentInput, key: string, signal?: AbortSignal): Promise<CommunityContentReceipt> {
    return unwrapValidated(
      await postCommunityComment(this.client, id, this.schoolId, body, key, signal),
      receipt,
      { write: true },
    )
  }

  async deleteComment(id: string, revision: number, key: string, signal?: AbortSignal): Promise<void> {
    assertDeleted(await deleteCommunityComment(this.client, id, this.schoolId, revision, key, signal))
  }

  async reportPost(id: string, body: CommunityReportInput, key: string, signal?: AbortSignal): Promise<CommunityReportReceipt> {
    return unwrapValidated(
      await postCommunityPostReport(this.client, id, this.schoolId, body, key, signal),
      reportReceipt,
      { write: true },
    )
  }

  async reportComment(id: string, body: CommunityReportInput, key: string, signal?: AbortSignal): Promise<CommunityReportReceipt> {
    return unwrapValidated(
      await postCommunityCommentReport(this.client, id, this.schoolId, body, key, signal),
      reportReceipt,
      { write: true },
    )
  }

  async decodeBoyaQrCode(bytes: Uint8Array | ArrayBuffer, contentType: string, signal?: AbortSignal): Promise<BoyaQrDecodeResult> {
    if (!boyaQrImageTypes.has(contentType) || bytes.byteLength === 0 || bytes.byteLength > maxBoyaQrImageBytes) {
      throw new ApiError('invalid_input')
    }
    return unwrapValidated(
      await postBoyaQrDecode(this.client, this.schoolId, bytes, contentType, signal),
      parseQrDecodeResult,
      { write: true },
    )
  }

  async listBoyaCourses(query: BoyaCourseQuery = {}, signal?: AbortSignal): Promise<BoyaCoursePage> {
    return unwrapValidated(
      await fetchBoyaCourses(this.client, { ...query, school_id: this.schoolId }, signal),
      page(parseCourse),
    )
  }

  async getBoyaCourse(id: string, signal?: AbortSignal): Promise<BoyaCourse> {
    return unwrapValidated(await fetchBoyaCourse(this.client, id, this.schoolId, signal), parseCourse)
  }

  async listBoyaMaterials(id: string, query: CommunityPageQuery = {}, signal?: AbortSignal): Promise<BoyaMaterialPage> {
    return unwrapValidated(
      await fetchBoyaMaterials(this.client, id, { ...query, school_id: this.schoolId }, signal),
      page(parseMaterial),
    )
  }

  async createBoyaMaterial(id: string, body: BoyaMaterialInput, key: string, signal?: AbortSignal): Promise<CommunityContentReceipt> {
    return unwrapValidated(
      await postBoyaMaterial(this.client, id, this.schoolId, body, key, signal),
      receipt,
      { write: true },
    )
  }

  async deleteBoyaMaterial(id: string, revision: number, key: string, signal?: AbortSignal): Promise<void> {
    assertDeleted(await deleteBoyaMaterial(this.client, id, this.schoolId, revision, key, signal))
  }

  async reportBoyaMaterial(id: string, body: CommunityReportInput, key: string, signal?: AbortSignal): Promise<CommunityReportReceipt> {
    return unwrapValidated(
      await postBoyaMaterialReport(this.client, id, this.schoolId, body, key, signal),
      reportReceipt,
      { write: true },
    )
  }

  async getAdminEntry(id: string, signal?: AbortSignal): Promise<CommunityAdminEntry> {
    return unwrapValidated(await fetchCommunityAdminEntry(this.client, id, signal), parseAdminEntry)
  }
}

export { communityMediaUrl }
