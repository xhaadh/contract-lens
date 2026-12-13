/**
 * Saves the report to files, for CI/CD tools to read, when the check
 * command gets --json-report or --junit-report.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { formatJUnitReport } from '../report/format-junit.js';
import type { Report } from '../report/types.js';
import type { CheckOptions, CliConfig } from './config-file.js';
import { ReportFileError } from './errors.js';
import { displayPath } from './io.js';

type ReportFormat = 'json' | 'junit';

/** A file to save the report to. */
export interface ReportFile {
  readonly format: ReportFormat;
  /** The full path. */
  readonly path: string;
  /** The path as messages show it. */
  readonly shown: string;
}

const FORMATS: Readonly<Record<ReportFormat, { readonly option: string; readonly name: string }>> = {
  json: { option: '--json-report', name: 'JSON report' },
  junit: { option: '--junit-report', name: 'JUnit report' },
};

/** Windows and macOS ignore letter case in file names, so "Report.xml" and "report.xml" are the same file there. */
const IGNORES_CASE = process.platform === 'win32' || process.platform === 'darwin';

/**
 * The files the options ask to save the report to. The check command calls
 * this before sending any request, so a mistyped path stops the run before
 * it can overwrite the configuration or the contract.
 */
export function chooseReportFiles(options: CheckOptions, config: CliConfig, cwd: string): ReportFile[] {
  const requested = [
    { format: 'json', value: options.jsonReport },
    { format: 'junit', value: options.junitReport },
  ] as const;

  const files: ReportFile[] = [];
  for (const { format, value } of requested) {
    if (value === undefined) {
      continue;
    }
    const path = resolve(cwd, value);
    const shown = displayPath(path, cwd);
    const { option } = FORMATS[format];
    if (samePath(path, config.filePath)) {
      throw new ReportFileError(`${option} would overwrite the configuration file, ${shown}. Choose another file for the report.`);
    }
    if (samePath(path, config.specPath)) {
      throw new ReportFileError(`${option} would overwrite the OpenAPI document, ${shown}. Choose another file for the report.`);
    }
    const earlier = files.find((file) => samePath(file.path, path));
    if (earlier !== undefined) {
      throw new ReportFileError(
        `${FORMATS[earlier.format].option} and ${option} would both write to ${shown}. Choose a different file for each report.`,
      );
    }
    files.push({ format, path, shown });
  }
  return files;
}

/**
 * Saves the report to each file, creating folders as needed. Returns a
 * message for each file that couldn't be saved.
 */
export async function saveReportFiles(report: Report, files: readonly ReportFile[]): Promise<string[]> {
  const problems: string[] = [];
  for (const file of files) {
    const content = file.format === 'json' ? formatJson(report) : formatJUnitReport(report);
    try {
      await mkdir(dirname(file.path), { recursive: true });
      // Node.js writes UTF-8 without a byte order mark, which every tool can read.
      await writeFile(file.path, `${content}\n`, 'utf8');
    } catch (error) {
      problems.push(`Could not save the ${FORMATS[file.format].name} to ${file.shown}: ${describeWriteError(error)}`);
    }
  }
  return problems;
}

/** The report as JSON, the same for --json and --json-report. */
export function formatJson(report: Report): string {
  return JSON.stringify(report, null, 2);
}

function samePath(a: string, b: string): boolean {
  return IGNORES_CASE ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Turns a file system error into a short reason. */
function describeWriteError(error: unknown): string {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'EISDIR':
      return 'it is a folder.';
    case 'ENOTDIR':
    case 'EEXIST':
      return 'part of the path is a file, not a folder.';
    case 'EACCES':
    case 'EPERM':
      return 'permission denied.';
    default:
      return error instanceof Error ? error.message : String(error);
  }
}
