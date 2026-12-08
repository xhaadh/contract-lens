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
  ])('checks the base URL %j', async (url, message) => {
    expect(await issuesOf({ baseUrl: url, scenarios: [] })).toEqual([{ location: ['baseUrl'], message }]);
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
