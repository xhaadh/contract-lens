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

/** Runs the check command and returns its exit code. */
export async function runCheck(options: CheckOptions, io: CliIo): Promise<number> {
  const print = (report: Report): void => {
    const shown = withShortPaths(report, io.cwd);
    io.stdout(`${options.json === true ? JSON.stringify(shown, null, 2) : formatReport(shown)}\n`);
  };

  // 1. The configuration file. Problems with it go to standard error, because there's no report yet.
  let config: CliConfig;
  try {
    config = await loadCliConfig(options, io);
  } catch (error) {
    if (error instanceof ContractLensError) {
      io.stderr(`${error.message}\n`);
      return EXIT_CODES.couldNotRun;
    }
    throw error;
  }

  // 2. The contract. Problems with it are reported like any other result.
  let document: OpenApiDocument;
  try {
    document = await loadOpenApiDocument(config.specPath);
  } catch (error) {
    if (error instanceof OpenApiFileError || error instanceof InvalidOpenApiDocumentError) {
      print(createReport({ specificationErrors: [error] }));
      return EXIT_CODES.couldNotRun;
    }
    throw error;
  }

  // 3. The scenarios.
  try {
    const scenarios = await runScenarios(document, config.run);
    const report = createReport({ document, scenarios });
    print(report);
    return report.passed ? EXIT_CODES.passed : EXIT_CODES.failed;
  } catch (error) {
    if (error instanceof InvalidRunConfigError) {
      io.stderr(`${config.file}: ${error.message}\n`);
      return EXIT_CODES.couldNotRun;
    }
    if (error instanceof InvalidOpenApiDocumentError) {
      print(createReport({ document, specificationErrors: [error] }));
      return EXIT_CODES.couldNotRun;
    }
    throw error;
  }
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
