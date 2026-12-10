import { ApiError } from './errors.js'
import { createPlatformDomain, fetchAdminModules, fetchSystemCapabilities } from './domains/platform.js'
import { unwrapValidated, type HttpClient } from './transport/index.js'

export interface Capabilities {
  api_version: 1
  capabilities: string[]
}

export interface ModuleStatus {
  id: string
  state: 'disabled' | 'starting' | 'ready' | 'stopping' | 'stopped' | 'failed'
  health?: 'available' | 'disabled' | 'unavailable'
}

const lifecycle = new Set(['disabled', 'starting', 'ready', 'stopping', 'stopped', 'failed'])
const health = new Set(['available', 'disabled', 'unavailable'])
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseCapabilities(value: unknown): Capabilities {
  if (!record(value) || value.api_version !== 1 || !Array.isArray(value.capabilities) || !value.capabilities.every((item) => typeof item === 'string')) {
    throw new ApiError('incompatible')
  }
  return { api_version: 1, capabilities: value.capabilities }
}

export function parseModules(value: unknown): ModuleStatus[] {
  if (!Array.isArray(value)) throw new ApiError('incompatible')
  for (const item of value) {
    if (!record(item) || typeof item.id !== 'string' || typeof item.state !== 'string' || !lifecycle.has(item.state)) throw new ApiError('incompatible')
    if (item.health !== undefined && (typeof item.health !== 'string' || !health.has(item.health))) throw new ApiError('incompatible')
  }
  return value as ModuleStatus[]
}

export const feature = {
  catalog: 'catalog.read',
  guard: 'guard.read',
  reviews: 'reviews.read',
  reviewsWrite: 'reviews.write',
  resources: 'resources.read',
  resourcesWrite: 'resources.write',
  custody: 'storage.custody',
  favorites: 'favorites.manage',
  groups: 'groups.read',
  membership: 'billing.membership',
  notifications: 'notifications.inbox',
  openPlatform: 'open-platform.data',
  publicProfile: 'profiles.public',
  profileAvatarManagement: 'profiles.avatar-management',
  qq: 'qq-binding.manage',
  qqConnect: 'qq-binding.connect',
  qqProfileAdoption: 'profiles.qq-profile-adoption',
  qqOnebot: 'qq-binding.onebot',
  qqBot: 'qq-binding.bot',
  search: 'search.query',
  unlock: 'billing.resource-unlock',
  wallet: 'billing.wallet',
} as const

export class PlatformApi {
  private readonly domain: ReturnType<typeof createPlatformDomain>

  constructor(http: HttpClient) {
    this.domain = createPlatformDomain(http.apiClientOptions({ timeoutMs: 5000 }))
  }

  async capabilities(signal?: AbortSignal) {
    return unwrapValidated(await fetchSystemCapabilities(this.domain.public, signal), parseCapabilities)
  }

  async modules(signal?: AbortSignal) {
    return unwrapValidated(await fetchAdminModules(this.domain.public, signal), parseModules)
  }
}

export interface CapabilitiesSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'error'
  names: ReadonlySet<string>
  failure: string
}

/**
 * Framework-neutral capabilities store usable by both Vue composables and
 * WeChat Mini Program pages/behaviors.
 */
export class CapabilitiesStore {
  private snapshot: CapabilitiesSnapshot = { status: 'idle', names: new Set(), failure: '' }
  private pending?: Promise<void>
  private readonly listeners = new Set<(snap: CapabilitiesSnapshot) => void>()

  constructor(private readonly api: PlatformApi) {}

  get state(): CapabilitiesSnapshot {
    return this.snapshot
  }

  subscribe(listener: (snap: CapabilitiesSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private emit(next: CapabilitiesSnapshot) {
    this.snapshot = next
    for (const listener of this.listeners) listener(next)
  }

  load(): Promise<void> {
    this.pending ??= (async () => {
      this.emit({ ...this.snapshot, status: 'loading' })
      try {
        const result = await this.api.capabilities()
        this.emit({ status: 'ready', names: new Set(result.capabilities), failure: '' })
      } catch (error) {
        const code = error instanceof ApiError ? error.code : 'unavailable'
        this.emit({ ...this.snapshot, status: 'error', failure: code })
      } finally {
        this.pending = undefined
      }
    })()
    return this.pending
  }

  has(...required: string[]): boolean {
    return this.snapshot.status === 'error'
      || (this.snapshot.status === 'ready' && required.every((name) => this.snapshot.names.has(name)))
  }
}
