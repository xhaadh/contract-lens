import type { MediaTypeDefinition, OperationDefinition, ResponseDefinition } from '../openapi/types.js';
import type { ResponseLookup } from '../resolver/types.js';

/** An actual API response to check against the contract. */
export interface ActualResponse extends ResponseLookup {
  /**
   * The response body, already parsed, such as the result of JSON.parse.
   * Leave it out when the response has no body.
   */
  readonly body?: unknown;
  /**
   * The response body as text, instead of `body`. ContractLens parses it as
   * JSON when the content type is JSON, and reports it if it isn't valid JSON.
   */
  readonly bodyText?: string;
}

/** The kinds of difference ContractLens finds between a response and the contract. */
export type MismatchKind =
  // About the response as a whole.
  | 'path-not-found'
  | 'method-not-documented'
  | 'status-not-documented'
  | 'unexpected-status'
  | 'content-type-not-documented'
  | 'content-type-ambiguous'
  | 'missing-body'
  | 'unexpected-body'
  | 'invalid-json'
  // About values inside the body.
  | 'missing-property'
  | 'unexpected-property'
  | 'wrong-type'
  | 'invalid-value'
  | 'invalid-format'
  | 'constraint'
  | 'no-matching-schema';

/**
 * How serious a mismatch is. Errors can break a client, such as a missing
 * property. Warnings usually don't, such as an extra property. Only errors
 * make a check fail.
 */
export type Severity = 'error' | 'warning';

/** A severity, or "off" to leave a kind of mismatch out completely. */
export type SeveritySetting = Severity | 'off';

/** One difference between a response and the contract. */
export interface Mismatch {
  readonly kind: MismatchKind;
  readonly severity: Severity;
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

/** A mismatch before its severity is decided. */
export type UnratedMismatch = Omit<Mismatch, 'severity'>;

/** Options for validateResponse. */
export interface ValidateOptions {
  /**
   * Changes how serious some kinds of mismatch are, such as
   * { "unexpected-property": "error" }. Use "off" to leave a kind out.
   * Kinds that aren't listed keep their default severity.
   */
  readonly severities?: Readonly<Partial<Record<MismatchKind, SeveritySetting>>>;
  /**
   * The status code the response should have, such as 200, or a list of
   * acceptable ones. Any other status is reported as unexpected, even when
   * the contract documents it.
   */
  readonly expectedStatus?: number | readonly number[];
}

/** The result of validateResponse. */
export interface ValidationResult {
  /** True when no mismatch is an error. Warnings don't make a response invalid. */
  readonly valid: boolean;
  /** The response that was checked: its method, path, status code and content type. */
  readonly actual: ResponseLookup;
  /** The documented operation the request matched, when there is one. */
  readonly operation?: OperationDefinition;
  /** The documented response for the status code, when there is one. */
  readonly response?: ResponseDefinition;
  /** The documented format of the body, when one applies. */
  readonly mediaType?: MediaTypeDefinition;
  /** Every difference found, in the order of the response body. Empty when the response matches exactly. */
  readonly mismatches: readonly Mismatch[];
}
