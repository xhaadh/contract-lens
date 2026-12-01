import { describe, expect, it } from 'vitest';
import {
  InvalidOpenApiDocumentError,
  loadOpenApiDocument,
  parseOpenApiDocument,
  resolveResponse,
  type OpenApiDocument,
  type ResponseLookup,
} from '../../src/index.js';
import { captureError, fixturePath } from '../helpers.js';

const DOCTOR = { $ref: '#/components/schemas/Doctor' };
const ERROR = { $ref: '#/components/schemas/Error' };

/** A response with a JSON body. */
function json(description: string, schema: unknown): Record<string, unknown> {
  return { description, content: { 'application/json': { schema } } };
}

const document = parseOpenApiDocument({
  openapi: '3.0.3',
  info: { title: 'Doctor Directory API', version: '1.0.0' },
  paths: {
    '/doctors': {
      get: {
        operationId: 'listDoctors',
        responses: {
          '200': json('A list of doctors.', { type: 'array', items: DOCTOR }),
          default: json('An unexpected error.', ERROR),
        },
      },
      post: { operationId: 'createDoctor', responses: { '201': json('The new doctor.', DOCTOR) } },
    },
    '/doctors/{doctorId}': {
      get: {
        operationId: 'getDoctor',
        responses: {
          '200': json('The requested doctor.', DOCTOR),
          '404': json('No doctor has this ID.', ERROR),
          '4XX': json('Another client error.', ERROR),
        },
      },
      delete: { operationId: 'deleteDoctor', responses: { '204': { description: 'The doctor was deleted.' } } },
    },
    // Listed after /doctors/{doctorId} on purpose: the fixed path must win whatever the order.
    '/doctors/me': {
      get: { operationId: 'getCurrentDoctor', responses: { '200': json('The signed-in doctor.', DOCTOR) } },
    },
    '/doctors/{doctorId}/photo': {
      get: {
        operationId: 'getDoctorPhoto',
        responses: { '200': { description: 'The photo.', content: { 'image/png': {}, 'image/*': {} } } },
      },
    },
    '/reports/{reportId}': {
      get: {
        operationId: 'getReport',
        responses: { '200': { description: 'The report.', content: { 'application/pdf': {}, 'text/csv': {} } } },
      },
    },
    '/exports/{exportId}': {
      get: {
        operationId: 'getExport',
        responses: {
          '200': {
            description: 'The export.',
            content: { 'application/xml': {}, 'application/json': { schema: { type: 'object' } } },
          },
        },
      },
    },
  },
  components: { schemas: { Doctor: { type: 'object' }, Error: { type: 'object' } } },
});

/** Resolves a lookup against the test document. */
function resolve(lookup: ResponseLookup): ReturnType<typeof resolveResponse> {
  return resolveResponse(document, lookup);
}

