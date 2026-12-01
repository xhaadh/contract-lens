/**
 * Checks an OpenAPI 3.0 or 3.1 document and summarizes it as a list of
 * operations, each with the responses it can return.
 */
import { createDocumentContext, type DocumentContext } from './context.js';
import { InvalidOpenApiDocumentError } from './errors.js';
import type { DocumentLocation } from './location.js';
import { parsePathTemplate } from './path-template.js';
import { followReferences } from './references.js';
import { checkSchema } from './schema.js';
import {
  HTTP_METHODS,
  type HttpMethod,
  type MediaTypeDefinition,
  type OpenApiDocument,
  type OperationDefinition,
  type ResponseDefinition,
} from './types.js';
import { describeValue, isJsonObject, type JsonObject } from './values.js';
import { checkOpenApiVersion } from './version.js';

/** Options for parseOpenApiDocument. */
export interface ParseOpenApiOptions {
  /** Where the document came from, such as a file path. Shown in error messages. */
  readonly source?: string;
}

/** Fields a path item can contain, besides HTTP methods and "x-" extensions. */
const PATH_ITEM_FIELDS = new Set(['$ref', 'summary', 'description', 'servers', 'parameters']);

/** A status code such as "200". */
const STATUS_CODE = /^[1-5]\d\d$/;

/** A range of status codes such as "2XX". */
const STATUS_CODE_RANGE = /^[1-5]XX$/i;

/**
 * Checks that `data` is a valid OpenAPI 3.0 or 3.1 document, and returns a
 * summary of its operations and responses.
 *
 * `data` is a document that has already been parsed, for example with
 * JSON.parse. To read a document from a file, use loadOpenApiDocument.
 *
 * @throws {InvalidOpenApiDocumentError} If the document has problems. The error lists all of them.
 */
export function parseOpenApiDocument(data: unknown, options: ParseOpenApiOptions = {}): OpenApiDocument {
  const { source } = options;

  if (data === undefined || data === null) {
    throw new InvalidOpenApiDocumentError([{ location: [], message: 'The document is empty.' }], source);
  }
  if (!isJsonObject(data)) {
    const message = `Expected an object with fields such as "openapi" and "paths", but found ${describeValue(data)}.`;
    throw new InvalidOpenApiDocumentError([{ location: [], message }], source);
  }

  const versionCheck = checkOpenApiVersion(data);
  if (!versionCheck.ok) {
    // Without a supported version, the rest of the document can't be read reliably.
    throw new InvalidOpenApiDocumentError([versionCheck.issue], source);
  }

  const context = createDocumentContext(data, versionCheck.version);
  const info = readInfo(context);
  const operations = readPaths(context);

  if (context.issues.length > 0) {
    throw new InvalidOpenApiDocumentError(context.issues, source);
  }
  return {
    version: versionCheck.version,
    openapi: versionCheck.openapi,
    info,
    operations,
    ...(source === undefined ? {} : { source }),
    raw: data,
  };
}

function readInfo(context: DocumentContext): OpenApiDocument['info'] {
  const { info } = context.document;
  if (!isJsonObject(info)) {
    context.report(
      ['info'],
      info === undefined
        ? 'Required field is missing. Add an info section with a title and a version.'
        : `Expected an object with a title and a version, but found ${describeValue(info)}.`,
    );
    // Never returned to the caller: any reported problem makes parsing fail.
    return { title: '', version: '' };
  }
  return {
    title: readRequiredString(context, info.title, ['info', 'title']),
    version: readRequiredString(context, info.version, ['info', 'version']),
  };
}

function readRequiredString(context: DocumentContext, value: unknown, location: DocumentLocation): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined) {
    context.report(location, 'Required field is missing.');
  } else if (typeof value === 'number') {
    // In YAML, `version: 1.0` is read as the number 1, not the text "1.0".
    context.report(location, `Expected a string, but found the number ${value}. In YAML, put the value in quotes.`);
  } else {
    context.report(location, `Expected a string, but found ${describeValue(value)}.`);
  }
  return '';
}

