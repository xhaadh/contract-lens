/**
 * Tests the running example API from code: sends requests to it, checks each
 * response against the contract, and prints a report. This is what the
 * `contractlens check` command does with a configuration file.
 *
 * Start the API first, with `node examples/doctors/api.mjs`. Then:
 *
 *   node examples/doctors/run-scenarios.mjs
 *
 * To test an API somewhere else, set BASE_URL, such as BASE_URL=http://localhost:4000/api.
 */
import { join } from 'node:path';
import { createReport, formatReport, loadOpenApiDocument, runScenarios } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument(join(import.meta.dirname, 'openapi.yaml'));

// runScenarios checks the whole configuration before it sends anything.
const results = await runScenarios(api, {
  baseUrl: process.env.BASE_URL ?? 'http://localhost:3000/api',
  scenarios: [
    { name: 'List doctors', method: 'GET', path: '/doctors', expectedStatus: 200 },
    { name: 'Get a doctor', method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 1 }, expectedStatus: 200 },
    { name: "Get a doctor who doesn't exist", method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 999 }, expectedStatus: 404 },
  ],
});

const report = createReport({ document: api, scenarios: results });
console.log(formatReport(report));

// report.passed is false when a response broke the contract, or a request got no response.
process.exitCode = report.passed ? 0 : 1;
