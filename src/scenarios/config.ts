/**
 * Checks a run's configuration before any request is sent. Every problem
 * is collected, so they can all be fixed at once.
 */
import type { DocumentLocation } from '../openapi/location.js';
import { parsePathTemplate, type PathTemplate } from '../openapi/path-template.js';
import type { OpenApiDocument } from '../openapi/types.js';
import { describeValue, isJsonObject, type JsonObject } from '../openapi/values.js';
import { findRoute } from '../resolver/routes.js';
import { checkSeverities } from '../validation/severity.js';
import { InvalidRunConfigError, type ConfigIssue } from './errors.js';
import { fillPathParameters } from './request.js';
import type { RunConfig } from './types.js';

type Reporter = (location: DocumentLocation, message: string) => void;

/** The methods a scenario can use. TRACE is left out, because fetch doesn't allow it. */
const METHODS = ['get', 'head', 'options', 'post', 'put', 'patch', 'delete'];

/** Methods that only read data. All other methods can change data on the server. */
const SAFE_METHODS = new Set(['get', 'head', 'options']);

const CONFIG_FIELDS = ['baseUrl', 'scenarios', 'headers', 'auth', 'timeout', 'allowUnsafeMethods', 'severities'];
const SCENARIO_FIELDS = ['name', 'method', 'path', 'pathParams', 'query', 'headers', 'body', 'auth', 'expectedStatus', 'timeout'];
const AUTH_TYPES = ['bearer', 'basic', 'apiKey', 'none'];

/** Text that starts like a full URL, such as "https://". */
const URL_WITH_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;

/**
 * Checks everything about a configuration that can be checked without
 * sending a request, and throws one error that lists every problem.
 */
export function checkRunConfig(document: OpenApiDocument, config: unknown): asserts config is RunConfig {
  const issues: ConfigIssue[] = [];
  const report: Reporter = (location, message) => {
    issues.push({ location, message });
  };

  if (!isJsonObject(config)) {
    const message = `Expected an object with "baseUrl" and "scenarios", but got ${describeValue(config)}.`;
    throw new InvalidRunConfigError([{ location: [], message }]);
  }
  checkFields(config, CONFIG_FIELDS, [], report);
  checkBaseUrl(config.baseUrl, report);
  checkHeaders(config.headers, ['headers'], report);
  checkAuthentication(config.auth, ['auth'], report);
  checkTimeout(config.timeout, ['timeout'], report);
  if (config.allowUnsafeMethods !== undefined && typeof config.allowUnsafeMethods !== 'boolean') {
    report(['allowUnsafeMethods'], `Expected true or false, but got ${describeValue(config.allowUnsafeMethods)}.`);
  }
  try {
    checkSeverities(config.severities);
  } catch (error) {
    report(['severities'], error instanceof Error ? error.message : String(error));
  }

  const { scenarios } = config;
  if (Array.isArray(scenarios)) {
    const allowUnsafe = config.allowUnsafeMethods === true;
    scenarios.forEach((scenario: unknown, index) => {
      checkScenario(document, scenario, ['scenarios', index], allowUnsafe, report);
    });
  } else {
    report(
      ['scenarios'],
      scenarios === undefined
        ? 'Required field is missing. Add a list of scenarios to run.'
        : `Expected a list of scenarios, but got ${describeValue(scenarios)}.`,
    );
  }

  if (issues.length > 0) {
    throw new InvalidRunConfigError(issues);
  }
}

