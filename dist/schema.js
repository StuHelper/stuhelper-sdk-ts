import { ApiError } from './errors.js';
const maxDepth = 24;
const maxItems = 1000;
const dateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const uriPattern = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^\s]+$/;
export function parseCalendarDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
        return undefined;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : undefined;
}
function isValidUri(value) {
    if (/\s/.test(value))
        return false;
    if (typeof URL !== 'undefined' && typeof URL.canParse === 'function') {
        return URL.canParse(value);
    }
    return uriPattern.test(value);
}
function record(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function validString(value, schema) {
    const length = [...value].length;
    if (typeof schema.maxLength === 'number' && length > schema.maxLength)
        return false;
    if (typeof schema.minLength === 'number' && length < schema.minLength)
        return false;
    if (schema.format === 'uri' && !isValidUri(value))
        return false;
    if (schema.format === 'date' && !parseCalendarDate(value))
        return false;
    if (schema.format === 'date-time')
        return dateTime.test(value) && Number.isFinite(Date.parse(value));
    if (typeof schema.pattern === 'string') {
        try {
            return new RegExp(schema.pattern, 'u').test(value);
        }
        catch {
            return false;
        }
    }
    return true;
}
function validNumber(value, schema) {
    if (!Number.isFinite(value))
        return false;
    if (schema.type === 'integer' && !Number.isSafeInteger(value))
        return false;
    const { minimum, maximum } = schema;
    if (typeof minimum === 'number' && (schema.exclusiveMinimum === true ? value <= minimum : value < minimum))
        return false;
    if (typeof maximum === 'number' && (schema.exclusiveMaximum === true ? value >= maximum : value > maximum))
        return false;
    return true;
}
export function validates(value, schema, schemas, depth = 0) {
    if (!record(schema) || depth > maxDepth)
        return false;
    if (typeof schema.$ref === 'string') {
        if (value === null && schema.nullable === true)
            return true;
        const target = schemas[schema.$ref.split('/').at(-1) ?? ''];
        return validates(value, target, schemas, depth + 1);
    }
    if (value === null)
        return schema.nullable === true;
    if (Array.isArray(schema.enum) && !schema.enum.includes(value))
        return false;
    if (Array.isArray(schema.allOf) && !schema.allOf.every((part) => validates(value, part, schemas, depth + 1)))
        return false;
    if (Array.isArray(schema.anyOf) && !schema.anyOf.some((part) => validates(value, part, schemas, depth + 1)))
        return false;
    if (Array.isArray(schema.oneOf) && schema.oneOf.filter((part) => validates(value, part, schemas, depth + 1)).length !== 1)
        return false;
    if (schema.type === undefined && (schema.allOf || schema.anyOf || schema.oneOf))
        return true;
    const type = schema.type ?? (record(value) && (schema.properties !== undefined || schema.required !== undefined) ? 'object' : undefined);
    switch (type) {
        case 'string':
            return typeof value === 'string' && validString(value, schema);
        case 'boolean':
            return typeof value === 'boolean';
        case 'integer':
        case 'number':
            return typeof value === 'number' && validNumber(value, schema);
        case 'array': {
            if (!Array.isArray(value) || value.length > maxItems)
                return false;
            if (typeof schema.minItems === 'number' && value.length < schema.minItems)
                return false;
            if (typeof schema.maxItems === 'number' && value.length > schema.maxItems)
                return false;
            return value.every((item) => validates(item, schema.items, schemas, depth + 1));
        }
        case 'object': {
            if (!record(value))
                return false;
            const keys = Object.keys(value);
            if (keys.length > maxItems)
                return false;
            if (typeof schema.minProperties === 'number' && keys.length < schema.minProperties)
                return false;
            if (typeof schema.maxProperties === 'number' && keys.length > schema.maxProperties)
                return false;
            if (schema.properties !== undefined && !record(schema.properties))
                return false;
            const properties = record(schema.properties) ? schema.properties : {};
            if (Array.isArray(schema.required) && schema.required.some((key) => typeof key !== 'string' || !(key in value)))
                return false;
            return keys.every((key) => {
                if (key in properties)
                    return validates(value[key], properties[key], schemas, depth + 1);
                if (record(schema.additionalProperties))
                    return validates(value[key], schema.additionalProperties, schemas, depth + 1);
                return schema.additionalProperties !== false;
            });
        }
        default:
            return false;
    }
}
/** Build a validator for one named component schema or a list of it. */
export function schemaOf(schemas, name, list = false) {
    const target = schemas[name];
    if (!record(target))
        throw new Error(`Unknown contract schema: ${name}`);
    const shape = list ? { type: 'array', items: target } : target;
    return (value) => {
        if (!validates(value, shape, schemas))
            throw new ApiError('incompatible');
        return value;
    };
}
export const stringList = (value) => {
    if (!Array.isArray(value) || value.length > maxItems || !value.every((item) => typeof item === 'string'))
        throw new ApiError('incompatible');
    return value;
};
const docOnlyKeys = new Set(['description', 'example', 'examples', 'summary', 'title', 'externalDocs', 'deprecated']);
/**
 * Strip non-validation documentation metadata from an OpenAPI schema map so Mini Program
 * bundles keep runtime validation compact under the 2 MB main package limit.
 */
export function pruneSchemaNode(node) {
    if (Array.isArray(node))
        return node.map(pruneSchemaNode);
    if (!record(node))
        return node;
    const out = {};
    for (const [key, value] of Object.entries(node)) {
        if (docOnlyKeys.has(key))
            continue;
        out[key] = pruneSchemaNode(value);
    }
    return out;
}
export function pruneOpenApiSchemas(schemas) {
    return pruneSchemaNode(schemas);
}
//# sourceMappingURL=schema.js.map