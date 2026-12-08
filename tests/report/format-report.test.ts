import { describe, expect, it } from 'vitest';
import {
  createReport,
  formatReport,
  InvalidOpenApiDocumentError,
  loadOpenApiDocument,
  OpenApiFileError,
  parseOpenApiDocument,
  validateResponse,
  type ScenarioResult,
} from '../../src/index.js';
import { captureError, captureRejection, fixturePath } from '../helpers.js';

const RULE = '-'.repeat(60);

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

/** The example from the project definition. */
const failing = validateResponse(doctors, {
  method: 'GET',
  path: '/doctors/42',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

describe('formatReport', () => {
  it('writes the report for the example from the project definition', () => {
    expect(formatReport(createReport({ document: doctors, results: [failing] }))).toBe(
      [
        'CONTRACTLENS REPORT',
        '',
        `Contract: Doctor Directory API 1.0.0 (${fixturePath('doctors-3.0.yaml')})`,
        '',
        RULE,
        '',
        'Endpoint: GET /doctors/42',
        'Response: 200 application/json',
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
        '   Received: missing',
        '',
        RULE,
        '',
        'SUMMARY',
        '',
        'Responses checked: 1',
        'Passed:            0',
        'Failed:            1',
        'Errors:            3',
        'Warnings:          1',
        '',
        'By category:',
        '  Wrong type:          2',
        '  Missing property:    1',
        '  Unexpected property: 1',
        '',
        'RESULT: VALIDATION FAILED',
      ].join('\n'),
    );
  });

  it('says when a check found nothing', () => {
    const passing = validateResponse(doctors, { method: 'GET', path: '/doctors', status: 200, body: [] });

    expect(formatReport(createReport({ results: [passing] }))).toContain(
      ['Result:   PASSED', '', 'No mismatches found.'].join('\n'),
    );
  });

  it('passes a check that only has warnings, and explains mismatches about the whole response', () => {
    const warningOnly = validateResponse(doctors, { method: 'DELETE', path: '/doctors/42', status: 204, body: { deleted: true } });

    const text = formatReport(createReport({ results: [warningOnly] }));

    expect(text).toContain(
      [
        'Endpoint: DELETE /doctors/42',
        'Response: 204',
        'Matched:  DELETE /doctors/{doctorId} (deleteDoctor), response 204',
        'Result:   PASSED (1 warning)',
        '',
        'MISMATCHES FOUND: 1',
        '',
        '1. Problem:  Unexpected body (warning)',
        '   Expected: no body',
        '   Received: object',
        '   Details:  The contract documents no body for this response, but the response has one.',
      ].join('\n'),
    );
    expect(text.endsWith('RESULT: VALIDATION PASSED')).toBe(true);
  });

  it('says when a request matched nothing in the contract', () => {
    const unknownPath = validateResponse(doctors, { method: 'GET', path: '/nurses', status: 200 });

    expect(formatReport(createReport({ results: [unknownPath] }))).toContain('Matched:  nothing in the contract');
  });

  it('lists specification errors separately from mismatches', () => {
    const error = captureError(
      () => parseOpenApiDocument({ openapi: '3.0.3', info: { title: 'Test API' }, paths: {} }, { source: 'openapi.yaml' }),
      InvalidOpenApiDocumentError,
    );

    expect(formatReport(createReport({ specificationErrors: [error] }))).toBe(
      [
        'CONTRACTLENS REPORT',
        '',
        RULE,
        '',
        'SPECIFICATION ERRORS: 1',
        '',
        'These are problems in the OpenAPI document itself, not in the API responses.',
        '',
        '1. File:     openapi.yaml',
        '   Location: info.version',
        '   Problem:  Required field is missing.',
        '',
        RULE,
        '',
        'SUMMARY',
        '',
        'Responses checked:    0',
        'Passed:               0',
        'Failed:               0',
        'Errors:               0',
        'Warnings:             0',
        'Specification errors: 1',
        '',
        'RESULT: VALIDATION FAILED',
      ].join('\n'),
    );
  });

  it('lines up the later lines of a message that spans several lines', async () => {
    const error = await captureRejection(loadOpenApiDocument(fixturePath('invalid-yaml.yaml')), OpenApiFileError);

    expect(formatReport(createReport({ specificationErrors: [error] }))).toContain(
      [
        `1. File:     ${fixturePath('invalid-yaml.yaml')}, line 5, column 1`,
        `   Problem:  Invalid YAML in "${fixturePath('invalid-yaml.yaml')}": All mapping items must start at the same column at line 5, column 1:`,
        '',
        '               title: Broken YAML example',
        '              version: 1.0.0',
        '             ^',
        '',
        RULE,
      ].join('\n'),
    );
  });

  it('shows the name and duration of scenarios, and requests that got no response', () => {
    const scenarios: ScenarioResult[] = [
      {
        name: 'Get a doctor',
        request: { method: 'GET', path: '/doctors/42', url: 'http://localhost:3000/api/doctors/42' },
        durationMs: 12,
        validation: failing,
      },
      {
        name: 'List doctors',
        request: { method: 'GET', path: '/doctors', url: 'http://localhost:3000/api/doctors' },
        durationMs: 50,
        error: { kind: 'timeout', message: 'No response from localhost:3000 within 50 ms.' },
      },
    ];

    const text = formatReport(createReport({ scenarios }));

    expect(text).toContain(
      [
        'Scenario: Get a doctor',
        'Endpoint: GET /doctors/42',
        'Response: 200 application/json (12 ms)',
        'Matched:  GET /doctors/{doctorId} (getDoctor), response 200',
        'Result:   FAILED (3 errors, 1 warning)',
      ].join('\n'),
    );
    expect(text).toContain(
      [
        'Scenario: List doctors',
        'Endpoint: GET /doctors',
        'Response: none',
        'Result:   FAILED (no response)',
        '',
        'REQUEST FAILED',
        'No response from localhost:3000 within 50 ms.',
      ].join('\n'),
    );
    expect(text).toContain('Request errors:    1');
  });

  it('says when no responses were checked', () => {
    expect(formatReport(createReport({}))).toContain(['', 'No responses were checked.', ''].join('\n'));
  });

  it('only uses plain ASCII characters', () => {
    const unknownPath = validateResponse(doctors, { method: 'GET', path: '/nurses', status: 200 });

    expect(formatReport(createReport({ results: [failing, unknownPath] }))).toMatch(/^[\x20-\x7E\n]*$/);
  });
});
