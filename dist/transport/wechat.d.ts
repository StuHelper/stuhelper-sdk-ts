import type { Transport } from './index.js';
export interface WechatRequestTask {
    abort?: () => void;
}
export interface WechatRequestResult {
    statusCode: number;
    header?: Record<string, string>;
    data: unknown;
}
export interface WechatRequestFail {
    errMsg?: string;
}
export interface WechatRequestOptions {
    url: string;
    method: string;
    header: Record<string, string>;
    data?: string | ArrayBuffer;
    timeout?: number;
    dataType?: 'json' | '其他';
    responseType?: 'text' | 'arraybuffer';
    success: (res: WechatRequestResult) => void;
    fail: (err: WechatRequestFail) => void;
}
export type WechatRequestFn = (options: WechatRequestOptions) => WechatRequestTask | void;
export interface WechatTokenStore {
    getToken(): string | null | undefined;
    setToken?(token: string): void;
    clearToken?(): void;
}
export interface WechatTransportConfig {
    /** Base HTTPS origin of the StuHelper API, e.g. `https://stuhelper.example.edu.cn` (no trailing slash). */
    baseUrl: string;
    tokenStore?: WechatTokenStore;
    /** Pass `wx.request` in WeChat Mini Program or a stub in unit tests. */
    request: WechatRequestFn;
    defaultHeaders?: Record<string, string>;
}
/**
 * WeChat Mini Program transport using `wx.request` and opaque Bearer session tokens.
 * Never sends browser cookies or CSRF headers.
 */
export declare function createWechatTransport(config: WechatTransportConfig): Transport;
//# sourceMappingURL=wechat.d.ts.map