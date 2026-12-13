/**
 * Finds and reads the configuration file of the check command.
 */
import { stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { readDataFile } from '../files/data-file.js';
import { formatLocation, type DocumentLocation } from '../openapi/location.js';
import { describeValue, isJsonObject, type JsonObject } from '../openapi/values.js';
import type { RunConfig } from '../scenarios/types.js';
import { ConfigFileError } from './errors.js';
import { displayPath, type CliIo } from './io.js';

/** The options of the check command. */
export interface CheckOptions {
  /** The configuration file, instead of looking for one in the current folder. */
  readonly config?: string;
  /** The OpenAPI document, instead of "spec" in the configuration file. */
  readonly spec?: string;
  /** The address of the API, instead of "baseUrl" in the configuration file. */
  readonly baseUrl?: string;
  /** Print the report as JSON instead of text. */
  readonly json?: boolean;
  /** Also save the report as JSON to this file. */
  readonly jsonReport?: string;
  /** Also save the report as JUnit XML to this file. */
  readonly junitReport?: string;
}

/** The configuration the check command works with. */
export interface CliConfig {
  /** The configuration file, as messages show it. */
  readonly file: string;
  /** The full path of the configuration file. */
  readonly filePath: string;
  /** The full path of the OpenAPI document. */
  readonly specPath: string;
  /** The settings for runScenarios, which checks them all before sending anything. */
  readonly run: RunConfig;
}

/** The files ContractLens looks for in the current folder. */
const CONFIG_FILE_NAMES = ['contractlens.config.yaml', 'contractlens.config.yml', 'contractlens.config.json'];

/** "${NAME}" in a value of the configuration, which stands for the environment variable NAME. */
const ENVIRONMENT_VARIABLE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export async function loadCliConfig(options: CheckOptions, io: CliIo): Promise<CliConfig> {
  const filePath = options.config === undefined ? await findConfigFile(io.cwd) : resolve(io.cwd, options.config);
  const file = displayPath(filePath, io.cwd);
  const data = await readDataFile(filePath, 'configuration file', (message, details) => new ConfigFileError(message, details));
  if (!isJsonObject(data)) {
    throw new ConfigFileError(`${file} must contain an object with "spec", "baseUrl" and "scenarios", but it contains ${describeValue(data)}.`);
  }

  const { spec, ...run } = withEnvironmentVariables(data, io.env, file);
  if (spec !== undefined && typeof spec !== 'string') {
    throw new ConfigFileError(`In ${file}, "spec" must be the path of an OpenAPI file, such as "openapi.yaml", but it is ${describeValue(spec)}.`);
  }
  // A path in the configuration file is relative to that file. A path on the command line is relative to the current folder.
  const specPath = options.spec !== undefined ? resolve(io.cwd, options.spec) : spec === undefined ? undefined : resolve(dirname(filePath), spec);
  if (specPath === undefined) {
    throw new ConfigFileError(`No OpenAPI document given. Add "spec" to ${file}, or pass --spec <file>.`);
  }
  if (Array.isArray(run.scenarios) && run.scenarios.length === 0) {
    throw new ConfigFileError(`${file} has no scenarios. Add at least one request to "scenarios".`);
  }

  return {
    file,
    filePath,
    specPath,
    run: { ...run, ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }) } as unknown as RunConfig,
  };
}

async function findConfigFile(cwd: string): Promise<string> {
  const found: string[] = [];
  for (const name of CONFIG_FILE_NAMES) {
    if (await isFile(join(cwd, name))) {
      found.push(name);
    }
  }
  const [first] = found;
  if (first === undefined) {
    throw new ConfigFileError(
      `No configuration file found in ${cwd}. Create contractlens.config.yaml, or choose a file with --config <file>.`,
    );
  }
  if (found.length > 1) {
    throw new ConfigFileError(`Found more than one configuration file: ${found.join(', ')}. Keep one, or choose one with --config <file>.`);
  }
  return join(cwd, first);
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/**
 * Replaces each ${NAME} in the configuration's values with the environment
 * variable NAME. That keeps secrets, such as tokens, out of the file.
 */
function withEnvironmentVariables(config: JsonObject, env: CliIo['env'], file: string): JsonObject {
  const missing: string[] = [];
  const replace = (value: unknown, location: DocumentLocation): unknown => {
    if (typeof value === 'string') {
      return value.replace(ENVIRONMENT_VARIABLE, (text, name: string) => {
        const variable = env[name];
        if (variable === undefined) {
          missing.push(`${name}, used in ${formatLocation(location, 'the configuration')}`);
          return text;
        }
        return variable;
      });
    }
    if (Array.isArray(value)) {
      return value.map((item: unknown, index) => replace(item, [...location, index]));
    }
    if (isJsonObject(value)) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item, [...location, key])]));
    }
    return value;
  };

  const replaced = replace(config, []);
  if (missing.length > 0) {
    throw new ConfigFileError(
      [`${file} uses environment variables that aren't set:`, ...missing.map((entry) => `  - ${entry}`), 'Set them before running ContractLens.'].join('\n'),
    );
  }
  return replaced as JsonObject;
}
