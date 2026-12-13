import { describe, expect, it } from 'vitest';
import {
  ContractLensError,
  InvalidOpenApiDocumentError,
  parseOpenApiDocument,
  type DocumentIssue,
} from '../../src/index.js';
import { formatLocation } from '../../src/openapi/location.js';
import { captureError } from '../helpers.js';

type Version = '3.0.3' | '3.1.0';

/** Builds a small valid document. `fields` adds or replaces top-level fields. */
function openApi(version: Version, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return { openapi: version, info: { title: 'Test API', version: '1.0.0' }, paths: {}, ...fields };
}

/** Builds an OpenAPI 3.0 document whose GET /items operation has the given responses. */
function withResponses(responses: unknown, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return openApi('3.0.3', { paths: { '/items': { get: { responses } } }, ...fields });
}

/** Where withResponses puts the responses. */
const RESPONSES_LOCATION = ['paths', '/items', 'get', 'responses'];

/** Builds a document whose GET /items response has a JSON body described by `schema`. */
function withSchema(
  schema: unknown,
  options: { version?: Version; schemas?: Record<string, unknown> } = {},
): Record<string, unknown> {
  return openApi(options.version ?? '3.0.3', {
    paths: {
      '/items': {
        get: { responses: { '200': { description: 'OK', content: { 'application/json': { schema } } } } },
      },
    },
    components: { schemas: options.schemas ?? {} },
  });
}

/** Where withSchema puts the schema. */
const SCHEMA_LOCATION = [...RESPONSES_LOCATION, '200', 'content', 'application/json', 'schema'];

/** Parses a document that should be rejected, and returns the problems found. */
function issuesOf(data: unknown): readonly DocumentIssue[] {
  return captureError(() => parseOpenApiDocument(data), InvalidOpenApiDocumentError).issues;
}

