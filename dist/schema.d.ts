export type SchemaSet = Record<string, unknown>;
export declare function parseCalendarDate(value: string): Date | undefined;
export declare function validates(value: unknown, schema: unknown, schemas: SchemaSet, depth?: number): boolean;
export type Validator<T> = (value: unknown) => T;
/** Build a validator for one named component schema or a list of it. */
export declare function schemaOf<T>(schemas: SchemaSet, name: string, list?: boolean): Validator<T>;
export declare const stringList: Validator<string[]>;
/**
 * Strip non-validation documentation metadata from an OpenAPI schema map so Mini Program
 * bundles keep runtime validation compact under the 2 MB main package limit.
 */
export declare function pruneSchemaNode(node: unknown): unknown;
export declare function pruneOpenApiSchemas(schemas: SchemaSet): SchemaSet;
//# sourceMappingURL=schema.d.ts.map