/**
 * Schema keywords that contracts use less often. Each test checks the
 * wording ContractLens gives for a broken rule.
 */
import { describe, expect, it } from 'vitest';
import { parseOpenApiDocument, validateResponse, type Mismatch } from '../../src/index.js';

type Version = '3.0.3' | '3.1.0';

/** Checks `body` against `schema`, as the body of GET /items, and returns the mismatches. */
function mismatchesFor(schema: unknown, body: unknown, version: Version = '3.1.0'): readonly Mismatch[] {
  const document = parseOpenApiDocument({
    openapi: version,
    info: { title: 'Keywords API', version: '1.0.0' },
    paths: { '/items': { get: { responses: { '200': { description: 'OK', content: { 'application/json': { schema } } } } } } },
  });
  return validateResponse(document, { method: 'GET', path: '/items', status: 200, body }).mismatches;
}

/** Path, kind, expected and received of each mismatch. */
function summarize(mismatches: readonly Mismatch[]): unknown[] {
  return mismatches.map(({ path, kind, expected, received }) => [path, kind, expected, received]);
}

describe('numbers', () => {
  it.each([
    [{ type: 'number', multipleOf: 5 }, 12, 'a multiple of 5', 'number 12'],
    [{ type: 'number', multipleOf: 0.5 }, 0.3, 'a multiple of 0.5', 'number 0.3'],
    [{ type: 'integer', maximum: 10 }, 11, 'a number at most 10', 'number 11'],
    [{ type: 'number', exclusiveMaximum: 10 }, 10, 'a number less than 10', 'number 10'],
    [{ type: 'number', exclusiveMinimum: 0 }, 0, 'a number greater than 0', 'number 0'],
  ])('checks %j', (schema, value, expected, received) => {
    expect(summarize(mismatchesFor(schema, value))).toEqual([[[], 'constraint', expected, received]]);
  });

  it('supports the OpenAPI 3.0 form of exclusiveMaximum, which is true or false', () => {
    const schema = { type: 'number', maximum: 10, exclusiveMaximum: true };

    expect(summarize(mismatchesFor(schema, 10, '3.0.3'))).toEqual([[[], 'constraint', 'a number less than 10', 'number 10']]);
    expect(mismatchesFor(schema, 9.99, '3.0.3')).toEqual([]);
  });

  it('accepts a whole number written with a decimal point as an integer, but not a fraction', () => {
    expect(mismatchesFor({ type: 'integer' }, 2.0)).toEqual([]);
    expect(summarize(mismatchesFor({ type: 'integer' }, 2.5))).toEqual([[[], 'wrong-type', 'integer', 'number 2.5']]);
  });
});

describe('text and lists', () => {
  it('checks the maximum length of text', () => {
    expect(summarize(mismatchesFor({ type: 'string', maxLength: 3 }, 'four'))).toEqual([
      [[], 'constraint', 'at most 3 characters', 'string "four"'],
    ]);
  });

  it('counts characters the way people do, so an emoji counts as one', () => {
    // JavaScript counts "🙂" as 2, because it is stored as two UTF-16 code units.
    expect(mismatchesFor({ type: 'string', maxLength: 2 }, '🙂🙂')).toEqual([]);
    expect(summarize(mismatchesFor({ type: 'string', maxLength: 2 }, '🙂🙂🙂'))).toEqual([
      [[], 'constraint', 'at most 2 characters', 'string "🙂🙂🙂"'],
    ]);
  });

  it('checks the maximum number of items', () => {
    expect(summarize(mismatchesFor({ type: 'array', maxItems: 2 }, [1, 2, 3]))).toEqual([
      [[], 'constraint', 'at most 2 items', 'array with 3 items'],
    ]);
  });

  it('checks that a list contains a matching item, without blaming the items that are allowed not to match', () => {
    expect(mismatchesFor({ type: 'array', contains: { type: 'integer' } }, ['one', 2])).toEqual([]);
    expect(mismatchesFor({ type: 'array', contains: { type: 'integer' } }, ['one', 'two'])).toEqual([
      {
        kind: 'constraint',
        severity: 'error',
        path: [],
        expected: 'at least 1 item matching the "contains" schema',
        received: 'array with 2 items',
        message: 'Expected at least 1 item matching the "contains" schema, but received array with 2 items.',
      },
    ]);
  });

  it.each([
    [{ minContains: 2 }, [1, 'two'], 'at least 2 items matching the "contains" schema'],
    // minContains is 1 unless the schema says otherwise, so maxContains: 1 means exactly 1.
    [{ maxContains: 1 }, [1, 2], 'exactly 1 item matching the "contains" schema'],
    [{ minContains: 2, maxContains: 2 }, [1, 2, 3], 'exactly 2 items matching the "contains" schema'],
    [{ minContains: 1, maxContains: 2 }, [1, 2, 3], '1 to 2 items matching the "contains" schema'],
  ])('checks how many items match "contains": %j', (limits, value, expected) => {
    const schema = { type: 'array', contains: { type: 'integer' }, ...limits };

    expect(summarize(mismatchesFor(schema, value))).toEqual([[[], 'constraint', expected, `array with ${value.length} items`]]);
  });

  it('still reports problems with every item that the items schema finds', () => {
    const schema = { type: 'array', items: { type: 'string', maxLength: 3 }, contains: { const: 'yes' } };

    expect(summarize(mismatchesFor(schema, ['no', 'nope']))).toEqual([
      [[], 'constraint', 'at least 1 item matching the "contains" schema', 'array with 2 items'],
      [[1], 'constraint', 'at most 3 characters', 'string "nope"'],
    ]);
  });

  it('reports an array with more items than the contract describes', () => {
    // prefixItems describes the first item. items: false forbids any more.
    const pair = { type: 'array', prefixItems: [{ type: 'integer' }], items: false };

    expect(mismatchesFor(pair, [1])).toEqual([]);
    expect(mismatchesFor(pair, [1, 2])).toEqual([
      {
        kind: 'constraint',
        severity: 'error',
        path: [],
        expected: 'at most 1 item',
        received: 'array with 2 items',
        message: 'Expected at most 1 item, but received array with 2 items.',
      },
    ]);
  });

  it('reports a value where the contract allows none', () => {
    const pair = { type: 'array', prefixItems: [{ type: 'integer' }, false] };

    expect(mismatchesFor(pair, [1, 2])).toEqual([
      {
        kind: 'no-matching-schema',
        severity: 'error',
        path: [1],
        expected: 'no value here',
        received: 'number 2',
        message: "The contract doesn't allow a value here.",
      },
    ]);
  });
});

