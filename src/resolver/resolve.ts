/**
 * Finds the part of a contract that applies to an actual API response.
 */
import type { OpenApiDocument, OperationDefinition, ResponseDefinition } from '../openapi/types.js';
import { describeValue } from '../openapi/values.js';
import { matchMediaType, pickDefaultMediaType } from './media-type.js';
import { findRoute } from './routes.js';
import type { ResolvedResponse, ResolveResult, ResponseLookup } from './types.js';

/** Text that starts like a full URL, such as "https://". */
const URL_WITH_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * Finds the part of the contract that applies to an actual API response:
 * the operation, the documented response for the status code, and the
 * media type whose schema the body must match.
 *
 * When nothing in the contract applies, the result's `reason` and `message`
 * explain why, for example because the status code isn't documented.
 *
 * @throws {TypeError | RangeError} If the lookup itself is invalid, such as a status code of 42.
 */
export function resolveResponse(document: OpenApiDocument, lookup: ResponseLookup): ResolveResult {
  checkLookup(lookup);
  const path = withoutQuery(lookup.path);

  const match = findRoute(document, path);
  if (match === undefined) {
    return { ok: false, reason: 'path-not-found', message: pathNotFoundMessage(document, path) };
  }

  const { route, pathParameters } = match;
  const operation = route.operations.find((candidate) => candidate.method === lookup.method.toLowerCase());
  if (operation === undefined) {
    const documentedMethods = route.operations.map((candidate) => candidate.method);
    return {
      ok: false,
      reason: 'method-not-documented',
      path: route.template.path,
      documentedMethods,
      message:
        `The contract documents ${route.template.path}, but not for ${lookup.method.toUpperCase()}. ` +
        `Documented methods: ${documentedMethods.map((method) => method.toUpperCase()).join(', ')}.`,
    };
  }

  const response = findResponse(operation.responses, lookup.status);
  if (response === undefined) {
    return { ok: false, reason: 'status-not-documented', operation, message: statusMessage(operation, lookup.status) };
  }

  // An empty Content-Type header tells us nothing, so treat it like a missing one.
  const contentType = lookup.contentType?.trim() || undefined;
  return resolveMediaType({ ok: true, operation, pathParameters, response }, contentType);
}

/**
 * Finds the response for a status code. An exact code such as "404" comes
 * first, then a range such as "4XX", then "default".
 */
function findResponse(responses: readonly ResponseDefinition[], status: number): ResponseDefinition | undefined {
  const code = String(status);
  const range = `${code.charAt(0)}XX`;
  return (
    responses.find((response) => response.statusCode === code) ??
    responses.find((response) => response.statusCode === range) ??
    responses.find((response) => response.statusCode === 'default')
  );
}

function resolveMediaType(found: ResolvedResponse, contentType: string | undefined): ResolveResult {
  const { operation, response } = found;
  const subject = `The ${response.statusCode} response of ${endpoint(operation)}`;
  const documented = response.content.map((definition) => definition.mediaType).join(', ');

  if (contentType === undefined) {
    if (response.content.length === 0) {
      return found;
    }
    const mediaType = pickDefaultMediaType(response.content);
    if (mediaType === undefined) {
      return {
        ok: false,
        reason: 'content-type-ambiguous',
        operation,
        response,
        message: `${subject} can use several content types: ${documented}. Pass the response's content type to choose one.`,
      };
    }
    return { ...found, mediaType };
  }

  if (response.content.length === 0) {
    return {
      ok: false,
      reason: 'content-type-not-documented',
      operation,
      response,
      message: `${subject} has no documented body, but the response has the content type "${contentType}".`,
    };
  }
  const mediaType = matchMediaType(contentType, response.content);
  if (mediaType === undefined) {
    return {
      ok: false,
      reason: 'content-type-not-documented',
      operation,
      response,
      message: `${subject} doesn't document the content type "${contentType}". Documented: ${documented}.`,
    };
  }
  return { ...found, mediaType };
}

function pathNotFoundMessage(document: OpenApiDocument, path: string): string {
  const message = `The contract has no path that matches "${path}".`;
  // In OpenAPI a trailing slash makes a different path, but it's an easy mistake to make.
  if (path.length > 1 && path.endsWith('/')) {
    const withoutSlash = findRoute(document, path.slice(0, -1));
    if (withoutSlash !== undefined) {
      return `${message} The contract has "${withoutSlash.route.template.path}", without the trailing slash.`;
    }
  }
  return message;
}

function statusMessage(operation: OperationDefinition, status: number): string {
  if (operation.responses.length === 0) {
    return `${endpoint(operation)} doesn't document any responses.`;
  }
  const documented = operation.responses.map((response) => response.statusCode).join(', ');
  return `${endpoint(operation)} doesn't document status ${status}. Documented: ${documented}.`;
}

/** Names an operation for messages, such as "GET /doctors/{doctorId}". */
function endpoint(operation: OperationDefinition): string {
  return `${operation.method.toUpperCase()} ${operation.path}`;
}

/** Removes a query string or fragment, such as "?page=2" or "#top". */
function withoutQuery(path: string): string {
  const end = path.search(/[?#]/);
  return end === -1 ? path : path.slice(0, end);
}

/** Catches mistakes in how resolveResponse is called, with messages that say how to fix them. */
function checkLookup(lookup: ResponseLookup): void {
  const { method, path, status, contentType } = lookup;
  if (typeof method !== 'string' || method.trim() === '') {
    throw new TypeError(`Expected "method" to be an HTTP method such as "GET", but got ${describeValue(method)}.`);
  }
  if (typeof path !== 'string' || !path.startsWith('/')) {
    const hint =
      typeof path === 'string' && URL_WITH_SCHEME.test(path)
        ? ' Use the path relative to the API\'s base URL instead of a full URL.'
        : '';
    throw new TypeError(`Expected "path" to start with "/", such as "/doctors/42", but got ${describeValue(path)}.${hint}`);
  }
  if (typeof status !== 'number') {
    throw new TypeError(`Expected "status" to be a number such as 200, but got ${describeValue(status)}.`);
  }
  if (!Number.isInteger(status) || status < 100 || status > 599) {
    throw new RangeError(`Expected "status" to be an HTTP status code from 100 to 599, but got ${status}.`);
  }
  if (contentType !== undefined && typeof contentType !== 'string') {
    throw new TypeError(
      `Expected "contentType" to be a string such as "application/json", but got ${describeValue(contentType)}.`,
    );
  }
}
