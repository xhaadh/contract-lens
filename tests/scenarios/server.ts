import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the test server received. */
export interface ReceivedRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** How the test server should answer a request. */
export interface TestResponse {
  readonly status: number;
  readonly headers?: Record<string, string>;
  /** Text is sent as it is. Anything else is sent as JSON, with a JSON content type. */
  readonly body?: unknown;
  /** Waits this long before answering, for testing timeouts. */
  readonly delayMs?: number;
  /** Hangs up without answering, for testing a connection that drops. */
  readonly hangUp?: boolean;
}

/** A real HTTP server for tests, on a free port of this computer. */
export interface TestServer {
  /** The server's address, with "/api" as the API's base path. */
  readonly baseUrl: string;
  /** Every request received, in order. */
  readonly received: ReceivedRequest[];
  /** The largest number of requests that were being handled at the same time. */
  readonly maxInFlight: number;
  /** Decides how to answer each request. Tests replace it. */
  respond: (request: ReceivedRequest) => TestResponse;
  /** Forgets earlier requests. */
  reset(): void;
  close(): Promise<void>;
}

export async function startTestServer(): Promise<TestServer> {
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let inFlight = 0;
  let maxInFlight = 0;

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      const received: ReceivedRequest = {
        method: request.method ?? '',
        url: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      testServer.received.push(received);
      const answer = testServer.respond(received);

      const send = (): void => {
        inFlight--;
        if (response.destroyed) {
          return;
        }
        if (answer.hangUp === true) {
          request.socket.destroy();
          return;
        }
        const isText = typeof answer.body === 'string';
        const body = answer.body === undefined ? '' : isText ? String(answer.body) : JSON.stringify(answer.body);
        const jsonHeader = answer.body === undefined || isText ? {} : { 'content-type': 'application/json' };
        response.writeHead(answer.status, { ...jsonHeader, ...answer.headers });
        response.end(body);
      };
      if (answer.delayMs === undefined) {
        send();
      } else {
        const timer = setTimeout(() => {
          timers.delete(timer);
          send();
        }, answer.delayMs);
        timers.add(timer);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const testServer: TestServer = {
    baseUrl: `http://127.0.0.1:${port}/api`,
    received: [],
    get maxInFlight() {
      return maxInFlight;
    },
    respond: () => ({ status: 200, body: {} }),
    reset() {
      this.received.length = 0;
      maxInFlight = 0;
    },
    close() {
      for (const timer of timers) {
        clearTimeout(timer);
      }
      // fetch keeps connections open for reuse. Close them, or the server would wait for them.
      server.closeAllConnections();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
  return testServer;
}

/** A port on this computer that nothing is listening on, for testing a server that can't be reached. */
export async function unusedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}
