/**
 * Unusual but valid responses: odd property names, bodies that are a
 * single value, deep nesting and large bodies.
 */
import { describe, expect, it } from 'vitest';
import { createReport, parseOpenApiDocument, validateResponse, type ActualResponse, type Mismatch } from '../../src/index.js';

/** A contract whose GET /items response has a JSON body described by `schema`. */
function documentWith(schema: unknown, schemas: Record<string, unknown> = {}) {
  return parseOpenApiDocument({
    openapi: '3.1.0',
    info: { title: 'Edge cases API', version: '1.0.0' },
    paths: { '/items': { get: { responses: { '200': { description: 'OK', content: { 'application/json': { schema } } } } } } },
    components: { schemas },
  });
}

/** Checks a response from GET /items. */
function check(schema: unknown, response: Partial<ActualResponse>, schemas?: Record<string, unknown>) {
  return validateResponse(documentWith(schema, schemas), { method: 'GET', path: '/items', status: 200, ...response });
}

/** Path, kind, expected and received of each mismatch. */
function summarize(mismatches: readonly Mismatch[]): unknown[] {
  return mismatches.map(({ path, kind, expected, received }) => [path, kind, expected, received]);
}

describe('property names', () => {
  // AJV writes paths as JSON Pointers, where "/" becomes "~1" and "~" becomes "~0".
  const names = ['a/b', 'c~d', '~1', 'e.f', 'with space', 'naïve', '名前', '🙂', '', '0'];
  const schema = {
    type: 'object',
    properties: Object.fromEntries(names.map((name) => [name, { type: 'integer' }])),
  };

  it('reports properties with any characters in their names, with the names as written', () => {
    const body = Object.fromEntries(names.map((name) => [name, 'not a number']));

    // Mismatches follow the order of the body. JavaScript puts names like "0" first in every object.
    expect(Object.keys(body)[0]).toBe('0');
    expect(check(schema, { body }).mismatches.map((mismatch) => mismatch.path)).toEqual(Object.keys(body).map((name) => [name]));
  });

  it('reports unexpected properties with such names', () => {
    const body = { 'a/b': 1, 'x/y': 2, 'p~q': 3, 'r~1s': 4 };

    expect(summarize(check(schema, { body }).mismatches)).toEqual([
      [['x/y'], 'unexpected-property', 'not in the contract', 'number 2'],
      [['p~q'], 'unexpected-property', 'not in the contract', 'number 3'],
      [['r~1s'], 'unexpected-property', 'not in the contract', 'number 4'],
    ]);
  });

  it('keeps a property named like a number as a name, not a position in a list', () => {
    const [mismatch] = check(schema, { body: { '0': 'zero' } }).mismatches;

    expect(mismatch?.path).toEqual(['0']);
  });

  it('writes such names in reports so they can be told apart', () => {
    const result = check(
      { type: 'array', items: schema },
      { body: [{ 'a/b': 'x', 'e.f': 'x', '名前': 'x', '0': 'x' }] },
    );

    const [checkReport] = createReport({ results: [result] }).checks;

    expect(checkReport?.mismatches.map((mismatch) => mismatch.field)).toEqual([
      '[0]["0"]',
      '[0]["a/b"]',
      '[0]["e.f"]',
      '[0]["名前"]',
    ]);
  });
});

describe('bodies that are a single value', () => {
  it.each([
    ['0', { type: 'integer' }],
    ['false', { type: 'boolean' }],
    ['""', { type: 'string' }],
    ['null', { type: 'null' }],
    ['[]', { type: 'array' }],
    ['{}', { type: 'object' }],
  ])('accepts the JSON body %s, which is not the same as no body', (bodyText, schema) => {
    expect(check(schema, { contentType: 'application/json', bodyText })).toMatchObject({ valid: true, mismatches: [] });
  });

  it.each([
    ['0', 'number 0'],
    ['false', 'boolean false'],
    ['""', 'string ""'],
    ['null', 'null'],
  ])('reports the JSON body %s when the contract expects an object', (bodyText, received) => {
    const result = check({ type: 'object' }, { contentType: 'application/json', bodyText });

    expect(summarize(result.mismatches)).toEqual([[[], 'wrong-type', 'object', received]]);
  });

  it('treats a body of only spaces and line breaks as no body', () => {
    const result = check({ type: 'object' }, { contentType: 'application/json', bodyText: ' \r\n\t ' });

    expect(summarize(result.mismatches)).toEqual([[[], 'missing-body', 'a application/json body', 'no body']]);
  });
});

describe('size', () => {
  it('reports a problem deep inside nested objects with its full path', () => {
    const schemas = {
      Folder: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' }, child: { $ref: '#/components/schemas/Folder' } },
      },
    };
    // 500 folders, each inside the one before. The innermost one has a number as its name.
    let body: Record<string, unknown> = { name: 42 };
    for (let level = 0; level < 499; level++) {
      body = { name: `Folder ${level}`, child: body };
    }

    const result = check({ $ref: '#/components/schemas/Folder' }, { body }, schemas);

    expect(summarize(result.mismatches)).toEqual([[[...Array<string>(499).fill('child'), 'name'], 'wrong-type', 'string', 'number 42']]);
  });

  it('checks a large list quickly, even when every item fails', () => {
    // Each item is meant to be a cat or a dog, so each failing item makes ContractLens
    // work out which of the two it was closer to. That once took seconds for large lists.
    const schemas = {
      Cat: { type: 'object', required: ['meows'], properties: { meows: { type: 'boolean' } } },
      Dog: { type: 'object', required: ['barks'], properties: { barks: { type: 'boolean' } } },
    };
    const pet = { oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }] };
    const body = Array.from({ length: 5000 }, () => ({ meows: 'yes' }));

    const started = performance.now();
    const result = check({ type: 'array', items: pet }, { body }, schemas);
    const elapsedMs = performance.now() - started;

    expect(result.mismatches).toHaveLength(5000);
    expect(result.mismatches[4999]).toMatchObject({ path: [4999, 'meows'], kind: 'wrong-type' });
    // It takes about 0.2 seconds. The limit is generous, so that slow computers pass too.
    expect(elapsedMs).toBeLessThan(5000);
  });
});
