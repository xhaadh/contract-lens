import type { DocumentIssue } from './errors.js';
import type { OpenApiVersion } from './types.js';
import { describeValue, type JsonObject } from './values.js';

/** The result of checking a document's "openapi" field. */
export type VersionCheck =
  | { readonly ok: true; readonly version: OpenApiVersion; readonly openapi: string }
  | { readonly ok: false; readonly issue: DocumentIssue };

/** Matches the versions ContractLens supports, such as "3.0.3" or "3.1.0". */
const SUPPORTED_VERSION = /^3\.([01])\.\d+$/;

/**
 * Reads the "openapi" field at the top of the document and checks that
 * ContractLens supports that version.
 */
export function checkOpenApiVersion(document: JsonObject): VersionCheck {
  const { openapi, swagger } = document;

  if (openapi === undefined) {
    if (swagger !== undefined) {
      return failure(
        ['swagger'],
        'This is a Swagger 2.0 document. ContractLens supports OpenAPI 3.0 and 3.1. ' +
          'Convert the document to OpenAPI 3 first, for example with the swagger2openapi tool.',
      );
    }
    return failure(['openapi'], 'Required field is missing. Add the OpenAPI version, such as openapi: "3.1.0".');
  }
  if (typeof openapi === 'number') {
    // In YAML, `openapi: 3.1` is read as the number 3.1 rather than the text "3.1.0".
    return failure(
      ['openapi'],
      `Expected a string, but found the number ${openapi}. In YAML, put the version in quotes, such as openapi: "3.1.0".`,
    );
  }
  if (typeof openapi !== 'string') {
    return failure(['openapi'], `Expected a version string such as "3.1.0", but found ${describeValue(openapi)}.`);
  }

  const match = SUPPORTED_VERSION.exec(openapi);
  if (match === null) {
    return failure(
      ['openapi'],
      `Unsupported OpenAPI version "${openapi}". ContractLens supports OpenAPI 3.0 and 3.1, such as "3.0.3" or "3.1.0".`,
    );
  }
  return { ok: true, version: match[1] === '0' ? '3.0' : '3.1', openapi };
}

function failure(location: DocumentIssue['location'], message: string): VersionCheck {
  return { ok: false, issue: { location, message } };
}