describe('resolveResponse', () => {
  describe('finding the operation', () => {
    it('finds the operation, response and schema for a request', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 200, contentType: 'application/json' })).toEqual({
        ok: true,
        operation: expect.objectContaining({ operationId: 'getDoctor', path: '/doctors/{doctorId}' }),
        pathParameters: { doctorId: '42' },
        response: expect.objectContaining({ statusCode: '200' }),
        mediaType: { mediaType: 'application/json', schema: DOCTOR },
      });
    });

    it.each(['get', 'Get', 'GET'])('matches the HTTP method "%s" in any letter case', (method) => {
      expect(resolve({ method, path: '/doctors', status: 200 })).toMatchObject({
        ok: true,
        operation: { operationId: 'listDoctors' },
      });
    });

    it('ignores the query string and fragment', () => {
      expect(resolve({ method: 'GET', path: '/doctors?page=2#top', status: 200 })).toMatchObject({
        ok: true,
        operation: { operationId: 'listDoctors' },
      });
    });

    it('prefers a fixed path over a templated one', () => {
      expect(resolve({ method: 'GET', path: '/doctors/me', status: 200 })).toMatchObject({
        ok: true,
        operation: { operationId: 'getCurrentDoctor' },
        pathParameters: {},
      });
    });

    it('decodes path parameter values', () => {
      expect(resolve({ method: 'GET', path: '/doctors/Dr.%20John', status: 200 })).toMatchObject({
        ok: true,
        pathParameters: { doctorId: 'Dr. John' },
      });
    });

    it('reports a path that the contract does not document', () => {
      expect(resolve({ method: 'GET', path: '/nurses', status: 200 })).toEqual({
        ok: false,
        reason: 'path-not-found',
        message: 'The contract has no path that matches "/nurses".',
      });
    });

    it('points out an extra trailing slash', () => {
      expect(resolve({ method: 'GET', path: '/doctors/', status: 200 })).toEqual({
        ok: false,
        reason: 'path-not-found',
        message:
          'The contract has no path that matches "/doctors/". The contract has "/doctors", without the trailing slash.',
      });
    });

    it('reports a method that the path does not document', () => {
      expect(resolve({ method: 'DELETE', path: '/doctors', status: 204 })).toEqual({
        ok: false,
        reason: 'method-not-documented',
        path: '/doctors',
        documentedMethods: ['get', 'post'],
        message: 'The contract documents /doctors, but not for DELETE. Documented methods: GET, POST.',
      });
    });
  });

  describe('finding the response for a status code', () => {
    it('prefers the exact status code', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 404 })).toMatchObject({
        ok: true,
        response: { statusCode: '404', description: 'No doctor has this ID.' },
      });
    });

    it('falls back to a status code range', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 429 })).toMatchObject({
        ok: true,
        response: { statusCode: '4XX' },
      });
    });

    it('falls back to the default response', () => {
      expect(resolve({ method: 'GET', path: '/doctors', status: 503 })).toMatchObject({
        ok: true,
        response: { statusCode: 'default' },
        mediaType: { schema: ERROR },
      });
    });

    it('reports a status code that the operation does not document', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 500 })).toMatchObject({
        ok: false,
        reason: 'status-not-documented',
        operation: { operationId: 'getDoctor' },
        message: "GET /doctors/{doctorId} doesn't document status 500. Documented: 200, 404, 4XX.",
      });
    });
  });

  describe('choosing the content type', () => {
    it('ignores letter case and parameters such as charset', () => {
      expect(
        resolve({ method: 'GET', path: '/doctors/42', status: 200, contentType: 'Application/JSON; charset=utf-8' }),
      ).toMatchObject({ ok: true, mediaType: { mediaType: 'application/json' } });
    });

    it('prefers an exact media type over a wildcard', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42/photo', status: 200, contentType: 'image/png' })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'image/png' },
      });
      expect(resolve({ method: 'GET', path: '/doctors/42/photo', status: 200, contentType: 'image/webp' })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'image/*' },
      });
    });

    it('reports a content type that the response does not document', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 200, contentType: 'text/html' })).toMatchObject({
        ok: false,
        reason: 'content-type-not-documented',
        response: { statusCode: '200' },
        message:
          'The 200 response of GET /doctors/{doctorId} doesn\'t document the content type "text/html". Documented: application/json.',
      });
    });

    it('reports a content type on a response that documents no body', () => {
      expect(
        resolve({ method: 'DELETE', path: '/doctors/42', status: 204, contentType: 'application/json' }),
      ).toMatchObject({
        ok: false,
        reason: 'content-type-not-documented',
        message:
          'The 204 response of DELETE /doctors/{doctorId} has no documented body, but the response has the content type "application/json".',
      });
    });

    it('accepts a response without a body when none is documented', () => {
      const result = resolve({ method: 'DELETE', path: '/doctors/42', status: 204 });

      expect(result).toMatchObject({ ok: true, response: { statusCode: '204' } });
      expect(result).not.toHaveProperty('mediaType');
    });

    it('uses the only documented media type when no content type is given', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 200 })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'application/json', schema: DOCTOR },
      });
    });

    it('treats an empty content type like a missing one', () => {
      expect(resolve({ method: 'GET', path: '/doctors/42', status: 200, contentType: ' ' })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'application/json' },
      });
    });

    it('prefers the JSON media type when no content type is given', () => {
      expect(resolve({ method: 'GET', path: '/exports/7', status: 200 })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'application/json', schema: { type: 'object' } },
      });
    });

    it('asks for the content type when choosing one would be a guess', () => {
      expect(resolve({ method: 'GET', path: '/reports/7', status: 200 })).toMatchObject({
        ok: false,
        reason: 'content-type-ambiguous',
        message:
          "The 200 response of GET /reports/{reportId} can use several content types: application/pdf, text/csv. Pass the response's content type to choose one.",
      });
      expect(resolve({ method: 'GET', path: '/reports/7', status: 200, contentType: 'text/csv' })).toMatchObject({
        ok: true,
        mediaType: { mediaType: 'text/csv' },
      });
    });
  });

  describe('invalid lookups', () => {
    it('rejects a full URL and explains what to pass instead', () => {
      const error = captureError(
        () => resolve({ method: 'GET', path: 'https://api.example.com/doctors/42', status: 200 }),
        TypeError,
      );

      expect(error.message).toBe(
        'Expected "path" to start with "/", such as "/doctors/42", but got the string "https://api.example.com/doctors/42". ' +
          "Use the path relative to the API's base URL instead of a full URL.",
      );
    });

    it('rejects a path that does not start with "/"', () => {
      const error = captureError(() => resolve({ method: 'GET', path: 'doctors/42', status: 200 }), TypeError);

      expect(error.message).toBe('Expected "path" to start with "/", such as "/doctors/42", but got the string "doctors/42".');
    });

    it.each([42, 600, 200.5])('rejects the status code %s', (status) => {
      const error = captureError(() => resolve({ method: 'GET', path: '/doctors', status }), RangeError);

      expect(error.message).toBe(`Expected "status" to be an HTTP status code from 100 to 599, but got ${status}.`);
    });

    it('rejects an empty method', () => {
      const error = captureError(() => resolve({ method: '', path: '/doctors', status: 200 }), TypeError);

      expect(error.message).toBe('Expected "method" to be an HTTP method such as "GET", but got the string "".');
    });
  });

  it('finds the schema for a response, starting from a YAML file', async () => {
    const loaded = await loadOpenApiDocument(fixturePath('doctors-3.0.yaml'));

    expect(
      resolveResponse(loaded, { method: 'GET', path: '/doctors/42', status: 404, contentType: 'application/json' }),
    ).toMatchObject({
      ok: true,
      operation: { operationId: 'getDoctor' },
      pathParameters: { doctorId: '42' },
      response: { statusCode: '404', description: 'No doctor has this ID.' },
      mediaType: { mediaType: 'application/json', schema: { $ref: '#/components/schemas/Error' } },
    });
  });

  it('rejects a hand-built document with an invalid path template', () => {
    const handBuilt: OpenApiDocument = {
      ...document,
      operations: [{ method: 'get', path: '/broken/{id', responses: [] }],
    };

    const error = captureError(
      () => resolveResponse(handBuilt, { method: 'GET', path: '/broken/1', status: 200 }),
      InvalidOpenApiDocumentError,
    );

    expect(error.issues).toEqual([
      { location: ['paths', '/broken/{id'], message: 'Path parameter "{id" is missing its closing "}".' },
    ]);
  });
});
