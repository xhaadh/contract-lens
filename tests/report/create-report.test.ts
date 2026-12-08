import { describe, expect, it } from 'vitest';
import {
  createReport,
  InvalidOpenApiDocumentError,
  loadOpenApiDocument,
  OpenApiFileError,
  parseOpenApiDocument,
  validateResponse,
  type ContractLensError,
  type ScenarioResult,
} from '../../src/index.js';
import { captureError, captureRejection, fixturePath } from '../helpers.js';

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

/** The example from the project definition: three errors and one warning. */
const failing = validateResponse(doctors, {
  method: 'GET',
  path: '/doctors/42',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});
const passing = validateResponse(doctors, { method: 'GET', path: '/doctors', status: 200, contentType: 'application/json', body: [] });
/** A body on a response that documents none: only a warning. */
const warningOnly = validateResponse(doctors, { method: 'DELETE', path: '/doctors/42', status: 204, body: { deleted: true } });
const undocumentedStatus = validateResponse(doctors, { method: 'GET', path: '/doctors/42', status: 500 });

describe('createReport', () => {
  it('summarizes the checks', () => {
    const report = createReport({ document: doctors, results: [passing, failing, warningOnly] });

    expect(report.passed).toBe(false);
    expect(report.summary).toEqual({
      checks: 3,
      passed: 2,
      failed: 1,
      errors: 3,
      warnings: 2,
      requestErrors: 0,
      specificationErrors: 0,
      mismatchesByKind: { 'wrong-type': 2, 'unexpected-property': 1, 'missing-property': 1, 'unexpected-body': 1 },
    });
  });

  it('passes when no check has errors, even with warnings', () => {
    expect(createReport({ results: [passing, warningOnly] }).passed).toBe(true);
  });

  it('names the contract', () => {
    expect(createReport({ document: doctors }).contract).toEqual({
      title: 'Doctor Directory API',
      version: '1.0.0',
      source: fixturePath('doctors-3.0.yaml'),
    });
  });

  it('describes each check: the request, the response and what it matched', () => {
    const [check] = createReport({ results: [failing] }).checks;

    expect(check).toMatchObject({
      passed: false,
      endpoint: 'GET /doctors/42',
      statusCode: 200,
      contentType: 'application/json',
      operation: 'GET /doctors/{doctorId}',
      operationId: 'getDoctor',
      documentedStatus: '200',
      errors: 3,
      warnings: 1,
    });
  });

  it('adds a category and a readable field to each mismatch', () => {
    const [check] = createReport({ results: [failing] }).checks;

    expect(check?.mismatches[0]).toEqual({
      kind: 'wrong-type',
      severity: 'error',
      path: ['id'],
      expected: 'integer',
      received: 'string "1"',
      message: 'Expected integer, but received string "1".',
      category: 'Wrong type',
      field: 'id',
    });
  });

  it('writes fields inside arrays and nested objects the way JavaScript does', () => {
    const result = validateResponse(doctors, {
      method: 'GET',
      path: '/doctors',
      status: 200,
      body: [{ id: 1, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 90, department: { name: 7 } }],
    });

    const [check] = createReport({ results: [result] }).checks;

    expect(check?.mismatches.map((mismatch) => mismatch.field)).toEqual(['[0].department.name']);
  });

  it('gives mismatches about the response as a whole no field', () => {
    const [check] = createReport({ results: [undocumentedStatus] }).checks;

    expect(check?.mismatches[0]).toMatchObject({ kind: 'status-not-documented', category: 'Undocumented status code' });
    expect(check?.mismatches[0]).not.toHaveProperty('field');
    expect(check).not.toHaveProperty('documentedStatus');
  });

  describe('specification errors', () => {
    it('lists each problem of an invalid document, with its location', () => {
      const error = captureError(
        () => parseOpenApiDocument({ openapi: '3.0.3', info: { title: 'Test API' }, paths: { doctors: {} } }, { source: 'openapi.yaml' }),
        InvalidOpenApiDocumentError,
      );

      const report = createReport({ specificationErrors: [error] });

      expect(report.passed).toBe(false);
      expect(report.summary.specificationErrors).toBe(2);
      expect(report.specificationErrors).toEqual([
        { source: 'openapi.yaml', location: 'info.version', message: 'Required field is missing.' },
        { source: 'openapi.yaml', location: 'paths.doctors', message: 'Paths must start with "/", such as "/doctors".' },
      ]);
    });

    it('includes the line and column of syntax errors', async () => {
      const error = await captureRejection(loadOpenApiDocument(fixturePath('invalid-yaml.yaml')), OpenApiFileError);

      expect(createReport({ specificationErrors: [error] }).specificationErrors).toEqual([
        { source: fixturePath('invalid-yaml.yaml'), line: 5, column: 1, message: error.message },
      ]);
    });

    it('rejects errors that did not come from ContractLens', () => {
      const notFromContractLens = new Error('Something else went wrong') as ContractLensError;

      const error = captureError(() => createReport({ specificationErrors: [notFromContractLens] }), TypeError);

      expect(error.message).toBe('Expected "specificationErrors" to contain errors thrown by ContractLens, but got an object.');
    });
  });

  describe('scenarios from runScenarios', () => {
    const completedScenario: ScenarioResult = {
      name: 'Get a doctor',
      request: { method: 'GET', path: '/doctors/42', url: 'http://localhost:3000/api/doctors/42' },
      durationMs: 12,
      validation: failing,
    };
    const failedScenario: ScenarioResult = {
      name: 'List doctors',
      request: { method: 'GET', path: '/doctors', url: 'http://localhost:3000/api/doctors' },
      durationMs: 50,
      error: { kind: 'timeout', message: 'No response from localhost:3000 within 50 ms.' },
    };

    it('adds the name, URL and duration of each scenario', () => {
      const [check] = createReport({ scenarios: [completedScenario] }).checks;

      expect(check).toMatchObject({
        name: 'Get a doctor',
        endpoint: 'GET /doctors/42',
        url: 'http://localhost:3000/api/doctors/42',
        durationMs: 12,
        statusCode: 200,
        errors: 3,
        warnings: 1,
      });
    });

    it('fails scenarios that got no response, and counts them', () => {
      const report = createReport({ scenarios: [failedScenario] });

      expect(report.passed).toBe(false);
      expect(report.summary).toMatchObject({ checks: 1, passed: 0, failed: 1, errors: 0, requestErrors: 1 });
      expect(report.checks[0]).toEqual({
        passed: false,
        name: 'List doctors',
        endpoint: 'GET /doctors',
        url: 'http://localhost:3000/api/doctors',
        durationMs: 50,
        requestError: 'No response from localhost:3000 within 50 ms.',
        errors: 0,
        warnings: 0,
        mismatches: [],
      });
    });
  });

  it('contains only plain data, so it can be saved as JSON', () => {
    const report = createReport({ document: doctors, results: [failing, passing] });

    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
  });
});
