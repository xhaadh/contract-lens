import { describe, expect, it } from 'vitest';
import {
  InvalidRunConfigError,
  loadOpenApiDocument,
  runScenarios,
  type ConfigIssue,
  type RunConfig,
  type Scenario,
} from '../../src/index.js';
import { captureRejection, fixturePath } from '../helpers.js';
import { unusedPort } from './server.js';

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

/** No server listens here, so a request that was sent would fail rather than throw a configuration error. */
const baseUrl = `http://127.0.0.1:${await unusedPort()}`;

/** Runs a configuration that should be rejected, and returns its problems. */
async function issuesOf(config: unknown): Promise<readonly ConfigIssue[]> {
  const error = await captureRejection(runScenarios(doctors, config as RunConfig), InvalidRunConfigError);
  return error.issues;
}

/** The problems of a configuration with these scenarios. */
function scenarioIssues(scenarios: unknown[], config: Record<string, unknown> = {}): Promise<readonly ConfigIssue[]> {
  return issuesOf({ baseUrl, scenarios, ...config });
}

describe('checking the configuration before sending requests', () => {
  describe('requests that can change data', () => {
    it.each(['POST /doctors', 'DELETE /doctors/1'])('only sends %s when allowUnsafeMethods is true', async (request) => {
      const [method = '', path = ''] = request.split(' ');
      const scenario: Scenario = { method, path };

      expect(await scenarioIssues([scenario])).toEqual([
        {
          location: ['scenarios', 0, 'method'],
          message: `${method} requests can change data on the server, so ContractLens only sends them when "allowUnsafeMethods" is true.`,
        },
      ]);
      await expect(runScenarios(doctors, { baseUrl, scenarios: [scenario], allowUnsafeMethods: true })).resolves.toHaveLength(1);
    });
  });

  it('only sends requests for operations the contract documents', async () => {
    expect(
      await scenarioIssues(
        [
          { method: 'GET', path: '/nurses' },
          { method: 'PUT', path: '/doctors/1' },
        ],
        { allowUnsafeMethods: true },
      ),
    ).toEqual([
      {
        location: ['scenarios', 0, 'path'],
        message: 'The contract has no path that matches "/nurses". ContractLens only sends requests for operations the contract documents.',
      },
      {
        location: ['scenarios', 1, 'method'],
        message: 'The contract documents /doctors/{doctorId}, but not for PUT. Documented methods: GET, DELETE.',
      },
    ]);
  });

  it('checks path parameters', async () => {
    expect(
      await scenarioIssues([
        { method: 'GET', path: '/doctors/{doctorId}' },
        { method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 1, doctorID: 2 } },
      ]),
    ).toEqual([
      { location: ['scenarios', 0, 'pathParams'], message: 'Missing a value for the path parameter "doctorId".' },
      {
        location: ['scenarios', 1, 'pathParams', 'doctorID'],
        message: 'The path has no parameter named "doctorID". Its parameters are: doctorId.',
      },
    ]);
  });

  it('reports unknown fields, such as a misspelled pathParams', async () => {
    expect(await scenarioIssues([{ method: 'GET', path: '/doctors/{doctorId}', pathParameters: { doctorId: 1 } }])).toEqual([
      {
        location: ['scenarios', 0, 'pathParameters'],
        message:
          'Unknown field "pathParameters". Valid fields are: name, method, path, pathParams, query, headers, body, auth, expectedStatus, timeout.',
      },
      { location: ['scenarios', 0, 'pathParams'], message: 'Missing a value for the path parameter "doctorId".' },
    ]);
  });

  it.each([
    [{ method: 'GET', path: '/doctors', body: { name: 'Dr. Ada' } }, ['body'], "GET requests can't have a body."],
    [{ method: 'FETCH', path: '/doctors' }, ['method'], 'Unknown HTTP method "FETCH". Use GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS.'],
    [{ method: 'GET', path: '/doctors?page=2' }, ['path'], 'Put query parameters in "query" instead of in the path.'],
    [
      { method: 'GET', path: 'http://localhost/doctors' },
      ['path'],
      'Use a path relative to "baseUrl", such as "/doctors", instead of a full URL.',
    ],
    [
      { method: 'GET', path: '/doctors', expectedStatus: 'OK' },
      ['expectedStatus'],
      'Expected a status code from 100 to 599, such as 200, or a list of them, but got the string "OK".',
    ],
    [
      { method: 'GET', path: '/doctors', timeout: -1 },
      ['timeout'],
      'Expected a whole number of milliseconds greater than 0, such as 5000, but got the number -1.',
    ],
    [{ method: 'GET', path: '/doctors', auth: { type: 'bearer' } }, ['auth', 'token'], 'Required for "bearer" authentication.'],
  ])('reports a problem in a scenario: %j', async (scenario, field, message) => {
    expect(await scenarioIssues([scenario])).toEqual([{ location: ['scenarios', 0, ...field], message }]);
  });

  it.each([
    [undefined, 'Required field is missing. Add the address of the API, such as "http://localhost:3000".'],
    ['localhost:3000', 'Expected an http or https URL, but got "localhost:".'],
    ['not a url', '"not a url" isn\'t a valid URL. Use a full address such as "http://localhost:3000".'],
    [
      'http://localhost:3000/api?debug=1',
      'The base URL can\'t contain a query string or a fragment. Put query parameters in each scenario\'s "query".',
    ],
    // A username or password must never appear in a message, because messages end up in CI logs.
    [
      'http://ada:secret@localhost:3000/api',
      'The base URL can\'t contain a username or password, because reports show the URL. Use "auth" with type "basic" instead.',
    ],
    [
      'http://secret-token@localhost:3000/api',
      'The base URL can\'t contain a username or password, because reports show the URL. Use "auth" with type "basic" instead.',
    ],
    ['http://ada:secret@localhost:99999/api', 'The base URL isn\'t a valid URL. Use a full address such as "http://localhost:3000".'],
    ['ada:secret@localhost:3000', 'Expected an http or https URL.'],
  ])('checks the base URL %j', async (url, message) => {
    expect(await issuesOf({ baseUrl: url, scenarios: [] })).toEqual([{ location: ['baseUrl'], message }]);
  });

  it.each([
    [{ bseUrl: baseUrl }, ['bseUrl'], `Unknown field "bseUrl". Valid fields are: baseUrl, scenarios, headers, auth, timeout, allowUnsafeMethods, severities.`],
    [{ baseUrl: 3000 }, ['baseUrl'], 'Expected a URL such as "http://localhost:3000", but got the number 3000.'],
    [{ scenarios: undefined }, ['scenarios'], 'Required field is missing. Add a list of scenarios to run.'],
    [{ scenarios: { method: 'GET', path: '/doctors' } }, ['scenarios'], 'Expected a list of scenarios, but got an object.'],
    [{ allowUnsafeMethods: 'yes' }, ['allowUnsafeMethods'], 'Expected true or false, but got the string "yes".'],
    [
      { severities: { 'wrong-typ': 'warning' } },
      ['severities'],
      expect.stringMatching(/^Unknown mismatch kind "wrong-typ" in "severities"\. Valid kinds are: path-not-found, /) as unknown,
    ],
    [
      { timeout: 3_000_000_000 },
      ['timeout'],
      'Expected at most 2147483647 milliseconds, about 24 days, which is the longest wait Node.js supports, but got 3000000000.',
    ],
    [
      { headers: 'X-Run: yes' },
      ['headers'],
      'Expected an object of header names and values, such as { "X-Request-Id": "42" }, but got the string "X-Run: yes".',
    ],
    [{ headers: { 'X-Count': 3 } }, ['headers', 'X-Count'], "Expected the header's value to be a string, but got the number 3."],
    [
      { headers: { 'X Run': 'yes' } },
      ['headers', 'X Run'],
      '"X Run" isn\'t a valid header name, or its value contains characters a header can\'t have.',
    ],
    [
      { headers: { 'X-Note': 'first line\nsecond line' } },
      ['headers', 'X-Note'],
      '"X-Note" isn\'t a valid header name, or its value contains characters a header can\'t have.',
    ],
    [
      { auth: { type: 'oauth', token: 'abc' } },
      ['auth'],
      'Expected authentication such as { "type": "bearer", "token": "..." }. The type must be one of: bearer, basic, apiKey, none.',
    ],
  ])('reports a problem in the run settings: %j', async (settings, location, message) => {
    expect(await issuesOf({ baseUrl, scenarios: [], ...settings })).toEqual([{ location, message }]);
  });

  /** An object that contains itself, which JSON can't represent. */
  const loop: Record<string, unknown> = { name: 'Dr. Ada' };
  loop.self = loop;

  it.each([
    ['GET /doctors', [], 'Expected a scenario with "method" and "path", but got the string "GET /doctors".'],
    [{ method: 'GET', path: '/doctors', name: ' ' }, ['name'], 'Expected a name for reports, such as "Get a doctor", but got the string " ".'],
    [{ path: '/doctors' }, ['method'], 'Required field is missing. Add an HTTP method such as "GET".'],
    [{ method: 1, path: '/doctors' }, ['method'], 'Expected an HTTP method such as "GET", but got the number 1.'],
    [{ method: 'GET' }, ['path'], 'Required field is missing. Add a path such as "/doctors".'],
    [{ method: 'GET', path: ['doctors'] }, ['path'], 'Expected a path such as "/doctors", but got an array.'],
    [{ method: 'GET', path: 'doctors' }, ['path'], 'Paths must start with "/", such as "/doctors".'],
    [{ method: 'GET', path: '/doctors/{doctorId' }, ['path'], 'Path parameter "{doctorId" is missing its closing "}".'],
    [
      { method: 'GET', path: '/doctors/{doctorId}', pathParams: [42] },
      ['pathParams'],
      'Expected an object of parameter values, such as { "doctorId": 42 }, but got an array.',
    ],
    [
      { method: 'GET', path: '/doctors', pathParams: { doctorId: 42 } },
      ['pathParams', 'doctorId'],
      'The path has no parameter named "doctorId". The path has no parameters.',
    ],
    [
      { method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: '' } },
      ['pathParams', 'doctorId'],
      'Expected a non-empty string, a number or a boolean, but got the string "".',
    ],
    [
      { method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: { id: 42 } } },
      ['pathParams', 'doctorId'],
      'Expected a non-empty string, a number or a boolean, but got an object.',
    ],
    [
      { method: 'GET', path: '/doctors', query: 'page=2' },
      ['query'],
      'Expected an object of query parameters, such as { "page": 2 }, but got the string "page=2".',
    ],
    [
      { method: 'GET', path: '/doctors', query: { filter: { name: 'Ada' } } },
      ['query', 'filter'],
      'Expected a string, a number, a boolean or a list of them, but got an object.',
    ],
    [
      { method: 'GET', path: '/doctors', query: { tag: ['a', null] } },
      ['query', 'tag'],
      'Expected a string, a number, a boolean or a list of them, but got an array.',
    ],
    [
      { method: 'POST', path: '/doctors', body: () => 'Dr. Ada' },
      ['body'],
      'Expected text or a value that can be sent as JSON, but got a function.',
    ],
    [{ method: 'POST', path: '/doctors', body: loop }, ['body'], "The body can't be sent as JSON: Converting circular structure to JSON."],
    [{ method: 'POST', path: '/doctors', body: { fee: 10n } }, ['body'], "The body can't be sent as JSON: Do not know how to serialize a BigInt."],
    [{ method: 'GET', path: '/doctors', auth: { type: 'bearer', token: '' } }, ['auth', 'token'], 'Expected a non-empty string, but got the string "".'],
    [
      { method: 'GET', path: '/doctors', auth: { type: 'apiKey', name: 'key', value: 'abc', in: 'cookie' } },
      ['auth', 'in'],
      'Expected "header" or "query", but got the string "cookie".',
    ],
    [
      { method: 'GET', path: '/doctors', auth: { type: 'apiKey', name: 'API key', value: 'abc' } },
      ['auth', 'name'],
      '"API key" isn\'t a valid header name.',
    ],
    [
      { method: 'GET', path: '/doctors', expectedStatus: [200, 999] },
      ['expectedStatus'],
      'Expected a status code from 100 to 599, such as 200, or a list of them, but got an array.',
    ],
    [
      { method: 'GET', path: '/doctors', timeout: 2_147_483_648 },
      ['timeout'],
      'Expected at most 2147483647 milliseconds, about 24 days, which is the longest wait Node.js supports, but got 2147483648.',
    ],
  ])('reports a problem in a scenario: %o', async (scenario, field, message) => {
    expect(await scenarioIssues([scenario], { allowUnsafeMethods: true })).toEqual([{ location: ['scenarios', 0, ...field], message }]);
  });

  it('reports each missing field of basic authentication', async () => {
    expect(await scenarioIssues([{ method: 'GET', path: '/doctors', auth: { type: 'basic' } }])).toEqual([
      { location: ['scenarios', 0, 'auth', 'username'], message: 'Required for "basic" authentication.' },
      { location: ['scenarios', 0, 'auth', 'password'], message: 'Required for "basic" authentication.' },
    ]);
  });

  it('accepts a configuration that uses every setting correctly', async () => {
    const config: RunConfig = {
      baseUrl,
      headers: { 'X-Run': 'nightly' },
      auth: { type: 'basic', username: 'ada', password: '' },
      timeout: 2_147_483_647,
      allowUnsafeMethods: true,
      severities: { 'unexpected-property': 'error', 'wrong-type': 'off' },
      scenarios: [
        {
          name: 'Find doctors',
          method: 'get',
          path: '/doctors',
          query: { name: 'Ada', tag: ['a', 'b'], page: 2, active: true },
          headers: { 'X-Scenario': 'list' },
          auth: { type: 'apiKey', name: 'api key', value: 'abc', in: 'query' },
          expectedStatus: [200, 404],
          timeout: 1000,
        },
        { method: 'POST', path: '/doctors', body: { name: 'Dr. Ada' }, auth: { type: 'none' } },
        { method: 'DELETE', path: '/doctors/{doctorId}', pathParams: { doctorId: 42 } },
      ],
    };

    // Nothing listens at baseUrl, so each request fails, but only after the configuration was accepted.
    const results = await runScenarios(doctors, config);

    expect(results.map((result) => 'error' in result && result.error.kind)).toEqual(['network', 'network', 'network']);
  });

  it('lists every problem at once', async () => {
    const error = await captureRejection(
      runScenarios(doctors, { baseUrl: 'ftp://example.com', scenarios: [{ method: 'GET', path: '/nurses' }], timeout: 0 }),
      InvalidRunConfigError,
    );

    expect(error.issues).toHaveLength(3);
    expect(error.message.split('\n')[0]).toBe('Invalid scenario configuration: 3 problems found. No requests were sent.');
  });

  it('rejects a configuration that is not an object', async () => {
    expect(await issuesOf(null)).toEqual([
      { location: [], message: 'Expected an object with "baseUrl" and "scenarios", but got null.' },
    ]);
  });
});
