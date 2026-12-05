// Community review reads ask for review text in encoding v1 (Reviews OpenAPI 0.15.0).
// Pure JavaScript UTF-8 and Base64URL implementation so Browser, Node and WeChat Mini Program
// runtimes produce byte-for-byte identical output without relying on atob/btoa/TextDecoder.
export const textEncodingHeader = 'X-Review-Text-Encoding';
export const textEncodingVersion = 'v1';
const base64Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const base64Lookup = new Int16Array(128).fill(-1);
for (let i = 0; i < base64Alphabet.length; i++) {
    base64Lookup[base64Alphabet.charCodeAt(i)] = i;
}
export function fromBase64Url(text) {
    const len = text.length;
    if (len % 4 === 1)
        throw new TypeError('invalid base64url');
    const outLen = Math.floor((len * 3) / 4);
    const out = new Uint8Array(new ArrayBuffer(outLen));
    let outPos = 0;
    let i = 0;
    while (i + 4 <= len) {
        const c0 = text.charCodeAt(i++);
        const c1 = text.charCodeAt(i++);
        const c2 = text.charCodeAt(i++);
        const c3 = text.charCodeAt(i++);
        if (c0 >= 128 || c1 >= 128 || c2 >= 128 || c3 >= 128)
            throw new TypeError('invalid base64url');
        const v0 = base64Lookup[c0];
        const v1 = base64Lookup[c1];
        const v2 = base64Lookup[c2];
        const v3 = base64Lookup[c3];
        if ((v0 | v1 | v2 | v3) < 0)
            throw new TypeError('invalid base64url');
        const triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
        out[outPos++] = (triple >>> 16) & 0xff;
        out[outPos++] = (triple >>> 8) & 0xff;
        out[outPos++] = triple & 0xff;
    }
    const rem = len - i;
    if (rem === 2) {
        const c0 = text.charCodeAt(i);
        const c1 = text.charCodeAt(i + 1);
        if (c0 >= 128 || c1 >= 128)
            throw new TypeError('invalid base64url');
        const v0 = base64Lookup[c0];
        const v1 = base64Lookup[c1];
        if ((v0 | v1) < 0)
            throw new TypeError('invalid base64url');
        out[outPos] = ((v0 << 2) | (v1 >>> 4)) & 0xff;
    }
    else if (rem === 3) {
        const c0 = text.charCodeAt(i);
        const c1 = text.charCodeAt(i + 1);
        const c2 = text.charCodeAt(i + 2);
        if (c0 >= 128 || c1 >= 128 || c2 >= 128)
            throw new TypeError('invalid base64url');
        const v0 = base64Lookup[c0];
        const v1 = base64Lookup[c1];
        const v2 = base64Lookup[c2];
        if ((v0 | v1 | v2) < 0)
            throw new TypeError('invalid base64url');
        const triple = (v0 << 12) | (v1 << 6) | v2;
        out[outPos] = (triple >>> 10) & 0xff;
        out[outPos + 1] = (triple >>> 2) & 0xff;
    }
    return out;
}
export function toBase64Url(bytes) {
    let out = '';
    const len = bytes.length;
    let i = 0;
    while (i + 3 <= len) {
        const triple = (bytes[i++] << 16) | (bytes[i++] << 8) | bytes[i++];
        out += base64Alphabet[(triple >>> 18) & 63]
            + base64Alphabet[(triple >>> 12) & 63]
            + base64Alphabet[(triple >>> 6) & 63]
            + base64Alphabet[triple & 63];
    }
    const rem = len - i;
    if (rem === 1) {
        const b0 = bytes[i];
        out += base64Alphabet[(b0 >>> 2) & 63] + base64Alphabet[(b0 << 4) & 63];
    }
    else if (rem === 2) {
        const b0 = bytes[i];
        const b1 = bytes[i + 1];
        out += base64Alphabet[(b0 >>> 2) & 63]
            + base64Alphabet[((b0 << 4) | (b1 >>> 4)) & 63]
            + base64Alphabet[(b1 << 2) & 63];
    }
    return out;
}
/** Encode a JS string to UTF-8 bytes. */
export function encodeUtf8(text) {
    const bytes = [];
    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            const next = text.charCodeAt(i + 1);
            if (next >= 0xdc00 && next <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
                i++;
            }
            else {
                code = 0xfffd;
            }
        }
        else if (code >= 0xd800 && code <= 0xdfff) {
            code = 0xfffd;
        }
        if (code < 0x80) {
            bytes.push(code);
        }
        else if (code < 0x800) {
            bytes.push(0xc0 | (code >>> 6), 0x80 | (code & 0x3f));
        }
        else if (code < 0x10000) {
            bytes.push(0xe0 | (code >>> 12), 0x80 | ((code >>> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
        else {
            bytes.push(0xf0 | (code >>> 18), 0x80 | ((code >>> 12) & 0x3f), 0x80 | ((code >>> 6) & 0x3f), 0x80 | (code & 0x3f));
        }
    }
    const out = new Uint8Array(new ArrayBuffer(bytes.length));
    out.set(bytes);
    return out;
}
/** Strict UTF-8 decoder matching TextDecoder('utf-8', { fatal: true, ignoreBOM: true }). */
export function decodeUtf8Strict(bytes) {
    const chunks = [];
    let i = 0;
    const len = bytes.length;
    while (i < len) {
        const b0 = bytes[i++];
        if (b0 < 0x80) {
            chunks.push(String.fromCharCode(b0));
        }
        else if (b0 >= 0xc2 && b0 <= 0xdf) {
            if (i >= len)
                throw new TypeError('invalid utf-8');
            const b1 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80)
                throw new TypeError('invalid utf-8');
            chunks.push(String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f)));
        }
        else if (b0 >= 0xe0 && b0 <= 0xef) {
            if (i + 1 >= len)
                throw new TypeError('invalid utf-8');
            const b1 = bytes[i++];
            const b2 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80)
                throw new TypeError('invalid utf-8');
            if (b0 === 0xe0 && b1 < 0xa0)
                throw new TypeError('overlong utf-8');
            if (b0 === 0xed && b1 >= 0xa0)
                throw new TypeError('surrogate utf-8');
            chunks.push(String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f)));
        }
        else if (b0 >= 0xf0 && b0 <= 0xf4) {
            if (i + 2 >= len)
                throw new TypeError('invalid utf-8');
            const b1 = bytes[i++];
            const b2 = bytes[i++];
            const b3 = bytes[i++];
            if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80)
                throw new TypeError('invalid utf-8');
            if (b0 === 0xf0 && b1 < 0x90)
                throw new TypeError('overlong utf-8');
            if (b0 === 0xf4 && b1 > 0x8f)
                throw new TypeError('out of range utf-8');
            const cp = (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
            chunks.push(String.fromCharCode(0xd800 | (cp >>> 10), 0xdc00 | (cp & 0x3ff)));
        }
        else {
            throw new TypeError('invalid utf-8');
        }
    }
    return chunks.join('');
}
function seedOf(nonce) {
    const seed = fromBase64Url(nonce);
    if (seed.length !== 16)
        throw new TypeError('invalid nonce');
    const view = new DataView(seed.buffer, seed.byteOffset, seed.byteLength);
    return [view.getUint32(0, true), view.getUint32(4, true), view.getUint32(8, true), view.getUint32(12, true)];
}
function mask(data, seed, id, role) {
    let hash = 2166136261;
    for (const byte of encodeUtf8(`${id}:${role}`))
        hash = Math.imul(hash ^ byte, 16777619) >>> 0;
    let [x, y, z, w] = seed;
    w = (w ^ hash) >>> 0;
    if ((x | y | z | w) === 0)
        x = 1;
    for (let offset = 0; offset < data.length; offset += 4) {
        const t = (x ^ (x << 11)) >>> 0;
        x = y;
        y = z;
        z = w;
        w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) >>> 0;
        for (let j = 0; j < 4 && offset + j < data.length; j++)
            data[offset + j] ^= (w >>> (8 * j)) & 255;
    }
}
export function decodeField(encoded, nonce, id, role) {
    const data = fromBase64Url(encoded);
    mask(data, seedOf(nonce), id, role);
    return decodeUtf8Strict(data);
}
export function encodeField(text, nonce, id, role) {
    const data = encodeUtf8(text);
    mask(data, seedOf(nonce), id, role);
    return toBase64Url(data);
}
function mapEntry(entry, field) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
        return entry;
    const source = entry;
    const out = { ...source };
    const id = source.id;
    if (typeof id === 'string') {
        if (typeof source.title === 'string')
            out.title = field(source.title, id, 'title');
        if (typeof source.body === 'string')
            out.body = field(source.body, id, 'body');
    }
    if (Array.isArray(source.appends)) {
        out.appends = source.appends.map((item) => {
            if (!item || typeof item !== 'object')
                return item;
            const append = item;
            return typeof append.id === 'string' && typeof append.body === 'string' ? { ...append, body: field(append.body, append.id, 'append') } : item;
        });
    }
    if (Array.isArray(source.reply_preview))
        out.reply_preview = source.reply_preview.map((item) => mapEntry(item, field));
    return out;
}
function mapResponse(value, field) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return value;
    const root = value;
    if (Array.isArray(root.items))
        return { ...root, items: root.items.map((item) => mapEntry(item, field)) };
    return mapEntry(value, field);
}
export function decodeReviewResponse(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('text_encoding' in value || 'nonce' in value))
        return value;
    const { text_encoding: encoding, nonce, ...rest } = value;
    if (encoding !== textEncodingVersion || typeof nonce !== 'string')
        throw new TypeError('unsupported review text encoding');
    seedOf(nonce);
    return mapResponse(rest, (text, id, role) => decodeField(text, nonce, id, role));
}
export function encodeReviewResponse(value, nonce) {
    const encoded = mapResponse(value, (text, id, role) => encodeField(text, nonce, id, role));
    return { ...encoded, text_encoding: textEncodingVersion, nonce };
}
export function freshNonce() {
    const bytes = new Uint8Array(16);
    if (globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes);
    }
    else {
        for (let i = 0; i < 16; i++)
            bytes[i] = Math.floor(Math.random() * 256);
    }
    return toBase64Url(bytes);
}
//# sourceMappingURL=text-encoding.js.map