function readPaths(context: DocumentContext): OperationDefinition[] {
  const { paths } = context.document;
  if (paths === undefined) {
    // OpenAPI 3.1 documents may leave out paths, for example when they only define components.
    if (context.version === '3.0') {
      context.report(['paths'], 'Required field is missing. OpenAPI 3.0 documents must have a paths section.');
    }
    return [];
  }
  if (!isJsonObject(paths)) {
    context.report(
      ['paths'],
      `Expected an object that maps paths such as "/doctors" to their operations, but found ${describeValue(paths)}.`,
    );
    return [];
  }

  const operations: OperationDefinition[] = [];
  const pathsByShape = new Map<string, string>();
  for (const [path, pathItem] of Object.entries(paths)) {
    if (isExtension(path)) {
      continue;
    }
    checkPathTemplate(context, path, pathsByShape);
    // Keep reading even after a problem, so problems further inside are reported too.
    operations.push(...readPathItem(context, path, pathItem, ['paths', path]));
  }
  return operations;
}

/**
 * Checks that a path such as "/doctors/{doctorId}" is a valid template, and
 * that no earlier path differs from it only in parameter names.
 */
function checkPathTemplate(context: DocumentContext, path: string, pathsByShape: Map<string, string>): void {
  const result = parsePathTemplate(path);
  if (!result.ok) {
    context.report(['paths', path], result.message);
    return;
  }
  const samePath = pathsByShape.get(result.template.shape);
  if (samePath === undefined) {
    pathsByShape.set(result.template.shape, path);
    return;
  }
  // For example "/pets/{petId}" and "/pets/{name}": a request can't tell them apart.
  context.report(
    ['paths', path],
    `This path is the same as "${samePath}" apart from parameter names. OpenAPI doesn't allow both, because requests can't tell them apart.`,
  );
}

function readPathItem(
  context: DocumentContext,
  path: string,
  value: unknown,
  location: DocumentLocation,
): OperationDefinition[] {
  // A path item can be a $ref to a path item defined elsewhere in the document.
  const pathItem = resolveObject(context, value, location, 'a path item');
  if (pathItem === undefined) {
    return [];
  }

  const operations: OperationDefinition[] = [];
  for (const [key, operation] of Object.entries(pathItem.value)) {
    const keyLocation = [...pathItem.location, key];
    const method = key.toLowerCase();
    if (!isHttpMethod(method)) {
      if (!PATH_ITEM_FIELDS.has(key) && !isExtension(key)) {
        context.report(
          keyLocation,
          `Unknown field "${key}". Expected an HTTP method such as "get", or an extension field starting with "x-".`,
        );
      }
      continue;
    }
    if (method !== key) {
      context.report(keyLocation, `Unknown field "${key}". HTTP methods must be lowercase, such as "${method}".`);
    }
    const definition = readOperation(context, method, path, operation, keyLocation);
    if (definition !== undefined) {
      operations.push(definition);
    }
  }
  return operations;
}

function readOperation(
  context: DocumentContext,
  method: HttpMethod,
  path: string,
  value: unknown,
  location: DocumentLocation,
): OperationDefinition | undefined {
  if (!isJsonObject(value)) {
    context.report(location, `Expected an operation object, but found ${describeValue(value)}.`);
    return undefined;
  }
  const { operationId } = value;
  if (operationId !== undefined && typeof operationId !== 'string') {
    context.report([...location, 'operationId'], `Expected a string, but found ${describeValue(operationId)}.`);
  }
  return {
    method,
    path,
    ...(typeof operationId === 'string' ? { operationId } : {}),
    responses: readResponses(context, value.responses, [...location, 'responses']),
  };
}

