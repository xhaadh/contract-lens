import { describe, expect, it } from 'vitest';
import {
  ContractLensError,
  createReport,
  formatJUnitReport,
  InvalidOpenApiDocumentError,
  loadOpenApiDocument,
  OpenApiFileError,
  parseOpenApiDocument,
  validateResponse,
  type ScenarioResult,
} from '../../src/index.js';
import { captureError, captureRejection, fixturePath } from '../helpers.js';

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

/** The example from the project definition: 3 errors and 1 warning. */
const failing = validateResponse(doctors, {
  method: 'GET',
  path: '/doctors/42',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

const passing = validateResponse(doctors, { method: 'GET', path: '/doctors', status: 200, contentType: 'application/json', body: [] });

describe('formatJUnitReport', () => {
  it('writes each check as a test case: a failure when the response breaks the contract, an error when no response arrived', () => {
    const scenarios: ScenarioResult[] = [
      {
        name: 'List doctors',
        request: { method: 'GET', path: '/doctors', url: 'http://localhost:3000/api/doctors' },
        durationMs: 50,
        validation: passing,
      },
      {
        name: 'Get a doctor',
        request: { method: 'GET', path: '/doctors/42', url: 'http://localhost:3000/api/doctors/42' },
        durationMs: 12,
        validation: failing,
      },
      {
        name: 'Get a missing doctor',
        request: { method: 'GET', path: '/doctors/999', url: 'http://localhost:3000/api/doctors/999' },
        durationMs: 1500,
        error: { kind: 'timeout', message: 'No response from localhost:3000 within 1500 ms.' },
      },
    ];

    expect(formatJUnitReport(createReport({ document: doctors, scenarios }))).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="ContractLens" tests="3" failures="1" errors="1" time="1.562">',
        '  <testsuite name="Doctor Directory API 1.0.0" tests="3" failures="1" errors="1" time="1.562">',
        '    <testcase name="List doctors" classname="GET /doctors" time="0.050"/>',
        '    <testcase name="Get a doctor" classname="GET /doctors/42" time="0.012">',
        '      <failure message="id: Expected integer, but received string &quot;1&quot; (and 2 more errors)" type="contract-mismatch">Scenario: Get a doctor',
        'Endpoint: GET /doctors/42',
        'Response: 200 application/json (12 ms)',
        'Matched:  GET /doctors/{doctorId} (getDoctor), response 200',
        'Result:   FAILED (3 errors, 1 warning)',
        '',
        'MISMATCHES FOUND: 4',
        '',
        '1. Field:    id',
        '   Problem:  Wrong type (error)',
        '   Expected: integer',
        '   Received: string "1"',
        '',
        '2. Field:    doctorName',
        '   Problem:  Unexpected property (warning)',
        '   Expected: not in the contract',
        '   Received: string "Dr. John"',
        '',
        '3. Field:    consultationFee',
        '   Problem:  Wrong type (error)',
        '   Expected: number',
        '   Received: string "500"',
        '',
        '4. Field:    name',
        '   Problem:  Missing property (error)',
        '   Expected: string',
        '   Received: missing</failure>',
        '    </testcase>',
        '    <testcase name="Get a missing doctor" classname="GET /doctors/999" time="1.500">',
        '      <error message="No response from localhost:3000 within 1500 ms." type="request-failed">Scenario: Get a missing doctor',
        'Endpoint: GET /doctors/999',
        'Response: none',
        'Result:   FAILED (no response)',
        '',
        'REQUEST FAILED',
        'No response from localhost:3000 within 1500 ms.</error>',
        '    </testcase>',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    );
  });

  it('passes a check that only has warnings, and keeps the warnings as its output', () => {
    const warningOnly = validateResponse(doctors, { method: 'DELETE', path: '/doctors/42', status: 204, body: { deleted: true } });

    expect(formatJUnitReport(createReport({ results: [warningOnly] }))).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="ContractLens" tests="1" failures="0" errors="0" time="0.000">',
        '  <testsuite name="API responses" tests="1" failures="0" errors="0" time="0.000">',
        '    <testcase name="DELETE /doctors/42" classname="DELETE /doctors/42">',
        '      <system-out>Endpoint: DELETE /doctors/42',
        'Response: 204',
        'Matched:  DELETE /doctors/{doctorId} (deleteDoctor), response 204',
        'Result:   PASSED (1 warning)',
        '',
        'MISMATCHES FOUND: 1',
        '',
        '1. Problem:  Unexpected body (warning)',
        '   Expected: no body',
        '   Received: object',
        '   Details:  The contract documents no body for this response, but the response has one.</system-out>',
        '    </testcase>',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    );
  });

  it.each([
    [
      'the message of a mismatch about the whole response',
      { status: 500, body: {} },
      "GET /doctors/{doctorId} doesn't document status 500. Documented: 200, 404.",
    ],
    [
      'the field and message of the first error, and how many more there are',
      { status: 200, body: { id: '1', name: 'Dr. Ada', specialization: 'Surgery' } },
      'id: Expected integer, but received string &quot;1&quot; (and 1 more error)',
    ],
  ])('sums up a failure with %s', (_, response, message) => {
    const result = validateResponse(doctors, { method: 'GET', path: '/doctors/42', contentType: 'application/json', ...response });

    expect(formatJUnitReport(createReport({ results: [result] }))).toContain(`<failure message="${message}" type="contract-mismatch">`);
  });

  it('gives a general summary for a failed check without errors, as in a report made by hand', () => {
    const report = { ...createReport({}), passed: false, checks: [{ passed: false, endpoint: 'GET /doctors', errors: 0, warnings: 0, mismatches: [] }] };

    expect(formatJUnitReport(report)).toContain(`<failure message="The response doesn't match the contract." type="contract-mismatch">`);
  });

  it('lists problems with the OpenAPI document in a test suite of their own', () => {
    const error = captureError(
      () => parseOpenApiDocument({ openapi: '3.0.3', info: { title: 'Test API' }, paths: {} }, { source: 'openapi.yaml' }),
      InvalidOpenApiDocumentError,
    );

    expect(formatJUnitReport(createReport({ specificationErrors: [error, new ContractLensError('Something else is wrong.')] }))).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="ContractLens" tests="2" failures="0" errors="2" time="0.000">',
        '  <testsuite name="OpenAPI document" tests="2" failures="0" errors="2" time="0.000">',
        '    <testcase name="info.version" classname="openapi.yaml">',
        '      <error message="Required field is missing." type="specification-error">File:     openapi.yaml',
        'Location: info.version',
        'Problem:  Required field is missing.</error>',
        '    </testcase>',
        '    <testcase name="OpenAPI document" classname="OpenAPI document">',
        '      <error message="Something else is wrong." type="specification-error">Problem:  Something else is wrong.</error>',
        '    </testcase>',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    );
  });

  it('names a syntax error after its file, and sums it up with the first line of its message', async () => {
    const file = fixturePath('invalid-yaml.yaml');
    const error = await captureRejection(loadOpenApiDocument(file), OpenApiFileError);

    const xml = formatJUnitReport(createReport({ specificationErrors: [error] }));

    expect(xml).toContain(
      [
        `    <testcase name="${file}" classname="${file}">`,
        `      <error message="Invalid YAML in &quot;${file}&quot;: All mapping items must start at the same column at line 5, column 1:" type="specification-error">File:     ${file}, line 5, column 1`,
      ].join('\n'),
    );
    // The code frame that points at the problem lines up under the first line, as in the text report.
    expect(xml).toContain('\n           version: 1.0.0\n          ^</error>');
  });

  it('keeps the test suite for the checks when the OpenAPI document also has problems', () => {
    const report = createReport({ document: doctors, results: [passing], specificationErrors: [new ContractLensError('A problem.')] });

    const suites = formatJUnitReport(report).match(/<testsuite name="[^"]*"/g);

    expect(suites).toEqual(['<testsuite name="Doctor Directory API 1.0.0"', '<testsuite name="OpenAPI document"']);
  });

  it('writes an empty test suite when nothing was checked', () => {
    expect(formatJUnitReport(createReport({}))).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<testsuites name="ContractLens" tests="0" failures="0" errors="0" time="0.000">',
        '  <testsuite name="API responses" tests="0" failures="0" errors="0" time="0.000">',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    );
  });

  it('escapes special characters, and replaces characters that XML does not allow', () => {
    const report = createReport({
      scenarios: [
        {
          // A tab, a control character, half of an emoji, and a whole one.
          name: 'Tom & Jerry <"cartoon">\tnext\u0000\uD83D 😀',
          request: { method: 'GET', path: '/doctors?name=a&b', url: 'http://localhost:3000/api/doctors?name=a&b' },
          durationMs: 5,
          error: { kind: 'network', message: 'Line one & <two>\r\nLine "three" ]]>' },
        },
      ],
    });

    const xml = formatJUnitReport(report);

    expect(xml).toContain(
      '<testcase name="Tom &amp; Jerry &lt;&quot;cartoon&quot;&gt;&#9;next\uFFFD\uFFFD 😀" classname="GET /doctors?name=a&amp;b" time="0.005">',
    );
    expect(xml).toContain('<error message="Line one &amp; &lt;two&gt;" type="request-failed">');
    expect(xml).toContain('Line one &amp; &lt;two&gt;&#13;\nLine "three" ]]&gt;</error>');
    // With the "u" flag, [\uD800-\uDFFF] only matches halves of characters whose other half is missing.
    expect(xml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u);
  });
});
