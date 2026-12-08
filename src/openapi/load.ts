/**
 * Reads an OpenAPI document from a JSON or YAML file on disk.
 */
import { readDataFile } from '../files/data-file.js';
import { OpenApiFileError } from './errors.js';
import { parseOpenApiDocument } from './parse.js';
import type { OpenApiDocument } from './types.js';

/**
 * Reads an OpenAPI 3.0 or 3.1 document from a .json, .yaml or .yml file,
 * checks it, and returns a summary of its operations and responses.
 *
 * @throws {OpenApiFileError} If the file can't be read, or isn't valid JSON or YAML.
 * @throws {InvalidOpenApiDocumentError} If the file isn't a valid OpenAPI document.
 */
export async function loadOpenApiDocument(filePath: string): Promise<OpenApiDocument> {
  const data = await readDataFile(filePath, 'OpenAPI file', (message, details) => new OpenApiFileError(message, details));
  return parseOpenApiDocument(data, { source: filePath });
}
