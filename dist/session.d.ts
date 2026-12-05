import type { HttpClient } from './transport/index.js';
export type SessionState = 'loading' | 'guest' | 'consent' | 'member' | 'error';
export type LegalDocumentId = 'terms' | 'privacy';
export interface Profile {
    id: string;
    nickname: string;
    avatar_url?: string | null;
    bio?: string;
    revision: number;
    [key: string]: unknown;
}
export interface ProfileUpdate {
    nickname?: string;
    bio?: string;
    revision: number;
    [key: string]: unknown;
}
export interface MinimalSession {
    authenticated: true;
    consent_required: true;
    csrf_token?: string;
    expires_at: string;
}
export interface FullSession {
    authenticated: true;
    consent_required?: false;
    csrf_token?: string;
    expires_at: string;
    profile: Profile;
    [key: string]: unknown;
}
export type SessionResponse = MinimalSession | FullSession;
export interface LegalConsentDocument {
    document_id: LegalDocumentId;
    version: string;
    digest: string;
    url: string;
    required: boolean;
    accepted?: boolean;
    accepted_at?: string | null;
    receipt_id?: string | null;
}
export interface LegalConsentStatus {
    required: boolean;
    documents: {
        terms: LegalConsentDocument;
        privacy: LegalConsentDocument;
    };
}
export interface WechatLoginAuthenticated {
    status: 'authenticated';
    access_token: string;
    expires_at: string;
    consent_required: boolean;
}
export interface WechatLoginBindRequired {
    status: 'bind_required';
    bind_token: string;
    bind_url: string;
    expires_at: string;
}
export type WechatLoginResult = WechatLoginAuthenticated | WechatLoginBindRequired;
export interface WechatExchangeResult {
    access_token: string;
    expires_at: string;
    consent_required: boolean;
}
export interface SignOutResult {
    signed_out: true;
    upstream_ended: boolean;
}
export declare function parseProfile(value: unknown): Profile;
export declare function parseSessionResponse(value: unknown): SessionResponse;
export declare function parseLegalConsentStatus(value: unknown): LegalConsentStatus;
export declare function parseWechatLoginResult(value: unknown): WechatLoginResult;
export declare function parseWechatExchangeResult(value: unknown): WechatExchangeResult;
export declare function parseSignOutResult(value: unknown): SignOutResult;
export declare class SessionApi {
    private readonly http;
    constructor(http: HttpClient);
    getSession(signal?: AbortSignal): Promise<SessionResponse>;
    consentStatus(signal?: AbortSignal): Promise<LegalConsentStatus>;
    acceptDocument(document_id: LegalDocumentId, document: Pick<LegalConsentDocument, 'version' | 'digest'>): Promise<LegalConsentStatus>;
    signOut(all: boolean): Promise<SignOutResult>;
    currentProfile(signal?: AbortSignal): Promise<Profile>;
    saveProfile(body: ProfileUpdate, key: string): Promise<Profile>;
    /** Step 1 of WeChat Mini Program sign-in: exchange `wx.login()` code on the backend. */
    wechatMiniProgramLogin(code: string): Promise<WechatLoginResult>;
    /** Step 2 after `<web-view>` explicit Casdoor binding: atomically exchange one-time code for Bearer session. */
    wechatMiniProgramExchange(bind_token: string, exchange_code: string): Promise<WechatExchangeResult>;
    /** Unbind the current account's WeChat Mini Program identity with an idempotency key. */
    unbindWechatMiniProgram(key: string): Promise<Record<string, unknown>>;
}
export interface SessionSnapshot {
    state: SessionState;
    unavailable: boolean;
    session: FullSession | null;
}
export interface SessionMachineOptions {
    onClearAccountData?: () => void;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
}
/**
 * Framework-neutral session state machine satisfying SESSION-AVAILABILITY-01/02:
 * - Concurrent checks share one in-flight request.
 * - Transient 503/network/timeout failures back off 1s -> 2s -> 4s -> 8s max while keeping mounted state.
 * - 401/403 clears private account state immediately.
 */
export declare class SessionMachine {
    readonly api: SessionApi;
    private readonly options;
    private snapshot;
    private pending?;
    private retryAt;
    private failures;
    private generation;
    private readonly listeners;
    private readonly sleep;
    private readonly now;
    constructor(api: SessionApi, options?: SessionMachineOptions);
    get state(): SessionSnapshot;
    subscribe(listener: (snap: SessionSnapshot) => void): () => void;
    private emit;
    private load;
    reload(): Promise<void>;
    revalidate(serviceUnavailable?: boolean): void;
    clearAccountData(): void;
    invalidate(): void;
}
//# sourceMappingURL=session.d.ts.map