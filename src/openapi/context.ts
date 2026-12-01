import type { DocumentIssue } from './errors.js';
import { formatLocation, type DocumentLocation } from './location.js';
import type { OpenApiVersion } from './types.js';
import type { JsonObject } from './values.js';

/** What the code that reads one document shares while it works. */
export interface DocumentContext {
  /** The whole document, used to look up $ref references. */
  readonly document: JsonObject;
  readonly version: OpenApiVersion;
  /** The problems found so far. */
  readonly issues: readonly DocumentIssue[];
  /** Schemas that were already checked, so shared and recursive schemas are checked only once. */
  readonly checkedSchemas: WeakSet<object>;
  /** Records a problem at a location in the document. */
  report(location: DocumentLocation, message: string): void;
}

export function createDocumentContext(document: JsonObject, version: OpenApiVersion): DocumentContext {
  const issues: DocumentIssue[] = [];
  const reported = new Set<string>();

  return {
    document,
    version,
    issues,
    checkedSchemas: new WeakSet(),
    report(location, message) {
      // The same definition can be reached in more than one way, for example
      // through a shared response. Record each problem only once.
      const key = `${formatLocation(location)}: ${message}`;
      if (!reported.has(key)) {
        reported.add(key);
        issues.push({ location, message });
      }
    },
  };
}
