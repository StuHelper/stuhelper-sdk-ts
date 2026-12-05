import { ApiError } from './errors.js';
import { segment } from './transport/index.js';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
function parseFolder(v) {
    if (!isObj(v) || !isStr(v.id) || typeof v.name !== 'string' || typeof v.revision !== 'number')
        throw new ApiError('incompatible');
    return v;
}
function parseFolders(v) {
    if (!isObj(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return v;
}
function parseItem(v) {
    if (!isObj(v) || !isStr(v.id) || !isStr(v.target_id) || typeof v.revision !== 'number')
        throw new ApiError('incompatible');
    return v;
}
function parseItems(v) {
    if (!isObj(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return v;
}
function parseRemoved(v) {
    if (!isObj(v))
        throw new ApiError('incompatible');
    return { removed: true };
}
export const favoritePageSize = 100;
export class FavoritesClient {
    http;
    constructor(http) {
        this.http = http;
    }
    folders(after = '', signal) {
        return this.http.json('/api/v1/favorites/folders', parseFolders, {
            query: { after: after || undefined, limit: favoritePageSize },
            signal,
        });
    }
    async allFolders(signal) {
        const rows = [];
        let after = '';
        for (let page = 0; page < 20; page++) {
            const result = await this.folders(after, signal);
            rows.push(...result.items);
            if (!result.next || result.next === after)
                return rows;
            after = result.next;
        }
        return rows;
    }
    items(query = {}, signal) {
        return this.http.json('/api/v1/favorites/items', parseItems, { query: { limit: 30, ...query }, signal });
    }
    async lookup(kind, targets, signal) {
        const found = new Map();
        const unique = [...new Set(targets.filter(Boolean))];
        for (let start = 0; start < unique.length; start += favoritePageSize) {
            const ids = unique.slice(start, start + favoritePageSize);
            let after = '';
            for (let page = 0; page < 5; page++) {
                const result = await this.http.json('/api/v1/favorites/items', parseItems, {
                    query: { kind, target_ids: ids, limit: favoritePageSize, after: after || undefined },
                    signal,
                });
                for (const item of result.items)
                    found.set(item.target_id, item);
                if (!result.next || result.next === after)
                    break;
                after = result.next;
            }
        }
        return found;
    }
    createFolder(body, key) {
        return this.http.json('/api/v1/favorites/folders', parseFolder, { method: 'POST', body, key });
    }
    add(body, key) {
        return this.http.json('/api/v1/favorites/items', parseItem, { method: 'POST', body, key });
    }
    move(id, body, key) {
        return this.http.json(`/api/v1/favorites/items/${segment(id)}/move`, parseItem, { method: 'POST', body, key });
    }
    remove(id, body, key) {
        return this.http.json(`/api/v1/favorites/items/${segment(id)}/remove`, parseRemoved, { method: 'POST', body, key });
    }
}
//# sourceMappingURL=favorites.js.map