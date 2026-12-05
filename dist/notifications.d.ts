import { type HttpClient } from './transport/index.js';
export declare const notificationBoxes: readonly ["interaction", "review", "verification", "system"];
export type NotificationBox = (typeof notificationBoxes)[number];
export interface NotificationItem {
    id: string;
    box: NotificationBox;
    title_key: string;
    title_params?: Record<string, unknown>;
    read: boolean;
    created_at: string;
    target?: {
        kind: string;
        id: string;
    };
    [key: string]: unknown;
}
export interface UnreadSummary {
    total: number;
    boxes?: Record<string, number>;
    [key: string]: unknown;
}
export declare class NotificationsClient {
    private readonly http;
    constructor(http: HttpClient);
    list(box?: NotificationBox, cursor?: string, signal?: AbortSignal): Promise<{
        items: NotificationItem[];
        next: string;
    }>;
    summary(signal?: AbortSignal): Promise<UnreadSummary>;
    read(id: string, signal?: AbortSignal): Promise<UnreadSummary>;
    readAll(box?: NotificationBox, signal?: AbortSignal): Promise<UnreadSummary>;
}
//# sourceMappingURL=notifications.d.ts.map