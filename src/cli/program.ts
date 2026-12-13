/**
 * The contractlens command, built with Commander. Commander reads the
 * command line, such as `check --json`, and creates the help text.
 */
import { readFileSync } from 'node:fs';
import { Command, CommanderError } from 'commander';
import { isJsonObject } from '../openapi/values.js';
import type { CheckOptions } from './config-file.js';
import { EXIT_CODES } from './exit-codes.js';
import type { CliIo } from './io.js';

const EXIT_CODE_HELP = `
Exit codes:
  0  Every check passed. Warnings are allowed.
  1  A response broke the contract, or a request got no response.
  2  ContractLens couldn't run: invalid arguments, configuration or OpenAPI document,
     or a report file that couldn't be saved.`;

/**
 * Runs the contractlens command with arguments such as ["check", "--json"],
 * and returns the exit code.
 */
export async function runCli(args: readonly string[], io: CliIo): Promise<number> {
  let exitCode: number = EXIT_CODES.passed;

  const program = new Command('contractlens')
    .description('Check that an API matches its OpenAPI contract.')
    .version(readVersion(), '-v, --version', 'Show the version number.')
    .helpOption('-h, --help', 'Show help.')
    .helpCommand('help [command]', 'Show help for a command.')
    .addHelpText('after', EXIT_CODE_HELP)
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr })
    .showHelpAfterError('(Run "contractlens --help" to see how to use it.)')
    // Commander would end the process itself. Throwing instead lets ContractLens choose the exit code.
    .exitOverride();

  program
    .command('check')
    .description('Send the configured requests to the API, and check every response against the contract.')
    .option('-c, --config <file>', 'The configuration file. By default, contractlens.config.yaml, .yml or .json in this folder.')
    .option('-s, --spec <file>', 'The OpenAPI document, instead of "spec" in the configuration.')
    .option('-b, --base-url <url>', 'The address of the API, instead of "baseUrl" in the configuration.')
    .option('--json', 'Print the report as JSON, for other tools to read.')
    .option('--json-report <file>', 'Also save the report as JSON to this file.')
    .option('--junit-report <file>', 'Also save the report as JUnit XML to this file, which CI/CD tools such as GitLab show as test results.')
    .addHelpText('after', EXIT_CODE_HELP)
    .action(async (options: CheckOptions) => {
      // Loaded only when needed: the check needs the YAML and AJV libraries, which take
      // a moment to load, and "--help" or "--version" shouldn't have to wait for them.
      const { runCheck } = await import('./check.js');
      exitCode = await runCheck(options, io);
    });

  try {
    await program.parseAsync([...args], { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) {
      // Showing the help or the version is a success. Anything else is a mistake in the arguments,
      // which Commander has already explained.
      return error.exitCode === 0 ? EXIT_CODES.passed : EXIT_CODES.couldNotRun;
    }
    const details = error instanceof Error ? (error.stack ?? error.message) : String(error);
    io.stderr(`ContractLens stopped because of an unexpected error. This is a bug in ContractLens.\n${details}\n`);
    return EXIT_CODES.couldNotRun;
  }
}

/** The version in package.json, which is two folders up from both src/cli and dist/cli. */
function readVersion(): string {
  const packageJson: unknown = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
  return isJsonObject(packageJson) && typeof packageJson.version === 'string' ? packageJson.version : 'unknown';
}
