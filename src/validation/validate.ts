/**
 * Checks an actual API response against the contract.
 */
import { InvalidOpenApiDocumentError } from '../openapi/errors.js';
import type { DocumentLocation } from '../openapi/location.js';
import type { MediaTypeDefinition, OpenApiDocument, OperationDefinition, ResponseDefinition } from '../openapi/types.js';
import { describeValue } from '../openapi/values.js';
import { isJsonMediaType } from '../resolver/media-type.js';
import { resolveResponse } from '../resolver/resolve.js';
import type { ResolvedResponse, ResolveFailure, ResponseLookup } from '../resolver/types.js';
import { compileSchema, validatorFor } from './compiler.js';
import { describeData, joinWithOr } from './describe.js';
import { findBodyMismatches } from './mismatches.js';
import { checkSeverities, rateMismatches } from './severity.js';
import type { ActualResponse, Mismatch, UnratedMismatch, ValidateOptions, ValidationResult } from './types.js';

/**
 * Checks an actual API response against the contract: that the contract
 * documents the request, the status code and the content type, and that
 * the body matches the documented schema.
 *
 * @throws {TypeError | RangeError} If `actual` or `options` is invalid, such as a status code of 42.
 * @throws {InvalidOpenApiDocumentError} If a schema in the contract can't be used to check responses.
 */
export function validateResponse(
  document: OpenApiDocument,
  actual: ActualResponse,
  options: ValidateOptions = {},
): ValidationResult {
  checkSeverities(options.severities);
  checkExpectedStatus(options.expectedStatus);
  checkBodyFields(actual);
  const resolution = resolveResponse(document, actual);
  const checked = describeActual(actual);
  const statusMismatches = expectedStatusMismatches(actual.status, options.expectedStatus);

  if (!resolution.ok) {
    const mismatches = rateMismatches([...statusMismatches, resolutionMismatch(resolution, actual)], options.severities);
    return { valid: hasNoErrors(mismatches), actual: checked, ...contextOf(resolution), mismatches };
  }
  const body = readBody(actual, resolution.mediaType);
  const bodyMismatches = body.ok ? checkBody(document, resolution, body.value) : [body.mismatch];
  const mismatches = rateMismatches([...statusMismatches, ...bodyMismatches], options.severities);
  const { operation, response, mediaType } = resolution;
  return {
    valid: hasNoErrors(mismatches),
    actual: checked,
    operation,
    response,
    ...(mediaType === undefined ? {} : { mediaType }),
    mismatches,
  };
}

function checkExpectedStatus(expected: unknown): void {
  if (expected === undefined) {
    return;
  }
  const statuses: unknown[] = Array.isArray(expected) ? expected : [expected];
  if (statuses.length === 0 || !statuses.every(isStatusCode)) {
    throw new TypeError(
      `Expected "expectedStatus" to be an HTTP status code such as 200, or a list of them, but got ${describeValue(expected)}.`,
    );
  }
}

function isStatusCode(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
}

function checkBodyFields(actual: ActualResponse): void {
  if (actual.bodyText === undefined) {
    return;
  }
  if (typeof actual.bodyText !== 'string') {
    throw new TypeError(`Expected "bodyText" to be a string, but got ${describeValue(actual.bodyText)}.`);
  }
  if (actual.body !== undefined) {
    throw new TypeError('Give the body either as "body" or as "bodyText", not both.');
  }
}

function expectedStatusMismatches(status: number, expected: ValidateOptions['expectedStatus']): UnratedMismatch[] {
  if (expected === undefined) {
    return [];
  }
  const statuses = typeof expected === 'number' ? [expected] : expected;
  if (statuses.includes(status)) {
    return [];
  }
  const list = joinWithOr(statuses.map(String));
  return [
    {
      kind: 'unexpected-status',
      path: [],
      expected: list,
      received: String(status),
      message: `Expected status ${list}, but the response has status ${status}.`,
    },
  ];
}

