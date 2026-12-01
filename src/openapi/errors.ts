import { ContractLensError } from '../errors.js';
import { formatLocation, type DocumentLocation } from './location.js';

/** One problem found in an OpenAPI document. */
export interface DocumentIssue {
  /** Where the problem is, as the keys that lead to it from the top of the document. */
  readonly location: DocumentLocation;
  /** What is wrong, in plain language. */
  readonly message: string;
}

/** Thrown when an OpenAPI file can't be read, or isn't valid JSON or YAML. */
export class OpenApiFileError extends ContractLensError {
  /** The file path, as it was given. */
  readonly filePath: string;
  /** For syntax errors, the line of the problem, counting from 1. */
  readonly line?: number;
  /** For syntax errors, the column of the problem, counting from 1. */
  readonly column?: number;

  constructor(message: string, details: { filePath: string; line?: number; column?: number; cause?: unknown }) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.filePath = details.filePath;
    this.line = details.line;
    this.column = details.column;
  }
}

/**
 * Thrown when a document was read successfully, but isn't a valid
 * OpenAPI 3.0 or 3.1 document. `issues` lists every problem found.
 */
export class InvalidOpenApiDocumentError extends ContractLensError {
  readonly issues: readonly DocumentIssue[];
  /** Where the document came from, such as a file path, if known. */
  readonly source?: string;

  constructor(issues: readonly DocumentIssue[], source?: string) {
    super(formatIssues(issues, source));
    this.issues = issues;
    this.source = source;
  }
}

function formatIssues(issues: readonly DocumentIssue[], source: string | undefined): string {
  const subject = source === undefined ? 'Invalid OpenAPI document' : `Invalid OpenAPI document "${source}"`;
  const count = issues.length === 1 ? '1 problem' : `${issues.length} problems`;
  const lines = issues.map((issue) => `  - ${formatLocation(issue.location)}: ${issue.message}`);
  return [`${subject}: ${count} found.`, ...lines].join('\n');
}
