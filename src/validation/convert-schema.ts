/**
 * Converts OpenAPI schemas into the JSON Schema dialect that AJV checks
 * responses with (JSON Schema 2020-12).
 *
 * OpenAPI 3.1 schemas already use that dialect. OpenAPI 3.0 schemas differ
 * in a few ways, most visibly `nullable`. The conversion also:
 * - adds the check for unexpected properties, and
 * - rewrites every $ref to point at one shared store of converted schemas,
 *   so that any converted schema can be compiled on its own.
 */
import type { DocumentLocation } from '../openapi/location.js';
import { resolveReference } from '../openapi/references.js';
import type { OpenApiVersion } from '../openapi/types.js';
import { isJsonObject, type JsonObject } from '../openapi/values.js';

/** The ID that the store of converted reference targets is registered under in AJV. */
export const SCHEMA_STORE_ID = 'contractlens:schemas';

/** What converting one document's schemas keeps track of. */
export interface ConversionContext {
  /** The original document, where references are looked up. */
  readonly document: JsonObject;
  readonly version: OpenApiVersion;
  /**
   * The converted targets of references, at the same locations as in the
   * original document. Rewritten references point here.
   */
  readonly store: Record<string, unknown>;
  /** The locations of reference targets that are already in the store. */
  readonly storedTargets: Set<string>;
  /** The property name checks that ContractLens added, so their errors can be recognized. */
  readonly addedNameChecks: WeakSet<object>;
}

/** Keywords whose value is a schema for a value of its own, such as each array item. */
const VALUE_SCHEMA_KEYWORDS = new Set(['items', 'additionalProperties', 'unevaluatedItems', 'unevaluatedProperties']);

/** Keywords whose value is a schema that applies to the same value as its parent, or to part of it. */
const OTHER_SCHEMA_KEYWORDS = new Set(['not', 'if', 'then', 'else', 'contains', 'propertyNames', 'contentSchema']);

/** Keywords whose value is a list of schemas for array items, in order. */
const VALUE_SCHEMA_LIST_KEYWORDS = new Set(['prefixItems']);

/** Keywords whose value is a list of schemas that apply to the same value as their parent. */
const OTHER_SCHEMA_LIST_KEYWORDS = new Set(['allOf', 'anyOf', 'oneOf']);

/** Keywords whose value maps names to schemas for property values. */
const VALUE_SCHEMA_MAP_KEYWORDS = new Set(['properties', 'patternProperties']);

/** Keywords whose value maps names to other schemas. */
const OTHER_SCHEMA_MAP_KEYWORDS = new Set(['dependentSchemas', '$defs']);

/**
 * Keywords that are left out. ContractLens handles nullable itself, and the
 * others would change how references are resolved.
 */
const DROPPED_KEYWORDS = new Set(['nullable', '$id', '$schema', '$anchor', '$dynamicAnchor']);

/** Keywords that say whether properties a schema doesn't list are allowed. */
const OTHER_PROPERTIES_KEYWORDS = ['additionalProperties', 'patternProperties', 'unevaluatedProperties'];

/** Keywords that combine a schema with other schemas, which makes adding "null" to its type unsafe. */
const COMBINING_KEYWORDS = ['$ref', 'allOf', 'anyOf', 'oneOf', 'not', 'if', 'const'];

export function createConversionContext(document: JsonObject, version: OpenApiVersion): ConversionContext {
  return { document, version, store: {}, storedTargets: new Set(), addedNameChecks: new WeakSet() };
}

/**
 * Converts a schema and the schemas nested inside it.
 *
 * `describesValue` is true where the schema describes a value of its own:
 * the response body, a property's value or an array item. Only those places
 * get the check for unexpected properties, because schemas combined with
 * allOf must not reject each other's properties.
 */
export function convertSchema(schema: unknown, context: ConversionContext, describesValue: boolean): unknown {
  if (!isJsonObject(schema)) {
    // true, false, or a broken schema that loading the document already reported.
    return schema;
  }
  const converted: Record<string, unknown> =
    context.version === '3.0' && typeof schema.$ref === 'string'
      ? // In OpenAPI 3.0, a $ref replaces the whole schema, so the fields next to it are ignored.
        { $ref: convertReference(schema.$ref, context) }
      : convertKeywords(schema, context);

  if (describesValue) {
    addPropertyNameCheck(converted, schema, context);
  }
  // nullable only exists in OpenAPI 3.0. OpenAPI 3.1 writes type: ["string", "null"] instead.
  return context.version === '3.0' && schema.nullable === true ? allowNull(converted) : converted;
}

