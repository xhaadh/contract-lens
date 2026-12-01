/**
 * Helpers for $ref references, such as { "$ref": "#/components/schemas/Doctor" }.
 *
 * A reference is a pointer to a definition somewhere else in the document,
 * so the definition can be written once and reused. The part after "#" is a
 * "JSON Pointer": the keys to follow from the top of the document, separated
 * by "/".
 */
import { formatLocation, type DocumentLocation } from './location.js';
import { describeValue, isJsonObject } from './values.js';

/** The result of looking up one reference. */
export type ReferenceResult =
  | { readonly ok: true; readonly value: unknown; readonly location: DocumentLocation }
  | { readonly ok: false; readonly message: string };

/** The result of following references. On failure, `location` is the $ref that failed. */
export type FollowResult =
  | { readonly ok: true; readonly value: unknown; readonly location: DocumentLocation }
  | { readonly ok: false; readonly message: string; readonly location: DocumentLocation };

/** A position in an array, such as "0" or "12", without leading zeros. */
const ARRAY_INDEX = /^(0|[1-9]\d*)$/;

/**
 * Splits a reference such as "#/components/schemas/Doctor" into the keys it
 * points through: ["components", "schemas", "Doctor"].
 *
 * Returns undefined if the reference isn't a JSON Pointer into this document.
 */
export function parseLocalReference(ref: string): string[] | undefined {
  if (!ref.startsWith('#/')) {
    return undefined;
  }
  let pointer: string;
  try {
    // References may percent-encode characters, such as %7B for "{".
    pointer = decodeURIComponent(ref.slice(2));
  } catch {
    return undefined;
  }
  // Inside a key, JSON Pointer writes "/" as "~1" and "~" as "~0".
  return pointer.split('/').map((key) => key.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** Finds the value that a reference points to. */
export function resolveReference(document: unknown, ref: string): ReferenceResult {
  if (!ref.startsWith('#')) {
    return {
      ok: false,
      message:
        `References to other files or URLs, such as "${ref}", are not supported yet. ` +
        'Combine the files into a single document first.',
    };
  }
  const keys = parseLocalReference(ref);
  if (keys === undefined) {
    return {
      ok: false,
      message: `Invalid reference "${ref}". References must point inside this document, such as "#/components/schemas/Doctor".`,
    };
  }

  let current: unknown = document;
  const location: (string | number)[] = [];
  for (const key of keys) {
    if (Array.isArray(current) && ARRAY_INDEX.test(key) && Number(key) < current.length) {
      current = current[Number(key)];
      location.push(Number(key));
    } else if (isJsonObject(current) && Object.hasOwn(current, key)) {
      current = current[key];
      location.push(key);
    } else {
      const parent = location.length === 0 ? 'the document' : formatLocation(location);
      return { ok: false, message: `Reference "${ref}" can't be resolved, because ${parent} has no "${key}".` };
    }
  }
  return { ok: true, value: current, location };
}

/**
 * If `value` is a reference, follows it to the definition it points to.
 * A reference can point to another reference, so this follows the chain to
 * the end. Values that aren't references are returned unchanged.
 */
export function followReferences(document: unknown, value: unknown, location: DocumentLocation): FollowResult {
  const seen = new Set<string>();
  let current = value;
  let currentLocation = location;

  while (isJsonObject(current) && Object.hasOwn(current, '$ref')) {
    const ref = current.$ref;
    const refLocation = [...currentLocation, '$ref'];
    if (typeof ref !== 'string') {
      return {
        ok: false,
        location: refLocation,
        message: `Expected a reference such as "#/components/responses/NotFound", but found ${describeValue(ref)}.`,
      };
    }
    if (seen.has(ref)) {
      return {
        ok: false,
        location: refLocation,
        message: `Reference "${ref}" is part of a loop that never reaches a definition.`,
      };
    }
    seen.add(ref);

    const result = resolveReference(document, ref);
    if (!result.ok) {
      return { ok: false, location: refLocation, message: result.message };
    }
    current = result.value;
    currentLocation = result.location;
  }
  return { ok: true, value: current, location: currentLocation };
}
