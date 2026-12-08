import type { ContractLensError } from '../errors.js';
import type { OpenApiDocument } from '../openapi/types.js';
import type { ScenarioResult } from '../scenarios/types.js';
import type { Mismatch, MismatchKind, ValidationResult } from '../validation/types.js';

/** What a report is made from. */
export interface ReportInput {
  /** The results of validateResponse, one for each checked response. */
  readonly results?: readonly ValidationResult[];
  /** The results of runScenarios. */
  readonly scenarios?: readonly ScenarioResult[];
  /**
   * Problems with the OpenAPI document itself: errors thrown by
   * loadOpenApiDocument, parseOpenApiDocument or validateResponse.
   */
  readonly specificationErrors?: readonly ContractLensError[];
  /** The contract the responses were checked against, so the report can name it. */
  readonly document?: OpenApiDocument;
}

/**
 * A report on checked responses. It only contains plain data, so it can be
 * printed with formatReport or saved as JSON.
 */
export interface Report {
  /** True when no check failed and the contract has no specification errors. */
  readonly passed: boolean;
  /** The contract the responses were checked against, when known. */
  readonly contract?: ContractInfo;
  readonly summary: ReportSummary;
  /** Problems with the OpenAPI document itself, rather than with the API's responses. */
  readonly specificationErrors: readonly SpecificationProblem[];
  /** One entry for each checked response. */
  readonly checks: readonly CheckReport[];
}

export interface ContractInfo {
  readonly title: string;
  readonly version: string;
  /** The file the contract was loaded from, if any. */
  readonly source?: string;
}

/** Totals for the whole report. */
export interface ReportSummary {
  /** How many responses were checked. */
  readonly checks: number;
  readonly passed: number;
  readonly failed: number;
  /** Mismatches with the severity "error", across all checks. */
  readonly errors: number;
  /** Mismatches with the severity "warning", across all checks. */
  readonly warnings: number;
  /** Scenarios that got no response, for example because of a timeout. */
  readonly requestErrors: number;
  readonly specificationErrors: number;
  /** How many mismatches of each kind were found, such as { "wrong-type": 2 }. */
  readonly mismatchesByKind: Readonly<Partial<Record<MismatchKind, number>>>;
}

/** The report on one checked response, or on one scenario. */
export interface CheckReport {
  /** True when a response arrived and has no mismatches with the severity "error". */
  readonly passed: boolean;
  /** The scenario's name, for checks that came from runScenarios. */
  readonly name?: string;
  /** The request, such as "GET /doctors/42". */
  readonly endpoint: string;
  /** The full URL that was requested, for checks that came from runScenarios. */
  readonly url?: string;
  /** The response's HTTP status code. Missing when no response arrived. */
  readonly statusCode?: number;
  readonly contentType?: string;
  /** How long the request took, in milliseconds. */
  readonly durationMs?: number;
  /** Why no response arrived, such as a timeout. */
  readonly requestError?: string;
  /** The documented operation the request matched, such as "GET /doctors/{doctorId}". */
  readonly operation?: string;
  readonly operationId?: string;
  /** The documented response that applied: a status code, a range such as "4XX", or "default". */
  readonly documentedStatus?: string;
  readonly errors: number;
  readonly warnings: number;
  readonly mismatches: readonly ReportedMismatch[];
}

/** A mismatch, with what a report shows about it. */
export interface ReportedMismatch extends Mismatch {
  /** A short name for the kind of mismatch, such as "Wrong type". */
  readonly category: string;
  /**
   * Where in the body the mismatch is, written like JavaScript, such as
   * "doctors[0].id". Missing when it concerns the response as a whole.
   */
  readonly field?: string;
}

/** A problem with the OpenAPI document itself. */
export interface SpecificationProblem {
  /** The OpenAPI file, when known. */
  readonly source?: string;
  /** Where in the document, such as "components.schemas.Doctor.properties.id.type". */
  readonly location?: string;
  /** For syntax errors, where in the file the problem is. */
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}
