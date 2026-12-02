import { describe, expect, it } from 'vitest';
import type { OpenApiVersion } from '../../src/index.js';
import { convertSchema, createConversionContext, SCHEMA_STORE_ID } from '../../src/validation/convert-schema.js';

/** Converts a schema that describes a value of its own, such as a response body. */
function convert(
  schema: unknown,
  options: { version?: OpenApiVersion; schemas?: Record<string, unknown> } = {},
): { converted: unknown; store: Record<string, unknown> } {
  const context = createConversionContext({ components: { schemas: options.schemas ?? {} } }, options.version ?? '3.0');
  return { converted: convertSchema(schema, context, true), store: context.store };
}

/** Where rewritten references to component schemas point. */
const STORE = `${SCHEMA_STORE_ID}#/components/schemas`;

describe('convertSchema', () => {
  describe('nullable in OpenAPI 3.0', () => {
    it('adds "null" to the type', () => {
      expect(convert({ type: 'string', nullable: true }).converted).toEqual({ type: ['string', 'null'] });
    });

    it('adds null to the allowed values of an enum', () => {
      expect(convert({ type: 'string', enum: ['a', 'b'], nullable: true }).converted).toEqual({
        type: ['string', 'null'],
        enum: ['a', 'b', null],
      });
    });

    it('checks for null first when the schema has no plain type', () => {
      const schemas = { Department: { type: 'object' } };

      expect(convert({ allOf: [{ $ref: '#/components/schemas/Department' }], nullable: true }, { schemas }).converted).toEqual({
        if: { type: 'null' },
        else: { allOf: [{ $ref: `${STORE}/Department` }] },
      });
    });

    it('is dropped in OpenAPI 3.1, which has no such keyword', () => {
      expect(convert({ type: 'string', nullable: true }, { version: '3.1' }).converted).toEqual({ type: 'string' });
    });
  });

  it('converts the OpenAPI 3.0 form of exclusiveMinimum and exclusiveMaximum', () => {
    expect(convert({ type: 'number', minimum: 0, exclusiveMinimum: true }).converted).toEqual({
      type: 'number',
      exclusiveMinimum: 0,
    });
    expect(convert({ type: 'number', maximum: 9, exclusiveMaximum: false }).converted).toEqual({
      type: 'number',
      maximum: 9,
    });
  });

  describe('references', () => {
    it('points references into the store, which holds the converted target', () => {
      const schemas = { Badge: { type: 'string', nullable: true } };

      const { converted, store } = convert({ $ref: '#/components/schemas/Badge' }, { schemas });

      expect(converted).toEqual({ $ref: `${STORE}/Badge` });
      expect(store).toEqual({ components: { schemas: { Badge: { type: ['string', 'null'] } } } });
    });

    it('ignores fields next to $ref in OpenAPI 3.0, but keeps them in 3.1', () => {
      const schemas = { Badge: { type: 'string' } };
      const schema = { $ref: '#/components/schemas/Badge', maxLength: 5 };

      expect(convert(schema, { schemas }).converted).toEqual({ $ref: `${STORE}/Badge` });
      expect(convert(schema, { schemas, version: '3.1' }).converted).toEqual({ $ref: `${STORE}/Badge`, maxLength: 5 });
    });

    it('stores a schema that refers to itself once', () => {
      const schemas = {
        Node: {
          type: 'object',
          properties: { children: { type: 'array', items: { $ref: '#/components/schemas/Node' } } },
        },
      };

      const { store } = convert({ $ref: '#/components/schemas/Node' }, { schemas });

      expect(store).toEqual({
        components: {
          schemas: {
            Node: {
              type: 'object',
              properties: {
                children: {
                  type: 'array',
                  items: { $ref: `${STORE}/Node`, propertyNames: { enum: ['children'] } },
                },
              },
            },
          },
        },
      });
    });
  });

  describe('the check for unexpected properties', () => {
    it('lists the allowed property names where a schema describes a value', () => {
      expect(convert({ type: 'object', required: ['id'], properties: { name: { type: 'string' } } }).converted).toEqual({
        type: 'object',
        required: ['id'],
        properties: { name: { type: 'string' } },
        propertyNames: { enum: ['name', 'id'] },
      });
    });

    it('includes the properties of combined schemas, without adding checks inside them', () => {
      const schemas = { Doctor: { type: 'object', properties: { id: { type: 'integer' } } } };
      const specialist = {
        allOf: [{ $ref: '#/components/schemas/Doctor' }, { properties: { license: { type: 'string' } } }],
      };

      const { converted, store } = convert(specialist, { schemas });

      expect(converted).toEqual({
        allOf: [{ $ref: `${STORE}/Doctor` }, { properties: { license: { type: 'string' } } }],
        propertyNames: { enum: ['id', 'license'] },
      });
      expect(store).toEqual({ components: { schemas: { Doctor: { type: 'object', properties: { id: { type: 'integer' } } } } } });
    });

    it.each([false, true])('is left out when the schema sets additionalProperties: %s itself', (additionalProperties) => {
      const schema = { type: 'object', properties: { a: {} }, additionalProperties };

      expect(convert(schema).converted).not.toHaveProperty('propertyNames');
    });

    it('is left out for objects that list no properties', () => {
      expect(convert({ type: 'object' }).converted).toEqual({ type: 'object' });
    });
  });

  it('does not require write-only properties', () => {
    const schema = { type: 'object', required: ['id', 'password'], properties: { id: {}, password: { writeOnly: true } } };

    expect(convert(schema).converted).toMatchObject({ required: ['id'] });
  });
});
