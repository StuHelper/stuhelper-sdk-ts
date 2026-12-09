/**
 * Host-safe UTF-8 byte length calculation that works on iOS WeChat Mini Program
 * runtimes where global TextEncoder may be absent.
 */
export function utf8ByteLength(value: string): number {
  let bytes = 0
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code <= 0x7f) {
      bytes += 1
    } else if (code <= 0x7ff) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i++
      } else {
        // Unpaired surrogate encodes as U+FFFD (3 bytes).
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

/**
 * Pure-JS RFC 3629 UTF-8 encoder for hosts without global TextEncoder (e.g. iOS WeChat Mini Program).
 */
export function encodeUtf8(value: string): Uint8Array<ArrayBuffer> {
  const Encoder = (globalThis as { TextEncoder?: typeof TextEncoder }).TextEncoder
  if (typeof Encoder === 'function') {
    const encoded = new Encoder().encode(value)
    const copy = new Uint8Array(encoded.byteLength)
    copy.set(encoded)
    return copy
  }
  const out: number[] = []
  for (let i = 0; i < value.length; i++) {
    let cp = value.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00)
        i++
      } else {
        cp = 0xfffd
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd
    }
    if (cp <= 0x7f) {
      out.push(cp)
    } else if (cp <= 0x7ff) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp <= 0xffff) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      )
    }
  }
  return new Uint8Array(out)
}

function isContinuation(byte: number | undefined): byte is number {
  return byte !== undefined && (byte & 0xc0) === 0x80
}

/**
 * Strict RFC 3629 UTF-8 decoder (WHATWG replacement behavior) without relying on
 * global TextDecoder. Exported for unit tests alongside decodeUtf8().
 */
export function decodeUtf8Fallback(bytes: Uint8Array): string {
  const chunks: string[] = []
  // Match WHATWG TextDecoder default ignoreBOM=false: strip leading UTF-8 BOM (EF BB BF).
  let i = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  while (i < bytes.length) {
    const b0 = bytes[i]!
    if (b0 < 0x80) {
      chunks.push(String.fromCharCode(b0))
      i++
      continue
    }
    // 2-byte sequence: C2..DF, 80..BF
    if (b0 >= 0xc2 && b0 <= 0xdf) {
      const b1 = bytes[i + 1]
      if (isContinuation(b1)) {
        chunks.push(String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f)))
        i += 2
      } else {
        chunks.push('\ufffd')
        i++
      }
      continue
    }
    // 3-byte sequence: E0..EF with WHATWG lower/upper bounds to reject overlong & surrogates
    if (b0 >= 0xe0 && b0 <= 0xef) {
      const b1 = bytes[i + 1]
      const b1Min = b0 === 0xe0 ? 0xa0 : 0x80
      const b1Max = b0 === 0xed ? 0x9f : 0xbf
      if (b1 === undefined || b1 < b1Min || b1 > b1Max) {
        chunks.push('\ufffd')
        i++
        continue
      }
      const b2 = bytes[i + 2]
      if (!isContinuation(b2)) {
        chunks.push('\ufffd')
        i += 2
        continue
      }
      const cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f)
      chunks.push(String.fromCharCode(cp))
      i += 3
      continue
    }
    // 4-byte sequence: F0..F4 with WHATWG bounds (U+10000..U+10FFFF)
    if (b0 >= 0xf0 && b0 <= 0xf4) {
      const b1 = bytes[i + 1]
      const b1Min = b0 === 0xf0 ? 0x90 : 0x80
      const b1Max = b0 === 0xf4 ? 0x8f : 0xbf
      if (b1 === undefined || b1 < b1Min || b1 > b1Max) {
        chunks.push('\ufffd')
        i++
        continue
      }
      const b2 = bytes[i + 2]
      if (!isContinuation(b2)) {
        chunks.push('\ufffd')
        i += 2
        continue
      }
      const b3 = bytes[i + 3]
      if (!isContinuation(b3)) {
        chunks.push('\ufffd')
        i += 3
        continue
      }
      const cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)
      const offset = cp - 0x10000
      chunks.push(String.fromCharCode(0xd800 + (offset >> 10), 0xdc00 + (offset & 0x3ff)))
      i += 4
      continue
    }
    chunks.push('\ufffd')
    i++
  }
  return chunks.join('')
}

/**
 * Host-safe UTF-8 decoder using global TextDecoder lazily when available and
 * falling back to strict RFC 3629 decoding when absent (such as iOS WeChat Mini Program).
 */
export function decodeUtf8(bytes: Uint8Array): string {
  const Decoder = (globalThis as { TextDecoder?: typeof TextDecoder }).TextDecoder
  if (typeof Decoder === 'function') {
    return new Decoder().decode(bytes)
  }
  return decodeUtf8Fallback(bytes)
}
