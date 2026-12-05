import { ApiError } from './errors.js';
import { segment } from './transport/index.js';
export const notificationBoxes = ['interaction', 'review', 'verification', 'system'];
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
function parsePage(v) {
    if (!isObj(v) || !Array.isArray(v.items))
        throw new ApiError('incompatible');
    return v;
}
function parseUnread(v) {
    if (!isObj(v) || typeof v.total !== 'number')
        throw new ApiError('incompatible');
    return v;
}
export class NotificationsClient {
    http;
    constructor(http) {
        this.http = http;
    }
    async list(box, cursor = '', signal) {
        const page = await this.http.json('/api/v1/notifications', parsePage, {
            query: { box, cursor: cursor || undefined, limit: 30 },
            signal,
        });
        return { items: page.items, next: page.next_cursor ?? '' };
    }
    summary(signal) {
        return this.http.json('/api/v1/notifications/unread-count', parseUnread, { signal });
    }
    read(id, signal) {
        return this.http.json(`/api/v1/notifications/${segment(id)}/read`, parseUnread, { method: 'POST', signal });
    }
    readAll(box, signal) {
        return this.http.json('/api/v1/notifications/read-all', parseUnread, {
            method: 'POST',
            query: box ? { box } : undefined,
            signal,
        });
    }
}
//# sourceMappingURL=notifications.js.map