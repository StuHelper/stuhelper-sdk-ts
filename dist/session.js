import { ApiError } from './errors.js';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
export function parseProfile(value) {
    if (!isObj(value) || !isStr(value.id) || typeof value.nickname !== 'string' || typeof value.revision !== 'number') {
        throw new ApiError('incompatible');
    }
    return value;
}
export function parseSessionResponse(value) {
    if (!isObj(value) || value.authenticated !== true || !isStr(value.expires_at)) {
        throw new ApiError('incompatible');
    }
    if (value.consent_required === true) {
        return value;
    }
    parseProfile(value.profile);
    return value;
}
function parseConsentDoc(value, expectedId) {
    if (!isObj(value)
        || !isStr(value.version)
        || !isStr(value.digest)
        || !isStr(value.url)
        || typeof value.required !== 'boolean') {
        throw new ApiError('incompatible');
    }
    return { ...value, document_id: expectedId };
}
export function parseLegalConsentStatus(value) {
    if (!isObj(value) || typeof value.required !== 'boolean' || !isObj(value.documents)) {
        throw new ApiError('incompatible');
    }
    return {
        required: value.required,
        documents: {
            terms: parseConsentDoc(value.documents.terms, 'terms'),
            privacy: parseConsentDoc(value.documents.privacy, 'privacy'),
        },
    };
}
export function parseWechatLoginResult(value) {
    if (!isObj(value) || !isStr(value.status) || !isStr(value.expires_at)) {
        throw new ApiError('incompatible');
    }
    if (value.status === 'authenticated') {
        if (!isStr(value.access_token) || typeof value.consent_required !== 'boolean') {
            throw new ApiError('incompatible');
        }
        return value;
    }
    if (value.status === 'bind_required') {
        if (!isStr(value.bind_token) || !isStr(value.bind_url)) {
            throw new ApiError('incompatible');
        }
        return value;
    }
    throw new ApiError('incompatible');
}
export function parseWechatExchangeResult(value) {
    if (!isObj(value) || !isStr(value.access_token) || !isStr(value.expires_at) || typeof value.consent_required !== 'boolean') {
        throw new ApiError('incompatible');
    }
    return value;
}
export function parseSignOutResult(value) {
    if (!isObj(value) || value.signed_out !== true)
        throw new ApiError('incompatible');
    return { signed_out: true, upstream_ended: value.upstream_ended === true };
}
export class SessionApi {
    http;
    constructor(http) {
        this.http = http;
    }
    getSession(signal) {
        return this.http.json('/api/v1/auth/session', parseSessionResponse, { signal, timeout: 10_000 });
    }
    consentStatus(signal) {
        return this.http.json('/api/v1/auth/consent', parseLegalConsentStatus, { signal, timeout: 10_000 });
    }
    acceptDocument(document_id, document) {
        return this.http.json('/api/v1/auth/consent', parseLegalConsentStatus, {
            method: 'POST',
            body: { document_id, accepted: true, version: document.version, digest: document.digest },
            timeout: 15_000,
        });
    }
    signOut(all) {
        return this.http.json(`/api/v1/auth/${all ? 'logout-all' : 'logout'}`, parseSignOutResult, {
            method: 'POST',
            timeout: 10_000,
        });
    }
    currentProfile(signal) {
        return this.http.json('/api/v1/profiles/me', parseProfile, { signal });
    }
    saveProfile(body, key) {
        return this.http.json('/api/v1/profiles/me', parseProfile, { method: 'PUT', body, key, timeout: 10_000 });
    }
    /** Step 1 of WeChat Mini Program sign-in: exchange `wx.login()` code on the backend. */
    wechatMiniProgramLogin(code) {
        return this.http.json('/api/v1/auth/wechat/miniprogram/login', parseWechatLoginResult, {
            method: 'POST',
            body: { code },
            timeout: 15_000,
        });
    }
    /** Step 2 after `<web-view>` explicit Casdoor binding: atomically exchange one-time code for Bearer session. */
    wechatMiniProgramExchange(bind_token, exchange_code) {
        return this.http.json('/api/v1/auth/wechat/miniprogram/exchange', parseWechatExchangeResult, {
            method: 'POST',
            body: { bind_token, exchange_code },
            timeout: 15_000,
        });
    }
    /** Unbind the current account's WeChat Mini Program identity with an idempotency key. */
    unbindWechatMiniProgram(key) {
        return this.http.json('/api/v1/auth/wechat/miniprogram/binding', (v) => {
            if (!isObj(v))
                throw new ApiError('incompatible');
            return v;
        }, { method: 'DELETE', key, timeout: 15_000 });
    }
}
/**
 * Framework-neutral session state machine satisfying SESSION-AVAILABILITY-01/02:
 * - Concurrent checks share one in-flight request.
 * - Transient 503/network/timeout failures back off 1s -> 2s -> 4s -> 8s max while keeping mounted state.
 * - 401/403 clears private account state immediately.
 */
export class SessionMachine {
    api;
    options;
    snapshot = { state: 'loading', unavailable: false, session: null };
    pending;
    retryAt = 0;
    failures = 0;
    generation = 0;
    listeners = new Set();
    sleep;
    now;
    constructor(api, options = {}) {
        this.api = api;
        this.options = options;
        this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
        this.now = options.now ?? (() => Date.now());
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
    async load() {
        const current = this.generation;
        const wait = this.retryAt - this.now();
        if (wait > 0)
            await this.sleep(wait);
        if (current !== this.generation)
            return;
        try {
            const value = await this.api.getSession();
            if (current !== this.generation)
                return;
            if (value.consent_required) {
                if (this.snapshot.session)
                    this.clearAccountData();
                this.emit({ state: 'consent', unavailable: false, session: null });
            }
            else {
                if (this.snapshot.session && this.snapshot.session.profile.id !== value.profile.id) {
                    this.clearAccountData();
                }
                this.emit({ state: 'member', unavailable: false, session: value });
            }
            this.failures = 0;
            this.retryAt = 0;
        }
        catch (error) {
            if (current !== this.generation)
                return;
            if (error instanceof ApiError && error.denied) {
                this.invalidate();
            }
            else {
                const nextState = this.snapshot.state === 'consent'
                    ? 'consent'
                    : (this.snapshot.session ? 'member' : 'error');
                this.emit({ ...this.snapshot, state: nextState, unavailable: true });
                if (error instanceof ApiError && (error.status === 503 || error.code === 'network' || error.code === 'timeout')) {
                    this.failures = Math.min(this.failures + 1, 4);
                    this.retryAt = this.now() + Math.min(1000 * 2 ** (this.failures - 1), 8000);
                }
            }
        }
    }
    reload() {
        if (this.pending)
            return this.pending;
        const request = this.load().finally(() => {
            if (this.pending === request)
                this.pending = undefined;
        });
        this.pending = request;
        return request;
    }
    revalidate(serviceUnavailable = false) {
        if ((this.snapshot.state === 'member' || this.snapshot.state === 'consent') && (!serviceUnavailable || !this.snapshot.unavailable)) {
            void this.reload();
        }
    }
    clearAccountData() {
        this.generation++;
        this.options.onClearAccountData?.();
    }
    invalidate() {
        this.clearAccountData();
        this.pending = undefined;
        this.failures = 0;
        this.retryAt = 0;
        this.emit({ state: 'guest', unavailable: false, session: null });
    }
}
//# sourceMappingURL=session.js.map