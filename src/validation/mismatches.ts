/**
 * Turns AJV's errors into mismatches that say what the contract expected
 * and what the response contained.
 */
import type { ErrorObject, ValidateFunction } from 'ajv/dist/2020.js';
import { isJsonObject } from '../openapi/values.js';
import { compileConverted, type DocumentValidator } from './compiler.js';
import { count, describeData, describeSchema, describeValues, joinWithOr } from './describe.js';
import type { MismatchKind, UnratedMismatch } from './types.js';

type BodyPath = readonly (string | number)[];

/** Plain words for the comparisons in AJV's errors about numbers. */
const COMPARISONS: Readonly<Record<string, string>> = {
  '>=': 'at least',
  '>': 'greater than',
  '<=': 'at most',
  '<': 'less than',
};

/** Checks a body with a compiled validator and returns its mismatches, in the order of the body. */
export function findBodyMismatches(validator: DocumentValidator, validate: ValidateFunction, body: unknown): UnratedMismatch[] {
  if (validate(body)) {
    return [];
  }
  const errors = withoutCompositeNoise([...(validate.errors ?? [])], validator);

  const mismatches: UnratedMismatch[] = [];
  const seen = new Set<string>();
  for (const error of errors) {
    const mismatch = toMismatch(error, body, validator);
    if (mismatch === undefined) {
      continue;
    }
    // The same problem can be found twice, for example by two schemas combined with allOf.
    const key = JSON.stringify([mismatch.kind, mismatch.path, mismatch.expected, mismatch.received]);
    if (!seen.has(key)) {
      seen.add(key);
      mismatches.push(mismatch);
    }
  }
  const positions: KeyPositions = new WeakMap();
  return mismatches.sort((a, b) => compareBodyPositions(a.path, b.path, body, positions));
}

/**
 * When a value matches none of the schemas in a oneOf or anyOf, AJV reports
 * the errors of every schema it tried. The value was usually meant to match
 * one of them, so the errors of the others are noise. This keeps only the
 * errors of the closest schema.
 */
function withoutCompositeNoise(errors: readonly ErrorObject[], validator: DocumentValidator): ErrorObject[] {
  // First decide, for every oneOf and anyOf, which errors are noise. Then remove
  // them all in one pass, so a large body with many failing values stays fast.
  const noise = new Map<string, number>();
  const dropped = new Set<ErrorObject>();
  const replaced = new Map<ErrorObject, ErrorObject>();

  for (const composite of errors) {
    if (composite.keyword === 'if') {
      // An "if" error only repeats the errors of its "then" or "else" schema.
      dropped.add(composite);
      continue;
    }
    if (composite.keyword === 'contains') {
      // Only some items need to match "contains", so the others are allowed not to.
      // AJV still says why each of them didn't match, which is noise.
      const items: unknown[] = Array.isArray(composite.data) ? composite.data : [];
      const itemErrors = items.flatMap((item, index) =>
        schemaErrors(validator, composite.schema, item, `${composite.instancePath}/${index}`),
      );
      addCounts(noise, countByKey(itemErrors));
      continue;
    }
    if (composite.keyword !== 'oneOf' && composite.keyword !== 'anyOf') {
      continue;
    }
    const branches: unknown[] = Array.isArray(composite.schema) ? composite.schema : [];
    const results = branches.map((branch) => schemaErrors(validator, branch, composite.data, composite.instancePath));
    const closest = closestBranch(results, composite.instancePath);

    if (closest === undefined) {
      // Every schema expects a different type, so the value simply has the wrong type.
      addCounts(noise, countByKey(results.flat()));
      replaced.set(composite, combinedTypeError(composite, results));
      continue;
    }

    // Errors that only the other schemas produced are noise.
    const branchNoise = countByKey(results.filter((_, index) => index !== closest).flat());
    for (const error of results[closest] ?? []) {
      const key = errorKey(error);
      branchNoise.set(key, (branchNoise.get(key) ?? 0) - 1);
    }
    addCounts(noise, branchNoise);

    // When the closest schema's errors explain the problem, the general oneOf error isn't needed.
    if ((results[closest]?.length ?? 0) > 0) {
      dropped.add(composite);
    }
  }

  const kept: ErrorObject[] = [];
  for (const error of errors) {
    // Noise is removed first, even a oneOf that has a replacement: a oneOf inside a
    // schema the value wasn't close to is noise as a whole.
    const key = errorKey(error);
    const count = noise.get(key) ?? 0;
    if (count > 0) {
      noise.set(key, count - 1);
      continue;
    }
    if (!dropped.has(error)) {
      kept.push(replaced.get(error) ?? error);
    }
  }
  return kept;
}

