import { ApiError } from './errors.js';
import { decodeReviewResponse, textEncodingHeader, textEncodingVersion } from './text-encoding.js';
import { segment } from './transport/index.js';
export const dimensions = ['recommendation', 'quality', 'difficulty', 'workload', 'grading'];
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v) => typeof v === 'string' && v.length > 0;
const reviewTextHeaders = { [textEncodingHeader]: textEncodingVersion };
const reviewPageBytes = 10 * 1024 * 1024;
function parseObject(value) {
    if (!isObj(value) || !isStr(value.id) || !isStr(value.name))
        throw new ApiError('incompatible');
    return value;
}
function parseDirectoryPage(value) {
    if (!isObj(value) || !Array.isArray(value.items))
        throw new ApiError('incompatible');
    return value;
}
function parseEnrollments(value) {
    if (!Array.isArray(value))
        throw new ApiError('incompatible');
    return value;
}
function parseSchedulePage(value) {
    if (!isObj(value) || !Array.isArray(value.items))
        throw new ApiError('incompatible');
    return value;
}
function parseReview(value) {
    const decoded = decodeReviewResponse(value);
    if (!isObj(decoded) || !isStr(decoded.id) || typeof decoded.body !== 'string')
        throw new ApiError('incompatible');
    return decoded;
}
function parseReviewPage(value) {
    const decoded = decodeReviewResponse(value);
    if (!isObj(decoded) || !Array.isArray(decoded.items))
        throw new ApiError('incompatible');
    return decoded;
}
function parseResult(value) {
    if (!isObj(value) || !isStr(value.id))
        throw new ApiError('incompatible');
    return value;
}
function parseGenericObj(value) {
    if (!isObj(value))
        throw new ApiError('incompatible');
    return value;
}
/**
 * Platform-neutral academic API client (catalog, timetable, reviews, drafts, votes).
 * Automatically negotiates and decodes review text encoding v1.
 */
export class AcademicClient {
    http;
    constructor(http) {
        this.http = http;
    }
    directory(query, signal) {
        return this.http.json('/api/v1/catalog/directory', parseDirectoryPage, { query, signal });
    }
    filterOptions(kind, schoolId, signal) {
        return this.http.json('/api/v1/catalog/filter-options', parseGenericObj, { query: { kind, school_id: schoolId }, signal });
    }
    object(id, signal) {
        return this.http.json(`/api/v1/catalog/objects/${segment(id)}`, parseObject, { signal });
    }
    summary(id, signal) {
        return this.http.json(`/api/v1/catalog/objects/${segment(id)}/summary`, parseGenericObj, { signal });
    }
    recentCourses(signal) {
        return this.http.json('/api/v1/catalog/me/recent-courses', parseGenericObj, { signal });
    }
    recordRecentCourse(id) {
        return this.http.json(`/api/v1/catalog/me/recent-courses/${segment(id)}`, parseGenericObj, { method: 'PUT', body: {} });
    }
    nextClassDay(signal) {
        return this.http.json('/api/v1/catalog/me/next-class-day', parseGenericObj, { signal });
    }
    async myEnrollments(signal, projectSports = false) {
        const items = [];
        let after = '';
        for (let page = 0; page < 10; page++) {
            const rows = await this.http.json('/api/v1/catalog/me/enrollments', parseEnrollments, {
                query: { after: after || undefined, limit: 100, include_term_order: 'true', project_sports: projectSports ? 'true' : undefined },
                signal,
            });
            items.push(...rows);
            if (rows.length < 100)
                return items;
            const last = rows.at(-1)?.id ?? '';
            if (!last || last === after)
                throw new ApiError('incompatible');
            after = last;
        }
        throw new ApiError('capacity_exceeded');
    }
    async mySchedule(termId, signal) {
        const items = [];
        let after = '';
        for (let page = 0; page < 10; page++) {
            const result = await this.http.json('/api/v1/catalog/me/schedule', parseSchedulePage, {
                query: { term_id: termId, after: after || undefined, limit: 100 },
                signal,
            });
            items.push(...result.items);
            if (!result.next)
                return items;
            if (result.next === after)
                throw new ApiError('incompatible');
            after = result.next;
        }
        throw new ApiError('capacity_exceeded');
    }
    reviews(query, signal) {
        return this.http.json('/api/v1/reviews', parseReviewPage, {
            query,
            signal,
            headers: reviewTextHeaders,
            jsonMaxBytes: reviewPageBytes,
        });
    }
    review(id, signal) {
        return this.http.json(`/api/v1/reviews/${segment(id)}`, parseReview, {
            query: { include_appends: true },
            signal,
            headers: reviewTextHeaders,
        });
    }
    statistics(query, signal) {
        return this.http.json('/api/v1/reviews/statistics', parseGenericObj, { query, signal });
    }
    composer(query, signal) {
        return this.http.json('/api/v1/reviews/compose', parseGenericObj, { query, signal });
    }
    overview(signal) {
        return this.http.json('/api/v1/reviews/me/overview', parseGenericObj, { signal });
    }
    myEntries(query, signal) {
        return this.http.json('/api/v1/reviews/me/entries', parseReviewPage, {
            query,
            signal,
            headers: reviewTextHeaders,
            jsonMaxBytes: reviewPageBytes,
        });
    }
    publish(input, key) {
        return this.http.json('/api/v1/reviews', parseResult, { method: 'POST', body: input, key });
    }
    reply(parentId, input, key) {
        return this.http.json(`/api/v1/reviews/${segment(parentId)}/replies`, parseResult, { method: 'POST', body: input, key });
    }
    vote(reviewId, vote, key) {
        return this.http.json(`/api/v1/reviews/${segment(reviewId)}/actions`, parseGenericObj, {
            method: 'POST',
            body: { action: 'vote', vote },
            key,
        });
    }
}
//# sourceMappingURL=academic.js.map