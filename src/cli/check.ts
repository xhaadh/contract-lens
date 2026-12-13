/**
 * The check command: runs the configured scenarios against the API and
 * reports the result.
 */
import { ContractLensError } from '../errors.js';
import { InvalidOpenApiDocumentError, OpenApiFileError } from '../openapi/errors.js';
import { loadOpenApiDocument } from '../openapi/load.js';
import type { OpenApiDocument } from '../openapi/types.js';
import { createReport } from '../report/create-report.js';
import { formatReport } from '../report/format-report.js';
import type { Report } from '../report/types.js';
import { InvalidRunConfigError } from '../scenarios/errors.js';
import { runScenarios } from '../scenarios/run.js';
import { loadCliConfig, type CheckOptions, type CliConfig } from './config-file.js';
import { EXIT_CODES } from './exit-codes.js';
import { displayPath, type CliIo } from './io.js';
import { chooseReportFiles, formatJson, saveReportFiles, type ReportFile } from './report-files.js';

/** Runs the check command and returns its exit code. */
export async function runCheck(options: CheckOptions, io: CliIo): Promise<number> {
  // 1. The configuration file, and the files to save the report to. Problems with
  //    them go to standard error, because there's no report yet.
  let config: CliConfig;
  let reportFiles: ReportFile[];
  try {
    config = await loadCliConfig(options, io);
    reportFiles = chooseReportFiles(options, config, io.cwd);
  } catch (error) {
    if (error instanceof ContractLensError) {
      io.stderr(`${error.message}\n`);
      return EXIT_CODES.couldNotRun;
    }
    throw error;
  }

  /** Prints the report, saves it to the report files, and returns the exit code. */
  const finish = async (report: Report, exitCode: number): Promise<number> => {
    const shown = withShortPaths(report, io.cwd);
    io.stdout(`${options.json === true ? formatJson(shown) : formatReport(shown)}\n`);
    const problems = await saveReportFiles(shown, reportFiles);
    for (const problem of problems) {
      io.stderr(`${problem}\n`);
    }
    return problems.length > 0 ? EXIT_CODES.couldNotRun : exitCode;
  };

  // 2. The contract. Problems with it are reported like any other result.
  let document: OpenApiDocument;
  try {
    document = await loadOpenApiDocument(config.specPath);
  } catch (error) {
    if (error instanceof OpenApiFileError || error instanceof InvalidOpenApiDocumentError) {
      return finish(createReport({ specificationErrors: [error] }), EXIT_CODES.couldNotRun);
    }
    throw error;
  }

  // 3. The scenarios.
  let report: Report;
  try {
    report = createReport({ document, scenarios: await runScenarios(document, config.run) });
  } catch (error) {
    if (error instanceof InvalidRunConfigError) {
      io.stderr(`${config.file}: ${error.message}\n`);
      return EXIT_CODES.couldNotRun;
    }
    if (error instanceof InvalidOpenApiDocumentError) {
      return finish(createReport({ document, specificationErrors: [error] }), EXIT_CODES.couldNotRun);
    }
    throw error;
  }
  return finish(report, report.passed ? EXIT_CODES.passed : EXIT_CODES.failed);
}

/** Shows the report's file paths relative to the current folder, which is easier to read. */
function withShortPaths(report: Report, cwd: string): Report {
  const { contract } = report;
  return {
    ...report,
    ...(contract?.source === undefined ? {} : { contract: { ...contract, source: displayPath(contract.source, cwd) } }),
    specificationErrors: report.specificationErrors.map((problem) =>
      problem.source === undefined ? problem : { ...problem, source: displayPath(problem.source, cwd) },
    ),
  };
}