/** Adds the positive counts of `extra` to `total`. */
function addCounts(total: Map<string, number>, extra: ReadonlyMap<string, number>): void {
  for (const [key, count] of extra) {
    if (count > 0) {
      total.set(key, (total.get(key) ?? 0) + count);
    }
  }
}

/** Checks a value from the body against one schema. `instancePath` is where the value is, so the errors' paths start at the body. */
function schemaErrors(validator: DocumentValidator, schema: unknown, data: unknown, instancePath: string): ErrorObject[] {
  const validate = compileConverted(validator, schema);
  if (validate(data)) {
    return [];
  }
  return (validate.errors ?? []).map((error) => ({ ...error, instancePath: instancePath + error.instancePath }));
}

/**
 * Picks the schema the value was most likely meant to match: one that
 * accepts the value's type, with the fewest errors. Returns undefined when
 * every schema rejects the value's type.
 */
function closestBranch(results: readonly ErrorObject[][], instancePath: string): number | undefined {
  let closest: number | undefined;
  results.forEach((errors, index) => {
    if (errors.some((error) => isTypeErrorAt(error, instancePath))) {
      return;
    }
    if (closest === undefined || errors.length < (results[closest]?.length ?? Infinity)) {
      closest = index;
    }
  });
  return closest;
}

function isTypeErrorAt(error: ErrorObject, instancePath: string): boolean {
  return error.keyword === 'type' && error.instancePath === instancePath;
}

/** One type error that lists every type the schemas accept, such as "string or integer". */
function combinedTypeError(composite: ErrorObject, results: readonly ErrorObject[][]): ErrorObject {
  const types = new Set<string>();
  for (const error of results.flat()) {
    if (isTypeErrorAt(error, composite.instancePath)) {
      const schema: unknown = error.schema;
      for (const type of Array.isArray(schema) ? schema : [schema]) {
        types.add(String(type));
      }
    }
  }
  return { ...composite, keyword: 'type', params: { type: [...types].join(',') }, schema: [...types] };
}

function errorKey(error: ErrorObject): string {
  return JSON.stringify([error.instancePath, error.keyword, error.params]);
}

