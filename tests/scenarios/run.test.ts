import { Buffer } from 'node:buffer';
import { createServer, type AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  InvalidRunConfigError,
  loadOpenApiDocument,
  runScenarios,
  type CompletedScenario,
  type RunConfig,
  type Scenario,
  type ScenarioResult,
} from '../../src/index.js';
import { captureRejection, fixturePath } from '../helpers.js';
import { startTestServer, unusedPort, type TestServer } from './server.js';

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

/** A doctor that matches the contract. */
const DOCTOR = { id: 42, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 90 };

let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(() => {
  server.reset();
  server.respond = () => ({ status: 200, body: DOCTOR });
});

/** Runs scenarios against the test server. */
function run(scenarios: Scenario[], config: Partial<RunConfig> = {}): Promise<ScenarioResult[]> {
  return runScenarios(doctors, { baseUrl: server.baseUrl, scenarios, ...config });
}

/** Checks that a scenario got a response, and returns it. */
function completed(result: ScenarioResult | undefined): CompletedScenario {
  if (result === undefined || !('validation' in result)) {
    throw new Error(`Expected the scenario to get a response, but got ${JSON.stringify(result)}`);
  }
  return result;
}

describe('runScenarios', () => {
  describe('sending requests', () => {
    it('sends a configured request and checks the response against the contract', async () => {
      const [result] = await run([
        { name: 'Get a doctor', method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 42 } },
      ]);

      expect(completed(result)).toMatchObject({
        name: 'Get a doctor',
        request: { method: 'GET', path: '/doctors/42', url: `${server.baseUrl}/doctors/42` },
        validation: { valid: true, mismatches: [], operation: { operationId: 'getDoctor' } },
      });
      expect(server.received).toMatchObject([{ method: 'GET', url: '/api/doctors/42', headers: { accept: 'application/json' } }]);
    });

    it('reports mismatches in the response', async () => {
      server.respond = () => ({ status: 200, body: { ...DOCTOR, id: '42' } });

      const [result] = await run([{ method: 'GET', path: '/doctors/42' }]);

      expect(completed(result).validation.mismatches.map((mismatch) => [mismatch.path, mismatch.kind])).toEqual([
        [['id'], 'wrong-type'],
      ]);
    });

    it('names a scenario after its method and path when it has no name', async () => {
      const [result] = await run([{ method: 'get', path: '/doctors/42' }]);

      expect(result?.name).toBe('GET /doctors/42');
    });

    it('fills in path parameters and adds query parameters, encoding both', async () => {
      server.respond = (request) => ({ status: 200, body: request.url.includes('?') ? [] : DOCTOR });

      const [list] = await run([
        { method: 'GET', path: '/doctors', query: { name: 'Dr Ada', tag: ['a', 'b'], active: true } },
        { method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 'Dr Ada' } },
      ]);

      expect(server.received.map((request) => request.url)).toEqual([
        '/api/doctors?name=Dr+Ada&tag=a&tag=b&active=true',
        '/api/doctors/Dr%20Ada',
      ]);
      expect(completed(list).request.path).toBe('/doctors?name=Dr+Ada&tag=a&tag=b&active=true');
    });

    it('sends headers from the run and from the scenario, and bearer authentication', async () => {
      await run([{ method: 'GET', path: '/doctors/1', headers: { 'X-Scenario': 'yes' } }], {
        headers: { 'X-Run': 'yes' },
        auth: { type: 'bearer', token: 'secret-token' },
      });

      expect(server.received[0]?.headers).toMatchObject({
        'x-run': 'yes',
        'x-scenario': 'yes',
        authorization: 'Bearer secret-token',
      });
    });

    it('sends basic authentication and API keys in headers', async () => {
      await run([
        { method: 'GET', path: '/doctors/1', auth: { type: 'basic', username: 'ada', password: 'p@ss' } },
        { method: 'GET', path: '/doctors/2', auth: { type: 'apiKey', name: 'X-API-Key', value: 'key-1' } },
      ]);

      expect(server.received[0]?.headers.authorization).toBe(`Basic ${Buffer.from('ada:p@ss').toString('base64')}`);
      expect(server.received[1]?.headers['x-api-key']).toBe('key-1');
    });

    it('sends an API key in the query string without showing it in the results', async () => {
      const [result] = await run([{ method: 'GET', path: '/doctors/1' }], {
        auth: { type: 'apiKey', name: 'key', value: 'secret-key', in: 'query' },
      });

      expect(server.received[0]?.url).toBe('/api/doctors/1?key=secret-key');
      expect(completed(result).request).toEqual({ method: 'GET', path: '/doctors/1', url: `${server.baseUrl}/doctors/1` });
      expect(JSON.stringify(result)).not.toContain('secret-key');
    });

    it('lets a scenario turn authentication off', async () => {
      await run([{ method: 'GET', path: '/doctors/1', auth: { type: 'none' } }], { auth: { type: 'bearer', token: 'token' } });

      expect(server.received[0]?.headers).not.toHaveProperty('authorization');
    });

    it('sends objects as JSON and text as it is', async () => {
      server.respond = () => ({ status: 201, body: DOCTOR });

      await run(
        [
          { method: 'POST', path: '/doctors', body: { name: 'Dr. Ada' } },
          {
            method: 'POST',
            path: '/doctors',
            body: 'name=Dr.+Ada',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
          },
        ],
        { allowUnsafeMethods: true },
      );

      expect(server.received.map((request) => [request.headers['content-type'], request.body])).toEqual([
        ['application/json', '{"name":"Dr. Ada"}'],
        ['application/x-www-form-urlencoded', 'name=Dr.+Ada'],
      ]);
    });

    it('sends one request at a time, in order', async () => {
      server.respond = () => ({ status: 200, body: DOCTOR, delayMs: 20 });

      await run([1, 2, 3].map((id) => ({ method: 'GET', path: `/doctors/${id}` })));

      expect(server.received.map((request) => request.url)).toEqual(['/api/doctors/1', '/api/doctors/2', '/api/doctors/3']);
      expect(server.maxInFlight).toBe(1);
    });
  });

  describe('checking responses', () => {
    it('checks the status code the scenario expects', async () => {
      server.respond = () => ({ status: 404, body: { message: 'No doctor has this ID.' } });

      const [result] = await run([{ method: 'GET', path: '/doctors/9', expectedStatus: 200 }]);

      expect(completed(result).validation.mismatches.map(({ kind, expected, received }) => [kind, expected, received])).toEqual([
        ['unexpected-status', '200', '404'],
      ]);
    });

    it('reports a body that claims to be JSON but is not', async () => {
      server.respond = () => ({ status: 200, headers: { 'content-type': 'application/json' }, body: '<html>Oops</html>' });

      const [result] = await run([{ method: 'GET', path: '/doctors/1' }]);

      expect(completed(result).validation.mismatches.map(({ kind, received }) => [kind, received])).toEqual([
        ['invalid-json', 'text "<html>Oops</html>"'],
      ]);
    });

    it('checks a redirect instead of following it', async () => {
      server.respond = () => ({ status: 302, headers: { location: '/api/doctors/1' } });

      const [result] = await run([{ method: 'GET', path: '/doctors/2' }]);

      expect(completed(result).validation.mismatches.map((mismatch) => mismatch.kind)).toEqual(['status-not-documented']);
      expect(server.received).toHaveLength(1);
    });
  });

  describe('requests that get no response', () => {
    it('reports a response that takes too long', async () => {
      server.respond = () => ({ status: 200, body: DOCTOR, delayMs: 1000 });

      const [result] = await run([{ method: 'GET', path: '/doctors/1', timeout: 50 }]);

      expect(result).toMatchObject({
        error: { kind: 'timeout', message: `No response from ${new URL(server.baseUrl).host} within 50 ms.` },
      });
      expect(result).not.toHaveProperty('validation');
    });

    it.each(['127.0.0.1', 'localhost'])('reports a server that cannot be reached at %s', async (host) => {
      const port = await unusedPort();

      const [result] = await runScenarios(doctors, {
        baseUrl: `http://${host}:${port}`,
        scenarios: [{ method: 'GET', path: '/doctors/1' }],
      });

      expect(result).toMatchObject({
        error: {
          kind: 'network',
          message: `Could not connect to ${host}:${port}: the connection was refused. Is the server running?`,
        },
      });
    });

    it('reports a host name that does not exist', async () => {
      // Names ending in ".invalid" are reserved, so they can never be found.
      const [result] = await runScenarios(doctors, {
        baseUrl: 'http://contractlens-test.invalid',
        scenarios: [{ method: 'GET', path: '/doctors/1' }],
      });

      expect(result).toMatchObject({
        error: { kind: 'network', message: 'Could not find the host "contractlens-test.invalid". Check the base URL.' },
      });
    });

    it('reports a connection that closes before the response arrives', async () => {
      server.respond = () => ({ status: 200, hangUp: true });

      const [result] = await run([{ method: 'GET', path: '/doctors/1' }]);

      expect(result).toMatchObject({
        error: {
          kind: 'network',
          message: `The connection to ${new URL(server.baseUrl).host} closed before a response arrived.`,
        },
      });
    });

    it('suggests http:// when a server without HTTPS gets an https:// request', async () => {
      const { host } = new URL(server.baseUrl);

      const [result] = await runScenarios(doctors, {
        baseUrl: `https://${host}/api`,
        scenarios: [{ method: 'GET', path: '/doctors/1' }],
      });

      expect(result).toMatchObject({
        error: {
          kind: 'network',
          message: `Could not make a secure connection to ${host}. If the server doesn't use HTTPS, start the base URL with "http://" instead.`,
        },
      });
    });

    it('explains other failures with the reason Node.js gives, such as a server that does not speak HTTP', async () => {
      // A server that answers every request with text that isn't HTTP, like a database would.
      const notHttp = createServer((socket) => {
        socket.on('data', () => socket.end('this is not HTTP\r\n\r\n'));
      });
      await new Promise<void>((resolve) => notHttp.listen(0, '127.0.0.1', resolve));
      const { port } = notHttp.address() as AddressInfo;

      try {
        const [result] = await runScenarios(doctors, {
          baseUrl: `http://127.0.0.1:${port}`,
          scenarios: [{ method: 'GET', path: '/doctors/1' }],
        });

        expect(result).toMatchObject({
          error: {
            kind: 'network',
            message: expect.stringMatching(
              new RegExp(`^The request to 127\\.0\\.0\\.1:${port} failed: Response does not match the HTTP/1\\.1 protocol`),
            ) as unknown,
          },
        });
      } finally {
        await new Promise((resolve) => notHttp.close(resolve));
      }
    });
  });

  it('sends nothing at all when the configuration has a problem', async () => {
    const error = await captureRejection(
      run([
        { method: 'GET', path: '/doctors/1' },
        { method: 'DELETE', path: '/doctors/1' },
      ]),
      InvalidRunConfigError,
    );

    expect(error.issues).toEqual([
      {
        location: ['scenarios', 1, 'method'],
        message: 'DELETE requests can change data on the server, so ContractLens only sends them when "allowUnsafeMethods" is true.',
      },
    ]);
    expect(server.received).toEqual([]);
  });
});
