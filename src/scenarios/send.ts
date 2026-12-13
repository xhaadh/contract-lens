/**
 * Sends a prepared request and reads the response, turning network
 * problems and timeouts into plain-language messages.
 */
import type { PreparedRequest } from './request.js';
import type { RequestFailure } from './types.js';

/** The parts of a response that ContractLens checks. */
export interface ReceivedResponse {
  readonly status: number;
  readonly contentType?: string;
  readonly bodyText: string;
}

export type SendOutcome =
  | { readonly response: ReceivedResponse; readonly durationMs: number }
  | { readonly failure: RequestFailure; readonly durationMs: number };

export async function sendRequest(request: PreparedRequest, timeoutMs: number): Promise<SendOutcome> {
  const started = performance.now();
  const elapsed = (): number => Math.round(performance.now() - started);
  try {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      ...(request.body === undefined ? {} : { body: request.body }),
      // A redirect is part of what an endpoint returns, so ContractLens checks it instead of following it.
      redirect: 'manual',
      // Covers both waiting for the response and reading its body.
      signal: AbortSignal.timeout(timeoutMs),
    });
    const bodyText = await response.text();
    const contentType = response.headers.get('content-type');
    return {
      response: { status: response.status, ...(contentType === null ? {} : { contentType }), bodyText },
      durationMs: elapsed(),
    };
  } catch (error) {
    return { failure: describeFailure(error, request.url, timeoutMs), durationMs: elapsed() };
  }
}

function describeFailure(error: unknown, url: URL, timeoutMs: number): RequestFailure {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { kind: 'timeout', message: `No response from ${url.host} within ${timeoutMs} ms.` };
  }
  const code = errorCode(error);
  switch (code) {
    case 'ECONNREFUSED':
      return network(`Could not connect to ${url.host}: the connection was refused. Is the server running?`);
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return network(`Could not find the host "${url.hostname}". Check the base URL.`);
    case 'ECONNRESET':
    case 'UND_ERR_SOCKET':
      return network(`The connection to ${url.host} closed before a response arrived.`);
    default:
      // OpenSSL's own message is hard to read. This error usually means the server doesn't speak HTTPS.
      if (code?.startsWith('ERR_SSL_') === true) {
        return network(
          `Could not make a secure connection to ${url.host}. If the server doesn't use HTTPS, start the base URL with "http://" instead.`,
        );
      }
      return network(`The request to ${url.host} failed: ${deepestMessage(error)}`);
  }
}

function network(message: string): RequestFailure {
  return { kind: 'network', message };
}

/**
 * Finds a system error code such as "ECONNREFUSED". Node's fetch wraps the
 * real problem in a general "fetch failed" error, so this looks at its causes.
 * (When connecting to "localhost" tries several addresses, Node combines their
 * errors into one AggregateError, which has the code of the first.)
 */
function errorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth++) {
    if ('code' in current && typeof current.code === 'string') {
      return current.code;
    }
    current = current.cause;
  }
  return undefined;
}

/** The message of the innermost cause, which usually says the most. */
function deepestMessage(error: unknown): string {
  let current: unknown = error;
  while (current instanceof Error && current.cause instanceof Error) {
    current = current.cause;
  }
  return current instanceof Error ? current.message : String(current);
}
