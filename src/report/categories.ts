import type { MismatchKind } from '../validation/types.js';

/** A short name for each kind of mismatch, used to label and group them in reports. */
export const MISMATCH_CATEGORIES: Readonly<Record<MismatchKind, string>> = Object.freeze({
  'path-not-found': 'Undocumented path',
  'method-not-documented': 'Undocumented method',
  'status-not-documented': 'Undocumented status code',
  'unexpected-status': 'Unexpected status code',
  'content-type-not-documented': 'Undocumented content type',
  'content-type-ambiguous': 'Unclear content type',
  'missing-body': 'Missing body',
  'unexpected-body': 'Unexpected body',
  'invalid-json': 'Invalid JSON',
  'missing-property': 'Missing property',
  'unexpected-property': 'Unexpected property',
  'wrong-type': 'Wrong type',
  'invalid-value': 'Invalid value',
  'invalid-format': 'Invalid format',
  constraint: 'Constraint not met',
  'no-matching-schema': 'No matching schema',
});

/** Kinds of mismatch that concern the response as a whole, rather than a value in its body. */
const RESPONSE_KINDS: ReadonlySet<MismatchKind> = new Set<MismatchKind>([
  'path-not-found',
  'method-not-documented',
  'status-not-documented',
  'unexpected-status',
  'content-type-not-documented',
  'content-type-ambiguous',
  'missing-body',
  'unexpected-body',
  'invalid-json',
]);

/** True for mismatches about a value in the body, which have a field to show. */
export function concernsBody(kind: MismatchKind): boolean {
  return !RESPONSE_KINDS.has(kind);
}