function countByKey(errors: readonly ErrorObject[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const error of errors) {
    const key = errorKey(error);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function toMismatch(error: ErrorObject, body: unknown, validator: DocumentValidator): UnratedMismatch | undefined {
  // Errors about a single property name are summed up by the propertyNames error that follows them.
  if (error.propertyName !== undefined && error.keyword !== 'propertyNames') {
    return undefined;
  }
  const path = toBodyPath(error.instancePath, body);
  const params: Record<string, unknown> = error.params;
  const { data } = error;

  switch (error.keyword) {
    case 'required':
    case 'dependentRequired': {
      const name = String(params.missingProperty);
      const propertySchema = schemaOfProperty(error.parentSchema, name);
      const expected = describeSchema(propertySchema, validator.conversion.store) ?? 'a value';
      const condition =
        error.keyword === 'dependentRequired' ? ` It's required when "${String(params.property)}" is present.` : '';
      return mismatch(
        'missing-property',
        [...path, name],
        expected,
        'missing',
        `Required property is missing.${condition} Expected ${expected}.`,
      );
    }
    case 'additionalProperties':
    case 'unevaluatedProperties': {
      const name = String(params.additionalProperty ?? params.unevaluatedProperty);
      return unexpectedProperty([...path, name], valueOf(data, name));
    }
    case 'propertyNames': {
      const name = String(params.propertyName);
      if (isJsonObject(error.schema) && validator.conversion.addedNameChecks.has(error.schema)) {
        return unexpectedProperty([...path, name], valueOf(data, name));
      }
      return mismatch(
        'constraint',
        [...path, name],
        'a property name the contract allows',
        `property name "${name}"`,
        "The contract doesn't allow this property name.",
      );
    }
    case 'type': {
      const types = Array.isArray(error.schema) ? error.schema.map(String) : String(params.type).split(',');
      return expectation('wrong-type', path, joinWithOr(types), data);
    }
    case 'enum':
      return expectation('invalid-value', path, `one of ${describeValues(asArray(params.allowedValues))}`, data);
    case 'const':
      return expectation('invalid-value', path, JSON.stringify(params.allowedValue), data);
    case 'format':
      return expectation('invalid-format', path, `a valid ${String(params.format)}`, data);
    case 'minimum':
    case 'maximum':
    case 'exclusiveMinimum':
    case 'exclusiveMaximum': {
      const comparison = String(params.comparison);
      const words = COMPARISONS[comparison] ?? comparison;
      return expectation('constraint', path, `a number ${words} ${String(params.limit)}`, data);
    }
    case 'multipleOf':
      return expectation('constraint', path, `a multiple of ${String(params.multipleOf)}`, data);
    case 'minLength':
    case 'maxLength':
      return expectation('constraint', path, `${limitWord(error.keyword)} ${count(Number(params.limit), 'character')}`, data);
    case 'pattern':
      return expectation('constraint', path, `text matching the pattern ${String(params.pattern)}`, data);
    case 'minItems':
    case 'maxItems':
      return expectation('constraint', path, `${limitWord(error.keyword)} ${count(Number(params.limit), 'item')}`, data);
    case 'items':
    case 'unevaluatedItems':
      // The array has more items than the contract describes, for example after prefixItems with items: false.
      return expectation('constraint', path, `at most ${count(Number(params.limit), 'item')}`, data);
    case 'contains': {
      const min = Number(params.minContains);
      const max = typeof params.maxContains === 'number' ? params.maxContains : undefined;
      const amount =
        max === undefined ? `at least ${count(min, 'item')}` : max === min ? `exactly ${count(min, 'item')}` : `${min} to ${count(max, 'item')}`;
      return expectation('constraint', path, `${amount} matching the "contains" schema`, data);
    }
    case 'uniqueItems': {
      const positions = [Number(params.i), Number(params.j)].sort((a, b) => a - b);
      const received = `items ${positions.join(' and ')} are the same`;
      return mismatch('constraint', path, 'no duplicate items', received, `Expected no duplicate items, but ${received}.`);
    }
    case 'minProperties':
    case 'maxProperties': {
      const expected = `${limitWord(error.keyword)} ${count(Number(params.limit), 'property', 'properties')}`;
      const received = isJsonObject(data)
        ? `object with ${count(Object.keys(data).length, 'property', 'properties')}`
        : describeData(data);
      return mismatch('constraint', path, expected, received, `Expected ${expected}, but received ${received}.`);
    }
    case 'oneOf':
      if (Array.isArray(params.passingSchemas)) {
        return mismatch(
          'no-matching-schema',
          path,
          'a value that matches exactly one of the allowed schemas',
          `a value that matches ${params.passingSchemas.length} of them`,
          'Matches more than one of the allowed schemas, but must match exactly one.',
        );
      }
      return noMatchingSchema(path, data);
    case 'anyOf':
      return noMatchingSchema(path, data);
    case 'not':
      return mismatch(
        'no-matching-schema',
        path,
        'a value that the "not" schema rejects',
        describeData(data),
        'Matches a schema it must not match.',
      );
    case 'false schema':
      // A schema of `false` allows no value at all, for example `properties: { secret: false }`.
      return typeof path.at(-1) === 'string'
        ? unexpectedProperty(path, data)
        : mismatch('no-matching-schema', path, 'no value here', describeData(data), "The contract doesn't allow a value here.");
    default: {
      // Any keyword without wording of its own above. AJV's message reads like "must match ...".
      const rule = error.message ?? 'must be valid';
      return mismatch('constraint', path, rule, describeData(data), `The value ${rule}, but received ${describeData(data)}.`);
    }
  }
}

function mismatch(kind: MismatchKind, path: BodyPath, expected: string, received: string, message: string): UnratedMismatch {
  return { kind, path, expected, received, message };
}

/** A mismatch whose message is simply "Expected ..., but received ...". */
function expectation(kind: MismatchKind, path: BodyPath, expected: string, data: unknown): UnratedMismatch {
  const received = describeData(data);
  return mismatch(kind, path, expected, received, `Expected ${expected}, but received ${received}.`);
}

function unexpectedProperty(path: BodyPath, value: unknown): UnratedMismatch {
  return mismatch(
    'unexpected-property',
    path,
    'not in the contract',
    describeData(value),
    "The contract doesn't define this property.",
  );
}

function noMatchingSchema(path: BodyPath, data: unknown): UnratedMismatch {
  return mismatch(
    'no-matching-schema',
    path,
    'a value that matches one of the allowed schemas',
    describeData(data),
    "Doesn't match any of the allowed schemas.",
  );
}

/** "at least" for keywords such as minItems, "at most" for keywords such as maxItems. */
function limitWord(keyword: string): string {
  return keyword.startsWith('min') ? 'at least' : 'at most';
}

function schemaOfProperty(parentSchema: unknown, name: string): unknown {
  if (!isJsonObject(parentSchema) || !isJsonObject(parentSchema.properties)) {
    return undefined;
  }
  return Object.hasOwn(parentSchema.properties, name) ? parentSchema.properties[name] : undefined;
}

function valueOf(container: unknown, key: string | number): unknown {
  if (typeof key === 'number') {
    return Array.isArray(container) ? container[key] : undefined;
  }
  return isJsonObject(container) && Object.hasOwn(container, key) ? container[key] : undefined;
}

function asArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Turns AJV's position, a JSON Pointer such as "/doctors/0/id", into ["doctors", 0, "id"]. */
function toBodyPath(instancePath: string, body: unknown): BodyPath {
  const path: (string | number)[] = [];
  let current = body;
  for (const part of instancePath.split('/').slice(1)) {
    const name = part.replaceAll('~1', '/').replaceAll('~0', '~');
    const key = Array.isArray(current) ? Number(name) : name;
    path.push(key);
    current = valueOf(current, key);
  }
  return path;
}

/**
 * Orders paths the way the body is written: by the position of each
 * property in its object. Properties missing from the body come after the
 * ones that are present.
 */
function compareBodyPositions(a: BodyPath, b: BodyPath, body: unknown, positions: KeyPositions): number {
  let current = body;
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const keyA = a[index] ?? '';
    const keyB = b[index] ?? '';
    if (keyA !== keyB) {
      return positionOf(keyA, current, positions) - positionOf(keyB, current, positions);
    }
    current = valueOf(current, keyA);
  }
  return a.length - b.length;
}

/** The position of each property in its object, looked up once per object while sorting. */
type KeyPositions = WeakMap<object, Map<string, number>>;

function positionOf(key: string | number, container: unknown, positions: KeyPositions): number {
  if (typeof key === 'number') {
    return key;
  }
  if (!isJsonObject(container)) {
    return Number.MAX_SAFE_INTEGER;
  }
  let keys = positions.get(container);
  if (keys === undefined) {
    keys = new Map(Object.keys(container).map((name, index) => [name, index]));
    positions.set(container, keys);
  }
  return keys.get(key) ?? Number.MAX_SAFE_INTEGER;
}
