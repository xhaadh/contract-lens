/**
 * The exit codes of the contractlens command. A CI/CD pipeline reads them to
 * decide whether a step passed: 0 passes, anything else fails.
 */
export const EXIT_CODES = Object.freeze({
  /** Every check passed. Warnings are allowed. */
  passed: 0,
  /** A response broke the contract, or a request got no response. */
  failed: 1,
  /**
   * ContractLens couldn't run the checks: invalid arguments, configuration or
   * OpenAPI document. Also used when a report file couldn't be saved.
   */
  couldNotRun: 2,
});
