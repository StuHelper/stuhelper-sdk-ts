import { ApiError } from '../errors.js';
import { defaultErrorLimit, defaultJsonLimit } from './index.js';
export function readCsrfToken(cookieSource) {
    const source = cookieSource ?? (typeof document !== 'undefined' ? document.cookie : '');
    if (!source)
        return undefined;
    return source
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('stuhelper_csrf='))
        ?.slice('stuhelper_csrf='.length);
}
/**
 * Same-origin browser transport for cookie-backed application sessions.
 * OIDC tokens stay in the backend and HttpOnly cookie; JavaScript only
 * attaches the session-bound CSRF token on writes.
 */
export const sessionFetch = (input, init) => {
    if (typeof window !== 'undefined') {
        const target = new URL(input instanceof Request ? input.url : String(input), window.location.href);
        if (target.origin !== window.location.origin)
            throw new TypeError('session_origin_mismatch');
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.delete('X-CSRF-Token');
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        const value = readCsrfToken();
        if (value)
            headers.set('X-CSRF-Token', value);
    }
    return fetch(input, { ...init, mode: 'same-origin', credentials: 'same-origin', headers });
};
async function readLimited(response, limit, signal) {
    if (!response.body)
        return new Uint8Array(0);
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    let onAbort = () => { };
    const aborted = new Promise((_, reject) => {
        onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
        if (signal?.aborted)
            onAbort();
        else
            signal?.addEventListener('abort', onAbort, { once: true });
    });
    aborted.catch(() => { });
    try {
        for (;;) {
            const { done, value } = await Promise.race([reader.read(), aborted]);
            if (done)
                break;
            length += value.length;
            if (length > limit) {
                await reader.cancel();
                throw new ApiError('capacity_exceeded');
            }
            chunks.push(value);
        }
    }
    catch (failure) {
        if (signal?.aborted)
            void reader.cancel().catch(() => { });
        throw failure;
    }
    finally {
        signal?.removeEventListener('abort', onAbort);
        reader.releaseLock();
    }
    const result = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
    }
    return result;
}
export function createBrowserTransport(fetcher = sessionFetch) {
    return async (req) => {
        const timer = new AbortController();
        const timeout = setTimeout(() => timer.abort(), req.timeoutMs);
        const signal = req.signal ? AbortSignal.any([req.signal, timer.signal]) : timer.signal;
        let response;
        try {
            const body = req.body instanceof Uint8Array
                ? new Uint8Array(req.body)
                : req.body;
            response = await fetcher(req.url, {
                method: req.method,
                headers: req.headers,
                body,
                signal,
                credentials: 'same-origin',
                redirect: req.redirect ?? 'error',
            });
        }
        catch {
            clearTimeout(timeout);
            if (req.signal?.aborted)
                throw new ApiError('cancelled');
            throw new ApiError(timer.signal.aborted ? 'timeout' : 'network');
        }
        const limit = response.ok ? (req.maxBytes ?? defaultJsonLimit) : defaultErrorLimit;
        let bytes;
        try {
            bytes = await readLimited(response, limit, signal);
        }
        catch (error) {
            if (error instanceof ApiError)
                throw error;
            if (req.signal?.aborted)
                throw new ApiError('cancelled');
            throw new ApiError(timer.signal.aborted ? 'timeout' : 'network');
        }
        finally {
            clearTimeout(timeout);
        }
        const headers = {};
        response.headers.forEach((value, key) => {
            headers[key.toLowerCase()] = value;
        });
        return {
            status: response.status,
            headers,
            bytes,
            text: new TextDecoder().decode(bytes),
        };
    };
}
//# sourceMappingURL=browser.js.map