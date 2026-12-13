import { describe, expect, it } from 'vitest';
import {
  InvalidOpenApiDocumentError,
  loadOpenApiDocument,
  parseOpenApiDocument,
  validateResponse,
  type Mismatch,
  type OpenApiDocument,
} from '../../src/index.js';
import { captureError, fixturePath } from '../helpers.js';

type Version = '3.0.3' | '3.1.0';

/** Builds a document whose GET /items response has a JSON body described by `schema`. */
function documentWith(schema: unknown, options: { version?: Version; schemas?: Record<string, unknown> } = {}): OpenApiDocument {
  return parseOpenApiDocument({
    openapi: options.version ?? '3.0.3',
    info: { title: 'Test API', version: '1.0.0' },
    paths: {
      '/items': {
        get: { responses: { '200': { description: 'OK', content: { 'application/json': { schema } } } } },
      },
    },
    components: { schemas: options.schemas ?? {} },
  });
}

/** Checks `body` against `schema` and returns the mismatches found. */
function mismatchesFor(
  schema: unknown,
  body: unknown,
  options: { version?: Version; schemas?: Record<string, unknown> } = {},
): readonly Mismatch[] {
  return validateResponse(documentWith(schema, options), { method: 'GET', path: '/items', status: 200, body }).mismatches;
}

/** The parts of each mismatch that most tests compare: path, kind, expected and received. */
function summarize(mismatches: readonly Mismatch[]): unknown[] {
  return mismatches.map(({ path, kind, expected, received }) => [path, kind, expected, received]);
}

const doctors = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

