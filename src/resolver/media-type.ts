/**
 * Matching a response's Content-Type header against the media types a
 * contract documents, such as "application/json" or "image/*".
 */
import type { MediaTypeDefinition } from '../openapi/types.js';

/** A media type's main type and subtype, such as "application" and "json". */
interface MediaTypeName {
  readonly type: string;
  readonly subtype: string;
}

/**
 * Reads a media type such as "Application/JSON; charset=utf-8". Letter case
 * and parameters such as charset are ignored. Returns undefined if the
 * value isn't a media type.
 */
export function parseMediaType(value: string): MediaTypeName | undefined {
  const essence = value.split(';', 1)[0] ?? '';
  const [type, subtype, ...rest] = essence.toLowerCase().split('/').map((part) => part.trim());
  if (!type || !subtype || rest.length > 0) {
    return undefined;
  }
  return { type, subtype };
}

/**
 * Finds the documented media type that best matches an actual content type.
 * An exact match such as "image/png" beats "image/*", which beats "*\/*".
 */
export function matchMediaType(
  contentType: string,
  definitions: readonly MediaTypeDefinition[],
): MediaTypeDefinition | undefined {
  const actual = parseMediaType(contentType);
  if (actual === undefined) {
    return undefined;
  }
  let best: MediaTypeDefinition | undefined;
  let bestScore = 0;
  for (const definition of definitions) {
    const score = matchScore(parseMediaType(definition.mediaType), actual);
    if (score > bestScore) {
      best = definition;
      bestScore = score;
    }
  }
  return best;
}

/** 3 for an exact match, 2 for "type/*", 1 for "*\/*", 0 for no match. */
function matchScore(range: MediaTypeName | undefined, actual: MediaTypeName): number {
  if (range === undefined) {
    return 0;
  }
  if (range.type === '*' && range.subtype === '*') {
    return 1;
  }
  if (range.type !== actual.type) {
    return 0;
  }
  if (range.subtype === '*') {
    return 2;
  }
  return range.subtype === actual.subtype ? 3 : 0;
}

/**
 * Picks a media type when the actual content type isn't known: the only
 * documented one, or else the only JSON one, because ContractLens checks
 * JSON bodies. Returns undefined when the choice would be a guess.
 */
export function pickDefaultMediaType(definitions: readonly MediaTypeDefinition[]): MediaTypeDefinition | undefined {
  if (definitions.length === 1) {
    return definitions[0];
  }
  const json = definitions.filter((definition) => isJsonMediaType(definition.mediaType));
  return json.length === 1 ? json[0] : undefined;
}

/** True for "application/json" and JSON-based types such as "application/problem+json". */
export function isJsonMediaType(mediaType: string): boolean {
  const name = parseMediaType(mediaType);
  return name !== undefined && (name.subtype === 'json' || name.subtype.endsWith('+json'));
}
