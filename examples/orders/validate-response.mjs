/**
 * Checks three responses against an OpenAPI 3.0 contract written in JSON.
 * The first matches the contract. The second breaks four of its rules: an
 * allowed value, a date format, a number limit and a pattern. The third has a
 * status code that the contract doesn't document. It prints a report and
 * exits with 1.
 *
 *   node examples/orders/validate-response.mjs
 */
import { join } from 'node:path';
import { createReport, formatReport, loadOpenApiDocument, validateResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument(join(import.meta.dirname, 'openapi.json'));

const goodOrder = {
  id: 'ord_1001',
  status: 'paid',
  createdAt: '2026-12-13T10:30:00Z',
  items: [{ productId: 'p-17', quantity: 2, unitPrice: 25 }],
  total: 50,
  couponCode: null, // Allowed: the contract marks couponCode as nullable.
  payment: { method: 'card', last4: '4242' },
};

const brokenOrder = {
  id: 'ord_1002',
  status: 'refunded', // Not one of the allowed values.
  createdAt: '13/12/2026 10:30', // Not a date-time, such as 2026-12-13T10:30:00Z.
  items: [{ productId: 'p-17', quantity: 0, unitPrice: 25 }], // The quantity must be at least 1.
  total: 0,
  couponCode: null,
  payment: { method: 'card', last4: '42424' }, // Five digits instead of four.
};

const results = [
  validateResponse(api, { method: 'GET', path: '/orders/ord_1001', status: 200, contentType: 'application/json', body: goodOrder }),
  validateResponse(api, { method: 'GET', path: '/orders/ord_1002', status: 200, contentType: 'application/json', body: brokenOrder }),
  // The contract documents 200 and 4XX responses, but not 500.
  validateResponse(api, {
    method: 'GET',
    path: '/orders/ord_1003',
    status: 500,
    contentType: 'application/json',
    body: { message: 'Something went wrong.' },
  }),
];

const report = createReport({ document: api, results });
console.log(formatReport(report));
process.exitCode = report.passed ? 0 : 1;
