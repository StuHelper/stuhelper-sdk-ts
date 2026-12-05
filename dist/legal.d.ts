import { type HttpClient } from './transport/index.js';
export declare const reviewFaqSlug = "review-faq";
export interface LegalDocument {
    slug: string;
    version: string;
    title: string;
    body: string;
    digest?: string;
    effective_at?: string;
    locale?: string;
    [key: string]: unknown;
}
export interface ReadingStatus {
    required: boolean;
    confirmed?: boolean;
    minimum_seconds?: number;
    version?: string;
    [key: string]: unknown;
}
export interface ReadingAttempt {
    attempt_id: string;
    minimum_seconds?: number;
    [key: string]: unknown;
}
export declare class LegalClient {
    private readonly http;
    constructor(http: HttpClient);
    current(slug: string, locale?: string, signal?: AbortSignal): Promise<LegalDocument>;
    readingStatus(slug: string, locale: string, signal?: AbortSignal): Promise<ReadingStatus>;
    startReading(slug: string, locale: string, signal?: AbortSignal): Promise<ReadingAttempt>;
    confirmReading(slug: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>>;
}
//# sourceMappingURL=legal.d.ts.map