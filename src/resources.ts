import { ApiError } from './errors.js'
import {
  createResourcesDomain,
  fetchOwnResourcesList,
  fetchOwnResourcesSummary,
  fetchResourceCategories,
  fetchResourceDirectories,
  fetchResourceItem,
  fetchResourcesList,
  resourceDownloadPath,
  resourcePreviewPath,
} from './domains/resources.js'
import { unwrapValidated, type HttpClient, type Query } from './transport/index.js'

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
  closed_uploader?: string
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
  if (!isRecord(v) || typeof v.resource_count !== 'number' || typeof v.published_count !== 'number'
    || !Number.isSafeInteger(v.resource_count) || !Number.isSafeInteger(v.published_count)
    || v.published_count < 0 || v.resource_count < v.published_count) throw new ApiError('incompatible')
  return { total: v.resource_count, published: v.published_count }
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
  private readonly client: ReturnType<typeof createResourcesDomain>

  constructor(http: HttpClient) {
    this.http = http
    this.client = createResourcesDomain(http.apiClientOptions())
  }

  async categories(signal?: AbortSignal): Promise<ResourceCategory[]> {
    const res = unwrapValidated(await fetchResourceCategories(this.client, 100, signal), parseCategories)
    return [...res.items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  }

  async list(query: Query = {}, signal?: AbortSignal): Promise<ResourcePage> {
    return unwrapValidated(await fetchResourcesList(this.client, { limit: 20, ...query }, signal), parseResourcePage)
  }

  async mine(query: Query = {}, signal?: AbortSignal): Promise<ResourcePage> {
    return unwrapValidated(await fetchOwnResourcesList(this.client, { limit: 20, ...query }, signal), parseResourcePage)
  }

  async mySummary(signal?: AbortSignal): Promise<OwnResourcesSummary> {
    return unwrapValidated(await fetchOwnResourcesSummary(this.client, signal), parseSummary)
  }

  async item(id: string, signal?: AbortSignal): Promise<ResourceItem> {
    return unwrapValidated(await fetchResourceItem(this.client, id, signal), parseResource)
  }

  async directories(query: Query = {}, signal?: AbortSignal): Promise<ResourceDirectoryPage> {
    return unwrapValidated(await fetchResourceDirectories(this.client, { limit: 50, ...query }, signal), parseDirectoryPage)
  }

  downloadPath(id: string): string {
    return resourceDownloadPath(id)
  }

  previewPath(id: string): string {
    return resourcePreviewPath(id)
  }
}