describe('parseOpenApiDocument', () => {
  describe('versions', () => {
    it('reads an OpenAPI 3.0 document', () => {
      expect(parseOpenApiDocument(openApi('3.0.3'))).toMatchObject({
        version: '3.0',
        openapi: '3.0.3',
        info: { title: 'Test API', version: '1.0.0' },
        operations: [],
      });
    });

    it('reads an OpenAPI 3.1 document', () => {
      expect(parseOpenApiDocument(openApi('3.1.0'))).toMatchObject({ version: '3.1', openapi: '3.1.0' });
    });

    it('keeps the original document as raw', () => {
      const data = openApi('3.1.0');

      expect(parseOpenApiDocument(data).raw).toBe(data);
    });

    it('rejects Swagger 2.0 documents and suggests converting them', () => {
      const swagger = { swagger: '2.0', info: { title: 'Old API', version: '1.0.0' }, paths: {} };

      expect(issuesOf(swagger)).toEqual([
        {
          location: ['swagger'],
          message:
            'This is a Swagger 2.0 document. ContractLens supports OpenAPI 3.0 and 3.1. ' +
            'Convert the document to OpenAPI 3 first, for example with the swagger2openapi tool.',
        },
      ]);
    });

    it.each(['3.2.0', '2.0', '3.1', '4.0.0'])('rejects the unsupported version "%s"', (version) => {
      expect(issuesOf(openApi('3.0.3', { openapi: version }))).toEqual([
        {
          location: ['openapi'],
          message: `Unsupported OpenAPI version "${version}". ContractLens supports OpenAPI 3.0 and 3.1, such as "3.0.3" or "3.1.0".`,
        },
      ]);
    });

    it('explains that a version written as a number needs quotes', () => {
      // In YAML, `openapi: 3.1` is read as the number 3.1.
      expect(issuesOf(openApi('3.0.3', { openapi: 3.1 }))).toEqual([
        {
          location: ['openapi'],
          message: 'Expected a string, but found the number 3.1. In YAML, put the version in quotes, such as openapi: "3.1.0".',
        },
      ]);
    });

    it('requires the openapi field', () => {
      expect(issuesOf(openApi('3.0.3', { openapi: undefined }))).toEqual([
        { location: ['openapi'], message: 'Required field is missing. Add the OpenAPI version, such as openapi: "3.1.0".' },
      ]);
    });

    it.each([null, undefined])('rejects an empty document (%s)', (data) => {
      expect(issuesOf(data)).toEqual([{ location: [], message: 'The document is empty.' }]);
    });

    it.each([
      { data: [], description: 'an array' },
      { data: 'openapi: 3.0.3', description: 'the string "openapi: 3.0.3"' },
    ])('rejects $description instead of an object', ({ data, description }) => {
      expect(issuesOf(data)).toEqual([
        {
          location: [],
          message: `Expected an object with fields such as "openapi" and "paths", but found ${description}.`,
        },
      ]);
    });
  });

  describe('info', () => {
    it('requires an info section', () => {
      expect(issuesOf(openApi('3.0.3', { info: undefined }))).toEqual([
        { location: ['info'], message: 'Required field is missing. Add an info section with a title and a version.' },
      ]);
    });

    it('requires the title and version to be strings', () => {
      expect(issuesOf(openApi('3.0.3', { info: { title: true, version: 1.5 } }))).toEqual([
        { location: ['info', 'title'], message: 'Expected a string, but found the boolean true.' },
        {
          location: ['info', 'version'],
          message: 'Expected a string, but found the number 1.5. In YAML, put the value in quotes.',
        },
      ]);
    });
  });

  describe('paths and operations', () => {
    it('lists every operation with its method, path and operationId, in document order', () => {
      const document = parseOpenApiDocument(
        openApi('3.0.3', {
          paths: {
            '/doctors': { post: { responses: {} }, get: { operationId: 'listDoctors', responses: {} } },
            '/doctors/{doctorId}': { delete: { operationId: 'deleteDoctor', responses: {} } },
          },
        }),
      );

      expect(document.operations).toEqual([
        { method: 'post', path: '/doctors', responses: [] },
        { method: 'get', path: '/doctors', operationId: 'listDoctors', responses: [] },
        { method: 'delete', path: '/doctors/{doctorId}', operationId: 'deleteDoctor', responses: [] },
      ]);
    });

    it('requires paths in OpenAPI 3.0 but not in 3.1', () => {
      expect(issuesOf(openApi('3.0.3', { paths: undefined }))).toEqual([
        { location: ['paths'], message: 'Required field is missing. OpenAPI 3.0 documents must have a paths section.' },
      ]);
      expect(parseOpenApiDocument(openApi('3.1.0', { paths: undefined })).operations).toEqual([]);
    });

    it('requires paths to start with "/"', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { doctors: {} } }))).toEqual([
        { location: ['paths', 'doctors'], message: 'Paths must start with "/", such as "/doctors".' },
      ]);
    });

    it('reports malformed path templates', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/doctors/{doctorId': {} } }))).toEqual([
        { location: ['paths', '/doctors/{doctorId'], message: 'Path parameter "{doctorId" is missing its closing "}".' },
      ]);
    });

    it('reports paths that differ only in parameter names', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/pets/{petId}': {}, '/pets/{name}': {} } }))).toEqual([
        {
          location: ['paths', '/pets/{name}'],
          message:
            'This path is the same as "/pets/{petId}" apart from parameter names. ' +
            "OpenAPI doesn't allow both, because requests can't tell them apart.",
        },
      ]);
    });

    it('ignores extension fields that start with "x-"', () => {
      const document = parseOpenApiDocument(
        openApi('3.0.3', {
          paths: {
            'x-internal': { anything: true },
            '/items': {
              'x-owner': 'team-a',
              get: { responses: { 'x-note': 'ignored', '200': { description: 'OK' } } },
            },
          },
        }),
      );

      expect(document.operations).toEqual([
        { method: 'get', path: '/items', responses: [{ statusCode: '200', description: 'OK', content: [] }] },
      ]);
    });

    it('reports HTTP methods written in uppercase', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/items': { GET: { responses: {} } } } }))).toEqual([
        { location: ['paths', '/items', 'GET'], message: 'Unknown field "GET". HTTP methods must be lowercase, such as "get".' },
      ]);
    });

    it('reports unknown fields in a path item', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/items': { fetch: { responses: {} } } } }))).toEqual([
        {
          location: ['paths', '/items', 'fetch'],
          message: 'Unknown field "fetch". Expected an HTTP method such as "get", or an extension field starting with "x-".',
        },
      ]);
    });

    it('follows a path item that is a $ref', () => {
      const document = parseOpenApiDocument(
        openApi('3.1.0', {
          paths: { '/doctors': { $ref: '#/components/pathItems/Doctors' } },
          components: { pathItems: { Doctors: { get: { operationId: 'listDoctors' } } } },
        }),
      );

      expect(document.operations).toEqual([
        { method: 'get', path: '/doctors', operationId: 'listDoctors', responses: [] },
      ]);
    });

    it('reports operations that are not objects', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/items': { get: 'list items' } } }))).toEqual([
        { location: ['paths', '/items', 'get'], message: 'Expected an operation object, but found the string "list items".' },
      ]);
    });

    it('reports an operationId that is not a string', () => {
      expect(issuesOf(openApi('3.0.3', { paths: { '/items': { get: { operationId: 7, responses: {} } } } }))).toEqual([
        { location: ['paths', '/items', 'get', 'operationId'], message: 'Expected a string, but found the number 7.' },
      ]);
    });

    it('requires responses in OpenAPI 3.0 but not in 3.1', () => {
      const paths = { '/items': { get: {} } };

      expect(issuesOf(openApi('3.0.3', { paths }))).toEqual([
        {
          location: RESPONSES_LOCATION,
          message: 'Required field is missing. In OpenAPI 3.0, every operation must list its responses.',
        },
      ]);
      expect(parseOpenApiDocument(openApi('3.1.0', { paths })).operations[0]?.responses).toEqual([]);
    });
  });

  describe('responses', () => {
    it('reads status codes, status code ranges and default responses', () => {
      const document = parseOpenApiDocument(
        withResponses({
          '200': { description: 'OK' },
          '4xx': { description: 'A client error.' },
          default: { description: 'Anything else.' },
        }),
      );

      expect(document.operations[0]?.responses.map((response) => response.statusCode)).toEqual(['200', '4XX', 'default']);
    });

    it.each(['ok', '600', '20', '2XXX'])('rejects the invalid status code "%s"', (statusCode) => {
      expect(issuesOf(withResponses({ [statusCode]: { description: 'OK' } }))).toEqual([
        {
          location: [...RESPONSES_LOCATION, statusCode],
          message: `Invalid status code "${statusCode}". Use a status code such as "200", a range such as "2XX", or "default".`,
        },
      ]);
    });

    it('reads the media types and schemas of each response', () => {
      const document = parseOpenApiDocument(
        withResponses({
          '200': {
            description: 'OK',
            content: { 'application/json': { schema: { type: 'object' } }, 'text/csv': {} },
          },
          '204': { description: 'No content.' },
        }),
      );

      expect(document.operations[0]?.responses).toEqual([
        {
          statusCode: '200',
          description: 'OK',
          content: [{ mediaType: 'application/json', schema: { type: 'object' } }, { mediaType: 'text/csv' }],
        },
        { statusCode: '204', description: 'No content.', content: [] },
      ]);
    });

    it('rejects invalid media types', () => {
      expect(issuesOf(withResponses({ '200': { description: 'OK', content: { json: {} } } }))).toEqual([
        {
          location: [...RESPONSES_LOCATION, '200', 'content', 'json'],
          message: 'Invalid media type "json". Use a media type such as "application/json".',
        },
      ]);
    });

    it('follows response references, including chains of references', () => {
      const document = parseOpenApiDocument(
        withResponses(
          { '404': { $ref: '#/components/responses/Missing' } },
          {
            components: {
              responses: {
                Missing: { $ref: '#/components/responses/NotFound' },
                NotFound: { description: 'Not found.' },
              },
            },
          },
        ),
      );

      expect(document.operations[0]?.responses).toEqual([{ statusCode: '404', description: 'Not found.', content: [] }]);
    });

    it('reports a reference that cannot be resolved, at the $ref', () => {
      const data = withResponses(
        { '404': { $ref: '#/components/responses/NotFund' } },
        { components: { responses: { NotFound: { description: 'Not found.' } } } },
      );

      expect(issuesOf(data)).toEqual([
        {
          location: [...RESPONSES_LOCATION, '404', '$ref'],
          message: 'Reference "#/components/responses/NotFund" can\'t be resolved, because components.responses has no "NotFund".',
        },
      ]);
    });

    it('reports references to other files', () => {
      expect(issuesOf(withResponses({ '404': { $ref: 'responses.yaml#/NotFound' } }))).toEqual([
        { location: [...RESPONSES_LOCATION, '404', '$ref'], message: expect.stringContaining('are not supported yet') },
      ]);
    });

    it('reports references that loop', () => {
      const data = withResponses(
        { '404': { $ref: '#/components/responses/A' } },
        {
          components: {
            responses: { A: { $ref: '#/components/responses/B' }, B: { $ref: '#/components/responses/A' } },
          },
        },
      );

      expect(issuesOf(data)).toEqual([
        {
          location: ['components', 'responses', 'B', '$ref'],
          message: 'Reference "#/components/responses/A" is part of a loop that never reaches a definition.',
        },
      ]);
    });

    it('reports a problem in a shared response only once', () => {
      const shared = { $ref: '#/components/responses/Error' };
      const data = openApi('3.0.3', {
        paths: {
          '/a': { get: { responses: { default: shared } } },
          '/b': { get: { responses: { default: shared } } },
        },
        components: { responses: { Error: { description: 'An error.', content: { json: {} } } } },
      });

      expect(issuesOf(data)).toEqual([
        {
          location: ['components', 'responses', 'Error', 'content', 'json'],
          message: 'Invalid media type "json". Use a media type such as "application/json".',
        },
      ]);
    });
  });

  describe('schemas', () => {
    it('keeps schemas exactly as written, including references', () => {
      const document = parseOpenApiDocument(
        withSchema({ $ref: '#/components/schemas/Doctor' }, { schemas: { Doctor: { type: 'object' } } }),
      );

      expect(document.operations[0]?.responses[0]?.content).toEqual([
        { mediaType: 'application/json', schema: { $ref: '#/components/schemas/Doctor' } },
      ]);
    });

    it('accepts schemas that refer to themselves', () => {
      const category = {
        type: 'object',
        properties: { children: { type: 'array', items: { $ref: '#/components/schemas/Category' } } },
      };

      expect(() =>
        parseOpenApiDocument(withSchema({ $ref: '#/components/schemas/Category' }, { schemas: { Category: category } })),
      ).not.toThrow();
    });

    it('reports a broken reference inside a nested schema', () => {
      const schema = { type: 'array', items: { $ref: '#/components/schemas/Doctr' } };

      expect(issuesOf(withSchema(schema, { schemas: { Doctor: { type: 'object' } } }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'items', '$ref'],
          message: 'Reference "#/components/schemas/Doctr" can\'t be resolved, because components.schemas has no "Doctr".',
        },
      ]);
    });

    it('reports problems in a referenced schema once, at its own location', () => {
      const schema = {
        type: 'object',
        properties: {
          doctor: { $ref: '#/components/schemas/Doctor' },
          backupDoctor: { $ref: '#/components/schemas/Doctor' },
        },
      };

      expect(issuesOf(withSchema(schema, { schemas: { Doctor: { type: 'strng' } } }))).toEqual([
        {
          location: ['components', 'schemas', 'Doctor', 'type'],
          message: 'Unknown type "strng". Valid types are: string, number, integer, boolean, array, object.',
        },
      ]);
    });

    it('reports schema references to other files', () => {
      expect(issuesOf(withSchema({ $ref: 'schemas/doctor.yaml' }))).toEqual([
        { location: [...SCHEMA_LOCATION, '$ref'], message: expect.stringContaining('are not supported yet') },
      ]);
    });

    it('explains that OpenAPI 3.0 has no null type', () => {
      expect(issuesOf(withSchema({ type: 'null' }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'type'],
          message: 'OpenAPI 3.0 has no "null" type. Use nullable: true to allow null values.',
        },
      ]);
    });

    it('allows a list of types only in OpenAPI 3.1', () => {
      const schema = { type: ['string', 'null'] };

      expect(issuesOf(withSchema(schema))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'type'],
          message:
            'Expected a single type, such as "string". Lists of types need OpenAPI 3.1. ' +
            'In OpenAPI 3.0, use nullable: true to also allow null.',
        },
      ]);
      expect(() => parseOpenApiDocument(withSchema(schema, { version: '3.1.0' }))).not.toThrow();
    });

    it('reports unknown names in a list of types', () => {
      expect(issuesOf(withSchema({ type: ['string', 'nul'] }, { version: '3.1.0' }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'type', 1],
          message: 'Unknown type "nul". Valid types are: string, number, integer, boolean, array, object, null.',
        },
      ]);
    });

    it('explains how to mark a property as required', () => {
      const schema = { type: 'object', properties: { name: { type: 'string', required: true } } };

      expect(issuesOf(withSchema(schema))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'properties', 'name', 'required'],
          message:
            'Expected a list of property names, but found a boolean. To make a property required, ' +
            'add its name to the "required" list of the object that contains it.',
        },
      ]);
    });

    it('requires "required" to be a list of property names', () => {
      expect(issuesOf(withSchema({ type: 'object', required: 'name' }))).toEqual([
        { location: [...SCHEMA_LOCATION, 'required'], message: 'Expected a list of property names, such as ["id", "name"].' },
      ]);
    });

    it('reports nested schemas written as plain strings', () => {
      expect(issuesOf(withSchema({ type: 'object', properties: { name: 'string' } }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'properties', 'name'],
          message: 'Expected a schema object, but found the string "string".',
        },
      ]);
    });

    it('requires keywords such as allOf to contain a list', () => {
      expect(issuesOf(withSchema({ allOf: { type: 'object' } }))).toEqual([
        { location: [...SCHEMA_LOCATION, 'allOf'], message: 'Expected a list of schemas, but found an object.' },
      ]);
    });

    it('allows true and false as schemas only in OpenAPI 3.1, except for additionalProperties', () => {
      const schema = { type: 'object', properties: { anything: true }, additionalProperties: false };

      expect(issuesOf(withSchema(schema))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'properties', 'anything'],
          message: 'Expected a schema object, but found a boolean. Only OpenAPI 3.1 allows true or false as a schema.',
        },
      ]);
      expect(() => parseOpenApiDocument(withSchema(schema, { version: '3.1.0' }))).not.toThrow();
    });

    it('ignores fields next to $ref in OpenAPI 3.0, but checks them in 3.1', () => {
      const schema = { $ref: '#/components/schemas/Doctor', type: 'strng' };
      const schemas = { Doctor: { type: 'object' } };

      expect(() => parseOpenApiDocument(withSchema(schema, { schemas }))).not.toThrow();
      expect(issuesOf(withSchema(schema, { schemas, version: '3.1.0' }))).toEqual([
        { location: [...SCHEMA_LOCATION, 'type'], message: expect.stringContaining('Unknown type "strng"') },
      ]);
    });

    it('reports patterns that are not valid regular expressions', () => {
      const schema = {
        type: 'object',
        properties: { code: { type: 'string', pattern: '[A-Z' } },
        patternProperties: { '(': { type: 'string' } },
      };

      expect(issuesOf(withSchema(schema))).toEqual([
        {
          location: [...SCHEMA_LOCATION, 'patternProperties', '('],
          message: 'Invalid regular expression "(": Unterminated group.',
        },
        {
          location: [...SCHEMA_LOCATION, 'properties', 'code', 'pattern'],
          message: 'Invalid regular expression "[A-Z": Unterminated character class.',
        },
      ]);
    });

    it('reports references to named anchors such as "#doctor", which are not supported yet', () => {
      expect(issuesOf(withSchema({ $ref: '#doctor' }, { version: '3.1.0' }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, '$ref'],
          message:
            'References to named anchors, such as "#doctor", are not supported yet. Use a path such as "#/components/schemas/Doctor".',
        },
      ]);
      // OpenAPI 3.0 has no named anchors at all.
      expect(issuesOf(withSchema({ $ref: '#doctor' }))).toEqual([
        {
          location: [...SCHEMA_LOCATION, '$ref'],
          message:
            'Invalid reference "#doctor". References must point inside this document, such as "#/components/schemas/Doctor".',
        },
      ]);
    });
  });

  describe('parts with the wrong shape', () => {
    const okResponse = (fields: Record<string, unknown>): Record<string, unknown> => ({ '200': { description: 'OK', ...fields } });

    it.each([
      [
        'paths as a list',
        openApi('3.0.3', { paths: ['/items'] }),
        ['paths'],
        'Expected an object that maps paths such as "/doctors" to their operations, but found an array.',
      ],
      [
        'a path item that refers to text',
        openApi('3.1.0', { paths: { '/items': { $ref: '#/x-items' } }, 'x-items': 'GET only' }),
        ['x-items'],
        'Expected a path item object, but found the string "GET only".',
      ],
      [
        'responses as text',
        withResponses('200 OK'),
        RESPONSES_LOCATION,
        'Expected an object that maps status codes to responses, but found the string "200 OK".',
      ],
      [
        'content as text',
        withResponses(okResponse({ content: 'application/json' })),
        [...RESPONSES_LOCATION, '200', 'content'],
        'Expected an object that maps media types such as "application/json" to their details, but found the string "application/json".',
      ],
      [
        'a media type given as text',
        withResponses(okResponse({ content: { 'application/json': 'Doctor' } })),
        [...RESPONSES_LOCATION, '200', 'content', 'application/json'],
        'Expected a media type object, but found the string "Doctor".',
      ],
      [
        'a reference that is not text',
        withSchema({ $ref: 42 }),
        [...SCHEMA_LOCATION, '$ref'],
        'Expected a reference such as "#/components/schemas/Doctor", but found the number 42.',
      ],
      ['an empty list of types', withSchema({ type: [] }, { version: '3.1.0' }), [...SCHEMA_LOCATION, 'type'], 'Expected at least one type.'],
      [
        'a type that is not text',
        withSchema({ type: ['string', 5] }, { version: '3.1.0' }),
        [...SCHEMA_LOCATION, 'type', 1],
        'Expected a type name such as "string", but found the number 5.',
      ],
      [
        'a pattern that is not text',
        withSchema({ type: 'string', pattern: 5 }),
        [...SCHEMA_LOCATION, 'pattern'],
        'Expected a regular expression such as "^[A-Z]+$", but found the number 5.',
      ],
      [
        'properties as a list',
        withSchema({ type: 'object', properties: ['name'] }),
        [...SCHEMA_LOCATION, 'properties'],
        'Expected an object that maps names to schemas, but found an array.',
      ],
    ])('reports %s', (_, data, location, message) => {
      expect(issuesOf(data)).toEqual([{ location, message }]);
    });
  });

  describe('errors', () => {
    it('lists every problem in the error message', () => {
      const data = openApi('3.0.3', { info: { title: 'Test API' }, paths: { doctors: {} } });

      const error = captureError(
        () => parseOpenApiDocument(data, { source: 'openapi.yaml' }),
        InvalidOpenApiDocumentError,
      );

      expect(error.message).toBe(
        [
          'Invalid OpenAPI document "openapi.yaml": 2 problems found.',
          '  - info.version: Required field is missing.',
          '  - paths.doctors: Paths must start with "/", such as "/doctors".',
        ].join('\n'),
      );
      expect(error.source).toBe('openapi.yaml');
    });

    it('keeps checking inside parts of the document that have problems', () => {
      const jsonBody = (type: string) => ({ 'application/json': { schema: { type } } });
      const data = openApi('3.0.3', {
        paths: {
          doctors: { get: { responses: { '200': { description: 'OK', content: jsonBody('integr') } } } },
          '/a': { GET: { responses: { '200': { description: 'OK', content: jsonBody('strng') } } } },
          '/b': { get: { responses: { ok: { description: 'OK', content: jsonBody('numbr') } } } },
          '/c': { get: { responses: { '200': { description: 'OK', content: { json: { schema: { type: 'bool' } } } } } } },
        },
      });

      expect(issuesOf(data).map((issue) => formatLocation(issue.location))).toEqual([
        'paths.doctors',
        'paths.doctors.get.responses["200"].content["application/json"].schema.type',
        'paths["/a"].GET',
        'paths["/a"].GET.responses["200"].content["application/json"].schema.type',
        'paths["/b"].get.responses.ok',
        'paths["/b"].get.responses.ok.content["application/json"].schema.type',
        'paths["/c"].get.responses["200"].content.json',
        'paths["/c"].get.responses["200"].content.json.schema.type',
      ]);
    });

    it('can be caught as a ContractLensError', () => {
      const error = captureError(() => parseOpenApiDocument(null), InvalidOpenApiDocumentError);

      expect(error).toBeInstanceOf(ContractLensError);
      expect(error.name).toBe('InvalidOpenApiDocumentError');
    });
  });
});
