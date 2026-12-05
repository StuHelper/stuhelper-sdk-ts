import { type HttpClient } from './transport/index.js';
export interface MaskedIdentity {
    document_type: string;
    name: string;
    document_number: string;
}
export interface VerificationSummary {
    campus_eligibility: boolean;
    teacher_verified: boolean;
    identity_verified: boolean;
    identity_masked?: MaskedIdentity;
    evaluated_at: string;
    revision: number;
    next_evaluation_at?: string | null;
}
export interface VerificationSchool {
    id: string;
    name: string;
    enabled: boolean;
    methods: string[];
    notice_version: string;
    email_domain?: string;
    [key: string]: unknown;
}
export interface VerificationCredential {
    id: string;
    school_id: string;
    method: string;
    stage: string;
    kind: string;
    state: string;
    student_display: string;
    revision: number;
    verified_at: string;
    expires_at?: string | null;
}
export interface VerificationApplication {
    id: string;
    school_id: string;
    method: string;
    stage: string;
    kind: string;
    state: string;
    revision: number;
    created_at: string;
    updated_at: string;
    expires_at: string;
    result_code: string;
    review_note?: string;
    [key: string]: unknown;
}
export declare class VerificationClient {
    private readonly http;
    constructor(http: HttpClient);
    summary(signal?: AbortSignal): Promise<VerificationSummary>;
    schools(signal?: AbortSignal): Promise<VerificationSchool[]>;
    credentials(signal?: AbortSignal): Promise<VerificationCredential[]>;
    applications(signal?: AbortSignal): Promise<VerificationApplication[]>;
    cancelApplication(id: string, key: string): Promise<VerificationApplication>;
}
//# sourceMappingURL=verification.d.ts.map