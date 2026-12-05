import { type HttpClient } from './transport/index.js';
export type FavoriteKind = 'course' | 'teacher' | 'resource' | 'review';
export type FavoriteSort = 'newest' | 'name';
export interface Folder {
    id: string;
    name: string;
    revision: number;
    is_default?: boolean;
    [key: string]: unknown;
}
export interface Favorite {
    id: string;
    kind: FavoriteKind;
    target_id: string;
    target_name?: string;
    folder_id?: string;
    revision: number;
    created_at?: string;
    [key: string]: unknown;
}
export interface FavoriteQuery {
    kind?: FavoriteKind;
    folder_id?: string;
    q?: string;
    sort?: FavoriteSort;
    after?: string;
    limit?: number;
}
export declare const favoritePageSize = 100;
export declare class FavoritesClient {
    private readonly http;
    constructor(http: HttpClient);
    folders(after?: string, signal?: AbortSignal): Promise<{
        items: Folder[];
        next?: string;
    }>;
    allFolders(signal?: AbortSignal): Promise<Folder[]>;
    items(query?: FavoriteQuery, signal?: AbortSignal): Promise<{
        items: Favorite[];
        next?: string;
    }>;
    lookup(kind: FavoriteKind, targets: string[], signal?: AbortSignal): Promise<Map<string, Favorite>>;
    createFolder(body: {
        name: string;
    }, key: string): Promise<Folder>;
    add(body: {
        kind: FavoriteKind;
        target_id: string;
        folder_id?: string;
    }, key: string): Promise<Favorite>;
    move(id: string, body: {
        folder_id: string;
        revision: number;
    }, key: string): Promise<Favorite>;
    remove(id: string, body: {
        revision: number;
    }, key: string): Promise<{
        removed: boolean;
    }>;
}
//# sourceMappingURL=favorites.d.ts.map