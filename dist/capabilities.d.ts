import type { HttpClient } from './transport/index.js';
export interface Capabilities {
    api_version: 1;
    capabilities: string[];
}
export interface ModuleStatus {
    id: string;
    state: 'disabled' | 'starting' | 'ready' | 'stopping' | 'stopped' | 'failed';
    health?: 'available' | 'disabled' | 'unavailable';
}
export declare function parseCapabilities(value: unknown): Capabilities;
export declare function parseModules(value: unknown): ModuleStatus[];
export declare const feature: {
    readonly catalog: "catalog.read";
    readonly guard: "guard.read";
    readonly reviews: "reviews.read";
    readonly reviewsWrite: "reviews.write";
    readonly resources: "resources.read";
    readonly resourcesWrite: "resources.write";
    readonly custody: "storage.custody";
    readonly favorites: "favorites.manage";
    readonly groups: "groups.read";
    readonly membership: "billing.membership";
    readonly notifications: "notifications.inbox";
    readonly openPlatform: "open-platform.data";
    readonly publicProfile: "profiles.public";
    readonly profileAvatarManagement: "profiles.avatar-management";
    readonly qq: "qq-binding.manage";
    readonly qqConnect: "qq-binding.connect";
    readonly qqProfileAdoption: "profiles.qq-profile-adoption";
    readonly qqOnebot: "qq-binding.onebot";
    readonly qqBot: "qq-binding.bot";
    readonly search: "search.query";
    readonly unlock: "billing.resource-unlock";
    readonly wallet: "billing.wallet";
};
export declare class PlatformApi {
    private readonly http;
    constructor(http: HttpClient);
    capabilities(signal?: AbortSignal): Promise<Capabilities>;
    modules(signal?: AbortSignal): Promise<ModuleStatus[]>;
}
export interface CapabilitiesSnapshot {
    status: 'idle' | 'loading' | 'ready' | 'error';
    names: ReadonlySet<string>;
    failure: string;
}
/**
 * Framework-neutral capabilities store usable by both Vue composables and
 * WeChat Mini Program pages/behaviors.
 */
export declare class CapabilitiesStore {
    private readonly api;
    private snapshot;
    private pending?;
    private readonly listeners;
    constructor(api: PlatformApi);
    get state(): CapabilitiesSnapshot;
    subscribe(listener: (snap: CapabilitiesSnapshot) => void): () => void;
    private emit;
    load(): Promise<void>;
    has(...required: string[]): boolean;
}
//# sourceMappingURL=capabilities.d.ts.map