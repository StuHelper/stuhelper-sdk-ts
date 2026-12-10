export type GuardQueryValue = string | number | boolean | undefined | null | readonly string[]
export type GuardQuery = Record<string, GuardQueryValue>

function extractQueryParam(path: string, key: string): string {
  const qIndex = path.indexOf('?')
  if (qIndex < 0) return ''
  const raw = path.slice(qIndex + 1).split('#', 1)[0] ?? ''
  if (!raw) return ''
  for (const part of raw.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq >= 0 ? part.slice(0, eq) : part
    let decodedKey: string
    try {
      decodedKey = decodeURIComponent(rawKey.replace(/\+/g, ' '))
    } catch {
      continue
    }
    if (decodedKey !== key) continue
    const rawVal = eq >= 0 ? part.slice(eq + 1) : ''
    try {
      return decodeURIComponent(rawVal.replace(/\+/g, ' '))
    } catch {
      return rawVal
    }
  }
  return ''
}

function queryKind(path: string, query?: GuardQuery): string {
  if (query && typeof query.kind === 'string') return query.kind
  return extractQueryParam(path, 'kind')
}

/**
 * Resolve the backend Guard reading category from route, HTTP method, and query/path variants
 * (aligned with backend contractroutes/providers.json).
 * Returns `undefined` for endpoints not subject to Guard reading challenges (auth, notifications,
 * verification, favorites, profiles, system, legal, guard verify, and business writes).
 */
export function guardCategoryForRequest(path: string, method = 'GET', query?: GuardQuery): string | undefined {
  const pathname = path.split('?', 1)[0]?.split('#', 1)[0] ?? path
  const upper = method.toUpperCase()
  const isRead = upper === 'GET' || upper === 'HEAD'

  if (upper === 'POST') {
    if (pathname === '/api/v1/media/archives/manifest') return 'resource.meta'
    if (pathname === '/api/v1/media/archives/content') return 'resource.download'
    return undefined
  }
  if (!isRead) return undefined

  // Catalog & Teacher routes
  if (
    pathname === '/api/v1/catalog/directory'
    || pathname === '/api/v1/catalog/filter-options'
    || pathname === '/api/v1/catalog/objects'
  ) {
    if (upper === 'GET') {
      return queryKind(path, query) === 'teacher' ? 'teacher.list' : 'catalog.list'
    }
    return undefined
  }
  if (pathname.startsWith('/api/v1/catalog/addresses/')) {
    if (upper !== 'GET') return undefined
    const segments = pathname.slice('/api/v1/catalog/addresses/'.length).split('/').filter(Boolean)
    if (segments.length === 2) {
      return segments[0] === 'teacher' ? 'teacher.detail' : 'catalog.detail'
    }
    return undefined
  }
  if (pathname.startsWith('/api/v1/catalog/objects/')) {
    const rest = pathname.slice('/api/v1/catalog/objects/'.length)
    if (rest === 'lookup') return upper === 'GET' ? 'catalog.detail' : undefined
    const parts = rest.split('/').filter(Boolean)
    if (parts[1] === 'teacher-homepage') {
      if (upper === 'HEAD') {
        return parts.length === 4 && parts[2] === 'images' ? 'teacher.detail' : undefined
      }
      if (
        parts.length === 2
        || (parts.length === 3 && parts[2] === 'media')
        || (parts.length === 4 && (parts[2] === 'images' || parts[2] === 'photos'))
        || (parts.length === 5 && parts[2] === 'photos' && parts[4] === 'thumbnail')
      ) {
        return 'teacher.detail'
      }
      return undefined
    }
    if (upper === 'GET' && (parts.length === 1 || (parts.length === 2 && (parts[1] === 'summary' || parts[1] === 'resolution')))) {
      return 'catalog.detail'
    }
    return undefined
  }

  // Reviews routes
  if (pathname === '/api/v1/reviews' || pathname === '/api/v1/reviews/statistics' || pathname === '/api/v1/reviews/summaries') {
    return 'review.read'
  }
  if (pathname.startsWith('/api/v1/reviews/')) {
    const rest = pathname.slice('/api/v1/reviews/'.length)
    if (rest === 'compose' || rest === 'presentation') return upper === 'GET' ? 'review.read' : undefined
    if (/^courses\/[^/]+\/teacher-notes$/.test(rest)) return upper === 'GET' ? 'review.read' : undefined
    if (!rest.includes('/')) return 'review.read'
    return undefined
  }

  // Resources routes
  if (
    pathname === '/api/v1/resources'
    || pathname === '/api/v1/resources/counts'
    || pathname === '/api/v1/resources/directories'
    || pathname === '/api/v1/resources/duplicates'
  ) {
    return upper === 'GET' ? 'resource.meta' : undefined
  }
  if (pathname.startsWith('/api/v1/resources/')) {
    if (upper !== 'GET') return undefined
    const rest = pathname.slice('/api/v1/resources/'.length)
    if (/^items\/[^/]+$/.test(rest) || /^packages\/[^/]+$/.test(rest)) return 'resource.meta'
    if (
      /^items\/[^/]+\/(download|preview)$/.test(rest)
      || /^packages\/[^/]+\/parts\/[^/]+$/.test(rest)
      || /^review\/[^/]+\/file$/.test(rest)
    ) {
      return 'resource.download'
    }
    return undefined
  }

  // Storage & Media routes
  if (upper === 'GET' && /^\/api\/v1\/storage\/objects\/[^/]+\/(content|review-content)$/.test(pathname)) {
    return 'resource.download'
  }
  if (/^\/api\/v1\/media\/references\/[^/]+$/.test(pathname)) {
    return upper === 'GET' ? 'resource.meta' : undefined
  }
  if (/^\/api\/v1\/media\/references\/[^/]+\/content$/.test(pathname)) {
    return 'resource.download'
  }
  if (upper === 'GET' && /^\/api\/v1\/media\/versions\/[^/]+\/review-content$/.test(pathname)) {
    return 'resource.download'
  }

  // Search routes
  if (upper === 'GET' && (pathname === '/api/v1/search' || pathname === '/api/v1/search/popular')) {
    return 'search'
  }

  // Open Platform delegated reads (/api/v1/open-platform/data/*) use independent delegated
  // authorization and never participate in interactive user-session Guard challenges/passes.
  return undefined
}