describe('validateResponse', () => {
  describe('the example from the project definition', () => {
    it('finds the wrong types, the unexpected property and the missing property', () => {
      const result = validateResponse(doctors, {
        method: 'GET',
        path: '/doctors/42',
        status: 200,
        contentType: 'application/json',
        body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
      });

      expect(result.valid).toBe(false);
      expect(result.operation?.operationId).toBe('getDoctor');
      expect(result.mismatches).toEqual([
        {
          kind: 'wrong-type',
          severity: 'error',
          path: ['id'],
          expected: 'integer',
          received: 'string "1"',
          message: 'Expected integer, but received string "1".',
        },
        {
          kind: 'unexpected-property',
          severity: 'warning',
          path: ['doctorName'],
          expected: 'not in the contract',
          received: 'string "Dr. John"',
          message: "The contract doesn't define this property.",
        },
        {
          kind: 'wrong-type',
          severity: 'error',
          path: ['consultationFee'],
          expected: 'number',
          received: 'string "500"',
          message: 'Expected number, but received string "500".',
        },
        {
          kind: 'missing-property',
          severity: 'error',
          path: ['name'],
          expected: 'string',
          received: 'missing',
          message: 'Required property is missing. Expected string.',
        },
      ]);
    });

    it('accepts a matching response, including nested, recursive and nullable values', () => {
      const result = validateResponse(doctors, {
        method: 'GET',
        path: '/doctors/42',
        status: 200,
        body: {
          id: 1,
          name: 'Dr. John',
          specialization: 'Cardiology',
          consultationFee: 500,
          nickname: null,
          department: { name: 'Cardiology', subDepartments: [{ name: 'Valves', subDepartments: [] }] },
        },
      });

      expect(result).toMatchObject({ valid: true, mismatches: [] });
      expect(result.mediaType?.mediaType).toBe('application/json');
    });
  });

  describe('objects and arrays', () => {
    const schemas = {
      Doctor: {
        type: 'object',
        required: ['id', 'name'],
        properties: {
          id: { type: 'integer' },
          name: { type: 'string' },
          department: { $ref: '#/components/schemas/Department' },
        },
      },
      Department: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
    };

    it('reports mismatches in nested objects and array items with their full path', () => {
      const body = [
        { id: 1, name: 'Dr. Ada', department: { name: 5, floor: 2 } },
        { id: 'two', name: 'Dr. Ben' },
      ];

      expect(summarize(mismatchesFor({ type: 'array', items: { $ref: '#/components/schemas/Doctor' } }, body, { schemas }))).toEqual([
        [[0, 'department', 'name'], 'wrong-type', 'string', 'number 5'],
        [[0, 'department', 'floor'], 'unexpected-property', 'not in the contract', 'number 2'],
        [[1, 'id'], 'wrong-type', 'integer', 'string "two"'],
      ]);
    });

    it('accepts properties from every schema combined with allOf', () => {
      const specialist = {
        allOf: [{ $ref: '#/components/schemas/Doctor' }, { properties: { licenseNumber: { type: 'string' } } }],
      };

      expect(mismatchesFor(specialist, { id: 1, name: 'Dr. Ada', licenseNumber: 'L-1' }, { schemas })).toEqual([]);
      expect(summarize(mismatchesFor(specialist, { id: 1, name: 'Dr. Ada', shoeSize: 42 }, { schemas }))).toEqual([
        [['shoeSize'], 'unexpected-property', 'not in the contract', 'number 42'],
      ]);
    });

    it.each([
      ['additionalProperties: true', { type: 'object', properties: { a: {} }, additionalProperties: true }],
      ['additionalProperties with a schema', { type: 'object', properties: { a: {} }, additionalProperties: { type: 'string' } }],
      ['a free-form object', { type: 'object' }],
    ])('accepts other properties when the schema allows them: %s', (_, schema) => {
      expect(mismatchesFor(schema, { a: 1, b: 'extra' })).toEqual([]);
    });

    it('reports a property that additionalProperties: false forbids only once', () => {
      const schema = { type: 'object', properties: { a: {} }, additionalProperties: false };

      expect(summarize(mismatchesFor(schema, { a: 1, b: 2 }))).toEqual([
        [['b'], 'unexpected-property', 'not in the contract', 'number 2'],
      ]);
    });

    it('does not require write-only properties, such as passwords, in responses', () => {
      const user = {
        type: 'object',
        required: ['id', 'password'],
        properties: { id: { type: 'integer' }, password: { type: 'string', writeOnly: true } },
      };

      expect(mismatchesFor(user, { id: 1 })).toEqual([]);
    });
  });

  describe('null values', () => {
    const department = { type: 'object', required: ['name'], properties: { name: { type: 'string' } } };

    it('accepts null for a nullable OpenAPI 3.0 schema, and says so in the expected type', () => {
      const schema = { type: 'string', nullable: true };

      expect(mismatchesFor(schema, null)).toEqual([]);
      expect(summarize(mismatchesFor(schema, 5))).toEqual([[[], 'wrong-type', 'string or null', 'number 5']]);
    });

    it('rejects null when the schema is not nullable', () => {
      expect(summarize(mismatchesFor({ type: 'string' }, null))).toEqual([[[], 'wrong-type', 'string', 'null']]);
    });

    it.each([
      ['with allOf', { allOf: [{ $ref: '#/components/schemas/Department' }], nullable: true }],
      ['next to $ref', { $ref: '#/components/schemas/Department', nullable: true }],
    ])('accepts null for a nullable reference written %s, and still checks other values', (_, schema) => {
      const schemas = { Department: department };

      expect(mismatchesFor(schema, null, { schemas })).toEqual([]);
      expect(summarize(mismatchesFor(schema, { name: 5 }, { schemas }))).toEqual([[['name'], 'wrong-type', 'string', 'number 5']]);
    });

    it('accepts null for a nullable enum', () => {
      expect(mismatchesFor({ type: 'string', enum: ['active', 'retired'], nullable: true }, null)).toEqual([]);
    });

    it('accepts null in OpenAPI 3.1 through a list of types', () => {
      expect(mismatchesFor({ type: ['string', 'null'] }, null, { version: '3.1.0' })).toEqual([]);
    });

    it('ignores nullable in OpenAPI 3.1, which has no such keyword', () => {
      expect(summarize(mismatchesFor({ type: 'string', nullable: true }, null, { version: '3.1.0' }))).toEqual([
        [[], 'wrong-type', 'string', 'null'],
      ]);
    });
  });

  describe('values and constraints', () => {
    it('reports a value that is not one of the allowed values', () => {
      expect(mismatchesFor({ type: 'string', enum: ['active', 'retired'] }, 'inactive')).toEqual([
        {
          kind: 'invalid-value',
          severity: 'error',
          path: [],
          expected: 'one of "active", "retired"',
          received: 'string "inactive"',
          message: 'Expected one of "active", "retired", but received string "inactive".',
        },
      ]);
    });

    it.each([
      ['date-time', 'yesterday'],
      ['date', '2024-02-30'],
      ['email', 'not-an-email'],
      ['uuid', '1234'],
    ])('reports a string that is not a valid %s', (format, value) => {
      expect(summarize(mismatchesFor({ type: 'string', format }, value))).toEqual([
        [[], 'invalid-format', `a valid ${format}`, `string ${JSON.stringify(value)}`],
      ]);
    });

    it('accepts values in the right format', () => {
      const schema = { type: 'string', format: 'date-time' };

      expect(mismatchesFor(schema, '2024-02-29T10:30:00Z')).toEqual([]);
    });

    it('checks number limits, including the OpenAPI 3.0 form of exclusiveMinimum', () => {
      expect(summarize(mismatchesFor({ type: 'number', minimum: 0 }, -5))).toEqual([
        [[], 'constraint', 'a number at least 0', 'number -5'],
      ]);
      expect(summarize(mismatchesFor({ type: 'number', minimum: 0, exclusiveMinimum: true }, 0))).toEqual([
        [[], 'constraint', 'a number greater than 0', 'number 0'],
      ]);
    });

    it('checks string length and patterns', () => {
      expect(summarize(mismatchesFor({ type: 'string', minLength: 3, pattern: '^[A-Z]+$' }, 'ab'))).toEqual([
        [[], 'constraint', 'at least 3 characters', 'string "ab"'],
        [[], 'constraint', 'text matching the pattern ^[A-Z]+$', 'string "ab"'],
      ]);
    });

    it('checks the number of array items and duplicates', () => {
      expect(summarize(mismatchesFor({ type: 'array', minItems: 1 }, []))).toEqual([
        [[], 'constraint', 'at least 1 item', 'array with 0 items'],
      ]);
      expect(summarize(mismatchesFor({ type: 'array', uniqueItems: true }, ['a', 'b', 'a']))).toEqual([
        [[], 'constraint', 'no duplicate items', 'items 0 and 2 are the same'],
      ]);
    });
  });

  describe('choosing between schemas with oneOf and anyOf', () => {
    const schemas = {
      Cat: {
        type: 'object',
        required: ['kind', 'meows'],
        properties: { kind: { const: 'cat' }, meows: { type: 'boolean' } },
      },
      Dog: {
        type: 'object',
        required: ['kind', 'barks'],
        properties: { kind: { const: 'dog' }, barks: { type: 'boolean' } },
      },
    };
    const pet = { oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }] };

    it('reports only the problems of the schema the value was closest to', () => {
      expect(summarize(mismatchesFor(pet, { kind: 'cat', meows: 'yes' }, { schemas }))).toEqual([
        [['meows'], 'wrong-type', 'boolean', 'string "yes"'],
      ]);
    });

    it('skips schemas that expect a different type, such as null', () => {
      const nullablePet = { oneOf: [{ type: 'null' }, { $ref: '#/components/schemas/Cat' }] };

      expect(summarize(mismatchesFor(nullablePet, { kind: 'cat', meows: 'yes' }, { schemas, version: '3.1.0' }))).toEqual([
        [['meows'], 'wrong-type', 'boolean', 'string "yes"'],
      ]);
    });

    it('leaves out a oneOf inside a schema the value was not close to', () => {
      const shape = {
        oneOf: [
          { type: 'object', required: ['a'], properties: { a: { oneOf: [{ type: 'string' }, { type: 'integer' }] } } },
          { type: 'object', required: ['b'], properties: { b: { type: 'string' } } },
        ],
      };

      // The second schema is closer: it only misses "b". The first schema has more problems,
      // because "a" matches neither schema of its own oneOf, and those problems are left out.
      expect(summarize(mismatchesFor(shape, { a: true }, { version: '3.1.0' }))).toEqual([
        [['b'], 'missing-property', 'string', 'missing'],
      ]);
    });

    it('lists every accepted type when the value has none of them', () => {
      expect(summarize(mismatchesFor({ anyOf: [{ type: 'string' }, { type: 'integer' }] }, true))).toEqual([
        [[], 'wrong-type', 'string or integer', 'boolean true'],
      ]);
    });

    it('reports a value that matches more than one schema of a oneOf', () => {
      expect(mismatchesFor({ oneOf: [{ type: 'integer' }, { type: 'number' }] }, 5)).toEqual([
        {
          kind: 'no-matching-schema',
          severity: 'error',
          path: [],
          expected: 'a value that matches exactly one of the allowed schemas',
          received: 'a value that matches 2 of them',
          message: 'Matches more than one of the allowed schemas, but must match exactly one.',
        },
      ]);
    });
  });

  describe('the response as a whole', () => {
    it('reports an undocumented status code', () => {
      const result = validateResponse(doctors, { method: 'GET', path: '/doctors/42', status: 500 });

      expect(result).toMatchObject({ valid: false, operation: { operationId: 'getDoctor' } });
      expect(result.mismatches).toEqual([
        {
          kind: 'status-not-documented',
          severity: 'error',
          path: [],
          expected: '200 or 404',
          received: '500',
          message: "GET /doctors/{doctorId} doesn't document status 500. Documented: 200, 404.",
        },
      ]);
    });

    it('reports a path that the contract does not document', () => {
      expect(validateResponse(doctors, { method: 'GET', path: '/nurses', status: 200 }).mismatches).toEqual([
        {
          kind: 'path-not-found',
          severity: 'error',
          path: [],
          expected: 'a path in the contract',
          received: '/nurses',
          message: 'The contract has no path that matches "/nurses".',
        },
      ]);
    });

    it('reports a body on a response that documents none', () => {
      const result = validateResponse(doctors, { method: 'DELETE', path: '/doctors/42', status: 204, body: { ok: true } });

      expect(summarize(result.mismatches)).toEqual([[[], 'unexpected-body', 'no body', 'object']]);
    });

    it('reports a missing body', () => {
      const result = validateResponse(doctors, { method: 'GET', path: '/doctors/42', status: 200 });

      expect(summarize(result.mismatches)).toEqual([[[], 'missing-body', 'a application/json body', 'no body']]);
    });

    it('accepts any body when the contract does not describe it', () => {
      const document = parseOpenApiDocument({
        openapi: '3.0.3',
        info: { title: 'Test API', version: '1.0.0' },
        paths: { '/report': { get: { responses: { '200': { description: 'OK', content: { 'text/csv': {} } } } } } },
      });

      expect(validateResponse(document, { method: 'GET', path: '/report', status: 200, body: 'a,b\n1,2' }).valid).toBe(true);
    });
  });

  describe('severities', () => {
    const schema = { type: 'object', properties: { id: { type: 'integer' } } };

    it('treats unexpected properties as warnings, which keep a response valid', () => {
      const result = validateResponse(documentWith(schema), { method: 'GET', path: '/items', status: 200, body: { id: 1, extra: true } });

      expect(result.valid).toBe(true);
      expect(result.mismatches.map(({ kind, severity }) => [kind, severity])).toEqual([['unexpected-property', 'warning']]);
    });

    it('lets options change the severity of a kind', () => {
      const result = validateResponse(
        documentWith(schema),
        { method: 'GET', path: '/items', status: 200, body: { id: 1, extra: true } },
        { severities: { 'unexpected-property': 'error' } },
      );

      expect(result.valid).toBe(false);
      expect(result.mismatches.map(({ kind, severity }) => [kind, severity])).toEqual([['unexpected-property', 'error']]);
    });

    it('leaves out kinds that are turned off', () => {
      const result = validateResponse(
        documentWith(schema),
        { method: 'GET', path: '/items', status: 200, body: { id: 'one', extra: true } },
        { severities: { 'unexpected-property': 'off', 'wrong-type': 'warning' } },
      );

      expect(result.valid).toBe(true);
      expect(result.mismatches.map(({ kind, severity }) => [kind, severity])).toEqual([['wrong-type', 'warning']]);
    });

    it('rejects unknown kinds and severities in the options', () => {
      const response = { method: 'GET', path: '/items', status: 200, body: {} };
      const misspelledKind = { 'unexpected-propery': 'error' } as unknown as Record<string, never>;
      const unknownSeverity = { 'wrong-type': 'fatal' } as unknown as Record<string, never>;

      expect(captureError(() => validateResponse(documentWith(schema), response, { severities: misspelledKind }), TypeError).message).toMatch(
        /^Unknown mismatch kind "unexpected-propery" in "severities"\. Valid kinds are: path-not-found, /,
      );
      expect(captureError(() => validateResponse(documentWith(schema), response, { severities: unknownSeverity }), TypeError).message).toBe(
        'Expected the severity of "wrong-type" to be "error", "warning" or "off", but got the string "fatal".',
      );
    });
  });

  describe('the expected status code', () => {
    it('reports a different status, even when the contract documents it', () => {
      const result = validateResponse(
        doctors,
        { method: 'GET', path: '/doctors/42', status: 404, body: { message: 'No doctor has this ID.' } },
        { expectedStatus: 200 },
      );

      expect(summarize(result.mismatches)).toEqual([[[], 'unexpected-status', '200', '404']]);
    });

    it('accepts any of several expected status codes', () => {
      const result = validateResponse(
        doctors,
        { method: 'GET', path: '/doctors/42', status: 404, body: { message: 'No doctor has this ID.' } },
        { expectedStatus: [200, 404] },
      );

      expect(result.valid).toBe(true);
    });

    it('rejects an invalid expected status', () => {
      const error = captureError(
        () => validateResponse(doctors, { method: 'GET', path: '/doctors/42', status: 200 }, { expectedStatus: [] }),
        TypeError,
      );

      expect(error.message).toBe(
        'Expected "expectedStatus" to be an HTTP status code such as 200, or a list of them, but got an array.',
      );
    });
  });

  describe('bodies given as text', () => {
    const lookup = { method: 'GET', path: '/doctors/42', status: 200 };

    it('parses the text as JSON when the content type is JSON', () => {
      const bodyText = JSON.stringify({ id: '1', name: 'Dr. John', specialization: 'Cardiology', consultationFee: 500 });

      const result = validateResponse(doctors, { ...lookup, contentType: 'application/json; charset=utf-8', bodyText });

      expect(summarize(result.mismatches)).toEqual([[['id'], 'wrong-type', 'integer', 'string "1"']]);
    });

    it('reports text that is not valid JSON', () => {
      const result = validateResponse(doctors, { ...lookup, contentType: 'application/json', bodyText: '{"id": 1,' });

      expect(summarize(result.mismatches)).toEqual([[[], 'invalid-json', 'valid JSON', 'text "{\\"id\\": 1,"']]);
      expect(result.mismatches[0]?.message).toMatch(/^The body should be JSON, but it isn't valid JSON: .+\.$/);
    });

    it('uses the text as it is for other content types', () => {
      const document = parseOpenApiDocument({
        openapi: '3.0.3',
        info: { title: 'Test API', version: '1.0.0' },
        paths: {
          '/greeting': {
            get: {
              responses: { '200': { description: 'OK', content: { 'text/plain': { schema: { type: 'string', maxLength: 3 } } } } },
            },
          },
        },
      });

      const result = validateResponse(document, {
        method: 'GET',
        path: '/greeting',
        status: 200,
        contentType: 'text/plain',
        bodyText: 'hello',
      });

      expect(summarize(result.mismatches)).toEqual([[[], 'constraint', 'at most 3 characters', 'string "hello"']]);
    });

    it('treats empty text as no body', () => {
      const result = validateResponse(doctors, { ...lookup, contentType: 'application/json', bodyText: '' });

      expect(summarize(result.mismatches)).toEqual([[[], 'missing-body', 'a application/json body', 'no body']]);
    });

    it('rejects a body given both ways', () => {
      const error = captureError(() => validateResponse(doctors, { ...lookup, body: {}, bodyText: '{}' }), TypeError);

      expect(error.message).toBe('Give the body either as "body" or as "bodyText", not both.');
    });
  });

  it('includes the checked response, without its body', () => {
    const result = validateResponse(doctors, {
      method: 'get',
      path: '/doctors/42?expand=department',
      status: 404,
      contentType: 'application/json',
      body: { message: 'Not found' },
    });

    expect(result.actual).toEqual({
      method: 'get',
      path: '/doctors/42?expand=department',
      status: 404,
      contentType: 'application/json',
    });
  });

  it('reports a schema that cannot be used to check responses', () => {
    const document = documentWith({ type: 'string' });
    const broken: OpenApiDocument = {
      ...document,
      operations: [
        {
          method: 'get',
          path: '/items',
          responses: [
            { statusCode: '200', content: [{ mediaType: 'application/json', schema: { type: 'string', minLength: 'three' } }] },
          ],
        },
      ],
    };

    const error = captureError(
      () => validateResponse(broken, { method: 'GET', path: '/items', status: 200, body: 'abc' }),
      InvalidOpenApiDocumentError,
    );

    expect(error.issues).toEqual([
      {
        location: ['paths', '/items', 'get', 'responses', '200', 'content', 'application/json', 'schema'],
        message: expect.stringContaining("This schema can't be used to check responses"),
      },
    ]);
  });
});
