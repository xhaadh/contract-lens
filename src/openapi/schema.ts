/**
 * Checks that schemas are well formed: that nested schemas are objects,
 * types are spelled correctly, and $ref references point somewhere real.
 *
 * Whether actual response data matches a schema is a separate question,
 * answered when responses are validated.
 */
import type { DocumentContext } from './context.js';
import type { DocumentLocation } from './location.js';
import { resolveReference } from './references.js';
import type { OpenApiVersion } from './types.js';
import { describeValue, isJsonObject, type JsonObject } from './values.js';

/** Keywords whose value is one schema, such as `items`. */
const SINGLE_SCHEMA_KEYWORDS = [
  'items',
  'additionalProperties',
  'not',
  'contains',
  'propertyNames',
  'if',
  'then',
  'else',
  'unevaluatedItems',
  'unevaluatedProperties',
  'contentSchema',
];

/** Keywords whose value is a list of schemas, such as `allOf`. */
const SCHEMA_LIST_KEYWORDS = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];

/** Keywords whose value maps names to schemas, such as `properties`. */
const SCHEMA_MAP_KEYWORDS = ['properties', 'patternProperties', 'dependentSchemas', '$defs'];

/** The values the `type` keyword accepts in each OpenAPI version. */
const TYPE_NAMES: Record<OpenApiVersion, readonly string[]> = {
  '3.0': ['string', 'number', 'integer', 'boolean', 'array', 'object'],
  '3.1': ['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'],
};

/**
 * Checks a schema and every schema nested inside it. Referenced schemas are
 * checked too, at their own location in the document.
 */
export function checkSchema(
  context: DocumentContext,
  schema: unknown,
  location: DocumentLocation,
  allowBoolean = context.version === '3.1',
): void {
  if (typeof schema === 'boolean') {
    if (!allowBoolean) {
      context.report(location, 'Expected a schema object, but found a boolean. Only OpenAPI 3.1 allows true or false as a schema.');
    }
    return;
  }
  if (!isJsonObject(schema)) {
    context.report(location, `Expected a schema object, but found ${describeValue(schema)}.`);
    return;
  }
  // A schema can refer to itself, such as a department that contains departments.
  // Remembering checked schemas stops that from looping forever.
  if (context.checkedSchemas.has(schema)) {
    return;
  }
  context.checkedSchemas.add(schema);

  if (Object.hasOwn(schema, '$ref')) {
    checkReference(context, schema.$ref, [...location, '$ref']);
    // In OpenAPI 3.0, a $ref replaces the whole schema, so fields next to it are ignored.
    if (context.version === '3.0') {
      return;
    }
  }
  checkType(context, schema.type, [...location, 'type']);
  checkRequired(context, schema.required, [...location, 'required']);
  checkPatterns(context, schema, location);
  checkNestedSchemas(context, schema, location);
}

function checkReference(context: DocumentContext, ref: unknown, location: DocumentLocation): void {
  if (typeof ref !== 'string') {
    context.report(location, `Expected a reference such as "#/components/schemas/Doctor", but found ${describeValue(ref)}.`);
    return;
  }
  // OpenAPI 3.1 schemas may also point to a named anchor, such as "#doctor".
  if (context.version === '3.1' && ref.length > 1 && ref.startsWith('#') && !ref.startsWith('#/')) {
    context.report(
      location,
      `References to named anchors, such as "${ref}", are not supported yet. Use a path such as "#/components/schemas/Doctor".`,
    );
    return;
  }
  const target = resolveReference(context.document, ref);
  if (!target.ok) {
    context.report(location, target.message);
    return;
  }
  checkSchema(context, target.value, target.location);
}

function checkType(context: DocumentContext, type: unknown, location: DocumentLocation): void {
  if (type === undefined) {
    return;
  }
  if (!Array.isArray(type)) {
    checkTypeName(context, type, location);
    return;
  }
  if (context.version === '3.0') {
    context.report(
      location,
      'Expected a single type, such as "string". Lists of types need OpenAPI 3.1. In OpenAPI 3.0, use nullable: true to also allow null.',
    );
    return;
  }
  if (type.length === 0) {
    context.report(location, 'Expected at least one type.');
    return;
  }
  type.forEach((name: unknown, index) => {
    checkTypeName(context, name, [...location, index]);
  });
}