describe('objects', () => {
  it.each([
    [{ type: 'object', minProperties: 1 }, {}, 'at least 1 property', 'object with 0 properties'],
    [{ type: 'object', maxProperties: 1 }, { a: 1, b: 2 }, 'at most 1 property', 'object with 2 properties'],
  ])('checks the number of properties: %j', (schema, value, expected, received) => {
    expect(mismatchesFor(schema, value)).toEqual([
      { kind: 'constraint', severity: 'error', path: [], expected, received, message: `Expected ${expected}, but received ${received}.` },
    ]);
  });

  it('reports a property that is required because another one is present', () => {
    const payment = {
      type: 'object',
      properties: { creditCard: { type: 'string' }, billingAddress: { type: 'string' } },
      dependentRequired: { creditCard: ['billingAddress'] },
    };

    expect(mismatchesFor(payment, {})).toEqual([]);
    expect(mismatchesFor(payment, { creditCard: '4111 1111 1111 1111' })).toEqual([
      {
        kind: 'missing-property',
        severity: 'error',
        path: ['billingAddress'],
        expected: 'string',
        received: 'missing',
        message: 'Required property is missing. It\'s required when "creditCard" is present. Expected string.',
      },
    ]);
  });

  it('checks property names against the rules the contract gives for them', () => {
    const lowercaseNames = { type: 'object', propertyNames: { pattern: '^[a-z]+$' } };

    expect(mismatchesFor(lowercaseNames, { name: 'Ada', Name: 'Ada' })).toEqual([
      {
        kind: 'constraint',
        severity: 'error',
        path: ['Name'],
        expected: 'a property name the contract allows',
        received: 'property name "Name"',
        message: "The contract doesn't allow this property name.",
      },
    ]);
  });

  it('reports a property whose schema is false as unexpected', () => {
    const user = { type: 'object', properties: { name: { type: 'string' }, password: false } };

    expect(summarize(mismatchesFor(user, { name: 'Ada', password: 'secret' }))).toEqual([
      [['password'], 'unexpected-property', 'not in the contract', 'string "secret"'],
    ]);
  });

  it('reports properties that unevaluatedProperties: false forbids, once each', () => {
    const doctor = {
      type: 'object',
      allOf: [{ properties: { id: { type: 'integer' } } }, { properties: { name: { type: 'string' } } }],
      unevaluatedProperties: false,
    };

    expect(mismatchesFor(doctor, { id: 1, name: 'Dr. Ada' })).toEqual([]);
    expect(summarize(mismatchesFor(doctor, { id: 1, name: 'Dr. Ada', shoeSize: 42 }))).toEqual([
      [['shoeSize'], 'unexpected-property', 'not in the contract', 'number 42'],
    ]);
  });
});

describe('combining schemas', () => {
  it('reports a value that matches a schema it must not match', () => {
    expect(mismatchesFor({ not: { type: 'string' } }, 'text')).toEqual([
      {
        kind: 'no-matching-schema',
        severity: 'error',
        path: [],
        expected: 'a value that the "not" schema rejects',
        received: 'string "text"',
        message: 'Matches a schema it must not match.',
      },
    ]);
  });

  it('reports what "then" requires when "if" matches, without a separate error for "if"', () => {
    const pet = {
      type: 'object',
      properties: { kind: { type: 'string' }, meows: { type: 'boolean' } },
      if: { properties: { kind: { const: 'cat' } } },
      then: { required: ['meows'] },
    };

    expect(mismatchesFor(pet, { kind: 'dog' })).toEqual([]);
    expect(summarize(mismatchesFor(pet, { kind: 'cat' }))).toEqual([[['meows'], 'missing-property', 'a value', 'missing']]);
    // The check for unexpected properties belongs to the object, not to "if". Otherwise
    // the extra property would make "if" fail, and the missing "meows" would go unnoticed.
    expect(summarize(mismatchesFor(pet, { kind: 'cat', color: 'black' }))).toEqual([
      [['color'], 'unexpected-property', 'not in the contract', 'string "black"'],
      [['meows'], 'missing-property', 'a value', 'missing'],
    ]);
  });

  it('reports a value that is not the one constant the contract allows', () => {
    expect(summarize(mismatchesFor({ const: 'cat' }, 'dog'))).toEqual([[[], 'invalid-value', '"cat"', 'string "dog"']]);
  });
});
