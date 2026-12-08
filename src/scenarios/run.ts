/**
 * Runs configured scenarios against a live API and checks the responses.
 */
import type { OpenApiDocument } from '../openapi/types.js';
import { validateResponse } from '../validation/validate.js';
import { checkRunConfig } from './config.js';
import { prepareRequest } from './request.js';
import { sendRequest } from './send.js';
import type { RunConfig, Scenario, ScenarioResult } from './types.js';

/** How long to wait for a response when the configuration doesn't say: 10 seconds. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Sends each scenario's request to the API, one at a time and in order, and
 * checks each response against the contract.
 *
 * Only the configured scenarios are sent, never every endpoint in the
 * contract. And nothing is sent at all unless every scenario is valid,
 * targets an operation the contract documents, and, for POST, PUT, PATCH
 * and DELETE, the configuration sets allowUnsafeMethods.
 *
 * @throws {InvalidRunConfigError} If the configuration has problems. No requests are sent.
 * @throws {InvalidOpenApiDocumentError} If a schema in the contract can't be used to check responses.
 */
export async function runScenarios(document: OpenApiDocument, config: RunConfig): Promise<ScenarioResult[]> {
  checkRunConfig(document, config);

  const results: ScenarioResult[] = [];
  for (const scenario of config.scenarios) {
    // One at a time: later scenarios may depend on earlier ones, and servers aren't flooded.
    results.push(await runScenario(document, config, scenario));
  }
  return results;
}

async function runScenario(document: OpenApiDocument, config: RunConfig, scenario: Scenario): Promise<ScenarioResult> {
  const request = prepareRequest(config, scenario);
  const outcome = await sendRequest(request, scenario.timeout ?? config.timeout ?? DEFAULT_TIMEOUT_MS);
  const shared = {
    name: scenario.name ?? `${request.method} ${request.path}`,
    request: { method: request.method, path: request.path, url: request.displayUrl },
    durationMs: outcome.durationMs,
  };
  if ('failure' in outcome) {
    return { ...shared, error: outcome.failure };
  }

  const { response } = outcome;
  const validation = validateResponse(
    document,
    {
      method: request.method,
      path: request.path,
      status: response.status,
      ...(response.contentType === undefined ? {} : { contentType: response.contentType }),
      bodyText: response.bodyText,
    },
    {
      ...(config.severities === undefined ? {} : { severities: config.severities }),
      ...(scenario.expectedStatus === undefined ? {} : { expectedStatus: scenario.expectedStatus }),
    },
  );
  return { ...shared, validation };
}
