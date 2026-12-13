/**
 * Integration tests: realistic contracts, checked from start to finish.
 * Each test goes through several parts of ContractLens together, such as
 * loading a file, finding the right operation, checking the body and
 * building the report.
 */
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/program.js';
import {
  createReport,
  formatReport,
  loadOpenApiDocument,
  runScenarios,
  validateResponse,
  type ActualResponse,
  type Mismatch,
  type RunConfig,
} from '../../src/index.js';
import { fixturePath } from '../helpers.js';
import { startTestServer, type ReceivedRequest, type TestResponse, type TestServer } from '../scenarios/server.js';

const clinic = await loadOpenApiDocument(fixturePath('clinic-3.1.yaml'));
const petStore = await loadOpenApiDocument(fixturePath('petstore-3.0.json'));

/** Path, kind, expected and received of each mismatch. */
function summarize(mismatches: readonly Mismatch[]): unknown[] {
  return mismatches.map(({ path, kind, expected, received }) => [path, kind, expected, received]);
}

/** A doctor that matches the clinic contract. */
const DOCTOR = {
  id: 42,
  name: 'Dr. Ada Lovelace',
  specialties: ['cardiology', 'surgery'],
  contact: { email: 'ada@clinic.example', phone: '+31 20 123 4567' },
  address: { street: 'Main Street 1', city: 'Amsterdam', postalCode: '1011 AB', country: 'NL' },
  rating: 4.8,
};

/** An appointment that matches the clinic contract. */
const APPOINTMENT = {
  id: 'b3e1c5a2-7d4f-4a8e-9c1b-2f6d8e0a4c71',
  status: 'booked',
  startsAt: '2026-12-08T09:30:00Z',
  notes: null,
  patient: { name: 'Sam Smith', birthDate: '1990-04-12' },
  payment: { method: 'card', last4: '4242' },
};

/** An error response in the "problem details" format the clinic contract uses. */
const PROBLEM = { type: '/problems/not-found', title: 'Not Found', status: 404, detail: 'No doctor has ID 999.' };