function readResponses(context: DocumentContext, value: unknown, location: DocumentLocation): ResponseDefinition[] {
  if (value === undefined) {
    // OpenAPI 3.1 made the responses of an operation optional.
    if (context.version === '3.0') {
      context.report(location, 'Required field is missing. In OpenAPI 3.0, every operation must list its responses.');
    }
    return [];
  }
  if (!isJsonObject(value)) {
    context.report(location, `Expected an object that maps status codes to responses, but found ${describeValue(value)}.`);
    return [];
  }

  const responses: ResponseDefinition[] = [];
  for (const [key, response] of Object.entries(value)) {
    if (isExtension(key)) {
      continue;
    }
    const statusCode = normalizeStatusCode(key);
    if (statusCode === undefined) {
      context.report(
        [...location, key],
        `Invalid status code "${key}". Use a status code such as "200", a range such as "2XX", or "default".`,
      );
    }
    // Read the response even if its status code is invalid, so problems inside it are reported too.
    const details = readResponse(context, response, [...location, key]);
    if (statusCode !== undefined && details !== undefined) {
      responses.push({ statusCode, ...details });
    }
  }
  return responses;
}

/** Returns the status code in its standard form, or undefined if it isn't valid. */
function normalizeStatusCode(key: string): string | undefined {
  if (key === 'default' || STATUS_CODE.test(key)) {
    return key;
  }
  // OpenAPI writes ranges with an uppercase X, but "2xx" is a common, harmless variation.
  if (STATUS_CODE_RANGE.test(key)) {
    return key.toUpperCase();
  }
  return undefined;
}

function readResponse(
  context: DocumentContext,
  value: unknown,
  location: DocumentLocation,
): Omit<ResponseDefinition, 'statusCode'> | undefined {
  // Responses are often a $ref to a shared response in components.responses.
  const response = resolveObject(context, value, location, 'a response');
  if (response === undefined) {
    return undefined;
  }
  const { description } = response.value;
  return {
    ...(typeof description === 'string' ? { description } : {}),
    content: readContent(context, response.value.content, [...response.location, 'content']),
  };
}

function readContent(context: DocumentContext, value: unknown, location: DocumentLocation): MediaTypeDefinition[] {
  if (value === undefined) {
    return [];
  }
  if (!isJsonObject(value)) {
    context.report(
      location,
      `Expected an object that maps media types such as "application/json" to their details, but found ${describeValue(value)}.`,
    );
    return [];
  }

  const definitions: MediaTypeDefinition[] = [];
  for (const [mediaType, mediaTypeObject] of Object.entries(value)) {
    const mediaTypeLocation = [...location, mediaType];
    if (!mediaType.includes('/')) {
      context.report(mediaTypeLocation, `Invalid media type "${mediaType}". Use a media type such as "application/json".`);
    }
    if (!isJsonObject(mediaTypeObject)) {
      context.report(mediaTypeLocation, `Expected a media type object, but found ${describeValue(mediaTypeObject)}.`);
      continue;
    }

    const { schema } = mediaTypeObject;
    if (schema === undefined) {
      definitions.push({ mediaType });
      continue;
    }
    checkSchema(context, schema, [...mediaTypeLocation, 'schema']);
    if (typeof schema === 'boolean' || isJsonObject(schema)) {
      definitions.push({ mediaType, schema });
    }
  }
  return definitions;
}

/**
 * Follows a $ref if the value is one, then checks that the result is an
 * object. Returns the object and its real location in the document.
 */
function resolveObject(
  context: DocumentContext,
  value: unknown,
  location: DocumentLocation,
  description: string,
): { value: JsonObject; location: DocumentLocation } | undefined {
  const result = followReferences(context.document, value, location);
  if (!result.ok) {
    context.report(result.location, result.message);
    return undefined;
  }
  if (!isJsonObject(result.value)) {
    context.report(result.location, `Expected ${description} object, but found ${describeValue(result.value)}.`);
    return undefined;
  }
  return { value: result.value, location: result.location };
}

function isHttpMethod(key: string): key is HttpMethod {
  return (HTTP_METHODS as readonly string[]).includes(key);
}

/** OpenAPI allows extra fields whose names start with "x-", for tools to use. */
function isExtension(key: string): boolean {
  return key.startsWith('x-');
}
