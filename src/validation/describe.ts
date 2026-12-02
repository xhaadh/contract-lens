/**
 * Describes schemas and values in mismatch messages, such as "integer or
 * null" or `string "42"`.
 */
import { resolveReference } from '../openapi/references.js';
import { isJsonObject, type JsonObject } from '../openapi/values.js';
import { SCHEMA_STORE_ID } from './convert-schema.js';

/** Describes a value from a response body, such as `string "42"` or "array with 3 items". */
export function describeData(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `array with ${count(value.length, 'item')}`;
  }
  switch (typeof value) {
    case 'string':
      return `string ${JSON.stringify(value.length > 40 ? `${value.slice(0, 37)}...` : value)}`;
    case 'number':
    case 'boolean':
      return `${typeof value} ${String(value)}`;
    case 'object':
      return 'object';
    default:
      return typeof value;
  }
}

/**
 * Describes what a converted schema expects, such as "string" or "integer
 * or null". Returns undefined when that can't be said in a few words.
 */
export function describeSchema(schema: unknown, store: JsonObject, depth = 0): string | undefined {
  if (schema === true) {
    return 'any value';
  }
  if (!isJsonObject(schema) || depth > 10) {
    return undefined;
  }
  if (isNullWrapper(schema)) {
    const inner = describeSchema(schema.else, store, depth + 1);
    return inner === undefined ? undefined : `${inner} or null`;
  }
  const types = Array.isArray(schema.type) ? schema.type.map(String) : typeof schema.type === 'string' ? [schema.type] : [];
  if (types.length > 0) {
    return joinWithOr(types);
  }
  if (Array.isArray(schema.enum)) {
    return `one of ${describeValues(schema.enum)}`;
  }
  if (Object.hasOwn(schema, 'const')) {
    return JSON.stringify(schema.const);
  }
  if (typeof schema.$ref === 'string' && schema.$ref.startsWith(SCHEMA_STORE_ID)) {
    const target = resolveReference(store, schema.$ref.slice(SCHEMA_STORE_ID.length));
    return target.ok ? describeSchema(target.value, store, depth + 1) : undefined;
  }
  if (Array.isArray(schema.allOf)) {
    return schema.allOf.map((part: unknown) => describeSchema(part, store, depth + 1)).find(Boolean);
  }
  return undefined;
}

/**
 * Recognizes the wrapper that lets an OpenAPI 3.0 schema accept null:
 * { if: { type: "null" }, else: <schema> }.
 */
function isNullWrapper(schema: JsonObject): boolean {
  const condition = schema.if;
  return (
    Object.keys(schema).length === 2 &&
    Object.hasOwn(schema, 'else') &&
    isJsonObject(condition) &&
    Object.keys(condition).length === 1 &&
    condition.type === 'null'
  );
}

/** Lists values for a message, such as `"active", "retired"`. Long lists are shortened. */
export function describeValues(values: readonly unknown[]): string {
  const shown = values.slice(0, 10).map((value) => JSON.stringify(value));
  const hidden = values.length - shown.length;
  return hidden > 0 ? `${shown.join(', ')} and ${hidden} more` : shown.join(', ');
}

/** Joins words with commas and "or", such as "GET, POST or PUT". */
export function joinWithOr(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} or ${String(items.at(-1))}`;
}

/** Writes an amount with a noun, such as "1 item" or "3 items". */
export function count(amount: number, singular: string, plural = `${singular}s`): string {
  return `${amount} ${amount === 1 ? singular : plural}`;
}
