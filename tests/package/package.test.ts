/**
 * Tests the package the way users get it: built, packed into a .tgz file by
 * `npm pack`, and installed into a new project. Then it runs the real
 * `contractlens` command and imports the library.
 *
 * Run it with `npm run test:package`. It's slower than the other tests, and
 * it needs network access, because npm installs the package's dependencies.
 */
import { exec } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fixturePath } from '../helpers.js';
import { startTestServer, type TestServer } from '../scenarios/server.js';

const execAsync = promisify(exec);

/** The folder of this repository. */
const root = fileURLToPath(new URL('../..', import.meta.url));
const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string };

interface CommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Runs a command in a shell, like a person would in a terminal, and returns
 * its exit code and output. A failing command is a result, not an error.
 */
async function run(command: string, cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<CommandResult> {
  try {
    const { stdout, stderr } = await execAsync(command, { cwd, env, maxBuffer: 10 * 1024 * 1024 });
    return { exitCode: 0, stdout, stderr };
  } catch (error) {
    const failure = error as { code?: unknown; stdout?: string; stderr?: string };
    if (typeof failure.code !== 'number') {
      throw error;
    }
    return { exitCode: failure.code, stdout: failure.stdout ?? '', stderr: failure.stderr ?? '' };
  }
}

/** Runs a command that must succeed, such as npm install. */
async function mustRun(command: string, cwd: string): Promise<string> {
  const result = await run(command, cwd);
  if (result.exitCode !== 0) {
    throw new Error(`"${command}" failed with exit code ${result.exitCode}:\n${result.stderr}`);
  }
  return result.stdout;
}

/** A temporary folder that holds the packed package and the project it's installed into. */
let workFolder: string;
/** The new project that installs the package, as a user's project would. */
let project: string;
/** The files inside the packed package. */
let packedFiles: string[];
/** The environment for running `contractlens`, with the project's node_modules/.bin on the PATH. */
let projectEnv: NodeJS.ProcessEnv;
let server: TestServer;

beforeAll(async () => {
  workFolder = await mkdtemp(join(tmpdir(), 'contractlens-package-'));
  project = join(workFolder, 'project');
  await mkdir(project);

  await mustRun('npm run build', root);
  // Pack straight into the temporary folder. Moving the file there afterwards fails when the
  // two folders are on different drives, as on GitHub's Windows runners.
  const packOutput = await mustRun(`npm pack --json --pack-destination "${workFolder}"`, root);
  const [packed] = JSON.parse(packOutput) as [{ filename: string; files: { path: string }[] }];
  packedFiles = packed.files.map((file) => file.path);

  await writeFile(
    join(project, 'package.json'),
    JSON.stringify({ name: 'contractlens-user', version: '1.0.0', private: true, type: 'module' }, null, 2),
  );
  await mustRun(`npm install ../${packed.filename} --no-audit --no-fund`, project);
  await copyFile(fixturePath('doctors-3.0.yaml'), join(project, 'openapi.yaml'));

  // Windows calls the variable "Path". Replacing it under another name would leave two of them.
  const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
  projectEnv = { ...process.env, [pathKey]: `${join(project, 'node_modules', '.bin')}${delimiter}${process.env[pathKey] ?? ''}` };

  server = await startTestServer();
});

afterAll(async () => {
  await server?.close();
  if (workFolder !== undefined) {
    await rm(workFolder, { recursive: true, force: true });
  }
});

beforeEach(() => {
  server.reset();
  server.respond = () => ({ status: 200, body: { id: 42, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 90 } });
});

/** Runs the installed contractlens command in the project folder. */
function contractlens(args: string): Promise<CommandResult> {
  return run(`contractlens ${args}`, project, projectEnv);
}

/** Writes a configuration file into the project that checks one doctor. */
async function writeConfig(name = 'contractlens.config.yaml'): Promise<void> {
  const config = [
    'spec: openapi.yaml',
    `baseUrl: ${server.baseUrl}`,
    'scenarios:',
    '  - name: Get a doctor',
    '    method: GET',
    '    path: /doctors/42',
    '',
  ].join('\n');
  await writeFile(join(project, name), config);
}

describe('the packed package', () => {
  it('contains the compiled code, its types, the README and package.json, and nothing else', () => {
    expect(packedFiles).toContain('dist/index.js');
    expect(packedFiles).toContain('dist/index.d.ts');
    expect(packedFiles).toContain('dist/cli.js');
    expect(packedFiles.filter((file) => !file.startsWith('dist/'))).toEqual(['README.md', 'package.json']);
  });
});

describe('the contractlens command', () => {
  it('prints its version', async () => {
    expect(await contractlens('--version')).toMatchObject({ exitCode: 0, stdout: `${version}\n` });
  });

  it('prints help', async () => {
    const { exitCode, stdout } = await contractlens('--help');

    expect(exitCode).toBe(0);
    expect(stdout).toContain('Usage: contractlens [options] [command]');
    expect(stdout).toContain('Exit codes:');
  });

  it('exits with 0 when every check passes', async () => {
    await writeConfig();

    const { exitCode, stdout } = await contractlens('check');

    expect(exitCode).toBe(0);
    expect(stdout.trimEnd().endsWith('RESULT: VALIDATION PASSED')).toBe(true);
    expect(server.received).toHaveLength(1);
  });

  it('exits with 1 when a response breaks the contract, and prints JSON with --json', async () => {
    await writeConfig();
    server.respond = () => ({ status: 200, body: { id: '42', name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 90 } });

    const { exitCode, stdout } = await contractlens('check --json');

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({
      passed: false,
      checks: [{ name: 'Get a doctor', mismatches: [{ kind: 'wrong-type', field: 'id' }] }],
    });
  });

  it('exits with 2 when it cannot run', async () => {
    const { exitCode, stderr } = await contractlens('check --config missing.yaml');

    expect(exitCode).toBe(2);
    expect(stderr).toContain('Configuration file not found:');
  });

  it('saves JSON and JUnit XML reports for CI/CD tools', async () => {
    await writeConfig();

    const { exitCode } = await contractlens('check --json-report reports/contractlens.json --junit-report reports/contractlens.xml');

    expect(exitCode).toBe(0);
    expect(JSON.parse(await readFile(join(project, 'reports', 'contractlens.json'), 'utf8'))).toMatchObject({ passed: true });
    expect(await readFile(join(project, 'reports', 'contractlens.xml'), 'utf8')).toContain(
      '<testcase name="Get a doctor" classname="GET /doctors/42"',
    );
  });
});

describe('the library', () => {
  const checkScript = (importLine: string): string =>
    [
      importLine,
      'const document = await loadOpenApiDocument("openapi.yaml");',
      'const result = validateResponse(document, { method: "GET", path: "/doctors/42", status: 200, body: { id: "42" } });',
      'console.log(JSON.stringify(result.mismatches.map((mismatch) => [mismatch.kind, mismatch.path.join(".")])));',
    ].join('\n');

  const expected = `${JSON.stringify([
    ['wrong-type', 'id'],
    ['missing-property', 'name'],
    ['missing-property', 'specialization'],
    ['missing-property', 'consultationFee'],
  ])}\n`;

  it('can be imported as an ES module', async () => {
    await writeFile(join(project, 'check.mjs'), checkScript('import { loadOpenApiDocument, validateResponse } from "contractlens";'));

    expect(await run('node check.mjs', project)).toEqual({ exitCode: 0, stdout: expected, stderr: '' });
  });

  it('can be loaded with require, in Node.js versions that can require ES modules', async () => {
    // A CommonJS file can't use top-level await, so the check runs inside an async function.
    const script = ['(async () => {', checkScript('const { loadOpenApiDocument, validateResponse } = require("contractlens");'), '})();'];
    await writeFile(join(project, 'check.cjs'), script.join('\n'));

    // Node.js 22.12 warns that require() loading an ES module is experimental. Later versions don't.
    expect(await run('node --disable-warning=ExperimentalWarning check.cjs', project)).toEqual({ exitCode: 0, stdout: expected, stderr: '' });
  });

  it('gives TypeScript users types', async () => {
    const tsconfig = {
      compilerOptions: { target: 'es2022', module: 'nodenext', moduleResolution: 'nodenext', strict: true, noEmit: true, types: [] },
      files: ['check-types.ts'],
    };
    const source = [
      'import { loadOpenApiDocument, validateResponse, type MismatchKind, type ValidationResult } from "contractlens";',
      'const document = await loadOpenApiDocument("openapi.yaml");',
      'const result: ValidationResult = validateResponse(document, { method: "GET", path: "/doctors/42", status: 200 });',
      'const kinds: MismatchKind[] = result.mismatches.map((mismatch) => mismatch.kind);',
      '// @ts-expect-error The status must be a number, so the types have to reject this.',
      'validateResponse(document, { method: "GET", path: "/doctors/42", status: "200" });',
      'export { kinds };',
    ];
    await writeFile(join(project, 'tsconfig.json'), JSON.stringify(tsconfig, null, 2));
    await writeFile(join(project, 'check-types.ts'), source.join('\n'));
    const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');

    expect(await run(`node "${tsc}" -p tsconfig.json`, project)).toEqual({ exitCode: 0, stdout: '', stderr: '' });
  });
});