function checkTypeName(context: DocumentContext, name: unknown, location: DocumentLocation): void {
  const allowed = TYPE_NAMES[context.version];
  if (typeof name !== 'string') {
    context.report(location, `Expected a type name such as "string", but found ${describeValue(name)}.`);
  } else if (name === 'null' && context.version === '3.0') {
    context.report(location, 'OpenAPI 3.0 has no "null" type. Use nullable: true to allow null values.');
  } else if (!allowed.includes(name)) {
    context.report(location, `Unknown type "${name}". Valid types are: ${allowed.join(', ')}.`);
  }
}

function checkRequired(context: DocumentContext, required: unknown, location: DocumentLocation): void {
  if (required === undefined) {
    return;
  }
  if (typeof required === 'boolean') {
    // A common mistake carried over from older formats: `required: true` on the property itself.
    context.report(
      location,
      'Expected a list of property names, but found a boolean. To make a property required, ' +
        'add its name to the "required" list of the object that contains it.',
    );
  } else if (!Array.isArray(required) || !required.every((name: unknown) => typeof name === 'string')) {
    context.report(location, 'Expected a list of property names, such as ["id", "name"].');
  }
}

/** Checks that `pattern` and the keys of `patternProperties` are valid regular expressions. */
function checkPatterns(context: DocumentContext, schema: JsonObject, location: DocumentLocation): void {
  if (Object.hasOwn(schema, 'pattern')) {
    checkPattern(context, schema.pattern, [...location, 'pattern']);
  }
  if (isJsonObject(schema.patternProperties)) {
    for (const pattern of Object.keys(schema.patternProperties)) {
      checkPattern(context, pattern, [...location, 'patternProperties', pattern]);
    }
  }
}

/**
 * Checks one regular expression. Patterns are read the way JavaScript reads
 * them with the "u" (Unicode) flag, which is also how responses are checked.
 */
function checkPattern(context: DocumentContext, pattern: unknown, location: DocumentLocation): void {
  if (typeof pattern !== 'string') {
    context.report(location, `Expected a regular expression such as "^[A-Z]+$", but found ${describeValue(pattern)}.`);
    return;
  }
  try {
    new RegExp(pattern, 'u');
  } catch (error) {
    // JavaScript's message looks like "Invalid regular expression: /[/u: Unterminated character class".
    const reason = error instanceof Error ? error.message.replace(/^.*: /, '') : String(error);
    context.report(location, `Invalid regular expression "${pattern}": ${reason}.`);
  }
}

function checkNestedSchemas(context: DocumentContext, schema: JsonObject, location: DocumentLocation): void {
  for (const keyword of SINGLE_SCHEMA_KEYWORDS) {
    if (Object.hasOwn(schema, keyword)) {
      // OpenAPI 3.0 only allows true or false for additionalProperties.
      const allowBoolean = context.version === '3.1' || keyword === 'additionalProperties';
      checkSchema(context, schema[keyword], [...location, keyword], allowBoolean);
    }
  }

  for (const keyword of SCHEMA_LIST_KEYWORDS) {
    if (!Object.hasOwn(schema, keyword)) {
      continue;
    }
    const list = schema[keyword];
    if (!Array.isArray(list)) {
      context.report([...location, keyword], `Expected a list of schemas, but found ${describeValue(list)}.`);
      continue;
    }
    list.forEach((item: unknown, index) => {
      checkSchema(context, item, [...location, keyword, index]);
    });
  }

  for (const keyword of SCHEMA_MAP_KEYWORDS) {
    if (!Object.hasOwn(schema, keyword)) {
      continue;
    }
    const map = schema[keyword];
    if (!isJsonObject(map)) {
      context.report([...location, keyword], `Expected an object that maps names to schemas, but found ${describeValue(map)}.`);
      continue;
    }
    for (const [name, nested] of Object.entries(map)) {
      checkSchema(context, nested, [...location, keyword, name]);
    }
  }
}
