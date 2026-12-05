import { ApiError } from './errors.js';
import { segment } from './transport/index.js';
const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function parseResourcePage(v) {
    if (!isRecord(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return {
        items: v.items,
        total: typeof v.total === 'number' ? v.total : v.items.length,
        next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
    };
}
function parseCategories(v) {
    if (!isRecord(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return {
        items: v.items,
        next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
    };
}
function parseDirectoryPage(v) {
    if (!isRecord(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return {
        items: v.items,
        next_cursor: typeof v.next_cursor === 'string' ? v.next_cursor : '',
    };
}
function parseResource(v) {
    if (!isRecord(v) || typeof v.id !== 'string')
        throw new ApiError('incompatible');
    return v;
}
function parseSummary(v) {
    if (!isRecord(v))
        throw new ApiError('incompatible');
    return {
        total: typeof v.total === 'number' ? v.total : 0,
        published: typeof v.published === 'number' ? v.published : 0,
    };
}
export function localCategoryName(names, locale = 'zh-CN') {
    if (!names)
        return '';
    return names[locale] ?? names[locale.split('-')[0] ?? ''] ?? names['zh-CN'] ?? names.en ?? Object.values(names)[0] ?? '';
}
export function fileExtension(filename) {
    if (!filename)
        return 'FILE';
    const idx = filename.lastIndexOf('.');
    if (idx < 0 || idx === filename.length - 1)
        return 'FILE';
    return filename.slice(idx + 1, idx + 7).toUpperCase();
}
export function formatBytes(bytes) {
    if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0)
        return '';
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
export class ResourcesClient {
    http;
    constructor(http) {
        this.http = http;
    }
    async categories(signal) {
        const res = await this.http.json('/api/v1/resources/categories', parseCategories, {
            query: { limit: 100 },
            signal,
        });
        return [...res.items].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    list(query = {}, signal) {
        return this.http.json('/api/v1/resources', parseResourcePage, {
            query: { limit: 20, ...query },
            signal,
        });
    }
    mine(query = {}, signal) {
        return this.http.json('/api/v1/resources/me', parseResourcePage, {
            query: { limit: 20, ...query },
            signal,
        });
    }
    mySummary(signal) {
        return this.http.json('/api/v1/resources/me/summary', parseSummary, { signal });
    }
    item(id, signal) {
        return this.http.json(`/api/v1/resources/items/${segment(id)}`, parseResource, { signal });
    }
    directories(query = {}, signal) {
        return this.http.json('/api/v1/resources/directories', parseDirectoryPage, {
            query: { limit: 50, ...query },
            signal,
        });
    }
    downloadPath(id) {
        return `/api/v1/resources/items/${segment(id)}/download`;
    }
    previewPath(id) {
        return `/api/v1/resources/items/${segment(id)}/preview`;
    }
}
//# sourceMappingURL=resources.js.map