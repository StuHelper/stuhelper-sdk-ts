/**
 * Client-side failure codes. Business rejections keep the server's stable code;
 * transport and parsing failures use the codes below.
 */
export declare const clientCodes: readonly ["network", "timeout", "incompatible", "cancelled", "retry_required"];
export interface ProblemDetails {
    reason?: string;
    conflictRef?: string;
}
export declare class ApiError extends Error {
    readonly code: string;
    /** The write may have taken effect; only the original request may be retried. */
    readonly uncertain: boolean;
    readonly status?: number | undefined;
    readonly operationId?: string | undefined;
    /** Seconds the server asks to wait before a new attempt (HTTP 429). */
    readonly retryAfter?: number | undefined;
    /** Server time (RFC 3339) after which a rejected action opens, e.g. a follow-up window. */
    readonly retryAt?: string | undefined;
    readonly details?: ProblemDetails | undefined;
    constructor(code: string, 
    /** The write may have taken effect; only the original request may be retried. */
    uncertain?: boolean, status?: number | undefined, operationId?: string | undefined, 
    /** Seconds the server asks to wait before a new attempt (HTTP 429). */
    retryAfter?: number | undefined, 
    /** Server time (RFC 3339) after which a rejected action opens, e.g. a follow-up window. */
    retryAt?: string | undefined, details?: ProblemDetails | undefined);
    /** The current account lost access, so pages clear private data. */
    get denied(): boolean;
}
export declare function normalizeCode(code: string): string;
/** Only structured business identifiers may refine an error or be shown as a reference. */
export declare function problemDetails(body: unknown): ProblemDetails | undefined;
/** Accept only short snake_case codes so server text never reaches the page. */
export declare function serverCode(body: unknown, status: number): string;
/** The server's RFC 3339 reopening time, read only when it is a well-formed timestamp. */
export declare function retryAtOf(problem: unknown): string | undefined;
export declare function errorRetryAt(error: unknown): string | undefined;
export declare function errorCode(error: unknown): string;
export declare function isUncertain(error: unknown): boolean;
//# sourceMappingURL=errors.d.ts.map