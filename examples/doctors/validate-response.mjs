/**
 * Checks one API response against the contract, without sending a request:
 * the response from the story in the main README, which breaks the contract.
 * It prints a report and exits with 1, because the response has errors.
 *
 *   node examples/doctors/validate-response.mjs
 */
import { join } from 'node:path';
import { createReport, formatReport, loadOpenApiDocument, validateResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument(join(import.meta.dirname, 'openapi.yaml'));

const result = validateResponse(api, {
  method: 'GET',
  path: '/doctors/1',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

console.log(formatReport(createReport({ document: api, results: [result] })));

// result.valid is false when a mismatch is an error. Warnings are allowed.
process.exitCode = result.valid ? 0 : 1;
