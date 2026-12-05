import { ApiError, isUncertain } from './errors.js';
function defaultUuid() {
    const gCrypto = globalThis.crypto;
    if (gCrypto && typeof gCrypto.randomUUID === 'function') {
        return gCrypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    if (gCrypto && typeof gCrypto.getRandomValues === 'function') {
        gCrypto.getRandomValues(bytes);
    }
    else {
        for (let i = 0; i < 16; i++)
            bytes[i] = Math.floor(Math.random() * 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
let generateId = defaultUuid;
export function setIdGenerator(generator) {
    generateId = generator;
}
export function createIdempotencyKey() {
    return generateId();
}
/**
 * Copy a JSON-compatible value so a retry never observes later form edits.
 */
export function snapshot(value) {
    const copy = (input, depth) => {
        if (depth > 24)
            throw new ApiError('invalid_input');
        if (input === null || typeof input === 'string' || typeof input === 'boolean')
            return input;
        if (typeof input === 'number') {
            if (!Number.isFinite(input))
                throw new ApiError('invalid_input');
            return input;
        }
        if (Array.isArray(input)) {
            if (input.length > 1000)
                throw new ApiError('invalid_input');
            return input.map((item) => copy(item, depth + 1));
        }
        if (typeof input === 'object') {
            const prototype = Object.getPrototypeOf(input);
            if (prototype !== Object.prototype && prototype !== null)
                throw new ApiError('invalid_input');
            return Object.fromEntries(Object.entries(input)
                .filter(([, item]) => item !== undefined)
                .map(([key, item]) => [key, copy(item, depth + 1)]));
        }
        throw new ApiError('invalid_input');
    };
    return copy(value, 0);
}
/**
 * One write whose outcome may be unknown. After a lost response the original
 * body and idempotency key are kept, and only that request may be sent again.
 * A known success or rejection releases it, so the next write gets a new key.
 */
export class Mutation {
    pending;
    get uncertain() {
        return this.pending !== undefined;
    }
    /**
     * Send a new write. `signature` names the target (for example method and
     * path); a different write while an outcome is unknown is refused.
     */
    async run(signature, body, send) {
        if (this.pending && this.pending.signature !== signature)
            throw new ApiError('retry_required');
        this.pending ??= {
            signature,
            body: body === undefined ? undefined : snapshot(body),
            key: createIdempotencyKey(),
            send: send,
        };
        return this.settle();
    }
    /** Resend the write whose outcome is unknown, with its original body and key. */
    async retry() {
        if (!this.pending)
            return undefined;
        return this.settle();
    }
    async settle() {
        const pending = this.pending;
        if (!pending)
            throw new ApiError('retry_required');
        if (pending.invalidReceipt)
            throw pending.invalidReceipt;
        try {
            const result = await pending.send(pending.body, pending.key);
            this.pending = undefined;
            return result;
        }
        catch (error) {
            if (error instanceof ApiError && error.code === 'write_response_unrecognized') {
                pending.invalidReceipt = error;
            }
            else if (!isUncertain(error)) {
                this.pending = undefined;
            }
            throw error;
        }
    }
    /** Abandon a pending retry only when leaving the workflow or clearing the account. */
    reset() {
        this.pending = undefined;
    }
}
//# sourceMappingURL=mutation.js.map