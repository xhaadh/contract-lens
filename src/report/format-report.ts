/**
 * Writes a report as plain text for people to read, such as in a terminal
 * or a CI log. Only plain ASCII characters are used, so the report looks
 * the same in every terminal.
 */
import type { MismatchKind } from '../validation/types.js';
import { count } from '../validation/describe.js';
import { MISMATCH_CATEGORIES } from './categories.js';
import type { CheckReport, ContractInfo, Report, ReportedMismatch, SpecificationProblem } from './types.js';

/** The line between sections. */
const RULE = '-'.repeat(60);

/** Labels such as "Expected:" are padded to this width, so their values line up. */
const LABEL_WIDTH = 10;

/** Writes a report as text. */
export function formatReport(report: Report): string {
  const lines = ['CONTRACTLENS REPORT', ''];
  if (report.contract !== undefined) {
    lines.push(labelled('Contract', describeContract(report.contract)), '');
  }

  if (report.specificationErrors.length > 0) {
    lines.push(RULE, '', `SPECIFICATION ERRORS: ${report.specificationErrors.length}`, '');
    lines.push('These are problems in the OpenAPI document itself, not in the API responses.', '');
    report.specificationErrors.forEach((problem, index) => {
      lines.push(...numbered(index + 1, specificationLines(problem)), '');
    });
  }

  for (const check of report.checks) {
    lines.push(RULE, '', ...checkLines(check), '');
  }
  if (report.checks.length === 0 && report.specificationErrors.length === 0) {
    lines.push(RULE, '', 'No responses were checked.', '');
  }

  lines.push(RULE, '', ...summaryLines(report), '', `RESULT: VALIDATION ${report.passed ? 'PASSED' : 'FAILED'}`);
  return lines.join('\n');
}

/** Writes the part of the report about one check, as formatReport shows it. */
export function formatCheck(check: CheckReport): string {
  return checkLines(check).join('\n');
}

/** Writes one problem with the OpenAPI document, as formatReport shows it. */
export function formatSpecificationProblem(problem: SpecificationProblem): string {
  return specificationLines(problem).join('\n');
}

function checkLines(check: CheckReport): string[] {
  const lines = [
    ...(check.name === undefined ? [] : [labelled('Scenario', check.name)]),
    labelled('Endpoint', check.endpoint),
    labelled('Response', describeResponse(check)),
    ...(check.requestError === undefined ? [labelled('Matched', describeMatch(check))] : []),
    labelled('Result', describeResult(check)),
    '',
  ];
  if (check.requestError !== undefined) {
    return [...lines, 'REQUEST FAILED', check.requestError];
  }
  if (check.mismatches.length === 0) {
    return [...lines, 'No mismatches found.'];
  }
  lines.push(`MISMATCHES FOUND: ${check.mismatches.length}`);
  check.mismatches.forEach((mismatch, index) => {
    lines.push('', ...numbered(index + 1, mismatchLines(mismatch)));
  });
  return lines;
}

function mismatchLines(mismatch: ReportedMismatch): string[] {
  const lines = [
    labelled('Problem', `${mismatch.category} (${mismatch.severity})`),
    labelled('Expected', mismatch.expected),
    labelled('Received', mismatch.received),
  ];
  // Mismatches in the body show where they are. Mismatches about the whole
  // response show their message instead, which names what the contract documents.
  return mismatch.field === undefined
    ? [...lines, labelled('Details', mismatch.message)]
    : [labelled('Field', mismatch.field), ...lines];
}

function specificationLines(problem: SpecificationProblem): string[] {
  const position = [
    problem.line === undefined ? undefined : `line ${problem.line}`,
    problem.column === undefined ? undefined : `column ${problem.column}`,
  ].filter((part) => part !== undefined);
  const file = problem.source === undefined ? undefined : [problem.source, ...position].join(', ');
  return [
    ...(file === undefined ? [] : [labelled('File', file)]),
    ...(problem.location === undefined ? [] : [labelled('Location', problem.location)]),
    labelled('Problem', problem.message),
  ];
}

