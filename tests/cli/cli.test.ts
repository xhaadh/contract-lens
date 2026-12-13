import { existsSync, readFileSync } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../../src/cli/program.js';
import { fixturePath } from '../helpers.js';
import { startTestServer, unusedPort, type TestServer } from '../scenarios/server.js';

/** A doctor that matches the contract. */
const DOCTOR = { id: 42, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 90 };

let server: TestServer;
/** A new, empty folder for each test, holding a copy of the doctors contract as openapi.yaml. */
let folder: string;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(async () => {
  server.reset();
  server.respond = () => ({ status: 200, body: DOCTOR });
  folder = await mkdtemp(join(tmpdir(), 'contractlens-cli-'));
  await copyFile(fixturePath('doctors-3.0.yaml'), join(folder, 'openapi.yaml'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

/** Runs the command in the test folder, and captures its exit code and what it prints. */
async function contractlens(
  args: string[],
  env: Record<string, string> = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const exitCode = await runCli(args, {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
    cwd: folder,
    env,
  });
  return { exitCode, stdout, stderr };
}

/** Writes a file into the test folder, creating folders as needed. */
async function write(name: string, content: string): Promise<void> {
  const path = join(folder, name);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}

/** A YAML configuration that checks one doctor. `extra` adds lines at the end. */
function yamlConfig(...extra: string[]): string {
  return [
    'spec: openapi.yaml',
    `baseUrl: ${server.baseUrl}`,
    'scenarios:',
    '  - name: Get a doctor',
    '    method: GET',
    '    path: /doctors/{doctorId}',
    '    pathParams:',
    '      doctorId: 42',
    '    expectedStatus: 200',
    ...extra,
    '',
  ].join('\n');
}

describe('contractlens', () => {
  it('prints its version', async () => {
    const packageJson = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };

    expect(await contractlens(['--version'])).toEqual({ exitCode: 0, stdout: `${packageJson.version}\n`, stderr: '' });
  });

  it('explains its options and exit codes in the help', async () => {
    const { exitCode, stdout } = await contractlens(['check', '--help']);

    expect(exitCode).toBe(0);
    expect(stdout).toContain('-c, --config <file>');
    expect(stdout).toContain('--json');
    expect(stdout).toContain('--json-report <file>');
    expect(stdout).toContain('--junit-report <file>');
    expect(stdout).toContain('Exit codes:');
  });

  it('exits with 2 when the arguments are wrong', async () => {
    const { exitCode, stderr } = await contractlens(['chek']);

    expect(exitCode).toBe(2);
    expect(stderr).toContain("error: unknown command 'chek'");
  });
});

describe('contractlens check', () => {
  it('uses the configuration file in the current folder, and exits with 0 when every check passes', async () => {
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout, stderr } = await contractlens(['check']);

    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('Contract: Doctor Directory API 1.0.0 (openapi.yaml)');
    expect(stdout).toContain('Scenario: Get a doctor');
    expect(stdout.trimEnd().endsWith('RESULT: VALIDATION PASSED')).toBe(true);
    expect(server.received.map((request) => request.url)).toEqual(['/api/doctors/42']);
  });

  it('exits with 1 when a response breaks the contract', async () => {
    server.respond = () => ({ status: 200, body: { ...DOCTOR, id: '42' } });
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout } = await contractlens(['check']);

    expect(exitCode).toBe(1);
    expect(stdout).toContain('Field:    id');
    expect(stdout.trimEnd().endsWith('RESULT: VALIDATION FAILED')).toBe(true);
  });

  it('exits with 1 when a request gets no response', async () => {
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout } = await contractlens(['check', '--base-url', `http://127.0.0.1:${await unusedPort()}`]);

    expect(exitCode).toBe(1);
    expect(stdout).toContain('REQUEST FAILED');
  });

  it('prints the report as JSON with --json', async () => {
    server.respond = () => ({ status: 200, body: { ...DOCTOR, id: '42' } });
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout } = await contractlens(['check', '--json']);

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({
      passed: false,
      contract: { title: 'Doctor Directory API', source: 'openapi.yaml' },
      summary: { checks: 1, failed: 1, errors: 1 },
      checks: [{ name: 'Get a doctor', mismatches: [{ kind: 'wrong-type', field: 'id' }] }],
    });
  });

  it('reads JSON configuration files', async () => {
    const config = {
      spec: 'openapi.yaml',
      baseUrl: server.baseUrl,
      scenarios: [{ method: 'GET', path: '/doctors/42' }],
    };
    await write('contractlens.config.json', JSON.stringify(config));

    expect((await contractlens(['check'])).exitCode).toBe(0);
  });

  it('finds the OpenAPI document relative to the configuration file', async () => {
    await write('config/checks.yaml', yamlConfig().replace('spec: openapi.yaml', 'spec: ../openapi.yaml'));

    expect((await contractlens(['check', '--config', join('config', 'checks.yaml')])).exitCode).toBe(0);
  });

  it('takes the OpenAPI document and the base URL from the command line when given', async () => {
    const config = yamlConfig().replace('spec: openapi.yaml', 'spec: missing.yaml').replace(server.baseUrl, 'http://127.0.0.1:1');
    await write('contractlens.config.yaml', config);

    const { exitCode } = await contractlens(['check', '--spec', 'openapi.yaml', '--base-url', server.baseUrl]);

    expect(exitCode).toBe(0);
    expect(server.received).toHaveLength(1);
  });

  it('replaces ${NAME} with the environment variable NAME', async () => {
    await write('contractlens.config.yaml', yamlConfig('auth:', '  type: bearer', '  token: ${API_TOKEN}'));

    const { exitCode } = await contractlens(['check'], { API_TOKEN: 'secret-token' });

    expect(exitCode).toBe(0);
    expect(server.received[0]?.headers.authorization).toBe('Bearer secret-token');
  });

  describe('exits with 2 when it cannot run, and sends nothing', () => {
    it('when an environment variable is not set', async () => {
      await write('contractlens.config.yaml', yamlConfig('auth:', '  type: bearer', '  token: ${API_TOKEN}'));

      expect(await contractlens(['check'])).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: [
          "contractlens.config.yaml uses environment variables that aren't set:",
          '  - API_TOKEN, used in auth.token',
          'Set them before running ContractLens.',
          '',
        ].join('\n'),
      });
      expect(server.received).toEqual([]);
    });

    it('when there is no configuration file', async () => {
      expect(await contractlens(['check'])).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `No configuration file found in ${folder}. Create contractlens.config.yaml, or choose a file with --config <file>.\n`,
      });
    });

    it('when there is more than one configuration file', async () => {
      await write('contractlens.config.yaml', yamlConfig());
      await write('contractlens.config.json', '{}');

      expect((await contractlens(['check'])).stderr).toBe(
        'Found more than one configuration file: contractlens.config.yaml, contractlens.config.json. Keep one, or choose one with --config <file>.\n',
      );
    });

    it('when the configuration file is not valid YAML', async () => {
      await write('contractlens.config.yaml', 'spec: openapi.yaml\n  baseUrl: http://localhost\n');

      const { exitCode, stderr } = await contractlens(['check']);

      expect(exitCode).toBe(2);
      expect(stderr).toMatch(/^Invalid YAML in ".+contractlens\.config\.yaml": .+ at line 1, column 7:/);
    });

    it('when the configuration has no OpenAPI document or no scenarios', async () => {
      await write('no-spec.yaml', yamlConfig().replace('spec: openapi.yaml\n', ''));
      await write('no-scenarios.yaml', ['spec: openapi.yaml', `baseUrl: ${server.baseUrl}`, 'scenarios: []'].join('\n'));

      expect((await contractlens(['check', '--config', 'no-spec.yaml'])).stderr).toBe(
        'No OpenAPI document given. Add "spec" to no-spec.yaml, or pass --spec <file>.\n',
      );
      expect((await contractlens(['check', '--config', 'no-scenarios.yaml'])).stderr).toBe(
        'no-scenarios.yaml has no scenarios. Add at least one request to "scenarios".\n',
      );
    });

    it('when the scenarios have problems, listing them all', async () => {
      await write('contractlens.config.yaml', yamlConfig().replace('method: GET', 'method: DELETE'));

      const { exitCode, stderr } = await contractlens(['check']);

      expect(exitCode).toBe(2);
      expect(stderr).toBe(
        [
          'contractlens.config.yaml: Invalid scenario configuration: 1 problem found. No requests were sent.',
          '  - scenarios[0].method: DELETE requests can change data on the server, so ContractLens only sends them when "allowUnsafeMethods" is true.',
          '',
        ].join('\n'),
      );
      expect(server.received).toEqual([]);
    });

    it('when the base URL contains a password, without showing it or saving a report', async () => {
      await write('contractlens.config.yaml', yamlConfig().replace('http://', 'http://ada:secret@'));

      expect(await contractlens(['check', '--json-report', 'report.json', '--junit-report', 'report.xml'])).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: [
          'contractlens.config.yaml: Invalid scenario configuration: 1 problem found. No requests were sent.',
          '  - baseUrl: The base URL can\'t contain a username or password, because reports show the URL. Use "auth" with type "basic" instead.',
          '',
        ].join('\n'),
      });
      expect(server.received).toEqual([]);
      expect(existsSync(join(folder, 'report.json'))).toBe(false);
      expect(existsSync(join(folder, 'report.xml'))).toBe(false);
    });

    it('when --config names a folder', async () => {
      await mkdir(join(folder, 'settings'));

      expect(await contractlens(['check', '--config', 'settings'])).toEqual({
        exitCode: 2,
        stdout: '',
        stderr: `Expected a configuration file, but found a folder: ${join(folder, 'settings')}\n`,
      });
    });

    it.each([
      [
        'a list instead of an object',
        () => '- spec: openapi.yaml\n',
        'contractlens.config.yaml must contain an object with "spec", "baseUrl" and "scenarios", but it contains an array.',
      ],
      [
        'a number as "spec"',
        () => yamlConfig().replace('spec: openapi.yaml', 'spec: 42'),
        'In contractlens.config.yaml, "spec" must be the path of an OpenAPI file, such as "openapi.yaml", but it is the number 42.',
      ],
    ])('when the configuration has %s', async (_, config, message) => {
      await write('contractlens.config.yaml', config());

      expect(await contractlens(['check'])).toEqual({ exitCode: 2, stdout: '', stderr: `${message}\n` });
    });

    it('when the OpenAPI document has problems, which it shows in the report', async () => {
      await write('openapi.yaml', 'openapi: 3.0.3\ninfo:\n  title: Broken API\npaths: {}\n');
      await write('contractlens.config.yaml', yamlConfig());

      const { exitCode, stdout } = await contractlens(['check']);

      expect(exitCode).toBe(2);
      expect(stdout).toContain(
        ['SPECIFICATION ERRORS: 1', '', 'These are problems in the OpenAPI document itself, not in the API responses.', '', '1. File:     openapi.yaml', '   Location: info.version'].join('\n'),
      );
      expect(server.received).toEqual([]);
    });

    it('when a schema in the OpenAPI document cannot be used, which it finds once a response arrives', async () => {
      const contract = readFileSync(fixturePath('doctors-3.0.yaml'), 'utf8');
      // AJV can't compile minLength with text instead of a number.
      await write('openapi.yaml', contract.replace(/(\r?\n {8}name:\r?\n {10}type: string\r?\n)/, '$1          minLength: three\n'));
      await write('contractlens.config.yaml', yamlConfig());

      const { exitCode, stdout } = await contractlens(['check']);

      expect(exitCode).toBe(2);
      expect(stdout).toContain('SPECIFICATION ERRORS: 1');
      expect(stdout).toContain("This schema can't be used to check responses:");
      expect(stdout).toContain('Location: paths["/doctors/{doctorId}"].get.responses["200"].content["application/json"].schema');
      expect(server.received).toHaveLength(1);
    });
  });

  it('shows the full path of an OpenAPI document outside the current folder', async () => {
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout } = await contractlens(['check', '--spec', fixturePath('doctors-3.0.yaml'), '--json']);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ contract: { source: fixturePath('doctors-3.0.yaml') } });
  });

  it('exits with 2 and asks for a bug report when something unexpected goes wrong', async () => {
    await write('contractlens.config.yaml', yamlConfig());
    let stderr = '';

    const exitCode = await runCli(['check'], {
      stdout: () => {
        throw new Error('The terminal is gone.');
      },
      stderr: (text) => {
        stderr += text;
      },
      cwd: folder,
      env: {},
    });

    expect(exitCode).toBe(2);
    expect(stderr).toMatch(
      /^ContractLens stopped because of an unexpected error\. This is a bug in ContractLens\.\nError: The terminal is gone\.\n {4}at /,
    );
  });
});