describe('a realistic OpenAPI 3.1 contract, written in YAML', () => {
  /** Checks a GET response against the clinic contract. */
  function check(path: string, response: Partial<ActualResponse>) {
    return validateResponse(clinic, { method: 'GET', path, status: 200, ...response });
  }

  it.each([
    ['/health', { contentType: 'text/plain', bodyText: 'ok' }],
    ['/clinics/clinic-1/doctors?specialty=cardiology', { body: { items: [DOCTOR], page: 1, total: 1, next: null } }],
    ['/clinics/clinic-1/doctors/42', { body: { ...DOCTOR, contact: { email: 'ada@clinic.example', phone: null } } }],
    ['/clinics/clinic-1/doctors/42/slots/2026-12-08', { body: [{ startsAt: '2026-12-08T09:00:00+01:00', minutes: 30 }] }],
    ['/clinics/clinic-1/reports/2026-11.csv', { contentType: 'text/csv', bodyText: 'date,patient\n2026-11-02,Sam Smith\n' }],
    [`/appointments/${APPOINTMENT.id}`, { body: APPOINTMENT }],
    [`/appointments/${APPOINTMENT.id}`, { body: { ...APPOINTMENT, payment: { method: 'insurance', provider: 'Acme', policyNumber: 'P-1' } } }],
    ['/clinics/clinic-1/doctors/999', { status: 404, contentType: 'application/problem+json', bodyText: JSON.stringify(PROBLEM) }],
    [`/appointments/${APPOINTMENT.id}`, { status: 503, contentType: 'application/problem+json', body: { title: 'Down', status: 503 } }],
  ])('accepts a matching response from %s', (path, response) => {
    expect(check(path, response)).toMatchObject({ valid: true, mismatches: [] });
  });

  it('finds the operation for paths with several parameters, preferring fixed text over a parameter', () => {
    const operationOf = (path: string): string | undefined => check(path, { body: {} }).operation?.operationId;

    expect(operationOf('/clinics/clinic-1/doctors/42')).toBe('getDoctor');
    expect(operationOf('/clinics/clinic-1/doctors/search?q=ada')).toBe('searchDoctors');
    expect(operationOf('/clinics/clinic-1/doctors/42/slots/2026-12-08')).toBe('listSlots');
    expect(operationOf('/clinics/clinic-1/reports/2026-11.csv')).toBe('getMonthlyReport');
    expect(operationOf('/clinics/clinic-1/patients')).toBeUndefined();
  });

  it('finds every problem in nested objects and lists, in the order of the body', () => {
    const page = {
      items: [
        { ...DOCTOR, specialties: ['cardiology', 'cardiology'] },
        {
          id: 0,
          name: '',
          specialties: [],
          contact: { email: 'not-an-email', phone: '020 123' },
          address: { street: 'Main Street 1', city: 'Amsterdam', country: 'NLD' },
          rating: 5.5,
        },
      ],
      page: 1,
      total: '2',
      next: 'not a link',
    };

    expect(summarize(check('/clinics/clinic-1/doctors', { body: page }).mismatches)).toEqual([
      [['items', 0, 'specialties'], 'constraint', 'no duplicate items', 'items 0 and 1 are the same'],
      [['items', 1, 'id'], 'constraint', 'a number at least 1', 'number 0'],
      [['items', 1, 'name'], 'constraint', 'at least 1 character', 'string ""'],
      [['items', 1, 'specialties'], 'constraint', 'at least 1 item', 'array with 0 items'],
      [['items', 1, 'contact', 'email'], 'invalid-format', 'a valid email', 'string "not-an-email"'],
      [['items', 1, 'contact', 'phone'], 'constraint', 'text matching the pattern ^\\+[0-9 ]+$', 'string "020 123"'],
      [['items', 1, 'address', 'country'], 'constraint', 'at most 2 characters', 'string "NLD"'],
      [['items', 1, 'rating'], 'constraint', 'a number at most 5', 'number 5.5'],
      [['total'], 'wrong-type', 'integer', 'string "2"'],
      [['next'], 'invalid-format', 'a valid uri', 'string "not a link"'],
    ]);
  });

  it('reports only the problems of the payment method the response meant', () => {
    const appointment = { ...APPOINTMENT, payment: { method: 'insurance', provider: 'Acme' } };

    expect(summarize(check(`/appointments/${APPOINTMENT.id}`, { body: appointment }).mismatches)).toEqual([
      [['payment', 'policyNumber'], 'missing-property', 'string', 'missing'],
    ]);
  });

  it('chooses the documented response by exact status, then by range, then the default', () => {
    const doctor = '/clinics/clinic-1/doctors/42';
    const problem = { contentType: 'application/problem+json', body: PROBLEM };

    expect(check(doctor, { status: 200, body: DOCTOR }).response?.statusCode).toBe('200');
    expect(check(doctor, { status: 401, ...problem }).response?.statusCode).toBe('4XX');
    expect(check(`/appointments/${APPOINTMENT.id}`, { status: 500, ...problem }).response?.statusCode).toBe('default');
    expect(summarize(check(doctor, { status: 500, ...problem }).mismatches)).toEqual([
      [[], 'status-not-documented', '200 or 4XX', '500'],
    ]);
  });

  it('checks the content type and bodies that are not JSON', () => {
    const notFound = check('/clinics/clinic-1/doctors/999', { status: 404, contentType: 'application/json', body: PROBLEM });

    expect(summarize(notFound.mismatches)).toEqual([
      [[], 'content-type-not-documented', 'application/problem+json', 'application/json'],
    ]);
    expect(summarize(check('/health', { contentType: 'text/plain', bodyText: 'down' }).mismatches)).toEqual([
      [[], 'invalid-value', 'one of "ok"', 'string "down"'],
    ]);
    expect(summarize(check('/clinics/clinic-1/reports/2026-11.csv', { contentType: 'text/csv', bodyText: '' }).mismatches)).toEqual([
      [[], 'missing-body', 'a text/csv body', 'no body'],
    ]);
  });

  it('accepts a response without a body where the contract documents none', () => {
    const result = validateResponse(clinic, { method: 'DELETE', path: `/appointments/${APPOINTMENT.id}`, status: 204 });

    expect(result).toMatchObject({ valid: true, mismatches: [], operation: { operationId: 'cancelAppointment' } });
  });
});

