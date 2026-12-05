import { type HttpClient, type Query } from './transport/index.js';
export declare const dimensions: readonly ["recommendation", "quality", "difficulty", "workload", "grading"];
export type RatingDimension = (typeof dimensions)[number];
export type DirectoryKind = 'course' | 'teacher';
export type DirectorySort = 'hot' | 'recommend' | 'reviews' | 'name';
export interface CatalogObject {
    id: string;
    kind: string;
    name: string;
    code?: string;
    address_id?: string | null;
    school_id?: string;
    department_id?: string;
    department_name?: string;
    [key: string]: unknown;
}
export interface DirectoryItem {
    id: string;
    kind: DirectoryKind;
    name: string;
    code?: string;
    address_id?: string | null;
    department_name?: string;
    category?: string;
    review_count?: number;
    recommend_percent?: number | null;
    heat?: number;
    [key: string]: unknown;
}
export interface DirectoryPage {
    items: DirectoryItem[];
    next?: string;
    total?: number;
    facets?: Record<string, unknown>;
    [key: string]: unknown;
}
export interface Enrollment {
    id: string;
    course_id?: string;
    course_name?: string;
    term_id?: string;
    term_name?: string;
    [key: string]: unknown;
}
export interface ScheduleMeeting {
    weekday: number;
    start_section?: number;
    end_section?: number;
    start_time?: string;
    end_time?: string;
    location?: string;
    weeks?: number[];
    [key: string]: unknown;
}
export interface OwnSchedule {
    id: string;
    course_id?: string;
    course_name: string;
    teacher_names?: string[];
    meetings: ScheduleMeeting[];
    [key: string]: unknown;
}
export interface ReviewView {
    id: string;
    kind: string;
    title?: string;
    body: string;
    created_at?: string;
    updated_at?: string;
    ratings?: Record<string, number>;
    upvotes?: number;
    downvotes?: number;
    appends?: Array<{
        id: string;
        body: string;
        created_at?: string;
    }>;
    reply_preview?: ReviewView[];
    [key: string]: unknown;
}
export interface ReviewPage {
    items: ReviewView[];
    next?: string;
    [key: string]: unknown;
}
export interface ReviewInput {
    kind: string;
    target_id: string;
    title?: string;
    body: string;
    ratings?: Record<string, number>;
    term_id?: string;
    teacher_ids?: string[];
    disclosure?: string;
    grade?: Record<string, unknown>;
    [key: string]: unknown;
}
export interface ReviewResult {
    id: string;
    revision?: number;
    state?: string;
    [key: string]: unknown;
}
/**
 * Platform-neutral academic API client (catalog, timetable, reviews, drafts, votes).
 * Automatically negotiates and decodes review text encoding v1.
 */
export declare class AcademicClient {
    private readonly http;
    constructor(http: HttpClient);
    directory(query: Query & {
        kind: DirectoryKind;
        sort?: DirectorySort;
    }, signal?: AbortSignal): Promise<DirectoryPage>;
    filterOptions(kind: DirectoryKind, schoolId?: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
    object(id: string, signal?: AbortSignal): Promise<CatalogObject>;
    summary(id: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
    recentCourses(signal?: AbortSignal): Promise<Record<string, unknown>>;
    recordRecentCourse(id: string): Promise<Record<string, unknown>>;
    nextClassDay(signal?: AbortSignal): Promise<Record<string, unknown>>;
    myEnrollments(signal?: AbortSignal, projectSports?: boolean): Promise<Enrollment[]>;
    mySchedule(termId: string, signal?: AbortSignal): Promise<OwnSchedule[]>;
    reviews(query: Query, signal?: AbortSignal): Promise<ReviewPage>;
    review(id: string, signal?: AbortSignal): Promise<ReviewView>;
    statistics(query: Query, signal?: AbortSignal): Promise<Record<string, unknown>>;
    composer(query: Query, signal?: AbortSignal): Promise<Record<string, unknown>>;
    overview(signal?: AbortSignal): Promise<Record<string, unknown>>;
    myEntries(query: Query, signal?: AbortSignal): Promise<ReviewPage>;
    publish(input: ReviewInput, key: string): Promise<ReviewResult>;
    reply(parentId: string, input: ReviewInput, key: string): Promise<ReviewResult>;
    vote(reviewId: string, vote: -1 | 0 | 1, key: string): Promise<Record<string, unknown>>;
}
//# sourceMappingURL=academic.d.ts.map