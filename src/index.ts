/**
 * The public API of the ContractLens package.
 *
 * This file is the package's front door. When another project writes
 * `import { ... } from '@xhaadh/contractlens'`, it receives exactly what this file
 * exports and nothing else. Code in other files stays internal, so it can be
 * reorganised freely without breaking anyone who uses the package.
 */

// Loading and checking OpenAPI documents.
export { loadOpenApiDocument } from './openapi/load.js';
export { parseOpenApiDocument, type ParseOpenApiOptions } from './openapi/parse.js';
export type {
  HttpMethod,
  MediaTypeDefinition,
  OpenApiDocument,
  OpenApiVersion,
  OperationDefinition,
  ResponseDefinition,
  SchemaObject,
} from './openapi/types.js';

// Finding the part of the contract that applies to a response.
export { resolveResponse } from './resolver/resolve.js';
export type { ResolvedResponse, ResolveFailure, ResolveResult, ResponseLookup } from './resolver/types.js';

// Checking a response against the contract.
export { validateResponse } from './validation/validate.js';
export { DEFAULT_SEVERITIES } from './validation/severity.js';
export type {
  ActualResponse,
  Mismatch,
  MismatchKind,
  Severity,
  SeveritySetting,
  ValidateOptions,
  ValidationResult,
} from './validation/types.js';

// Testing a running API.
export { runScenarios } from './scenarios/run.js';
export { InvalidRunConfigError, type ConfigIssue } from './scenarios/errors.js';
export type {
  Authentication,
  CompletedScenario,
  FailedScenario,
  ParameterValue,
  RequestFailure,
  RunConfig,
  Scenario,
  ScenarioResult,
  SentRequest,
} from './scenarios/types.js';

// Reports.
export { createReport } from './report/create-report.js';
export { formatReport } from './report/format-report.js';
export { formatJUnitReport } from './report/format-junit.js';
export { MISMATCH_CATEGORIES } from './report/categories.js';
export type {
  CheckReport,
  ContractInfo,
  Report,
  ReportedMismatch,
  ReportInput,
  ReportSummary,
  SpecificationProblem,
} from './report/types.js';

// Errors.
export { ContractLensError } from './errors.js';
export { InvalidOpenApiDocumentError, OpenApiFileError, type DocumentIssue } from './openapi/errors.js';
export type { DocumentLocation } from './openapi/location.js';
