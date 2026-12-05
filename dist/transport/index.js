import { ApiError, problemDetails, retryAtOf, serverCode } from '../errors.js';
export const defaultJsonLimit = 4 * 1024 * 1024;
export const defaultErrorLimit = 64 * 1024;
const readMethods = new Set(['GET', 'HEAD']);
export function queryString(values = {}) {
    const parts = [];
    for (const [key, value] of Object.entries(values)) {
        if (value === undefined || value === null || value === '')
            continue;
        if (Array.isArray(value)) {
            if (value.length) {
                parts.push(`${encodeURIComponent(key)}=${value.map((item) => encodeURIComponent(item)).join(',')}`);
            }
            continue;
        }
        parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
    return parts.length ? `?${parts.join('&')}` : '';
}
export const segment = (value) => encodeURIComponent(value);
function retryAfter(problem, header) {
    const body = typeof problem === 'object' && problem !== null && 'retry_after_seconds' in problem ? problem.retry_after_seconds : undefined;
    if (typeof body === 'number' && Number.isInteger(body) && body > 0 && body <= 86400)
        return body;
    const seconds = header && /^\d{1,5}$/.test(header) ? Number(header) : NaN;
    return seconds > 0 && seconds <= 86400 ? seconds : undefined;
}
function headerOf(headers, name) {
    const target = name.toLowerCase();
    for (const [key, value] of Object.entries(headers)) {
        if (key.toLowerCase() === target)
            return value;
    }
    return undefined;
}
function parseBodyJson(response) {
    if (response.json !== undefined)
        return response.json;
    if (response.text !== undefined)
        return JSON.parse(response.text);
    throw new SyntaxError('empty response body');
}
/**
 * Platform-neutral HTTP client backed by an injected Transport (browser fetch,
 * WeChat wx.request, or test stub). Enforces path bounds, idempotency headers,
 * error normalization, and runtime contract validation.
 */
export class HttpClient {
    transport;
    options;
    constructor(transport, options = {}) {
        this.transport = transport;
        this.options = options;
    }
    async raw(path, options = {}) {
        if (!path.startsWith('/api/'))
            throw new ApiError('invalid_input');
        const method = (options.method ?? 'GET').toUpperCase();
        const write = !readMethods.has(method);
        const headers = { Accept: 'application/json', ...options.headers };
        if (options.key)
            headers['Idempotency-Key'] = options.key;
        let body;
        if (options.bytes) {
            body = options.bytes;
            headers['Content-Type'] ??= 'application/octet-stream';
        }
        else if (options.body !== undefined) {
            body = JSON.stringify(options.body);
            headers['Content-Type'] = 'application/json';
        }
        let response;
        try {
            response = await this.transport({
                url: path + queryString(options.query),
                method,
                headers,
                body,
                timeoutMs: options.timeout ?? 20_000,
                redirect: options.redirect ?? 'error',
                signal: options.signal,
                maxBytes: options.jsonMaxBytes ?? defaultJsonLimit,
                onUploadProgress: options.onUploadProgress,
            });
        }
        catch (error) {
            if (error instanceof ApiError) {
                if (error.uncertain || !write)
                    throw error;
                if (error.code === 'network' || error.code === 'timeout' || error.code === 'cancelled') {
                    throw new ApiError(error.code, true, error.status, error.operationId, error.retryAfter, error.retryAt, error.details);
                }
                throw error;
            }
            if (options.signal?.aborted)
                throw new ApiError('cancelled', write);
            throw new ApiError('network', write);
        }
        if (response.status >= 200 && response.status < 300) {
            return response;
        }
        let problem = null;
        try {
            problem = parseBodyJson(response);
        }
        catch {
            // Non-JSON error bodies fall back to HTTP status mapping.
        }
        const operation = typeof problem === 'object' && problem !== null && 'operation_id' in problem && typeof problem.operation_id === 'string' && /^[a-f0-9]{64}$/.test(problem.operation_id)
            ? problem.operation_id
            : undefined;
        if (response.status === 503)
            this.options.onUnavailable?.();
        if (response.status === 401 || response.status === 403)
            this.options.onDenied?.(response.status);
        throw new ApiError(serverCode(problem, response.status), write && response.status >= 500 && !operation, response.status, operation, response.status === 429 ? retryAfter(problem, headerOf(response.headers, 'retry-after')) : undefined, [409, 429, 503].includes(response.status) ? retryAtOf(problem) : undefined, problemDetails(problem));
    }
    /** Send a request and validate the JSON response against the contract. */
    async json(path, validate, options = {}) {
        const write = !readMethods.has((options.method ?? 'GET').toUpperCase());
        let response;
        try {
            response = await this.raw(path, options);
        }
        catch (error) {
            if (error instanceof ApiError && error.code === 'capacity_exceeded' && error.status === undefined) {
                throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write);
            }
            throw error;
        }
        let value;
        try {
            value = parseBodyJson(response);
        }
        catch {
            throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, response.status);
        }
        try {
            return validate(value);
        }
        catch {
            throw new ApiError(write ? 'write_response_unrecognized' : 'incompatible', write, response.status);
        }
    }
}
//# sourceMappingURL=index.js.map