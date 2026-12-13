/**
 * Checks a frontend's mock data against the contract. Frontend developers
 * often build against JSON files like the ones in mocks/ while the real
 * endpoints are still being built. If the mock data doesn't match the
 * contract, the frontend won't work with the real API either.
 *
 *   node examples/doctors/check-mock-data.mjs
 *
 * mocks/doctor.json has a mistake on purpose, so this prints a report that
 * shows it and exits with 1.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createReport, formatReport, loadOpenApiDocument, validateResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument(join(import.meta.dirname, 'openapi.yaml'));

// Each mock file, and the response it stands in for.
const mocks = [
  { file: 'doctors.json', method: 'GET', path: '/doctors', status: 200 },
  { file: 'doctor.json', method: 'GET', path: '/doctors/1', status: 200 },
  { file: 'doctor-not-found.json', method: 'GET', path: '/doctors/999', status: 404 },
];

const results = [];
for (const mock of mocks) {
  // bodyText is the body as text. ContractLens parses it, and reports it if it isn't valid JSON.
  const bodyText = await readFile(join(import.meta.dirname, 'mocks', mock.file), 'utf8');
  results.push(validateResponse(api, { method: mock.method, path: mock.path, status: mock.status, contentType: 'application/json', bodyText }));
}

const report = createReport({ document: api, results });
console.log(formatReport(report));
process.exitCode = report.passed ? 0 : 1;
