# ContractLens

[![CI](https://github.com/xhaadh/contract-lens/actions/workflows/ci.yml/badge.svg)](https://github.com/xhaadh/contract-lens/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/@xhaadh/contractlens.svg)](https://www.npmjs.com/package/@xhaadh/contractlens)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Check that real API responses match your OpenAPI contract: from the terminal, from your own code, or in a CI/CD pipeline.

ContractLens reads your API's [OpenAPI](https://www.openapis.org/) document, gets real responses from the API, and reports every place where a response differs from the contract, in plain language:

```text
Scenario: Get a doctor
Endpoint: GET /doctors/1
Response: 200 application/json (4 ms)
Matched:  GET /doctors/{doctorId} (getDoctor), response 200
Result:   FAILED (3 errors, 1 warning)

MISMATCHES FOUND: 4

1. Field:    id
   Problem:  Wrong type (error)
   Expected: integer
   Received: string "1"

2. Field:    doctorName
   Problem:  Unexpected property (warning)
   Expected: not in the contract
   Received: string "Dr. John"

3. Field:    consultationFee
   Problem:  Wrong type (error)
   Expected: number
   Received: string "500"

4. Field:    name
   Problem:  Missing property (error)
   Expected: string
   Received: missing
```

ContractLens only reports problems. It never changes your code, and it never calls an endpoint unless you have configured that call yourself.

## Contents

- [Why ContractLens](#why-contractlens)
- [Installation](#installation)
- [Quick start](#quick-start)
- [The command line](#the-command-line): [options](#options), [the configuration file](#the-configuration-file), [exit codes](#exit-codes), [reports](#reports)
- [Running ContractLens in CI/CD](#running-contractlens-in-cicd)
- [Using ContractLens from code](#using-contractlens-from-code): [checking a response](#checking-a-response), [testing a running API](#testing-a-running-api), [reports](#creating-reports), [tests](#in-your-test-suite), [loading a document](#loading-a-document), [errors](#errors), [all exports](#everything-the-package-exports)
- [What ContractLens checks](#what-contractlens-checks)
- [Kinds of mismatch and severities](#kinds-of-mismatch-and-severities)
- [Safety](#safety)
- [Limitations](#limitations)
- [Examples](#examples)
- [Contributing](#contributing)
- [License](#license)

## Why ContractLens

Frontend and backend developers often build against the same API at the same time. The frontend is built against an agreed response shape, usually with mock data, while the backend builds the real endpoint. When the two are connected, small differences break the integration.

The frontend expects:

```json
{
  "id": 1,
  "name": "Dr. John",
  "specialization": "Cardiology",
  "consultationFee": 500
}
```

The backend returns:

```json
{
  "id": "1",
  "doctorName": "Dr. John",
  "specialization": "Cardiology",
  "consultationFee": "500"
}
```

Here `id` and `consultationFee` have the wrong type, `name` is missing, and `doctorName` is unexpected. Teams usually find mismatches like these late, while manually testing the application. ContractLens finds them as soon as the endpoint exists, with the report at the top of this page, and explains what needs to change.

How it works:

1. Your team describes the API in an OpenAPI 3.0 or 3.1 document, written in YAML or JSON. That document is the contract.
2. ContractLens gets an actual response: it sends a request that you have configured, or you give it a response you already have.
3. It finds the operation, status code and response schema that the contract documents for that response.
4. It reports every difference, with what the contract expects and what the response contains.

You can use it:

- **from the terminal,** while you build an endpoint, or connect a frontend to one.
- **in a CI/CD pipeline,** so a change that breaks the contract fails the build before it reaches the frontend.
- **from your own code and tests,** for example to check the mock data a frontend is built with.

## Installation

You need [Node.js](https://nodejs.org/) 22.12 or newer. Install ContractLens as a development dependency of your project:

```bash
npm install --save-dev @xhaadh/contractlens
```

That gives your project:

- **the `contractlens` command.** Run it with `npx contractlens`, or from a script in your `package.json`.
- **the library,** which you import from `@xhaadh/contractlens`.

> **Note:** the package is named `@xhaadh/contractlens`, but the command it installs is named `contractlens`. An unrelated package named `contractlens` also exists on npm. In a project that has `@xhaadh/contractlens` installed, `npx contractlens` runs this package's command. Anywhere else, `npx contractlens` would download the other package. To run ContractLens without installing it, use `npx @xhaadh/contractlens check`.

The library is an ES module, and it includes TypeScript types:

```ts
import { loadOpenApiDocument, validateResponse } from '@xhaadh/contractlens';
```

CommonJS code can load it with `require('@xhaadh/contractlens')`, because Node.js 22.12 and newer can load ES modules with `require`. Node.js 22.12 itself prints a warning that this is experimental. Later versions don't.

## Quick start

1. Get your API's OpenAPI document, such as `openapi.yaml`. If you don't have one yet, [this example](examples/doctors/openapi.yaml) shows what one looks like.

2. Next to it, create a file named `contractlens.config.yaml` that lists the requests to send:

   ```yaml
   # Where the contract is, relative to this file, and where the API runs.
   spec: openapi.yaml
   baseUrl: http://localhost:3000/api

   # The requests to send. ContractLens checks each response against the contract.
   scenarios:
     - name: List doctors
       method: GET
       path: /doctors
       expectedStatus: 200

     - name: Get a doctor
       method: GET
       path: /doctors/{doctorId}
       pathParams:
         doctorId: 1
       expectedStatus: 200
   ```

3. Start your API. Then, in the folder with the configuration file, run:

   ```bash
   npx contractlens check
   ```

ContractLens sends each request, checks every response against the contract, and prints a report:

```text
CONTRACTLENS REPORT

Contract: Doctor Directory API 1.0.0 (openapi.yaml)

------------------------------------------------------------

Scenario: List doctors
Endpoint: GET /doctors
Response: 200 application/json (41 ms)
Matched:  GET /doctors (listDoctors), response 200
Result:   PASSED

No mismatches found.

------------------------------------------------------------

Scenario: Get a doctor
Endpoint: GET /doctors/1
Response: 200 application/json (4 ms)
Matched:  GET /doctors/{doctorId} (getDoctor), response 200
Result:   PASSED

No mismatches found.

------------------------------------------------------------

SUMMARY

Responses checked: 2
Passed:            2
Failed:            0
Errors:            0
Warnings:          0

RESULT: VALIDATION PASSED
```

Every check passed, so the exit code is 0. When a response breaks the contract, its result lists each mismatch, like the report at the top of this page, and the exit code is 1.

To try all of this before you set it up for your own API, run the [example API](examples/README.md#testing-the-running-example-api) in this repository.

## The command line

```bash
npx contractlens check [options]
```

`check` reads the configuration file, sends the requests it describes to your API, one at a time and in order, and checks every response against the contract. `npx contractlens --help` and `npx contractlens check --help` show the help.

### Options

| Option                  | What it does |
| ----------------------- | ------------ |
| `-c, --config <file>`   | Use this configuration file. By default, ContractLens looks for `contractlens.config.yaml`, `contractlens.config.yml` or `contractlens.config.json` in the current folder. |
| `-s, --spec <file>`     | Use this OpenAPI document instead of `spec` in the configuration. |
| `-b, --base-url <url>`  | Send requests to this address instead of `baseUrl`, for example to check a staging server. |
| `--json`                | Print the report as JSON instead of text, for other tools to read. |
| `--json-report <file>`  | Also save the report as JSON to this file. |
| `--junit-report <file>` | Also save the report as JUnit XML to this file, for CI/CD tools. See [Running ContractLens in CI/CD](#running-contractlens-in-cicd). |
| `-h, --help`            | Show help. |
| `-v, --version`         | Show the version number. |

Paths on the command line are relative to the current folder.

### The configuration file

The configuration file is written in YAML or JSON. [examples/doctors/contractlens.config.yaml](examples/doctors/contractlens.config.yaml) is a complete example, with a comment on every setting.

| Setting              | What it is |
| -------------------- | ---------- |
| `spec`               | The OpenAPI document, relative to the configuration file. Required, unless you use `--spec`. |
| `baseUrl`            | Where the API runs, such as `http://localhost:3000/api`. Each scenario's path is added to it. It must be an `http` or `https` address, without a query string or a `#` fragment. Give a username and password with [`auth`](#authentication), not in the URL. Required, unless you use `--base-url`. |
| `scenarios`          | The requests to send, in order. Required. See [Scenarios](#scenarios). |
| `headers`            | Headers to send with every request, such as `X-Tenant: demo`. |
| `auth`               | Authentication for every request. See [Authentication](#authentication). |
| `timeout`            | How long to wait for each response, in milliseconds. The default is 10000, which is 10 seconds. |
| `allowUnsafeMethods` | Set it to `true` to allow `POST`, `PUT`, `PATCH` and `DELETE` requests, which can change data on the server. The default is `false`. See [Safety](#safety). |
| `severities`         | Changes which kinds of mismatch are errors, which are warnings, and which are ignored. See [Kinds of mismatch and severities](#kinds-of-mismatch-and-severities). |

ContractLens checks the whole configuration before it sends anything. Settings it doesn't know, such as a misspelled `expectedStaus`, are reported as problems, not ignored.

A configuration in JSON, in a file named `contractlens.config.json`, looks like this:

```json
{
  "spec": "openapi.yaml",
  "baseUrl": "http://localhost:3000/api",
  "scenarios": [{ "name": "List doctors", "method": "GET", "path": "/doctors", "expectedStatus": 200 }]
}
```

#### Scenarios

Each scenario is one request, and what to expect from it:

```yaml
scenarios:
  - name: Find surgeons
    method: GET
    path: /doctors
    query:
      specialization: Surgery
    expectedStatus: 200

  - name: Add a doctor # A POST request also needs allowUnsafeMethods: true.
    method: POST
    path: /doctors
    body:
      name: Dr. Grace
      specialization: Neurology
      consultationFee: 700
    expectedStatus: 201
```

| Field            | What it is |
| ---------------- | ---------- |
| `method`         | `GET`, `HEAD`, `OPTIONS`, `POST`, `PUT`, `PATCH` or `DELETE`. Required. |
| `path`           | The path after the base URL, such as `/doctors/{doctorId}`. It must match an operation in the contract. Required. |
| `name`           | A name for the report. Defaults to the method and path. |
| `pathParams`     | Values for the path's parameters, such as `doctorId: 42`. |
| `query`          | Query parameters, such as `page: 2`. A list sends the parameter once for each value. |
| `headers`        | Headers for this request. They take priority over the run's `headers` and `auth`. |
| `body`           | The request body. Text is sent as it is, and anything else is sent as JSON. `GET` and `HEAD` requests can't have a body. |
| `auth`           | Authentication for this request, instead of the run's. |
| `expectedStatus` | The status code the response should have, such as `200`, or a list of acceptable ones, such as `[200, 204]`. Without it, any status code that the contract documents is accepted. |
| `timeout`        | How long to wait for this response, in milliseconds. |

Requests ask for JSON with the header `Accept: application/json`, unless `headers` sets another `Accept` header.

#### Authentication

Set `auth` for the whole run, or for one scenario:

```yaml
auth:
  type: bearer
  token: ${API_TOKEN}
```

| `type`   | Other fields                                                 | What ContractLens sends |
| -------- | ------------------------------------------------------------ | ----------------------- |
| `bearer` | `token`                                                      | The header `Authorization: Bearer <token>`. |
| `basic`  | `username` and `password`                                    | HTTP Basic authentication. |
| `apiKey` | `name`, `value`, and `in`: `header`, the default, or `query` | The key in a header, or in a query parameter, with the given name. |
| `none`   |                                                              | No authentication. Use it in a scenario to check how the API answers anonymous requests. |

An API key sent in the query string is left out of reports.

#### Environment variables

`${NAME}` anywhere in the configuration is replaced with the environment variable `NAME`. That keeps secrets, such as tokens, out of the file. If a variable isn't set, ContractLens stops before it sends anything:

```text
contractlens.config.yaml uses environment variables that aren't set:
  - API_TOKEN, used in auth.token
Set them before running ContractLens.
```

### Exit codes

The exit code tells scripts and CI/CD pipelines what happened:

| Exit code | Meaning |
| --------- | ------- |
| 0         | Every check passed. Warnings are allowed. |
| 1         | A response broke the contract, or a request got no response. |
| 2         | ContractLens couldn't run: invalid arguments, an invalid configuration, problems in the OpenAPI document, or a report file that couldn't be saved. |

### Reports

The report is printed as text by default, like the one in the [Quick start](#quick-start). It ends with a summary that counts the checks, errors and warnings. When a request gets no response, the report says why:

```text
Scenario: List doctors
Endpoint: GET /doctors
Response: none
Result:   FAILED (no response)

REQUEST FAILED
Could not connect to localhost:3000: the connection was refused. Is the server running?
```

With `--json`, the report is printed as JSON instead. It has these fields:

| Field                 | What it is |
| --------------------- | ---------- |
| `passed`              | `true` when every check passed, and the contract has no problems. |
| `contract`            | The contract's `title`, `version` and `source` file. |
| `summary`             | Totals: `checks`, `passed`, `failed`, `errors`, `warnings`, `requestErrors`, `specificationErrors`, and `mismatchesByKind`, such as `{ "wrong-type": 6 }`. |
| `checks`              | One entry for each scenario: its `name`, `endpoint`, `url`, `statusCode`, `contentType` and `durationMs`, the documented `operation` it matched, and its `mismatches`. A scenario that got no response has a `requestError` that says why. |
| `specificationErrors` | Problems in the OpenAPI document itself. |

Each mismatch looks like this:

```json
{
  "kind": "wrong-type",
  "severity": "error",
  "path": ["id"],
  "expected": "integer",
  "received": "string \"1\"",
  "message": "Expected integer, but received string \"1\".",
  "category": "Wrong type",
  "field": "id"
}
```

To save the report to a file, use `--json-report <file>` or `--junit-report <file>`. Prefer them to redirecting the output with `>`: Windows PowerShell 5.1 adds an invisible "byte order mark" to files that `>` saves, and some JSON tools reject it. ContractLens saves files without one.

## Running ContractLens in CI/CD

A CI/CD pipeline, such as GitHub Actions or GitLab CI/CD, runs ContractLens just like your terminal does, and reads its exit code: 0 lets the pipeline continue, and 1 or 2 stops it. So a backend change that breaks the contract fails the pipeline before it reaches the frontend.

Two options save the report to files, for the pipeline to keep:

- `--junit-report <file>` saves it as JUnit XML, the test result format that GitLab, Jenkins, Azure DevOps and many other tools read. Each scenario becomes a test. It passes, fails when the response breaks the contract, or has an error when no response arrived. GitLab shows these tests on the pipeline's page and in merge requests.
- `--json-report <file>` saves the same JSON that `--json` prints, for your own scripts.

The text report still goes to the job's log. ContractLens creates the report's folder if needed, and saves the files whenever there's a report, including when checks fail. It won't save a report over the configuration file or the OpenAPI document.

### GitHub Actions

Copy [examples/ci/github-actions.yml](examples/ci/github-actions.yml) to `.github/workflows/` in your project, and change the step that starts your API. Its main steps:

```yaml
# Installs your project's dependencies, including ContractLens.
- run: npm ci

# Start your API in the background, and wait until it accepts requests.
- name: Start the API
  run: |
    npm start > api.log 2>&1 &
    curl --silent --retry 30 --retry-delay 1 --retry-connrefused --output /dev/null http://localhost:3000

- name: Check the API against its contract
  run: npx contractlens check --junit-report reports/contractlens.xml --json-report reports/contractlens.json
  env:
    API_TOKEN: ${{ secrets.API_TOKEN }}

# Keep the reports, also when the check failed.
- name: Save the reports
  if: ${{ !cancelled() }}
  uses: actions/upload-artifact@v7
  with:
    name: contractlens-reports
    path: reports/
```

### GitLab CI/CD

Copy the job in [examples/ci/gitlab-ci.yml](examples/ci/gitlab-ci.yml) into your `.gitlab-ci.yml`, and change the lines that start your API:

```yaml
contract-check:
  image: node:24
  script:
    - npm ci
    - npm start > api.log 2>&1 &
    - curl --silent --retry 30 --retry-delay 1 --retry-connrefused --output /dev/null http://localhost:3000
    - npx contractlens check --junit-report reports/contractlens.xml --json-report reports/contractlens.json
  artifacts:
    when: always
    paths:
      - reports/
    reports:
      junit: reports/contractlens.xml
```

If your API is built as a Docker image, GitLab can run it as a service next to the job instead. Give ContractLens the service's address with `--base-url`:

```yaml
contract-check:
  image: node:24
  services:
    - name: registry.example.com/your-team/doctors-api:latest
      alias: api
  script:
    - npm ci
    - npx contractlens check --base-url http://api:3000/api --junit-report reports/contractlens.xml
  artifacts:
    when: always
    reports:
      junit: reports/contractlens.xml
```

### Choosing what fails the pipeline

Only errors fail it. Warnings appear in the report, but let the pipeline continue. Use `severities` in the configuration file to decide which mismatches are critical for your team:

```yaml
severities:
  unexpected-property: error # Fail on properties that the contract doesn't define.
  invalid-format: 'off' # Don't check formats such as date-time.
```

**Good to know:**

- Install ContractLens as a development dependency of your project, with `npm install --save-dev @xhaadh/contractlens`. Then `npm ci` installs it in the pipeline, and `npx contractlens` runs the version in your lockfile.
- Keep secrets out of the configuration file. Write `token: ${API_TOKEN}`, and store `API_TOKEN` as a GitHub Actions secret or as a masked GitLab CI/CD variable. If it isn't set, ContractLens stops with exit code 2 before sending anything.
- To check a deployed environment instead of an API started in the job, give its address: `npx contractlens check --base-url https://staging.example.com/api`.
- To introduce ContractLens without blocking anyone at first, let the job fail without failing the pipeline: `continue-on-error: true` on the GitHub Actions step, or `allow_failure: true` on the GitLab job. In GitLab, `allow_failure: { exit_codes: [1] }` allows contract mismatches, but still stops the pipeline when ContractLens can't run.
- Add the command to `package.json`, such as `"contract:check": "contractlens check"`, to run the same check on your computer with `npm run contract:check`.

[This repository's own pipeline](.github/workflows/ci.yml) checks the [example API](examples/doctors/) on every push, and makes sure that ContractLens fails the pipeline for a copy that breaks the contract.

## Using ContractLens from code

Everything the `check` command does is also available as functions, exported from `@xhaadh/contractlens`.

### Checking a response

`validateResponse` checks a response you already have: from `fetch`, from a test, or from a file. Give it the request's method and path, and the response's status code, content type and body:

```ts
import { createReport, formatReport, loadOpenApiDocument, validateResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument('openapi.yaml');

const result = validateResponse(api, {
  method: 'GET',
  path: '/doctors/1',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

console.log(result.valid); // false
console.log(result.mismatches[0]);
// {
//   kind: 'wrong-type',
//   severity: 'error',
//   path: [ 'id' ],
//   expected: 'integer',
//   received: 'string "1"',
//   message: 'Expected integer, but received string "1".'
// }

// Prints a report like the one at the top of this page.
console.log(formatReport(createReport({ document: api, results: [result] })));
```

`result.valid` is `true` when no mismatch is an error. Each mismatch in `result.mismatches` has:

- `kind`: what kind of difference it is, such as `wrong-type`. See [Kinds of mismatch and severities](#kinds-of-mismatch-and-severities).
- `severity`: `error` or `warning`.
- `path`: where in the body the difference is, as the keys and array positions that lead to it, such as `["doctors", 0, "id"]`. It's empty when the mismatch concerns the response as a whole, such as an undocumented status code.
- `expected`, `received`, and a `message` that explains the difference in a sentence.

Mismatches are listed in the order of the response body, and missing properties come last. The result also has the documented `operation`, `response` and `mediaType` that applied.

More options:

- **The body as text.** If you have the body as text, pass it as `bodyText` instead of `body`. ContractLens parses it as JSON when the content type is JSON, or when there's no content type and the contract expects JSON. A body that isn't valid JSON is reported as a mismatch.
- **The status code.** To check the status code as well, pass the status you expect: `validateResponse(api, response, { expectedStatus: 200 })`, or a list such as `[200, 204]`.
- **Severities.** `validateResponse(api, response, { severities: { 'unexpected-property': 'error' } })` changes how serious a kind of mismatch is. See [Kinds of mismatch and severities](#kinds-of-mismatch-and-severities).

### Testing a running API

`runScenarios` is what the `check` command uses. It sends requests to your API one at a time, in order, and checks each response against the contract. It takes the same settings as the [configuration file](#the-configuration-file), except `spec`:

```ts
import { createReport, formatReport, loadOpenApiDocument, runScenarios } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument('openapi.yaml');

const results = await runScenarios(api, {
  baseUrl: 'http://localhost:3000/api',
  scenarios: [
    { name: 'List doctors', method: 'GET', path: '/doctors', expectedStatus: 200 },
    { name: 'Find surgeons', method: 'GET', path: '/doctors', query: { specialization: 'Surgery' } },
    { name: 'Get a doctor', method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 1 }, expectedStatus: 200 },
  ],
});

const report = createReport({ document: api, scenarios: results });
console.log(formatReport(report));
process.exitCode = report.passed ? 0 : 1;
```

It prints the same report as the `check` command. Each result has the scenario's `name`, the `request` it sent, and how long it took in `durationMs`. When a response arrived, `validation` holds the result of `validateResponse`. When none did, `error` says why, such as `{ kind: 'timeout', message: '...' }`.

If the configuration has a problem, `runScenarios` sends nothing, and throws an `InvalidRunConfigError` that lists every problem it found.

Keep secrets out of your code, for example with `auth: { type: 'bearer', token: process.env.API_TOKEN }`.

### Creating reports

`createReport` turns results into a report. Give it the results of `validateResponse` as `results`, the results of `runScenarios` as `scenarios`, or both. With `document`, the report names the contract.

The report is plain data, the same that `--json` prints, and `report.passed` is `false` when a check failed. To show it:

- `formatReport(report)` returns it as text.
- `formatJUnitReport(report)` returns it as JUnit XML, with each check as a test.
- `JSON.stringify(report, null, 2)` returns it as JSON.

### In your test suite

ContractLens works inside tests too. This [Vitest](https://vitest.dev/) file checks the mock data a frontend uses, and the running API:

```ts
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { createReport, formatReport, loadOpenApiDocument, runScenarios, validateResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument('openapi.yaml');

describe('the doctor directory contract', () => {
  it('matches the mock data the frontend uses', async () => {
    const result = validateResponse(api, {
      method: 'GET',
      path: '/doctors/1',
      status: 200,
      bodyText: await readFile('mocks/doctor.json', 'utf8'),
    });

    // When this fails, the test output lists every mismatch.
    expect(result.mismatches).toEqual([]);
  });

  it('matches the running API', async () => {
    const results = await runScenarios(api, {
      baseUrl: 'http://localhost:3000/api',
      scenarios: [{ method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 1 }, expectedStatus: 200 }],
    });
    const report = createReport({ document: api, scenarios: results });

    // When this fails, the test output shows the whole report.
    expect(report.passed, formatReport(report)).toBe(true);
  });
});
```

When the mock data breaks the contract, the test fails like this:

```text
AssertionError: expected [ { kind: 'wrong-type', …(5) } ] to deeply equal []

- Expected
+ Received

- []
+ [
+   {
+     "expected": "number",
+     "kind": "wrong-type",
+     "message": "Expected number, but received string \"500\".",
+     "path": [
+       "consultationFee",
+     ],
+     "received": "string \"500\"",
+     "severity": "error",
+   },
+ ]
```

`expect(result.mismatches).toEqual([])` fails on warnings too. To allow warnings, use `expect(result.valid).toBe(true)`.

### Loading a document

```ts
import { loadOpenApiDocument } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument('openapi.yaml');

console.log(api.version, api.info.title); // 3.1 Doctor Directory API

for (const operation of api.operations) {
  const statusCodes = operation.responses.map((response) => response.statusCode);
  console.log(operation.method.toUpperCase(), operation.path, statusCodes);
}
// GET /doctors [ '200' ]
// POST /doctors [ '201', '400' ]
// GET /doctors/{doctorId} [ '200', '404' ]
```

If you already have the document as an object, for example from `JSON.parse`, use `parseOpenApiDocument(data)` instead. Pass `{ source: 'name' }` as a second argument to name it in messages.

- **File formats:** `.json`, `.yaml` and `.yml`. Syntax errors report their line and column.
- **Versions:** OpenAPI 3.0 and 3.1. Swagger 2.0 documents are rejected with a suggestion to convert them.
- **References:** `$ref` references inside the document are followed, including references to other references, and schemas that refer to themselves.
- **Checks:** ContractLens checks the parts of the document it relies on: the version, `info`, paths and their parameters, operations, responses, media types and schemas. It reports every problem it finds, with its location.

### Finding the contract for a response

`validateResponse` does this for you, but you can also look up the part of the contract that applies to a response yourself:

```ts
import { loadOpenApiDocument, resolveResponse } from '@xhaadh/contractlens';

const api = await loadOpenApiDocument('openapi.yaml');
const result = resolveResponse(api, {
  method: 'GET',
  path: '/doctors/42',
  status: 404,
  contentType: 'application/json',
});

if (result.ok) {
  console.log(result.operation.path); // /doctors/{doctorId}
  console.log(result.pathParameters); // { doctorId: '42' }
  console.log(result.response.statusCode); // 404
  console.log(result.mediaType?.schema); // { '$ref': '#/components/schemas/Error' }
} else {
  console.log(result.reason, result.message);
}
```

How matching works:

- **Paths** are relative to the API's base URL, such as `/doctors/42`. Query strings are ignored. Fixed paths win over templated ones, so `/doctors/me` is matched before `/doctors/{doctorId}`.
- **Methods** can be written in any letter case.
- **Status codes** match an exact code such as `404` first, then a range such as `4XX`, then `default`.
- **Content types** match an exact media type first, then a wildcard such as `image/*`, then `*/*`. Parameters such as `charset` are ignored. Without a content type, ContractLens uses the response's only media type, or else its only JSON media type.

### Errors

Every error that ContractLens throws on purpose is a `ContractLensError`, so you can tell expected problems apart from bugs:

| Error                         | Thrown when | Useful properties |
| ----------------------------- | ----------- | ----------------- |
| `OpenApiFileError`            | The OpenAPI file can't be read, or isn't valid JSON or YAML. | `filePath`, and `line` and `column` for syntax errors. |
| `InvalidOpenApiDocumentError` | The document isn't a valid OpenAPI 3.0 or 3.1 document, or has a schema that can't be used. | `issues`, each with a `location` and a `message`, and `source`. |
| `InvalidRunConfigError`       | `runScenarios` got an invalid configuration. Nothing was sent. | `issues`, each with a `location` and a `message`. |

Invalid arguments, such as a status code that isn't a number, throw a `TypeError` or a `RangeError` instead. Those are mistakes in the calling code.

To report problems with the contract the way the `check` command does, pass the error to `createReport` as `specificationErrors`. The report lists them in their own section, so they're never confused with problems in the API's responses:

```ts
import { ContractLensError, createReport, formatReport, loadOpenApiDocument } from '@xhaadh/contractlens';

try {
  const api = await loadOpenApiDocument('openapi.yaml');
  // ...
} catch (error) {
  if (!(error instanceof ContractLensError)) throw error;
  console.log(formatReport(createReport({ specificationErrors: [error] })));
}
```

```text
SPECIFICATION ERRORS: 1

These are problems in the OpenAPI document itself, not in the API responses.

1. File:     openapi.yaml
   Location: components.schemas.Doctor.properties.id.type
   Problem:  Unknown type "integr". Valid types are: string, number, integer, boolean, array, object, null.
```

### Everything the package exports

| Export                                           | What it does |
| ------------------------------------------------ | ------------ |
| `loadOpenApiDocument(filePath)`                  | Reads and checks an OpenAPI file. Returns a promise of the document. |
| `parseOpenApiDocument(data, options?)`           | Checks an OpenAPI document that you already have as an object. |
| `resolveResponse(document, response)`            | Finds the part of the contract that applies to a response. |
| `validateResponse(document, response, options?)` | Checks a response against the contract. |
| `runScenarios(document, config)`                 | Sends requests to an API, and checks each response. Returns a promise of the results. |
| `createReport(input)`                            | Builds a report from results. |
| `formatReport(report)`                           | Returns a report as text. |
| `formatJUnitReport(report)`                      | Returns a report as JUnit XML. |
| `DEFAULT_SEVERITIES`                             | The default severity of each kind of mismatch. |
| `MISMATCH_CATEGORIES`                            | The name reports show for each kind of mismatch, such as "Wrong type". |
| `ContractLensError` and its subclasses           | See [Errors](#errors). |

The TypeScript types of every input and result are exported too, such as `OpenApiDocument`, `ActualResponse`, `ValidationResult`, `Mismatch`, `MismatchKind`, `RunConfig`, `Scenario`, `ScenarioResult` and `Report`.

## What ContractLens checks

- **The response as a whole:** that the path, method, status code and content type are documented, and that a body is present exactly when the contract documents one.
- **Properties:** missing required properties, wrong types and unexpected properties, at any depth inside objects and arrays.
- **Values:** allowed values (`enum` and `const`), formats such as `date-time`, `email` and `uuid`, number limits and `multipleOf`, string lengths and patterns, array sizes, duplicates and `contains`, and the number of properties in an object.
- **Combined schemas:** `allOf`, `oneOf`, `anyOf`, `not` and `if`/`then`/`else`. When a value matches none of the schemas in a `oneOf` or `anyOf`, only the problems of the closest schema are reported.

Rules worth knowing:

- **Unexpected properties.** When an object's schema lists its properties and says nothing about others, any other property is reported as unexpected. Plain JSON Schema would allow it, but extra and renamed properties are exactly what ContractLens is meant to catch. To allow other properties, set `additionalProperties: true`, or give it a schema.
- **`nullable` in OpenAPI 3.0** means that `null` is allowed, as well as whatever else the schema allows. That includes `nullable` next to `$ref` and with `allOf`. OpenAPI 3.1 has no `nullable`, so write `type: [string, "null"]` there.
- **Write-only properties,** such as passwords, aren't required in responses, even when they're listed as required.

## Kinds of mismatch and severities

Each mismatch is an **error** or a **warning**. Errors are differences that can break a client. Warnings are differences a client usually survives, or responses that couldn't be fully checked. Only errors make a check fail.

| Kind                          | In reports                | Default | Reported when |
| ----------------------------- | ------------------------- | ------- | ------------- |
| `path-not-found`              | Undocumented path         | error   | The contract has no path that matches the request. |
| `method-not-documented`       | Undocumented method       | error   | The path is documented, but not for the request's method. |
| `status-not-documented`       | Undocumented status code  | error   | The operation documents no response for the status code, and no range such as `4XX` or `default` either. |
| `unexpected-status`           | Unexpected status code    | error   | The status code isn't the expected one, even if the contract documents it. Only checked when you give an expected status. |
| `content-type-not-documented` | Undocumented content type | error   | The response's content type isn't documented for its status code. |
| `content-type-ambiguous`      | Unclear content type      | warning | The response has no content type, and the contract documents several, so ContractLens can't tell which schema applies. |
| `missing-body`                | Missing body              | error   | The contract documents a body, but the response has none. |
| `unexpected-body`             | Unexpected body           | warning | The response has a body, but the contract documents none. |
| `invalid-json`                | Invalid JSON              | error   | The body should be JSON, but it isn't valid JSON. |
| `missing-property`            | Missing property          | error   | A required property is missing. |
| `unexpected-property`         | Unexpected property       | warning | The body has a property that the contract doesn't define. |
| `wrong-type`                  | Wrong type                | error   | A value has the wrong type, such as a string instead of a number. |
| `invalid-value`               | Invalid value             | error   | A value isn't one of the allowed values in `enum` or `const`. |
| `invalid-format`              | Invalid format            | error   | A value doesn't match its `format`, such as `date-time` or `email`. |
| `constraint`                  | Constraint not met        | error   | A value breaks a limit: a number limit or `multipleOf`, a string length or pattern, an array size, duplicates or `contains`, or a number of properties. |
| `no-matching-schema`          | No matching schema        | error   | A value matches more than one schema of a `oneOf`, matches a `not` schema, or is somewhere the contract allows no value. |

You can make any kind an error or a warning, or turn it off. In the configuration file:

```yaml
severities:
  unexpected-property: error # Fail on properties that the contract doesn't define.
  invalid-format: 'off' # Don't check formats such as date-time.
```

In code, give the same setting to `validateResponse` as an option, or to `runScenarios` in its configuration:

```ts
validateResponse(api, response, {
  severities: { 'unexpected-property': 'error', 'invalid-format': 'off' },
});
```

## Safety

ContractLens is careful not to change data by accident:

- It never changes your code. It only reports.
- It only sends the scenarios you configure. It never sends a request just because the contract lists an endpoint.
- It checks the whole configuration first. If anything is wrong, it sends nothing at all, and lists every problem:

  ```text
  contractlens.config.yaml: Invalid scenario configuration: 3 problems found. No requests were sent.
    - scenarios[0].method: POST requests can change data on the server, so ContractLens only sends them when "allowUnsafeMethods" is true.
    - scenarios[1].expectedStaus: Unknown field "expectedStaus". Valid fields are: name, method, path, pathParams, query, headers, body, auth, expectedStatus, timeout.
    - scenarios[1].path: The contract has no path that matches "/patients/7". ContractLens only sends requests for operations the contract documents.
  ```

- Each scenario must match an operation that the contract documents, so a mistyped path never reaches your server.
- `POST`, `PUT`, `PATCH` and `DELETE` requests can change data, so they only run when you set `allowUnsafeMethods: true`. Send them to a test server, not to production.
- Redirects aren't followed. A redirect is part of what an endpoint returns, so it's checked against the contract like any other response.

## Limitations

- **One file.** References to other files or URLs, such as `$ref: './schemas/doctor.yaml'`, aren't followed yet. Combine the files into a single document first, for example with the `bundle` command of [Redocly CLI](https://redocly.com/docs/cli/).
- **Named anchors,** such as `$ref: '#doctor'`, aren't supported. Use a path such as `#/components/schemas/Doctor`.
- **OpenAPI versions:** 3.0 and 3.1. Swagger 2.0 isn't supported, and neither is OpenAPI 3.2 yet.
- **Responses only.** ContractLens checks the status codes, content types and bodies of responses. It doesn't check response headers, or whether the requests it sends match the contract.
- **One request at a time.** Scenarios run in order, and a scenario can't use data from an earlier response yet, such as the ID of a doctor that a previous scenario created.
- **JSON APIs.** ContractLens is built for JSON. A body in another format is checked as plain text.

## Examples

| Example                               | What it shows |
| ------------------------------------- | ------------- |
| [examples/doctors](examples/doctors/) | A small API that you can run, its OpenAPI 3.1 contract, a configuration file for the `check` command, and scripts that use ContractLens from code, including one that checks mock data. |
| [examples/orders](examples/orders/)   | An OpenAPI 3.0 contract in JSON, with allowed values, formats, limits, a nullable property and `oneOf`, and a script that finds several kinds of mismatch. |
| [examples/ci](examples/ci/)           | A GitHub Actions workflow and a GitLab CI/CD job for your project. |

[examples/README.md](examples/README.md) explains how to run them.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set up the project, run the tests, and propose a change. [CHANGELOG.md](CHANGELOG.md) lists the changes in each version.

## License

[MIT](LICENSE) © xhaadh
