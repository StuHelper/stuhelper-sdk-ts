export type IdGenerator = () => string;
export declare function setIdGenerator(generator: IdGenerator): void;
export declare function createIdempotencyKey(): string;
/**
 * Copy a JSON-compatible value so a retry never observes later form edits.
 */
export declare function snapshot<T>(value: T): T;
/**
 * One write whose outcome may be unknown. After a lost response the original
 * body and idempotency key are kept, and only that request may be sent again.
 * A known success or rejection releases it, so the next write gets a new key.
 */
export declare class Mutation {
    private pending?;
    get uncertain(): boolean;
    /**
     * Send a new write. `signature` names the target (for example method and
     * path); a different write while an outcome is unknown is refused.
     */
    run<B, R>(signature: string, body: B, send: (body: B, key: string) => Promise<R>): Promise<R>;
    /** Resend the write whose outcome is unknown, with its original body and key. */
    retry(): Promise<unknown>;
    private settle;
    /** Abandon a pending retry only when leaving the workflow or clearing the account. */
    reset(): void;
}
//# sourceMappingURL=mutation.d.ts.map