function checkScenario(
  document: OpenApiDocument,
  scenario: unknown,
  location: DocumentLocation,
  allowUnsafe: boolean,
  report: Reporter,
): void {
  if (!isJsonObject(scenario)) {
    report(location, `Expected a scenario with "method" and "path", but got ${describeValue(scenario)}.`);
    return;
  }
  checkFields(scenario, SCENARIO_FIELDS, location, report);
  if (scenario.name !== undefined && (typeof scenario.name !== 'string' || scenario.name.trim() === '')) {
    report([...location, 'name'], `Expected a name for reports, such as "Get a doctor", but got ${describeValue(scenario.name)}.`);
  }
  const method = checkMethod(scenario.method, [...location, 'method'], allowUnsafe, report);
  const template = checkPath(scenario.path, [...location, 'path'], report);
  const pathParams = template === undefined ? undefined : checkPathParams(scenario.pathParams, template, [...location, 'pathParams'], report);
  checkQuery(scenario.query, [...location, 'query'], report);
  checkHeaders(scenario.headers, [...location, 'headers'], report);
  checkBody(scenario.body, method, [...location, 'body'], report);
  checkAuthentication(scenario.auth, [...location, 'auth'], report);
  checkExpectedStatus(scenario.expectedStatus, [...location, 'expectedStatus'], report);
  checkTimeout(scenario.timeout, [...location, 'timeout'], report);

  if (method !== undefined && template !== undefined && pathParams !== undefined) {
    checkDocumented(document, method, fillPathParameters(template.path, pathParams), location, report);
  }
}

/** Reports fields that ContractLens doesn't know, such as a misspelled "pathParams". */
function checkFields(object: JsonObject, known: readonly string[], location: DocumentLocation, report: Reporter): void {
  for (const key of Object.keys(object)) {
    if (!known.includes(key)) {
      report([...location, key], `Unknown field "${key}". Valid fields are: ${known.join(', ')}.`);
    }
  }
}

function checkBaseUrl(baseUrl: unknown, report: Reporter): void {
  if (typeof baseUrl !== 'string') {
    report(
      ['baseUrl'],
      baseUrl === undefined
        ? 'Required field is missing. Add the address of the API, such as "http://localhost:3000".'
        : `Expected a URL such as "http://localhost:3000", but got ${describeValue(baseUrl)}.`,
    );
    return;
  }
  // A base URL with an "@" may contain a password, as in "http://ada:secret@localhost",
  // so messages about it never repeat any part of it.
  const mayHaveCredentials = baseUrl.includes('@');
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    const problem = mayHaveCredentials ? "The base URL isn't a valid URL." : `"${baseUrl}" isn't a valid URL.`;
    report(['baseUrl'], `${problem} Use a full address such as "http://localhost:3000".`);
    return;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    report(['baseUrl'], mayHaveCredentials ? 'Expected an http or https URL.' : `Expected an http or https URL, but got "${url.protocol}".`);
  } else if (url.search !== '' || url.hash !== '') {
    report(['baseUrl'], 'The base URL can\'t contain a query string or a fragment. Put query parameters in each scenario\'s "query".');
  }
  // Reports show the URL of every request, so a username or password in it would end up in
  // them. Node.js's fetch refuses such URLs anyway.
  if (url.username !== '' || url.password !== '') {
    report(['baseUrl'], 'The base URL can\'t contain a username or password, because reports show the URL. Use "auth" with type "basic" instead.');
  }
}

/** Returns the method in lowercase when it can be used, even if it isn't allowed, so other checks can go on. */
function checkMethod(method: unknown, location: DocumentLocation, allowUnsafe: boolean, report: Reporter): string | undefined {
  if (typeof method !== 'string') {
    report(
      location,
      method === undefined
        ? 'Required field is missing. Add an HTTP method such as "GET".'
        : `Expected an HTTP method such as "GET", but got ${describeValue(method)}.`,
    );
    return undefined;
  }
  const lowercase = method.toLowerCase();
  if (!METHODS.includes(lowercase)) {
    report(location, `Unknown HTTP method "${method}". Use GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS.`);
    return undefined;
  }
  if (!SAFE_METHODS.has(lowercase) && !allowUnsafe) {
    report(
      location,
      `${lowercase.toUpperCase()} requests can change data on the server, so ContractLens only sends them when "allowUnsafeMethods" is true.`,
    );
  }
  return lowercase;
}