function convertKeywords(schema: JsonObject, context: ConversionContext): Record<string, unknown> {
  const converted: Record<string, unknown> = Object.fromEntries(
    Object.entries(schema)
      .filter(([keyword]) => !DROPPED_KEYWORDS.has(keyword))
      .map(([keyword, value]) => [keyword, convertKeyword(keyword, value, context)]),
  );
  if (context.version === '3.0') {
    convertExclusiveLimits(converted);
  }
  removeWriteOnlyRequirements(converted, schema, context);
  return converted;
}

function convertKeyword(keyword: string, value: unknown, context: ConversionContext): unknown {
  if (keyword === '$ref' && typeof value === 'string') {
    return convertReference(value, context);
  }
  if (VALUE_SCHEMA_KEYWORDS.has(keyword)) {
    return convertSchema(value, context, true);
  }
  if (OTHER_SCHEMA_KEYWORDS.has(keyword)) {
    return convertSchema(value, context, false);
  }
  if (Array.isArray(value) && VALUE_SCHEMA_LIST_KEYWORDS.has(keyword)) {
    return value.map((item: unknown) => convertSchema(item, context, true));
  }
  if (Array.isArray(value) && OTHER_SCHEMA_LIST_KEYWORDS.has(keyword)) {
    return value.map((item: unknown) => convertSchema(item, context, false));
  }
  if (isJsonObject(value) && VALUE_SCHEMA_MAP_KEYWORDS.has(keyword)) {
    return mapValues(value, (item) => convertSchema(item, context, true));
  }
  if (isJsonObject(value) && OTHER_SCHEMA_MAP_KEYWORDS.has(keyword)) {
    return mapValues(value, (item) => convertSchema(item, context, false));
  }
  // Everything else, such as enum, minimum or format, is copied as it is.
  return value;
}

/**
 * Makes sure the schema a reference points to is converted and in the
 * store, then returns the reference rewritten to point into the store.
 */
function convertReference(ref: string, context: ConversionContext): string {
  const target = resolveReference(context.document, ref);
  if (!target.ok) {
    // Loading the document already reported this. AJV will reject the reference too.
    return ref;
  }
  const key = JSON.stringify(target.location);
  if (!context.storedTargets.has(key)) {
    // Mark the target before converting it, so a schema that refers to itself doesn't loop forever.
    context.storedTargets.add(key);
    storeAt(context.store, target.location, convertSchema(target.value, context, false));
  }
  return `${SCHEMA_STORE_ID}${ref}`;
}

/**
 * Lets a schema also accept null, for OpenAPI 3.0's `nullable: true`.
 * ContractLens reads nullable as "null is also allowed", whatever else the
 * schema says.
 */
function allowNull(schema: Record<string, unknown>): Record<string, unknown> {
  const { type, enum: values } = schema;
  if (typeof type === 'string' && !COMBINING_KEYWORDS.some((keyword) => Object.hasOwn(schema, keyword))) {
    return {
      ...schema,
      type: [type, 'null'],
      ...(Array.isArray(values) && !values.includes(null) ? { enum: [...values, null] } : {}),
    };
  }
  // Otherwise check for null first, and apply the schema only to other values.
  return { if: { type: 'null' }, else: schema };
}

/** OpenAPI 3.0 writes `exclusiveMinimum: true` next to `minimum: 5`. JSON Schema 2020-12 writes `exclusiveMinimum: 5`. */
function convertExclusiveLimits(schema: Record<string, unknown>): void {
  const pairs = [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ] as const;
  for (const [exclusive, limit] of pairs) {
    if (typeof schema[exclusive] !== 'boolean') {
      continue;
    }
    if (schema[exclusive] === true && typeof schema[limit] === 'number') {
      schema[exclusive] = schema[limit];
      delete schema[limit];
    } else {
      delete schema[exclusive];
    }
  }
}

/**
 * OpenAPI says a required property marked writeOnly, such as a password, is
 * only required in requests. So responses don't need to include it.
 */
function removeWriteOnlyRequirements(
  converted: Record<string, unknown>,
  original: JsonObject,
  context: ConversionContext,
): void {
  const { required, properties } = original;
  if (!Array.isArray(required) || !isJsonObject(properties)) {
    return;
  }
  converted.required = required.filter(
    (name: unknown) =>
      typeof name !== 'string' || !Object.hasOwn(properties, name) || !isWriteOnly(properties[name], context),
  );
}

