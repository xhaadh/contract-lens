import { ContractLensError } from '../errors.js';
import { formatLocation, type DocumentLocation } from '../openapi/location.js';

/** One problem in a run's configuration. */
export interface ConfigIssue {
  /** Where the problem is, such as ["scenarios", 0, "method"]. */
  readonly location: DocumentLocation;
  readonly message: string;
}

/**
 * Thrown by runScenarios when the configuration has problems. No request is
 * sent until all of them are fixed. `issues` lists every problem found.
 */
export class InvalidRunConfigError extends ContractLensError {
  readonly issues: readonly ConfigIssue[];

  constructor(issues: readonly ConfigIssue[]) {
    const count = issues.length === 1 ? '1 problem' : `${issues.length} problems`;
    const lines = issues.map((issue) => `  - ${formatLocation(issue.location, '(configuration)')}: ${issue.message}`);
    super([`Invalid scenario configuration: ${count} found. No requests were sent.`, ...lines].join('\n'));
    this.issues = issues;
  }
}