function checkPath(path: unknown, location: DocumentLocation, report: Reporter): PathTemplate | undefined {
  if (typeof path !== 'string') {
    report(
      location,
      path === undefined
        ? 'Required field is missing. Add a path such as "/doctors".'
        : `Expected a path such as "/doctors", but got ${describeValue(path)}.`,
    );
    return undefined;
  }
  if (URL_WITH_SCHEME.test(path)) {
    report(location, 'Use a path relative to "baseUrl", such as "/doctors", instead of a full URL.');
    return undefined;
  }
  if (/[?#]/.test(path)) {
    report(location, 'Put query parameters in "query" instead of in the path.');
    return undefined;
  }
  const result = parsePathTemplate(path);
  if (!result.ok) {
    report(location, result.message);
    return undefined;
  }
  return result.template;
}

/** Returns the parameter values when every parameter of the path has a usable value. */
function checkPathParams(
  values: unknown,
  template: PathTemplate,
  location: DocumentLocation,
  report: Reporter,
): Record<string, string | number | boolean> | undefined {
  if (values !== undefined && !isJsonObject(values)) {
    report(location, `Expected an object of parameter values, such as { "doctorId": 42 }, but got ${describeValue(values)}.`);
    return undefined;
  }
  const given = values ?? {};
  const names = template.segments.flatMap((segment) => segment.parameterNames);
  const usable: Record<string, string | number | boolean> = {};
  let complete = true;

  for (const name of names) {
    if (!Object.hasOwn(given, name)) {
      report(location, `Missing a value for the path parameter "${name}".`);
      complete = false;
    }
  }
  for (const [name, value] of Object.entries(given)) {
    if (!names.includes(name)) {
      const known = names.length === 0 ? 'The path has no parameters.' : `Its parameters are: ${names.join(', ')}.`;
      report([...location, name], `The path has no parameter named "${name}". ${known}`);
      complete = false;
    } else if (!isParameterValue(value) || String(value) === '') {
      report([...location, name], `Expected a non-empty string, a number or a boolean, but got ${describeValue(value)}.`);
      complete = false;
    } else {
      usable[name] = value;
    }
  }
  return complete ? usable : undefined;
}

function checkQuery(query: unknown, location: DocumentLocation, report: Reporter): void {
  if (query === undefined) {
    return;
  }
  if (!isJsonObject(query)) {
    report(location, `Expected an object of query parameters, such as { "page": 2 }, but got ${describeValue(query)}.`);
    return;
  }
  for (const [name, value] of Object.entries(query)) {
    const values: unknown[] = Array.isArray(value) ? value : [value];
    if (!values.every(isParameterValue)) {
      report([...location, name], `Expected a string, a number, a boolean or a list of them, but got ${describeValue(value)}.`);
    }
  }
}

function checkHeaders(headers: unknown, location: DocumentLocation, report: Reporter): void {
  if (headers === undefined) {
    return;
  }
  if (!isJsonObject(headers)) {
    report(location, `Expected an object of header names and values, such as { "X-Request-Id": "42" }, but got ${describeValue(headers)}.`);
    return;
  }
  for (const [name, value] of Object.entries(headers)) {
    if (typeof value !== 'string') {
      report([...location, name], `Expected the header's value to be a string, but got ${describeValue(value)}.`);
    } else if (!isValidHeader(name, value)) {
      report([...location, name], `"${name}" isn't a valid header name, or its value contains characters a header can't have.`);
    }
  }
}

function isValidHeader(name: string, value: string): boolean {
  try {
    // The Headers class rejects names and values that HTTP doesn't allow.
    new Headers([[name, value]]);
    return true;
  } catch {
    return false;
  }
}

function checkBody(body: unknown, method: string | undefined, location: DocumentLocation, report: Reporter): void {
  if (body === undefined) {
    return;
  }
  if (method === 'get' || method === 'head') {
    report(location, `${method.toUpperCase()} requests can't have a body.`);
    return;
  }
  if (typeof body === 'string') {
    return;
  }
  try {
    if (JSON.stringify(body) === undefined) {
      report(location, `Expected text or a value that can be sent as JSON, but got ${describeValue(body)}.`);
    }
  } catch (error) {
    // For example, an object that contains itself. Node's message goes on for several
    // lines with arrows that point at the loop, so keep only its first line.
    const reason = (error instanceof Error ? error.message : String(error)).split('\n')[0];
    report(location, `The body can't be sent as JSON: ${reason}.`);
  }
}

function checkAuthentication(auth: unknown, location: DocumentLocation, report: Reporter): void {
  if (auth === undefined) {
    return;
  }
  if (!isJsonObject(auth) || typeof auth.type !== 'string' || !AUTH_TYPES.includes(auth.type)) {
    report(
      location,
      `Expected authentication such as { "type": "bearer", "token": "..." }. The type must be one of: ${AUTH_TYPES.join(', ')}.`,
    );
    return;
  }
  const requireText = (field: string, allowEmpty = false): void => {
    const value = auth[field];
    if (value === undefined) {
      report([...location, field], `Required for "${String(auth.type)}" authentication.`);
    } else if (typeof value !== 'string' || (!allowEmpty && value === '')) {
      report([...location, field], `Expected a non-empty string, but got ${describeValue(value)}.`);
    }
  };
  switch (auth.type) {
    case 'bearer':
      requireText('token');
      break;
    case 'basic':
      requireText('username');
      requireText('password', true);
      break;
    case 'apiKey':
      requireText('name');
      requireText('value');
      if (auth.in !== undefined && auth.in !== 'header' && auth.in !== 'query') {
        report([...location, 'in'], `Expected "header" or "query", but got ${describeValue(auth.in)}.`);
      } else if (auth.in !== 'query' && typeof auth.name === 'string' && !isValidHeader(auth.name, '')) {
        report([...location, 'name'], `"${auth.name}" isn't a valid header name.`);
      }
      break;
  }
}

function checkExpectedStatus(expected: unknown, location: DocumentLocation, report: Reporter): void {
  if (expected === undefined) {
    return;
  }
  const statuses: unknown[] = Array.isArray(expected) ? expected : [expected];
  const valid = (value: unknown): boolean =>
    typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
  if (statuses.length === 0 || !statuses.every(valid)) {
    report(location, `Expected a status code from 100 to 599, such as 200, or a list of them, but got ${describeValue(expected)}.`);
  }
}

/**
 * The longest wait Node.js timers support, about 24.8 days. Node treats a
 * longer timeout as 1 millisecond, which would make every request time out.
 */
const MAX_TIMEOUT_MS = 2_147_483_647;

function checkTimeout(timeout: unknown, location: DocumentLocation, report: Reporter): void {
  if (timeout === undefined) {
    return;
  }
  if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout <= 0) {
    report(location, `Expected a whole number of milliseconds greater than 0, such as 5000, but got ${describeValue(timeout)}.`);
  } else if (timeout > MAX_TIMEOUT_MS) {
    report(location, `Expected at most ${MAX_TIMEOUT_MS} milliseconds, about 24 days, which is the longest wait Node.js supports, but got ${timeout}.`);
  }
}

/** ContractLens only sends requests for operations the contract documents. */
function checkDocumented(
  document: OpenApiDocument,
  method: string,
  path: string,
  location: DocumentLocation,
  report: Reporter,
): void {
  const match = findRoute(document, path);
  if (match === undefined) {
    report(
      [...location, 'path'],
      `The contract has no path that matches "${path}". ContractLens only sends requests for operations the contract documents.`,
    );
    return;
  }
  const methods = match.route.operations.map((operation) => operation.method);
  if (!methods.some((documented) => documented === method)) {
    const documented = methods.map((name) => name.toUpperCase()).join(', ');
    report(
      [...location, 'method'],
      `The contract documents ${match.route.template.path}, but not for ${method.toUpperCase()}. Documented methods: ${documented}.`,
    );
  }
}

function isParameterValue(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}