function isWriteOnly(schema: unknown, context: ConversionContext): boolean {
  if (!isJsonObject(schema)) {
    return false;
  }
  if (schema.writeOnly === true) {
    return true;
  }
  const target = typeof schema.$ref === 'string' ? lookUp(schema.$ref, context) : undefined;
  return isJsonObject(target) && target.writeOnly === true;
}

/**
 * Adds a check that reports properties the schema doesn't list. It's only
 * added when the schema lists its properties and says nothing about other
 * properties. Plain JSON Schema would allow any other property, but
 * unexpected properties are exactly what ContractLens is meant to find.
 */
function addPropertyNameCheck(converted: Record<string, unknown>, original: JsonObject, context: ConversionContext): void {
  if (Object.hasOwn(converted, 'propertyNames')) {
    return;
  }
  const names = listProperties(original, context, new Set());
  if (names === undefined || names.size === 0) {
    return;
  }
  const check = { enum: [...names] };
  context.addedNameChecks.add(check);
  converted.propertyNames = check;
}

/**
 * Collects the property names a schema lists, including those of the
 * schemas it's combined with, such as with allOf. Returns undefined when the
 * schema itself decides about other properties, for example with
 * additionalProperties.
 */
function listProperties(schema: unknown, context: ConversionContext, visited: Set<object>): Set<string> | undefined {
  const names = new Set<string>();
  if (!isJsonObject(schema) || visited.has(schema)) {
    return names;
  }
  visited.add(schema);

  // In OpenAPI 3.0, a $ref replaces the whole schema.
  if (context.version === '3.0' && typeof schema.$ref === 'string') {
    return listProperties(lookUp(schema.$ref, context), context, visited);
  }
  if (OTHER_PROPERTIES_KEYWORDS.some((keyword) => Object.hasOwn(schema, keyword))) {
    return undefined;
  }
  if (isJsonObject(schema.properties)) {
    for (const name of Object.keys(schema.properties)) {
      names.add(name);
    }
  }
  if (Array.isArray(schema.required)) {
    for (const name of schema.required) {
      if (typeof name === 'string') {
        names.add(name);
      }
    }
  }
  for (const part of combinedSchemas(schema, context)) {
    const partNames = listProperties(part, context, visited);
    if (partNames === undefined) {
      return undefined;
    }
    for (const name of partNames) {
      names.add(name);
    }
  }
  return names;
}

/** The schemas that apply to the same value as this one, such as its allOf members. */
function combinedSchemas(schema: JsonObject, context: ConversionContext): unknown[] {
  const parts: unknown[] = [];
  if (typeof schema.$ref === 'string') {
    parts.push(lookUp(schema.$ref, context));
  }
  for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
    const list = schema[keyword];
    if (Array.isArray(list)) {
      parts.push(...list);
    }
  }
  for (const keyword of ['if', 'then', 'else']) {
    if (Object.hasOwn(schema, keyword)) {
      parts.push(schema[keyword]);
    }
  }
  if (isJsonObject(schema.dependentSchemas)) {
    parts.push(...Object.values(schema.dependentSchemas));
  }
  return parts;
}

function lookUp(ref: string, context: ConversionContext): unknown {
  const target = resolveReference(context.document, ref);
  return target.ok ? target.value : undefined;
}

function mapValues(object: JsonObject, convert: (value: unknown) => unknown): Record<string, unknown> {
  return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, convert(value)]));
}

/** Puts a value into the store at a location, creating the objects along the way. */
function storeAt(store: Record<string, unknown>, location: DocumentLocation, value: unknown): void {
  let current: Record<string, unknown> = store;
  for (const [index, key] of location.entries()) {
    const name = String(key);
    if (index === location.length - 1) {
      defineValue(current, name, value);
      return;
    }
    const existing = Object.hasOwn(current, name) ? current[name] : undefined;
    if (isJsonObject(existing)) {
      current = existing;
    } else {
      const created: Record<string, unknown> = {};
      defineValue(current, name, created);
      current = created;
    }
  }
}

/** Sets a property in a way that also works for unusual names such as "__proto__". */
function defineValue(object: Record<string, unknown>, name: string, value: unknown): void {
  Object.defineProperty(object, name, { value, writable: true, enumerable: true, configurable: true });
}
