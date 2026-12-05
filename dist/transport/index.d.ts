import type { Validator } from '../schema.js';
export type QueryValue = string | number | boolean | undefined | null;
export type Query = Record<string, QueryValue | readonly string[]>;
export interface TransportRequest {
    /** API path + query string, always starting with `/api/`. */
    url: string;
    method: string;
    headers: Record<string, string>;
    body?: string | Uint8Array | ArrayBuffer;
    timeoutMs: number;
    redirect?: 'error' | 'follow';
    signal?: AbortSignal;
    maxBytes?: number;
    onUploadProgress?: (loaded: number, total: number) => void;
}
export interface TransportResponse {
    status: number;
    headers: Record<string, string>;
    text?: string;
    json?: unknown;
    bytes?: Uint8Array;
}
export type Transport = (request: TransportRequest) => Promise<TransportResponse>;
export interface RequestOptions {
    method?: string;
    query?: Query;
    /** JSON request body. */
    body?: unknown;
    /** Raw binary request body. */
    bytes?: Uint8Array | ArrayBuffer;
    headers?: Record<string, string>;
    /** Idempotency key. Retrying an unknown outcome must reuse the same key. */
    key?: string;
    signal?: AbortSignal;
    /** Milliseconds before the request is abandoned. */
    timeout?: number;
    /** Maximum response bytes when a JSON endpoint needs more than the default. */
    jsonMaxBytes?: number;
    redirect?: 'error' | 'follow';
    onUploadProgress?: (loaded: number, total: number) => void;
}
export interface HttpOptions {
    /** Share a single account check after a service outage. Writes are never replayed. */
    onUnavailable?: () => void;
    /** Called when the server rejects the current account (401/403). */
    onDenied?: (status: number) => void;
}
export declare const defaultJsonLimit: number;
export declare const defaultErrorLimit: number;
export declare function queryString(values?: Query): string;
export declare const segment: (value: string) => string;
/**
 * Platform-neutral HTTP client backed by an injected Transport (browser fetch,
 * WeChat wx.request, or test stub). Enforces path bounds, idempotency headers,
 * error normalization, and runtime contract validation.
 */
export declare class HttpClient {
    private readonly transport;
    private readonly options;
    constructor(transport: Transport, options?: HttpOptions);
    raw(path: string, options?: RequestOptions): Promise<TransportResponse>;
    /** Send a request and validate the JSON response against the contract. */
    json<T>(path: string, validate: Validator<T>, options?: RequestOptions): Promise<T>;
}
//# sourceMappingURL=index.d.ts.map