import { type HttpClient, type Query } from './transport/index.js';
export interface ResourceCategory {
    id: string;
    order: number;
    names: Record<string, string>;
    group_by?: string;
    [key: string]: unknown;
}
export interface ResourceFile {
    id?: string;
    filename: string;
    content_type?: string;
    size: number;
    sha256?: string;
    [key: string]: unknown;
}
export interface ResourceVersion {
    id?: string;
    number?: number;
    created_at?: string;
    category: {
        id: string;
        names: Record<string, string>;
    };
    metadata: {
        title: string;
        description?: string;
        tags?: string[];
        access?: string;
        associations?: {
            school_id?: string;
            course_id?: string;
            teacher_id?: string;
            [key: string]: unknown;
        };
        [key: string]: unknown;
    };
    file?: ResourceFile;
    files?: ResourceFile[];
    [key: string]: unknown;
}
export interface ResourceItem {
    id: string;
    revision?: number;
    state?: string;
    current?: ResourceVersion;
    download_count?: number;
    [key: string]: unknown;
}
export interface ResourcePage {
    items: ResourceItem[];
    total: number;
    next_cursor: string;
}
export interface ResourceDirectory {
    id: string;
    name: string;
    parent_id?: string;
    course_id?: string;
    item_count?: number;
    [key: string]: unknown;
}
export interface ResourceDirectoryPage {
    items: ResourceDirectory[];
    next_cursor: string;
}
export interface OwnResourcesSummary {
    total: number;
    published: number;
}
export declare function localCategoryName(names: Record<string, string> | undefined, locale?: string): string;
export declare function fileExtension(filename: string | undefined): string;
export declare function formatBytes(bytes: number | undefined): string;
export declare class ResourcesClient {
    readonly http: HttpClient;
    constructor(http: HttpClient);
    categories(signal?: AbortSignal): Promise<ResourceCategory[]>;
    list(query?: Query, signal?: AbortSignal): Promise<ResourcePage>;
    mine(query?: Query, signal?: AbortSignal): Promise<ResourcePage>;
    mySummary(signal?: AbortSignal): Promise<OwnResourcesSummary>;
    item(id: string, signal?: AbortSignal): Promise<ResourceItem>;
    directories(query?: Query, signal?: AbortSignal): Promise<ResourceDirectoryPage>;
    downloadPath(id: string): string;
    previewPath(id: string): string;
}
//# sourceMappingURL=resources.d.ts.map