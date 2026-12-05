import { ApiError } from '../errors.js';
function normalizeHeaders(raw) {
    const out = {};
    if (!raw)
        return out;
    for (const [key, value] of Object.entries(raw)) {
        out[key.toLowerCase()] = String(value);
    }
    return out;
}
function classifyFailure(errMsg) {
    const msg = (errMsg ?? '').toLowerCase();
    if (msg.includes('abort'))
        return 'cancelled';
    if (msg.includes('timeout'))
        return 'timeout';
    return 'network';
}
/**
 * WeChat Mini Program transport using `wx.request` and opaque Bearer session tokens.
 * Never sends browser cookies or CSRF headers.
 */
export function createWechatTransport(config) {
    const base = config.baseUrl.replace(/\/+$/, '');
    if (!/^https?:\/\/[^/\s]+$/.test(base)) {
        throw new ApiError('invalid_input');
    }
    return (req) => {
        if (req.signal?.aborted) {
            return Promise.reject(new ApiError('cancelled'));
        }
        const header = {
            ...config.defaultHeaders,
            ...req.headers,
        };
        delete header.Cookie;
        delete header.cookie;
        delete header['X-CSRF-Token'];
        delete header['x-csrf-token'];
        const token = config.tokenStore?.getToken();
        if (token && !header.Authorization && !header.authorization) {
            header.Authorization = `Bearer ${token}`;
        }
        let data;
        if (typeof req.body === 'string') {
            data = req.body;
        }
        else if (req.body instanceof ArrayBuffer) {
            data = req.body;
        }
        else if (req.body instanceof Uint8Array) {
            const copy = new ArrayBuffer(req.body.byteLength);
            new Uint8Array(copy).set(req.body);
            data = copy;
        }
        return new Promise((resolve, reject) => {
            let settled = false;
            const handle = {};
            const onAbort = () => {
                if (settled)
                    return;
                settled = true;
                try {
                    handle.task?.abort?.();
                }
                catch { /* ignore abort errors */ }
                reject(new ApiError('cancelled'));
            };
            const cleanup = () => {
                req.signal?.removeEventListener('abort', onAbort);
            };
            req.signal?.addEventListener('abort', onAbort, { once: true });
            const task = config.request({
                url: `${base}${req.url}`,
                method: req.method,
                header,
                data,
                timeout: req.timeoutMs,
                dataType: '其他',
                responseType: 'text',
                success(res) {
                    if (settled)
                        return;
                    settled = true;
                    cleanup();
                    const headers = normalizeHeaders(res.header);
                    if (typeof res.data === 'string') {
                        if (req.maxBytes !== undefined && res.data.length > req.maxBytes) {
                            reject(new ApiError('capacity_exceeded'));
                            return;
                        }
                        resolve({ status: res.statusCode, headers, text: res.data });
                    }
                    else {
                        resolve({ status: res.statusCode, headers, json: res.data });
                    }
                },
                fail(err) {
                    if (settled)
                        return;
                    settled = true;
                    cleanup();
                    reject(new ApiError(classifyFailure(err?.errMsg)));
                },
            });
            if (task)
                handle.task = task;
        });
    };
}
//# sourceMappingURL=wechat.js.map