describe('contractlens check --json-report and --junit-report', () => {
  /** Reads a file from the test folder. */
  const read = (name: string): Promise<string> => readFile(join(folder, name), 'utf8');

  it('saves the report as JSON and as JUnit XML, creating folders as needed', async () => {
    server.respond = () => ({ status: 200, body: { ...DOCTOR, id: '42' } });
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode, stdout, stderr } = await contractlens([
      'check',
      '--json',
      '--json-report',
      'reports/contractlens.json',
      '--junit-report',
      join('reports', 'junit', 'contractlens.xml'),
    ]);

    expect(exitCode).toBe(1);
    expect(stderr).toBe('');
    // The same JSON that --json prints, without the byte order mark some Windows tools add.
    expect(await read('reports/contractlens.json')).toBe(stdout);
    const junit = await read('reports/junit/contractlens.xml');
    expect(junit.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="ContractLens" tests="1" failures="1" errors="0"')).toBe(true);
    expect(junit).toContain('<testcase name="Get a doctor" classname="GET /doctors/42" time="');
    expect(junit).toContain('<failure message="id: Expected integer, but received string &quot;42&quot;." type="contract-mismatch">');
    expect(junit.endsWith('</testsuites>\n')).toBe(true);
  });

  it('saves the reports when the OpenAPI document has problems', async () => {
    await write('openapi.yaml', 'openapi: 3.0.3\ninfo:\n  title: Broken API\npaths: {}\n');
    await write('contractlens.config.yaml', yamlConfig());

    const { exitCode } = await contractlens(['check', '--json-report', 'report.json', '--junit-report', 'report.xml']);

    expect(exitCode).toBe(2);
    expect(JSON.parse(await read('report.json'))).toMatchObject({ passed: false, summary: { specificationErrors: 1 } });
    expect(await read('report.xml')).toContain('<testcase name="info.version" classname="openapi.yaml">');
  });

  it.each([
    ['an environment variable is not set', () => yamlConfig('auth:', '  type: bearer', '  token: ${API_TOKEN}')],
    ['a scenario has problems', () => yamlConfig().replace('method: GET', 'method: DELETE')],
  ])('saves no report when %s, because there is no report', async (_, config) => {
    await write('contractlens.config.yaml', config());

    const { exitCode } = await contractlens(['check', '--json-report', 'report.json', '--junit-report', 'report.xml']);

    expect(exitCode).toBe(2);
    expect(existsSync(join(folder, 'report.json'))).toBe(false);
    expect(existsSync(join(folder, 'report.xml'))).toBe(false);
  });

  it('exits with 2 when a report cannot be saved, after printing the report and saving the other one', async () => {
    await write('contractlens.config.yaml', yamlConfig());
    await mkdir(join(folder, 'reports'));

    const { exitCode, stdout, stderr } = await contractlens(['check', '--json-report', 'report.json', '--junit-report', 'reports']);

    expect(exitCode).toBe(2);
    expect(stdout.trimEnd().endsWith('RESULT: VALIDATION PASSED')).toBe(true);
    expect(stderr).toBe('Could not save the JUnit report to reports: it is a folder.\n');
    expect(JSON.parse(await read('report.json'))).toMatchObject({ passed: true });
  });

  it('explains when part of the path is a file', async () => {
    await write('contractlens.config.yaml', yamlConfig());
    await write('notes.txt', 'Not a folder.');

    const { exitCode, stderr } = await contractlens(['check', '--json-report', join('notes.txt', 'report.json')]);

    expect(exitCode).toBe(2);
    expect(stderr).toBe(`Could not save the JSON report to ${join('notes.txt', 'report.json')}: part of the path is a file, not a folder.\n`);
  });

  it('explains when it is not allowed to write the file', async (context) => {
    // The administrator account on Linux and macOS can write any file, so the test can't work there.
    if (process.getuid?.() === 0) {
      context.skip();
    }
    await write('contractlens.config.yaml', yamlConfig());
    await write('locked.xml', 'An old report.');
    // On Windows, this makes the file read-only.
    await chmod(join(folder, 'locked.xml'), 0o444);

    try {
      const { exitCode, stderr } = await contractlens(['check', '--junit-report', 'locked.xml']);

      expect(exitCode).toBe(2);
      expect(stderr).toBe('Could not save the JUnit report to locked.xml: permission denied.\n');
    } finally {
      await chmod(join(folder, 'locked.xml'), 0o644);
    }
  });

  it('gives the reason Node.js gives for other problems', async () => {
    await write('contractlens.config.yaml', yamlConfig());

    // A path can't contain the character with code 0, so Node.js can't even try to save it.
    const { exitCode, stderr } = await contractlens(['check', '--junit-report', 'bad\0name.xml']);

    expect(exitCode).toBe(2);
    expect(stderr).toMatch(/^Could not save the JUnit report to bad.name\.xml: The argument 'path' must be a string, Uint8Array, or URL without null bytes/);
  });

  describe('refuses report files that would overwrite something, before sending any request', () => {
    it.each([
      [
        ['--junit-report', 'contractlens.config.yaml'],
        '--junit-report would overwrite the configuration file, contractlens.config.yaml. Choose another file for the report.',
      ],
      [
        ['--json-report', './openapi.yaml'],
        '--json-report would overwrite the OpenAPI document, openapi.yaml. Choose another file for the report.',
      ],
      [
        ['--json-report', 'report.txt', '--junit-report', 'reports/../report.txt'],
        '--json-report and --junit-report would both write to report.txt. Choose a different file for each report.',
      ],
    ])('%j', async (options, message) => {
      await write('contractlens.config.yaml', yamlConfig());
      const contract = await read('openapi.yaml');

      expect(await contractlens(['check', ...options])).toEqual({ exitCode: 2, stdout: '', stderr: `${message}\n` });
      expect(server.received).toEqual([]);
      expect(await read('openapi.yaml')).toBe(contract);
      expect(await read('contractlens.config.yaml')).toBe(yamlConfig());
    });

    it.runIf(process.platform === 'win32' || process.platform === 'darwin')(
      'including paths written in other letter cases, on Windows and macOS, where they name the same file',
      async () => {
        await write('contractlens.config.yaml', yamlConfig());

        const { exitCode, stderr } = await contractlens(['check', '--json-report', 'OpenAPI.YAML']);

        expect(exitCode).toBe(2);
        expect(stderr).toBe('--json-report would overwrite the OpenAPI document, OpenAPI.YAML. Choose another file for the report.\n');
      },
    );
  });
});
