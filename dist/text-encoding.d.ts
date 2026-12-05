export declare const textEncodingHeader = "X-Review-Text-Encoding";
export declare const textEncodingVersion = "v1";
export type TextRole = 'title' | 'body' | 'append';
export declare function fromBase64Url(text: string): Uint8Array<ArrayBuffer>;
export declare function toBase64Url(bytes: Uint8Array): string;
/** Encode a JS string to UTF-8 bytes. */
export declare function encodeUtf8(text: string): Uint8Array<ArrayBuffer>;
/** Strict UTF-8 decoder matching TextDecoder('utf-8', { fatal: true, ignoreBOM: true }). */
export declare function decodeUtf8Strict(bytes: Uint8Array): string;
export declare function decodeField(encoded: string, nonce: string, id: string, role: TextRole): string;
export declare function encodeField(text: string, nonce: string, id: string, role: TextRole): string;
export declare function decodeReviewResponse(value: unknown): unknown;
export declare function encodeReviewResponse(value: unknown, nonce: string): unknown;
export declare function freshNonce(): string;
//# sourceMappingURL=text-encoding.d.ts.map