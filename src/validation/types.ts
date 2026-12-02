import type { MediaTypeDefinition, OperationDefinition, ResponseDefinition } from '../openapi/types.js';
import type { ResponseLookup } from '../resolver/types.js';

/** An actual API response to check against the contract. */
export interface ActualResponse extends ResponseLookup {
  /**
   * The response body, already parsed, such as the result of JSON.parse.
   * Leave it out when the response has no body.
   */
  readonly body?: unknown;
}

/** The kinds of difference ContractLens finds between a response and the contract. */
export type MismatchKind =
  // About the response as a whole.
  | 'path-not-found'
  | 'method-not-documented'
  | 'status-not-documented'
  | 'content-type-not-documented'
  | 'content-type-ambiguous'
  | 'missing-body'
  | 'unexpected-body'
  // About values inside the body.
  | 'missing-property'
  | 'unexpected-property'
  | 'wrong-type'
  | 'invalid-value'
  | 'invalid-format'
  | 'constraint'
  | 'no-matching-schema';

/** One difference between a response and the contract. */
export interface Mismatch {
  readonly kind: MismatchKind;
  /**
   * Where in the body the difference is, as the keys and array positions
   * that lead to it, such as ["doctors", 0, "id"]. Empty when it concerns
   * the whole body, or the response itself, such as an undocumented status code.
   */
  readonly path: readonly (string | number)[];
  /** What the contract expects, such as "integer". */
  readonly expected: string;
  /** What the response contains, such as `string "42"` or "missing". */
  readonly received: string;
  /** The difference, explained in a sentence or two. */
  readonly message: string;
}

/** The result of validateResponse. */
export interface ValidationResult {
  /** True when the response matches the contract. */
  readonly valid: boolean;
  /** The documented operation the request matched, when there is one. */
  readonly operation?: OperationDefinition;
  /** The documented response for the status code, when there is one. */
  readonly response?: ResponseDefinition;
  /** The documented format of the body, when one applies. */
  readonly mediaType?: MediaTypeDefinition;
  /** Every difference found, in the order of the response body. Empty when the response is valid. */
  readonly mismatches: readonly Mismatch[];
}
