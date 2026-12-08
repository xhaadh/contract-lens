/**
 * Builds a report from validation results and specification errors.
 */
import { ContractLensError } from '../errors.js';
import { InvalidOpenApiDocumentError, OpenApiFileError } from '../openapi/errors.js';
import { formatLocation } from '../openapi/location.js';
import type { OpenApiDocument } from '../openapi/types.js';
import { describeValue } from '../openapi/values.js';
import type { ScenarioResult } from '../scenarios/types.js';
import type { Mismatch, MismatchKind, ValidationResult } from '../validation/types.js';
import { concernsBody, MISMATCH_CATEGORIES } from './categories.js';
import type {
  CheckReport,
  ContractInfo,
  Report,
  ReportedMismatch,
  ReportInput,
  ReportSummary,
  SpecificationProblem,
} from './types.js';

/**
 * Builds a report from the results of validateResponse and any problems
 * with the OpenAPI document. Print it with formatReport.
 */
export function createReport(input: ReportInput): Report {
  const checks = [...(input.results ?? []).map(toCheckReport), ...(input.scenarios ?? []).map(toScenarioCheck)];
  const specificationErrors = (input.specificationErrors ?? []).flatMap(toSpecificationProblems);
  const summary = summarize(checks, specificationErrors.length);
  return {
    passed: summary.failed === 0 && summary.specificationErrors === 0,
    ...(input.document === undefined ? {} : { contract: contractInfo(input.document) }),
    summary,
    specificationErrors,
    checks,
  };
}

function toCheckReport(result: ValidationResult): CheckReport {
  const { actual, operation, response } = result;
  return {
    passed: result.valid,
    endpoint: `${actual.method.toUpperCase()} ${actual.path}`,
    statusCode: actual.status,
    ...(actual.contentType === undefined ? {} : { contentType: actual.contentType }),
    ...(operation === undefined ? {} : { operation: `${operation.method.toUpperCase()} ${operation.path}` }),
    ...(operation?.operationId === undefined ? {} : { operationId: operation.operationId }),
    ...(response === undefined ? {} : { documentedStatus: response.statusCode }),
    errors: countSeverity(result.mismatches, 'error'),
    warnings: countSeverity(result.mismatches, 'warning'),
    mismatches: result.mismatches.map(toReportedMismatch),
  };
}

function toScenarioCheck(result: ScenarioResult): CheckReport {
  const { name, request, durationMs } = result;
  if ('error' in result) {
    return {
      passed: false,
      name,
      endpoint: `${request.method} ${request.path}`,
      url: request.url,
      durationMs,
      requestError: result.error.message,
      errors: 0,
      warnings: 0,
      mismatches: [],
    };
  }
  return { name, ...toCheckReport(result.validation), url: request.url, durationMs };
}

function toReportedMismatch(mismatch: Mismatch): ReportedMismatch {
  return {
    ...mismatch,
    category: MISMATCH_CATEGORIES[mismatch.kind],
    ...(concernsBody(mismatch.kind) ? { field: formatLocation(mismatch.path, '(response body)') } : {}),
  };
}

function countSeverity(mismatches: readonly Mismatch[], severity: Mismatch['severity']): number {
  return mismatches.filter((mismatch) => mismatch.severity === severity).length;
}

function toSpecificationProblems(error: ContractLensError): SpecificationProblem[] {
  if (error instanceof InvalidOpenApiDocumentError) {
    return error.issues.map((issue) => ({
      ...(error.source === undefined ? {} : { source: error.source }),
      location: formatLocation(issue.location),
      message: issue.message,
    }));
  }
  if (error instanceof OpenApiFileError) {
    return [
      {
        source: error.filePath,
        ...(error.line === undefined ? {} : { line: error.line }),
        ...(error.column === undefined ? {} : { column: error.column }),
        message: error.message,
      },
    ];
  }
  if (error instanceof ContractLensError) {
    return [{ message: error.message }];
  }
  // Other errors, such as a TypeError from a mistake in the calling code, aren't problems with the contract.
  throw new TypeError(
    `Expected "specificationErrors" to contain errors thrown by ContractLens, but got ${describeValue(error)}.`,
  );
}

function summarize(checks: readonly CheckReport[], specificationErrors: number): ReportSummary {
  const mismatchesByKind: Partial<Record<MismatchKind, number>> = {};
  for (const check of checks) {
    for (const { kind } of check.mismatches) {
      mismatchesByKind[kind] = (mismatchesByKind[kind] ?? 0) + 1;
    }
  }
  const passed = checks.filter((check) => check.passed).length;
  return {
    checks: checks.length,
    passed,
    failed: checks.length - passed,
    errors: sum(checks.map((check) => check.errors)),
    warnings: sum(checks.map((check) => check.warnings)),
    requestErrors: checks.filter((check) => check.requestError !== undefined).length,
    specificationErrors,
    mismatchesByKind,
  };
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, value) => total + value, 0);
}

function contractInfo(document: OpenApiDocument): ContractInfo {
  return {
    title: document.info.title,
    version: document.info.version,
    ...(document.source === undefined ? {} : { source: document.source }),
  };
}