describe('a classic OpenAPI 3.0 contract, written in JSON', () => {
  /** Checks a GET response against the pet store contract. */
  function check(path: string, response: Partial<ActualResponse>) {
    return validateResponse(petStore, { method: 'GET', path, status: 200, ...response });
  }

  it('accepts matching responses, including null for a nullable property', () => {
    const pets = [
      { id: 1, name: 'Rex', tag: null, status: 'available', price: 10 },
      { id: 2, name: 'Tom' },
    ];

    expect(check('/pets?limit=2', { body: pets }).mismatches).toEqual([]);
    expect(check('/pets/1/owners/7', { body: { id: 7, name: 'Sam', pets } }).mismatches).toEqual([]);
    expect(check('/pets/1', { status: 500, body: { code: 500, message: 'The database is down.' } }).mismatches).toEqual([]);
  });

  it('checks properties from every part of an allOf', () => {
    const pet = { id: '1', name: 'Rex', tag: 5, status: 'lost', price: 0, color: 'brown' };

    expect(summarize(check('/pets/1', { body: pet }).mismatches)).toEqual([
      [['id'], 'wrong-type', 'integer', 'string "1"'],
      [['tag'], 'wrong-type', 'string or null', 'number 5'],
      [['status'], 'invalid-value', 'one of "available", "pending", "sold"', 'string "lost"'],
      [['price'], 'constraint', 'a number greater than 0', 'number 0'],
      [['color'], 'unexpected-property', 'not in the contract', 'string "brown"'],
    ]);
  });

  it('checks nested lists and properties that additionalProperties: false forbids', () => {
    const owner = { id: 7, name: 'Sam', pets: [{ id: 1 }], email: 'sam@example.com' };

    expect(summarize(check('/pets/1/owners/7', { body: owner }).mismatches)).toEqual([
      [['pets', 0, 'name'], 'missing-property', 'string', 'missing'],
      [['email'], 'unexpected-property', 'not in the contract', 'string "sam@example.com"'],
    ]);
  });

  it('checks number formats such as int32 in the default response', () => {
    const result = check('/pets', { status: 500, body: { code: 3_000_000_000, message: 'Overflow' } });

    expect(result.response?.statusCode).toBe('default');
    expect(summarize(result.mismatches)).toEqual([[['code'], 'invalid-format', 'a valid int32', 'number 3000000000']]);
  });
});

