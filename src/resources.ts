import { ApiError } from './errors.js'
import { segment, type HttpClient, type Query } from './transport/index.js'

export interface ResourceCategory {
  id: string
  order: number
  names: Record<string, string>
  group_by?: string
  [key: string]: unknown
}

export interface ResourceFile {
  id?: string
  filename: string
  content_type?: string
  size: number
  sha256?: string
  [key: string]: unknown
}

export interface ResourceVersion {
  id?: string
  number?: number
  created_at?: string
  category: {
    id: string
    names: Record<string, string>
  }
  metadata: {
    title: string
    description?: string
    tags?: string[]
    access?: string
    associations?: {
      school_id?: string
      course_id?: string
      teacher_id?: string
      [key: string]: unknown
    }
    [key: string]: unknown
  }
  file?: ResourceFile
  files?: ResourceFile[]
  [key: string]: unknown
}

export interface ResourceItem {
  id: string
  revision?: number
  state?: string
  current?: ResourceVersion
  download_count?: number
  [key: string]: unknown
}

export interface ResourcePage {
  items: ResourceItem[]
  total: number
  next_cursor: string
}

export interface ResourceDirectory {
  id: string
  name: string
  parent_id?: string
  course_id?: string
  item_count?: number
  [key: string]: unknown
}

export interface ResourceDirectoryPage {
  items: ResourceDirectory[]
  next_cursor: string
}

export interface OwnResourcesSummary {
  total: number
  published: number
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function parseResourcePage(v: unknown): ResourcePage {
  if (!isRecord(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return {
    items: v.items as ResourceItem[],
    total: typeof v.total === 'number' ? v.total : v.items.length,
    next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
  }
}

function parseCategories(v: unknown): { items: ResourceCategory[]; next_cursor: string } {
  if (!isRecord(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return {
    items: v.items as ResourceCategory[],
    next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
  }
}

function parseDirectoryPage(v: unknown): ResourceDirectoryPage {
  if (!isRecord(v) || !Array.isArray(v.items)) throw new ApiError('incompatible')
  return {
    items: v.items as ResourceDirectory[],
    next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
  }
}

function parseResource(v: unknown): ResourceItem {
  if (!isRecord(v) || typeof v.id !== 'string') throw new ApiError('incompatible')
  return v as ResourceItem
}

function parseSummary(v: unknown): OwnResourcesSummary {
  if (!isRecord(v)) throw new ApiError('incompatible')
  return {
    total: typeof v.total === 'number' ? v.total : 0,
    published: typeof v.published === 'number' ? v.published : 0,
  }
}

export function localCategoryName(names: Record<string, string> | undefined, locale = 'zh-CN'): string {
  if (!names) return ''
  return names[locale] ?? names[locale.split('-')[0] ?? ''] ?? names['zh-CN'] ?? names.en ?? Object.values(names)[0] ?? ''
}

export function fileExtension(filename: string | undefined): string {
  if (!filename) return 'FILE'
  const idx = filename.lastIndexOf('.')
  if (idx < 0 || idx === filename.length - 1) return 'FILE'
  return filename.slice(idx + 1, idx + 7).toUpperCase()
}

export function formatBytes(bytes: number | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export class ResourcesClient {
  readonly http: HttpClient

  constructor(http: HttpClient) {
    this.http = http
  }

  async categories(signal?: AbortSignal): Promise<ResourceCategory[]> {
    const res = await this.http.json('/api/v1/resources/categories', parseCategories, {
      query: { limit: 100 },
      signal,
    })
    return [...res.items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  }

  list(query: Query = {}, signal?: AbortSignal): Promise<ResourcePage> {
    return this.http.json('/api/v1/resources', parseResourcePage, {
      query: { limit: 20, ...query },
      signal,
    })
  }

  mine(query: Query = {}, signal?: AbortSignal): Promise<ResourcePage> {
    return this.http.json('/api/v1/resources/me', parseResourcePage, {
      query: { limit: 20, ...query },
      signal,
    })
  }

  mySummary(signal?: AbortSignal): Promise<OwnResourcesSummary> {
    return this.http.json('/api/v1/resources/me/summary', parseSummary, { signal })
  }

  item(id: string, signal?: AbortSignal): Promise<ResourceItem> {
    return this.http.json(`/api/v1/resources/items/${segment(id)}`, parseResource, { signal })
  }

  directories(query: Query = {}, signal?: AbortSignal): Promise<ResourceDirectoryPage> {
    return this.http.json('/api/v1/resources/directories', parseDirectoryPage, {
      query: { limit: 50, ...query },
      signal,
    })
  }

  downloadPath(id: string): string {
    return `/api/v1/resources/items/${segment(id)}/download`
  }

  previewPath(id: string): string {
    return `/api/v1/resources/items/${segment(id)}/preview`
  }
}