function summaryLines(report: Report): string[] {
  const { summary } = report;
  const lines = [
    'SUMMARY',
    '',
    ...table([
      ['Responses checked', summary.checks],
      ['Passed', summary.passed],
      ['Failed', summary.failed],
      ['Errors', summary.errors],
      ['Warnings', summary.warnings],
      ...(summary.requestErrors > 0 ? [['Request errors', summary.requestErrors] as const] : []),
      ...(summary.specificationErrors > 0 ? [['Specification errors', summary.specificationErrors] as const] : []),
    ]),
  ];

  // Most common kinds first. Kinds found equally often keep a fixed order.
  const kinds = Object.keys(MISMATCH_CATEGORIES) as MismatchKind[];
  const found = kinds
    .map((kind) => [kind, summary.mismatchesByKind[kind] ?? 0] as const)
    .filter(([, amount]) => amount > 0)
    .sort(([, a], [, b]) => b - a);
  if (found.length > 0) {
    lines.push('', 'By category:', ...table(found.map(([kind, amount]) => [MISMATCH_CATEGORIES[kind], amount]), '  '));
  }
  return lines;
}

function describeContract(contract: ContractInfo): string {
  const name = `${contract.title} ${contract.version}`;
  return contract.source === undefined ? name : `${name} (${contract.source})`;
}

function describeMatch(check: CheckReport): string {
  if (check.operation === undefined) {
    return 'nothing in the contract';
  }
  const operationId = check.operationId === undefined ? '' : ` (${check.operationId})`;
  const response = check.documentedStatus === undefined ? '' : `, response ${check.documentedStatus}`;
  return `${check.operation}${operationId}${response}`;
}

/** Such as "200 application/json (45 ms)", or "none" when no response arrived. */
function describeResponse(check: CheckReport): string {
  if (check.statusCode === undefined) {
    return 'none';
  }
  const duration = check.durationMs === undefined ? undefined : `(${check.durationMs} ms)`;
  return [String(check.statusCode), check.contentType, duration].filter((part) => part !== undefined).join(' ');
}

/** Such as "FAILED (3 errors, 1 warning)" or "PASSED". Counts of zero are left out. */
function describeResult(check: CheckReport): string {
  if (check.requestError !== undefined) {
    return 'FAILED (no response)';
  }
  const result = check.passed ? 'PASSED' : 'FAILED';
  const counts = [
    check.errors > 0 ? count(check.errors, 'error') : undefined,
    check.warnings > 0 ? count(check.warnings, 'warning') : undefined,
  ].filter((part) => part !== undefined);
  return counts.length === 0 ? result : `${result} (${counts.join(', ')})`;
}

/** A label and its value, such as "Expected: integer". Later lines of a long value line up under the first. */
function labelled(label: string, value: string): string {
  const indent = ' '.repeat(LABEL_WIDTH);
  // Some messages, such as YAML syntax errors, end with an empty line of their own.
  const [first = '', ...rest] = value.trimEnd().split('\n');
  const continued = rest.map((line) => (line === '' ? '' : `${indent}${line}`));
  return [`${`${label}:`.padEnd(LABEL_WIDTH)}${first}`, ...continued].join('\n');
}

/** Numbers a list item, such as "1. ", and indents its other lines to match. */
function numbered(number: number, lines: readonly string[]): string[] {
  const prefix = `${number}. `;
  const indent = ' '.repeat(prefix.length);
  return lines.map((line, index) =>
    line
      .split('\n')
      .map((part, partIndex) => {
        if (index === 0 && partIndex === 0) {
          return `${prefix}${part}`;
        }
        return part === '' ? '' : `${indent}${part}`;
      })
      .join('\n'),
  );
}

/** Rows of labels and numbers, with the numbers lined up. */
function table(rows: readonly (readonly [string, number])[], indent = ''): string[] {
  const width = Math.max(...rows.map(([label]) => label.length)) + 2;
  return rows.map(([label, value]) => `${indent}${`${label}:`.padEnd(width)}${value}`);
}
