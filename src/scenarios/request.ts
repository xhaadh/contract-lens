/**
 * Builds the HTTP request for a scenario: its URL, headers and body.
 */
import { Buffer } from 'node:buffer';
import type { Authentication, ParameterValue, RunConfig, Scenario } from './types.js';

/** A request, ready to send. */
export interface PreparedRequest {
  /** The HTTP method, in capitals. */
  readonly method: string;
  /** The path and query string, relative to the base URL, without secrets. Used for checking and for reports. */
  readonly path: string;
  /** The URL that is sent. It may contain an API key. */
  readonly url: URL;
  /** The URL without secrets, for reports. */
  readonly displayUrl: string;
  readonly headers: Headers;
  readonly body?: string;
}

/** A path parameter such as {doctorId}. */
const PATH_PARAMETER = /\{([^{}]+)\}/g;

export function prepareRequest(config: RunConfig, scenario: Scenario): PreparedRequest {
  const path = fillPathParameters(scenario.path, scenario.pathParams ?? {}) + queryString(scenario.query ?? {});
  const displayUrl = joinUrl(config.baseUrl, path);
  const url = new URL(displayUrl);

  // ContractLens checks JSON responses, so it asks for JSON unless a scenario says otherwise.
  const headers = new Headers({ accept: 'application/json' });
  const body = encodeBody(scenario.body, headers);
  setHeaders(headers, config.headers);
  applyAuthentication(scenario.auth ?? config.auth, headers, url);
  // The scenario's own headers come last, so they win over everything else.
  setHeaders(headers, scenario.headers);

  return {
    method: scenario.method.toUpperCase(),
    path,
    url,
    displayUrl,
    headers,
    ...(body === undefined ? {} : { body }),
  };
}

/** Puts parameter values into a path such as "/doctors/{doctorId}", encoding characters such as spaces. */
export function fillPathParameters(path: string, values: Readonly<Record<string, ParameterValue>>): string {
  return path.replace(PATH_PARAMETER, (parameter, name: string) =>
    Object.hasOwn(values, name) ? encodeURIComponent(String(values[name])) : parameter,
  );
}

/** Turns { page: 2, tag: ["a", "b"] } into "?page=2&tag=a&tag=b". */
function queryString(query: Readonly<Record<string, ParameterValue | readonly ParameterValue[]>>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    const values: readonly ParameterValue[] = Array.isArray(value) ? value : [value];
    for (const item of values) {
      params.append(name, String(item));
    }
  }
  const text = params.toString();
  return text === '' ? '' : `?${text}`;
}

/** Joins the base URL and a path, keeping the base URL's own path, such as "/api". */
function joinUrl(baseUrl: string, path: string): string {
  return baseUrl.replace(/\/+$/, '') + path;
}

/** Text is sent as it is. Anything else is sent as JSON. */
function encodeBody(body: unknown, headers: Headers): string | undefined {
  if (body === undefined) {
    return undefined;
  }
  if (typeof body === 'string') {
    headers.set('content-type', 'text/plain; charset=utf-8');
    return body;
  }
  headers.set('content-type', 'application/json');
  return JSON.stringify(body);
}

function setHeaders(headers: Headers, values: Readonly<Record<string, string>> | undefined): void {
  for (const [name, value] of Object.entries(values ?? {})) {
    headers.set(name, value);
  }
}

function applyAuthentication(auth: Authentication | undefined, headers: Headers, url: URL): void {
  if (auth === undefined) {
    return;
  }
  switch (auth.type) {
    case 'bearer':
      headers.set('authorization', `Bearer ${auth.token}`);
      break;
    case 'basic': {
      const credentials = Buffer.from(`${auth.username}:${auth.password}`, 'utf8').toString('base64');
      headers.set('authorization', `Basic ${credentials}`);
      break;
    }
    case 'apiKey':
      if (auth.in === 'query') {
        url.searchParams.append(auth.name, auth.value);
      } else {
        headers.set(auth.name, auth.value);
      }
      break;
    case 'none':
      break;
  }
}
