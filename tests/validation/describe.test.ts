import { describe, expect, it } from 'vitest';
import { SCHEMA_STORE_ID } from '../../src/validation/convert-schema.js';
import { count, describeData, describeSchema, describeValues, joinWithOr } from '../../src/validation/describe.js';

describe('describeData', () => {
  it.each([
    [null, 'null'],
    [[], 'array with 0 items'],
    [['a'], 'array with 1 item'],
    [[1, 2, 3], 'array with 3 items'],
    ['', 'string ""'],
    ['Dr. Ada', 'string "Dr. Ada"'],
    ['say "hi"', 'string "say \\"hi\\""'],
    [0, 'number 0'],
    [-1.5, 'number -1.5'],
    [false, 'boolean false'],
    [{ id: 1 }, 'object'],
    [undefined, 'undefined'],
  ])('describes %j as %s', (value, description) => {
    expect(describeData(value)).toBe(description);
  });

  it('shortens long text to 40 characters', () => {
    const description = describeData('a'.repeat(100));

    expect(description).toBe(`string "${'a'.repeat(37)}..."`);
  });
});

describe('describeSchema', () => {
  /** The schemas that references in converted schemas point to. */
  const store = {
    components: {
      schemas: {
        Name: { type: 'string' },
        Status: { enum: ['active', 'retired'] },
        Anything: {},
      },
    },
  };
  const ref = (name: string): { $ref: string } => ({ $ref: `${SCHEMA_STORE_ID}#/components/schemas/${name}` });

  it.each([
    ['any value', true],
    ['string', { type: 'string' }],
    ['string or null', { type: ['string', 'null'] }],
    ['integer, number or null', { type: ['integer', 'number', 'null'] }],
    ['string or null', { if: { type: 'null' }, else: { type: 'string' } }],
    ['one of "active", "retired"', { enum: ['active', 'retired'] }],
    ['"cat"', { const: 'cat' }],
    ['null', { const: null }],
    ['string', ref('Name')],
    ['one of "active", "retired"', ref('Status')],
    ['string', { allOf: [{ description: 'Has no type' }, ref('Name')] }],
  ])('describes the schema as %s: %j', (description, schema) => {
    expect(describeSchema(schema, store)).toBe(description);
  });

  it.each([
    ['false, which allows nothing', false],
    ['a schema with no type', { description: 'Anything goes' }],
    ['a reference to a schema with no type', ref('Anything')],
    ['a reference that leads nowhere', ref('Missing')],
    ['a reference outside the store', { $ref: '#/components/schemas/Name' }],
    ['null wrapped around a schema with no type', { if: { type: 'null' }, else: {} }],
    ['allOf without a type', { allOf: [{}, { minLength: 1 }] }],
  ])('says nothing about %s', (_, schema) => {
    expect(describeSchema(schema, store)).toBeUndefined();
  });

  it('is not fooled by "if" schemas that do more than allow null', () => {
    const schema = { if: { type: 'null', minimum: 1 }, else: { type: 'string' } };

    expect(describeSchema(schema, store)).toBeUndefined();
  });

  it('gives up on references that lead back to themselves, instead of following them forever', () => {
    const loopStore = { components: { schemas: { A: ref('B'), B: ref('A') } } };

    expect(describeSchema(ref('A'), loopStore)).toBeUndefined();
  });

  it('follows a chain of up to 10 references', () => {
    const schemas: Record<string, unknown> = { S10: { type: 'string' } };
    for (let index = 0; index < 10; index++) {
      schemas[`S${index}`] = ref(`S${index + 1}`);
    }

    expect(describeSchema(ref('S1'), { components: { schemas } })).toBe('string');
  });
});

describe('describeValues', () => {
  it('lists values as JSON', () => {
    expect(describeValues(['active', 2, null, true])).toBe('"active", 2, null, true');
  });

  it('shows the first 10 values of a long list and counts the rest', () => {
    const values = Array.from({ length: 25 }, (_, index) => index);

    expect(describeValues(values)).toBe('0, 1, 2, 3, 4, 5, 6, 7, 8, 9 and 15 more');
  });
});

describe('joinWithOr', () => {
  it.each([
    [[], ''],
    [['GET'], 'GET'],
    [['GET', 'POST'], 'GET or POST'],
    [['GET', 'POST', 'PUT'], 'GET, POST or PUT'],
  ])('joins %j as "%s"', (items, joined) => {
    expect(joinWithOr(items)).toBe(joined);
  });
});

describe('count', () => {
  it.each([
    [0, 'item', undefined, '0 items'],
    [1, 'item', undefined, '1 item'],
    [2, 'item', undefined, '2 items'],
    [1, 'property', 'properties', '1 property'],
    [3, 'property', 'properties', '3 properties'],
  ])('writes %i %s', (amount, singular, plural, text) => {
    expect(count(amount, singular, plural)).toBe(text);
  });
});
