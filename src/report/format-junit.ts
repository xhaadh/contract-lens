/**
 * Writes a report as JUnit XML, the test result format that CI/CD tools
 * read, such as GitLab, Jenkins and Azure DevOps. Each checked response
 * becomes a test case, so the pipeline can show which ones failed and why.
 */
import { count } from '../validation/describe.js';
import { formatCheck, formatSpecificationProblem } from './format-report.js';
import type { CheckReport, Report, SpecificationProblem } from './types.js';

/** What went wrong in a test case. */
interface Problem {
  /**
   * In JUnit, a "failure" is a test that ran and found a problem: a response
   * that breaks the contract. An "error" is a test that couldn't run, such as
   * a request that got no response.
   */
  readonly element: 'failure' | 'error';
  readonly type: string;
  /** A one-line summary, which tools show in lists. */
  readonly message: string;
  /** The full explanation, as the text report shows it. */
  readonly text: string;
}

interface TestCase {
  readonly name: string;
  /** Tools use this to group test cases. */
  readonly classname: string;
  readonly durationMs?: number;
  readonly problem?: Problem;
  /** Anything else worth reading, such as the warnings of a passing check. */
  readonly output?: string;
}

interface TestSuite {
  readonly name: string;
  readonly cases: readonly TestCase[];
}

/**
 * Characters that XML 1.0 doesn't allow anywhere, not even escaped: control
 * characters other than tab and line breaks, "\uFFFE" and "\uFFFF", and halves
 * of characters that JavaScript stores as two parts, such as emoji, when the
 * other half is missing. A response or a message could contain any of them.
 */
const INVALID_XML_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu;

/** How special characters are written inside elements. */
const TEXT_ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\r': '&#13;' };

/**
 * How special characters are written inside attributes. XML turns line breaks
 * and tabs in attributes into spaces unless they're written as numbers.
 */
const ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = { ...TEXT_ESCAPES, '"': '&quot;', '\n': '&#10;', '\t': '&#9;' };

/**
 * Writes a report as JUnit XML. Each check is a test case. Problems with the
 * OpenAPI document are test cases too, in a test suite of their own.
 */
export function formatJUnitReport(report: Report): string {
  const suites: TestSuite[] = [];
  if (report.checks.length > 0 || report.specificationErrors.length === 0) {
    const { contract } = report;
    const name = contract === undefined ? 'API responses' : `${contract.title} ${contract.version}`;
    suites.push({ name, cases: report.checks.map(checkCase) });
  }
  if (report.specificationErrors.length > 0) {
    suites.push({ name: 'OpenAPI document', cases: report.specificationErrors.map(specificationCase) });
  }

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites${attributes({ name: 'ContractLens', ...totals(suites.flatMap((suite) => suite.cases)) })}>`,
  ];
  for (const suite of suites) {
    lines.push(`  <testsuite${attributes({ name: suite.name, ...totals(suite.cases) })}>`);
    lines.push(...suite.cases.flatMap(caseLines));
    lines.push('  </testsuite>');
  }
  lines.push('</testsuites>');
  return lines.join('\n');
}

function checkCase(check: CheckReport): TestCase {
  const testCase: TestCase = {
    name: check.name ?? check.endpoint,
    classname: check.endpoint,
    ...(check.durationMs === undefined ? {} : { durationMs: check.durationMs }),
  };
  const text = formatCheck(check);
  if (check.requestError !== undefined) {
    return { ...testCase, problem: { element: 'error', type: 'request-failed', message: firstLine(check.requestError), text } };
  }
  if (!check.passed) {
    return { ...testCase, problem: { element: 'failure', type: 'contract-mismatch', message: failureMessage(check), text } };
  }
  return check.warnings > 0 ? { ...testCase, output: text } : testCase;
}

/** Such as 'id: Expected integer, but received string "42" (and 2 more errors)'. */
function failureMessage(check: CheckReport): string {
  const errors = check.mismatches.filter((mismatch) => mismatch.severity === 'error');
  const [first] = errors;
  if (first === undefined) {
    return "The response doesn't match the contract.";
  }
  const message = firstLine(first.field === undefined ? first.message : `${first.field}: ${first.message}`);
  return errors.length === 1 ? message : `${message.replace(/\.$/, '')} (and ${count(errors.length - 1, 'more error')})`;
}

function specificationCase(problem: SpecificationProblem): TestCase {
  return {
    name: problem.location ?? problem.source ?? 'OpenAPI document',
    classname: problem.source ?? 'OpenAPI document',
    problem: {
      element: 'error',
      type: 'specification-error',
      message: firstLine(problem.message),
      text: formatSpecificationProblem(problem),
    },
  };
}

function caseLines(testCase: TestCase): string[] {
  const { problem, output, durationMs } = testCase;
  const time: Record<string, string> = durationMs === undefined ? {} : { time: seconds(durationMs) };
  const start = `    <testcase${attributes({ name: testCase.name, classname: testCase.classname, ...time })}`;
  if (problem === undefined && output === undefined) {
    return [`${start}/>`];
  }
  const lines = [`${start}>`];
  if (problem !== undefined) {
    const { element } = problem;
    lines.push(`      <${element}${attributes({ message: problem.message, type: problem.type })}>${text(problem.text)}</${element}>`);
  }
  if (output !== undefined) {
    lines.push(`      <system-out>${text(output)}</system-out>`);
  }
  lines.push('    </testcase>');
  return lines;
}

/** The counts and the total time that test suites show. */
function totals(cases: readonly TestCase[]): Record<string, string | number> {
  return {
    tests: cases.length,
    failures: cases.filter((testCase) => testCase.problem?.element === 'failure').length,
    errors: cases.filter((testCase) => testCase.problem?.element === 'error').length,
    time: seconds(cases.reduce((total, testCase) => total + (testCase.durationMs ?? 0), 0)),
  };
}

/** JUnit measures time in seconds, such as "0.045". */
function seconds(milliseconds: number): string {
  return (milliseconds / 1000).toFixed(3);
}

function firstLine(value: string): string {
  return value.split(/\r\n|\r|\n/, 1)[0] ?? '';
}

/** Such as ' name="Get a doctor" time="0.045"'. */
function attributes(values: Readonly<Record<string, string | number>>): string {
  return Object.entries(values)
    .map(([name, value]) => ` ${name}="${escapeXml(String(value), ATTRIBUTE_ESCAPES, /[&<>"\r\n\t]/g)}"`)
    .join('');
}

/** Text to put inside an element. */
function text(value: string): string {
  return escapeXml(value, TEXT_ESCAPES, /[&<>\r]/g);
}

/** Replaces characters XML doesn't allow with "\uFFFD", the replacement character, and escapes the special ones. */
function escapeXml(value: string, escapes: Readonly<Record<string, string>>, special: RegExp): string {
  return value.replace(INVALID_XML_CHARACTERS, '\uFFFD').replace(special, (character) => escapes[character] ?? character);
}
