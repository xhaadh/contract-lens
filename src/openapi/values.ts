/** A parsed JSON or YAML object, such as { "title": "Doctor API" }. */
export type JsonObject = { readonly [key: string]: unknown };

/**
 * Checks whether a value is a plain object. Arrays and null don't count,
 * even though `typeof` reports "object" for them too.
 */
export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Describes a value for error messages, such as `the string "abc"`,
 * `the number 3` or `an array`.
 */
export function describeValue(value: unknown): string {
  if (value === undefined) {
    return 'nothing';
  }
  if (value === null) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return 'an array';
  }
  if (typeof value === 'string') {
    const shown = value.length > 40 ? `${value.slice(0, 37)}...` : value;
    return `the string ${JSON.stringify(shown)}`;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return `the ${typeof value} ${String(value)}`;
  }
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`;
}
