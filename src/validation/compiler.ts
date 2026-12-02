/**
 * Prepares AJV validators for a document's schemas.
 */
import { Ajv2020, type AnySchema, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { OpenApiDocument } from '../openapi/types.js';
import { convertSchema, createConversionContext, SCHEMA_STORE_ID, type ConversionContext } from './convert-schema.js';

/** Everything needed to check responses against one document's schemas. */
export interface DocumentValidator {
  readonly ajv: Ajv2020;
  readonly conversion: ConversionContext;
  /** Validators for the document's schemas, so each schema is compiled only once. */
  readonly compiled: Map<unknown, ValidateFunction>;
}

/** Validators are created once per document and remembered here. */
const validators = new WeakMap<OpenApiDocument, DocumentValidator>();

export function validatorFor(document: OpenApiDocument): DocumentValidator {
  let validator = validators.get(document);
  if (validator === undefined) {
    validator = createValidator(document);
    validators.set(document, validator);
  }
  return validator;
}

function createValidator(document: OpenApiDocument): DocumentValidator {
  const ajv = new Ajv2020({
    // Report every problem, not only the first one.
    allErrors: true,
    // Include the schema and the data in each error, so mismatches can describe them.
    verbose: true,
    // OpenAPI schemas can contain keywords that plain JSON Schema doesn't know, such as "example".
    strict: false,
    // Don't print warnings, such as for unknown formats, to the console.
    logger: false,
  });
  // ajv-formats is an older CommonJS package, so TypeScript sees its function as `.default`.
  addFormats.default(ajv);

  const conversion = createConversionContext(document.raw, document.version);
  // Rewritten references point into this store. It fills up as schemas are converted.
  ajv.addSchema(conversion.store, SCHEMA_STORE_ID);
  return { ajv, conversion, compiled: new Map() };
}

/** Converts and compiles a schema from the document. The result is reused for later calls. */
export function compileSchema(validator: DocumentValidator, schema: unknown): ValidateFunction {
  let validate = validator.compiled.get(schema);
  if (validate === undefined) {
    const converted = convertSchema(schema, validator.conversion, true);
    validate = validator.ajv.compile(converted as AnySchema);
    validator.compiled.set(schema, validate);
  }
  return validate;
}

/** Compiles a schema that is already converted, such as one schema of a oneOf. */
export function compileConverted(validator: DocumentValidator, schema: unknown): ValidateFunction {
  // AJV remembers compiled schemas itself, so compiling the same object twice is cheap.
  return validator.ajv.compile(schema as AnySchema);
}