/** The body to check: as given, or read from bodyText. */
function readBody(
  actual: ActualResponse,
  mediaType: MediaTypeDefinition | undefined,
): { ok: true; value: unknown } | { ok: false; mismatch: UnratedMismatch } {
  if (actual.bodyText === undefined) {
    return { ok: true, value: actual.body };
  }
  // Text read from a file may start with an invisible "byte order mark", which JSON.parse rejects.
  const text = actual.bodyText.replace(/^﻿/, '');
  if (text.trim() === '') {
    return { ok: true, value: undefined };
  }
  // Parse JSON when the response says it's JSON, or says nothing and the contract expects JSON.
  const contentType = actual.contentType?.trim() || mediaType?.mediaType;
  if (mediaType === undefined || contentType === undefined || !isJsonMediaType(contentType)) {
    return { ok: true, value: text };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch (error) {
    const reason = error instanceof Error ? error.message.replace(/\.$/, '') : String(error);
    const shown = text.length > 40 ? `${text.slice(0, 37)}...` : text;
    return {
      ok: false,
      mismatch: {
        kind: 'invalid-json',
        path: [],
        expected: 'valid JSON',
        received: `text ${JSON.stringify(shown)}`,
        message: `The body should be JSON, but it isn't valid JSON: ${reason}.`,
      },
    };
  }
}

function hasNoErrors(mismatches: readonly Mismatch[]): boolean {
  return !mismatches.some((mismatch) => mismatch.severity === 'error');
}

/** The checked response without its body, so results stay small and describe what was checked. */
function describeActual({ method, path, status, contentType }: ActualResponse): ResponseLookup {
  return { method, path, status, ...(contentType === undefined ? {} : { contentType }) };
}

function checkBody(document: OpenApiDocument, resolved: ResolvedResponse, body: unknown): UnratedMismatch[] {
  const { mediaType } = resolved;
  if (mediaType === undefined) {
    if (body === undefined) {
      return [];
    }
    return [
      {
        kind: 'unexpected-body',
        path: [],
        expected: 'no body',
        received: describeData(body),
        message: 'The contract documents no body for this response, but the response has one.',
      },
    ];
  }
  if (mediaType.schema === undefined) {
    // The contract doesn't describe the body, so there is nothing to check it against.
    return [];
  }
  if (body === undefined) {
    return [
      {
        kind: 'missing-body',
        path: [],
        expected: `a ${mediaType.mediaType} body`,
        received: 'no body',
        message: 'The contract documents a body for this response, but the response has none.',
      },
    ];
  }

  const validator = validatorFor(document);
  let validate;
  try {
    validate = compileSchema(validator, mediaType.schema);
  } catch (error) {
    // For example, a keyword with a value of the wrong type, such as minLength: "3".
    const reason = error instanceof Error ? error.message : String(error);
    const message = `This schema can't be used to check responses: ${reason}`;
    throw new InvalidOpenApiDocumentError([{ location: schemaLocation(resolved), message }], document.source);
  }
  return findBodyMismatches(validator, validate, body);
}

/** Turns "nothing in the contract applies" into a mismatch with expected and received values. */
function resolutionMismatch(failure: ResolveFailure, actual: ActualResponse): UnratedMismatch {
  const base = { kind: failure.reason, path: [], message: failure.message };
  switch (failure.reason) {
    case 'path-not-found':
      return { ...base, expected: 'a path in the contract', received: actual.path };
    case 'method-not-documented':
      return {
        ...base,
        expected: joinWithOr(failure.documentedMethods.map((method) => method.toUpperCase())),
        received: actual.method.toUpperCase(),
      };
    case 'status-not-documented':
      return {
        ...base,
        expected: joinWithOr(failure.operation.responses.map((response) => response.statusCode)) || 'a documented response',
        received: String(actual.status),
      };
    case 'content-type-not-documented':
    case 'content-type-ambiguous':
      return {
        ...base,
        expected: joinWithOr(failure.response.content.map((definition) => definition.mediaType)) || 'no body',
        received: actual.contentType?.trim() || 'no content type',
      };
  }
}

/** The operation and response that were found before resolving failed, if any. */
function contextOf(failure: ResolveFailure): { operation?: OperationDefinition; response?: ResponseDefinition } {
  return {
    ...('operation' in failure ? { operation: failure.operation } : {}),
    ...('response' in failure ? { response: failure.response } : {}),
  };
}

/** Where the response's schema is, for error messages. A response that is a $ref is described by where it's used. */
function schemaLocation({ operation, response, mediaType }: ResolvedResponse): DocumentLocation {
  return [
    'paths',
    operation.path,
    operation.method,
    'responses',
    response.statusCode,
    'content',
    mediaType?.mediaType ?? '',
    'schema',
  ];
}
