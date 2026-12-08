#!/usr/bin/env node

/**
 * The `contractlens` command-line program.
 *
 * The "bin" field in package.json connects the `contractlens` command to the
 * compiled version of this file, dist/cli.js. The first line is a "shebang".
 * It tells macOS and Linux to run this file with Node.js. On Windows, npm
 * creates a small wrapper script that does the same job.
 */
import { runCli } from './cli/program.js';

// Setting process.exitCode, rather than calling process.exit(), lets Node finish
// writing the report before it stops, even when the output goes to a file.
process.exitCode = await runCli(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  cwd: process.cwd(),
  env: process.env,
});
