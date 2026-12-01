/**
 * The shapes ContractLens uses to describe an OpenAPI document after loading it.
 *
 * OpenAPI documents are deeply nested. These types flatten the parts that
 * ContractLens needs into a simple list of operations and their responses.
 */

/** The OpenAPI versions ContractLens can read. */
export type OpenApiVersion = '3.0' | '3.1';

/** The HTTP methods an OpenAPI path can define, written in lowercase as OpenAPI requires. */
export const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

/** One of the HTTP methods in HTTP_METHODS, such as "get". */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/**
 * A schema exactly as written in the document, so it may contain $ref
 * references. OpenAPI 3.1 also allows `true`, meaning anything is valid,
 * and `false`, meaning nothing is valid.
 */
export type SchemaObject = boolean | { readonly [keyword: string]: unknown };

/** One format a response body can come in, such as JSON. */
export interface MediaTypeDefinition {
  /** The media type, such as "application/json". */
  readonly mediaType: string;
  /** The schema the body must match. Missing when the document doesn't describe the body. */
  readonly schema?: SchemaObject;
}

/** A response that an operation can return, as the document defines it. */
export interface ResponseDefinition {
  /** A status code such as "200", a range such as "2XX", or "default" for any other status. */
  readonly statusCode: string;
  /** The response's description, if it has one. */
  readonly description?: string;
  /** The formats the response body can come in. Empty when the response has no body. */
  readonly content: readonly MediaTypeDefinition[];
}

/** One HTTP method on one path, such as GET /doctors/{doctorId}. */
export interface OperationDefinition {
  readonly method: HttpMethod;
  /** The path as written in the document, such as "/doctors/{doctorId}". */
  readonly path: string;
  /** The operation's unique name, if the document gives one. */
  readonly operationId?: string;
  /** The responses this operation can return, in document order. */
  readonly responses: readonly ResponseDefinition[];
}

/** An OpenAPI document that has been loaded and checked. */
export interface OpenApiDocument {
  /** The OpenAPI version family: "3.0" or "3.1". */
  readonly version: OpenApiVersion;
  /** The exact version the document declares, such as "3.0.3". */
  readonly openapi: string;
  /** The API's title and version, from the document's info section. */
  readonly info: { readonly title: string; readonly version: string };
  /** Every operation in the document, in document order. */
  readonly operations: readonly OperationDefinition[];
  /** Where the document came from, such as a file path, if known. */
  readonly source?: string;
  /** The whole document as parsed, with $ref references left in place. */
  readonly raw: { readonly [key: string]: unknown };
}
