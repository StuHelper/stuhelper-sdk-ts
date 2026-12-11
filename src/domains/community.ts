import type { Client } from 'openapi-fetch'
import type {
  components as CommunityComponents,
  operations as CommunityOperations,
  paths as CommunityPaths,
} from '../generated/community.gen.js'
import { createApiClient, type ApiClientOptions } from '../transport/index.js'

export type { CommunityComponents, CommunityOperations, CommunityPaths }

export function createCommunityDomain(options: ApiClientOptions): Client<CommunityPaths> {
  return createApiClient<CommunityPaths>(options)
}

export function fetchCommunityPosts(
  client: Client<CommunityPaths>,
  query: CommunityOperations['listPosts']['parameters']['query'],
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/posts', { params: { query }, signal })
}

export function fetchCommunityPost(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/posts/{id}', {
    params: { path: { id }, query: { school_id: schoolId } },
    signal,
  })
}

export function postCommunityPost(
  client: Client<CommunityPaths>,
  schoolId: string,
  body: CommunityComponents['schemas']['CreatePost'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/posts', {
    params: { query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function patchCommunityPost(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['UpdatePost'],
  key: string,
  signal?: AbortSignal,
) {
  return client.PATCH('/api/v1/community/posts/{id}', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function deleteCommunityPost(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  revision: number,
  key: string,
  signal?: AbortSignal,
) {
  return client.DELETE('/api/v1/community/posts/{id}', {
    params: { path: { id }, query: { school_id: schoolId, revision }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function putCommunityPostLike(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  key: string,
  signal?: AbortSignal,
) {
  return client.PUT('/api/v1/community/posts/{id}/like', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function deleteCommunityPostLike(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  key: string,
  signal?: AbortSignal,
) {
  return client.DELETE('/api/v1/community/posts/{id}/like', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function putCommunityPostCollect(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  key: string,
  signal?: AbortSignal,
) {
  return client.PUT('/api/v1/community/posts/{id}/collect', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function deleteCommunityPostCollect(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  key: string,
  signal?: AbortSignal,
) {
  return client.DELETE('/api/v1/community/posts/{id}/collect', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function fetchCommunityComments(
  client: Client<CommunityPaths>,
  id: string,
  query: CommunityOperations['listComments']['parameters']['query'],
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/posts/{id}/comments', {
    params: { path: { id }, query },
    signal,
  })
}

export function postCommunityComment(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['CreateComment'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/posts/{id}/comments', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function deleteCommunityComment(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  revision: number,
  key: string,
  signal?: AbortSignal,
) {
  return client.DELETE('/api/v1/community/comments/{id}', {
    params: { path: { id }, query: { school_id: schoolId, revision }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function postCommunityPostReport(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['ReportInput'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/posts/{id}/reports', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function postCommunityCommentReport(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['ReportInput'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/comments/{id}/reports', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function postBoyaQrDecode(
  client: Client<CommunityPaths>,
  schoolId: string,
  bytes: Uint8Array | ArrayBuffer,
  contentType: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/boya/qr-decode', {
    params: { query: { school_id: schoolId } },
    body: bytes as never,
    bodySerializer: (payload: unknown) => payload as BodyInit,
    headers: { 'Content-Type': contentType },
    signal,
  })
}

export function fetchBoyaCourses(
  client: Client<CommunityPaths>,
  query: CommunityOperations['listBoyaCourses']['parameters']['query'],
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/boya/courses', { params: { query }, signal })
}

export function fetchBoyaCourse(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/boya/courses/{id}', {
    params: { path: { id }, query: { school_id: schoolId } },
    signal,
  })
}

export function fetchBoyaMaterials(
  client: Client<CommunityPaths>,
  id: string,
  query: CommunityOperations['listBoyaMaterials']['parameters']['query'],
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/boya/courses/{id}/materials', {
    params: { path: { id }, query },
    signal,
  })
}

export function postBoyaMaterial(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['CreateBoyaMaterial'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/boya/courses/{id}/materials', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function deleteBoyaMaterial(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  revision: number,
  key: string,
  signal?: AbortSignal,
) {
  return client.DELETE('/api/v1/community/boya/materials/{id}', {
    params: { path: { id }, query: { school_id: schoolId, revision }, header: { 'Idempotency-Key': key } },
    signal,
  })
}

export function postBoyaMaterialReport(
  client: Client<CommunityPaths>,
  id: string,
  schoolId: string,
  body: CommunityComponents['schemas']['ReportInput'],
  key: string,
  signal?: AbortSignal,
) {
  return client.POST('/api/v1/community/boya/materials/{id}/reports', {
    params: { path: { id }, query: { school_id: schoolId }, header: { 'Idempotency-Key': key } },
    body,
    signal,
  })
}

export function fetchCommunityAdminEntry(
  client: Client<CommunityPaths>,
  id: string,
  signal?: AbortSignal,
) {
  return client.GET('/api/v1/community/admin/entries/{id}', {
    params: { path: { id } },
    signal,
  })
}

export function communityMediaUrl(refId: string): string {
  return `/api/v1/community/media/${encodeURIComponent(refId)}`
}
