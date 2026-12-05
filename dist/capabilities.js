import { ApiError } from './errors.js';
const lifecycle = new Set(['disabled', 'starting', 'ready', 'stopping', 'stopped', 'failed']);
const health = new Set(['available', 'disabled', 'unavailable']);
const record = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
export function parseCapabilities(value) {
    if (!record(value) || value.api_version !== 1 || !Array.isArray(value.capabilities) || !value.capabilities.every((item) => typeof item === 'string')) {
        throw new ApiError('incompatible');
    }
    return { api_version: 1, capabilities: value.capabilities };
}
export function parseModules(value) {
    if (!Array.isArray(value))
        throw new ApiError('incompatible');
    for (const item of value) {
        if (!record(item) || typeof item.id !== 'string' || typeof item.state !== 'string' || !lifecycle.has(item.state))
            throw new ApiError('incompatible');
        if (item.health !== undefined && (typeof item.health !== 'string' || !health.has(item.health)))
            throw new ApiError('incompatible');
    }
    return value;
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
};
export class PlatformApi {
    http;
    constructor(http) {
        this.http = http;
    }
    capabilities(signal) {
        return this.http.json('/api/v1/system/capabilities', parseCapabilities, { signal, timeout: 5000 });
    }
    modules(signal) {
        return this.http.json('/api/v1/admin/modules', parseModules, { signal, timeout: 5000 });
    }
}
/**
 * Framework-neutral capabilities store usable by both Vue composables and
 * WeChat Mini Program pages/behaviors.
 */
export class CapabilitiesStore {
    api;
    snapshot = { status: 'idle', names: new Set(), failure: '' };
    pending;
    listeners = new Set();
    constructor(api) {
        this.api = api;
    }
    get state() {
        return this.snapshot;
    }
    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }
    emit(next) {
        this.snapshot = next;
        for (const listener of this.listeners)
            listener(next);
    }
    load() {
        this.pending ??= (async () => {
            this.emit({ ...this.snapshot, status: 'loading' });
            try {
                const result = await this.api.capabilities();
                this.emit({ status: 'ready', names: new Set(result.capabilities), failure: '' });
            }
            catch (error) {
                const code = error instanceof ApiError ? error.code : 'unavailable';
                this.emit({ ...this.snapshot, status: 'error', failure: code });
            }
            finally {
                this.pending = undefined;
            }
        })();
        return this.pending;
    }
    has(...required) {
        return this.snapshot.status === 'error'
            || (this.snapshot.status === 'ready' && required.every((name) => this.snapshot.names.has(name)));
    }
}
//# sourceMappingURL=capabilities.js.map