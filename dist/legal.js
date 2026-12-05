import { ApiError } from './errors.js';
import { segment } from './transport/index.js';
export const reviewFaqSlug = 'review-faq';
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function parseObj(v) {
    if (!isObj(v))
        throw new ApiError('incompatible');
    return v;
}
export class LegalClient {
    http;
    constructor(http) {
        this.http = http;
    }
    current(slug, locale, signal) {
        return this.http.json(`/api/v1/legal/documents/${segment(slug)}`, (parseObj), { query: { locale }, signal });
    }
    readingStatus(slug, locale, signal) {
        return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, (parseObj), {
            query: { locale },
            signal,
        });
    }
    startReading(slug, locale, signal) {
        return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, (parseObj), {
            method: 'POST',
            query: { locale },
            signal,
        });
    }
    confirmReading(slug, body, signal) {
        return this.http.json(`/api/v1/legal/documents/${segment(slug)}/reading-confirmation`, (parseObj), {
            method: 'PUT',
            body,
            signal,
        });
    }
}
//# sourceMappingURL=legal.js.map