describe('checking a running API from start to finish', () => {
  let server: TestServer;
  let folder: string;

  /** A small fake of the clinic API. The doctor with ID 42 breaks the contract. */
  function clinicApi(request: ReceivedRequest): TestResponse {
    const { pathname } = new URL(request.url, 'http://localhost');
    const problem = (body: unknown, status: number): TestResponse => ({
      status,
      headers: { 'content-type': 'application/problem+json' },
      body: JSON.stringify(body),
    });
    if (pathname === '/api/health') {
      return { status: 200, headers: { 'content-type': 'text/plain' }, body: 'ok' };
    }
    if (request.headers.authorization !== 'Bearer test-token') {
      return problem({ title: 'Unauthorized', status: 401 }, 401);
    }
    switch (pathname) {
      case '/api/clinics/clinic-1/doctors':
        return { status: 200, body: { items: [DOCTOR], page: 1, total: 1, next: null } };
      case '/api/clinics/clinic-1/doctors/42':
        return { status: 200, body: { ...DOCTOR, contact: { email: 'ada at clinic' }, internalNotes: 'VIP' } };
      case `/api/appointments/${APPOINTMENT.id}`:
        return { status: 200, body: APPOINTMENT };
      default:
        return problem(PROBLEM, 404);
    }
  }

  const scenarios = [
    { name: 'Health check', method: 'GET', path: '/health', auth: { type: 'none' } },
    {
      name: 'List cardiologists',
      method: 'GET',
      path: '/clinics/{clinicId}/doctors',
      pathParams: { clinicId: 'clinic-1' },
      query: { specialty: 'cardiology' },
    },
    {
      name: 'Get a doctor',
      method: 'GET',
      path: '/clinics/{clinicId}/doctors/{doctorId}',
      pathParams: { clinicId: 'clinic-1', doctorId: 42 },
    },
    { name: 'Unknown doctor', method: 'GET', path: '/clinics/clinic-1/doctors/999', expectedStatus: 404 },
    { name: 'Get an appointment', method: 'GET', path: `/appointments/${APPOINTMENT.id}` },
  ] as const;

  beforeAll(async () => {
    server = await startTestServer();
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(async () => {
    server.reset();
    server.respond = clinicApi;
    folder = await mkdtemp(join(tmpdir(), 'contractlens-integration-'));
    return () => rm(folder, { recursive: true, force: true });
  });

  it('runs the scenarios from code and builds a report', async () => {
    const config: RunConfig = { baseUrl: server.baseUrl, auth: { type: 'bearer', token: 'test-token' }, scenarios };

    const results = await runScenarios(clinic, config);
    const report = createReport({ document: clinic, scenarios: results });

    expect(report.passed).toBe(false);
    expect(report.summary).toMatchObject({ checks: 5, passed: 4, failed: 1, errors: 1, warnings: 1, requestErrors: 0 });
    expect(report.checks.map(({ name, passed }) => [name, passed])).toEqual([
      ['Health check', true],
      ['List cardiologists', true],
      ['Get a doctor', false],
      ['Unknown doctor', true],
      ['Get an appointment', true],
    ]);
    expect(report.checks[2]?.mismatches.map(({ field, kind, severity }) => [field, kind, severity])).toEqual([
      ['contact.email', 'invalid-format', 'error'],
      ['internalNotes', 'unexpected-property', 'warning'],
    ]);
    expect(formatReport(report)).toContain('RESULT: VALIDATION FAILED');
    // The health check turns authentication off. Every other request sends the token.
    expect(server.received.map((request) => request.headers.authorization)).toEqual([
      undefined,
      'Bearer test-token',
      'Bearer test-token',
      'Bearer test-token',
      'Bearer test-token',
    ]);
  });

  it('runs the same scenarios from the command line', async () => {
    await copyFile(fixturePath('clinic-3.1.yaml'), join(folder, 'clinic.yaml'));
    const config = { spec: 'clinic.yaml', baseUrl: server.baseUrl, auth: { type: 'bearer', token: '${CLINIC_TOKEN}' }, scenarios };
    await writeFile(join(folder, 'contractlens.config.json'), JSON.stringify(config, null, 2));
    let stdout = '';
    let stderr = '';
    const io = {
      stdout: (text: string) => {
        stdout += text;
      },
      stderr: (text: string) => {
        stderr += text;
      },
      cwd: folder,
      env: { CLINIC_TOKEN: 'test-token' },
    };

    const textExitCode = await runCli(['check'], io);
    const textReport = stdout;
    stdout = '';
    const jsonExitCode = await runCli(['check', '--json'], io);

    expect([textExitCode, jsonExitCode, stderr]).toEqual([1, 1, '']);
    expect(textReport).toContain('Contract: Clinic Scheduling API 2.3.0 (clinic.yaml)');
    expect(textReport).toContain('Scenario: Get a doctor');
    expect(textReport.trimEnd().endsWith('RESULT: VALIDATION FAILED')).toBe(true);
    expect(JSON.parse(stdout)).toMatchObject({
      passed: false,
      summary: { checks: 5, passed: 4, failed: 1 },
      checks: [{ name: 'Health check' }, {}, { name: 'Get a doctor', passed: false }, {}, {}],
    });
    expect(server.received).toHaveLength(10);
  });
});
