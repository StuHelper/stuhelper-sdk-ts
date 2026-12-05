import { type Transport } from './index.js';
export declare function readCsrfToken(cookieSource?: string): string | undefined;
/**
 * Same-origin browser transport for cookie-backed application sessions.
 * OIDC tokens stay in the backend and HttpOnly cookie; JavaScript only
 * attaches the session-bound CSRF token on writes.
 */
export declare const sessionFetch: typeof fetch;
export declare function createBrowserTransport(fetcher?: typeof fetch): Transport;
//# sourceMappingURL=browser.d.ts.map