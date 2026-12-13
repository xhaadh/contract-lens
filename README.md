# ContractLens

> **Status: early development.** ContractLens can test a running API against an OpenAPI contract, from the terminal or from your own code. It is not published to npm yet.

ContractLens is a Node.js tool that checks whether real API responses match the API contract your team agreed on. The contract is written as an [OpenAPI](https://www.openapis.org/) document.

## The problem

Frontend and backend developers often build against the same API at the same time. The frontend is built against an agreed response shape, usually with dummy data, while the backend builds the real endpoint. When the two are connected, small differences break the integration.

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

Here `id` and `consultationFee` have the wrong type, `name` is missing, and `doctorName` is unexpected. Teams usually find mismatches like these late, while manually testing the application. ContractLens finds them automatically and explains what needs to change.

## How it works

1. Your team describes the API in an OpenAPI document, written in YAML or JSON.
2. ContractLens reads that document.
3. It gets an actual API response: either one you provide, or one it gets by sending a request you have configured.
4. It finds the matching endpoint, status code and response schema in the document.
5. It reports every place where the response differs from the contract.

ContractLens only reports problems. It never changes your frontend or backend code, and it never calls an API endpoint unless you have configured that call yourself.

## What works today

The package isn't published yet, but this is how it will be used.

### Checking an API from the terminal

Put a configuration file named `contractlens.config.yaml` next to your OpenAPI document:

```yaml
# Where the contract is, relative to this file, and where the API runs.
spec: openapi.yaml
baseUrl: http://localhost:3000/api

# ${API_TOKEN} is replaced with the API_TOKEN environment variable.
auth:
  type: bearer
  token: ${API_TOKEN}

scenarios:
  - name: List doctors
    method: GET
    path: /doctors
    expectedStatus: 200

  - name: Get a doctor
    method: GET
    path: /doctors/{doctorId}
    pathParams:
      doctorId: 42
    expectedStatus: 200
```

Then run the check:

```bash
npx contractlens check
```

ContractLens sends each scenario's request, checks every response against the contract, and prints a report like the one in the next section. A JSON file named `contractlens.config.json` works too.

| Option                 | What it does |
| ---------------------- | ------------ |
| `-c, --config <file>`  | Use this configuration file. By default, ContractLens looks for `contractlens.config.yaml`, `.yml` or `.json` in the current folder. |
| `-s, --spec <file>`    | Use this OpenAPI document instead of `spec` in the configuration. |
| `-b, --base-url <url>` | Send requests to this address instead of `baseUrl`, for example to check a staging server. |
| `--json`               | Print the report as JSON, for other tools to read. |
| `-h, --help`           | Show help. |
| `-v, --version`        | Show the version number. |

The exit code tells scripts and CI/CD pipelines what happened:

| Exit code | Meaning |
| --------- | ------- |
| 0         | Every check passed. Warnings are allowed. |
| 1         | A response broke the contract, or a request got no response. |
| 2         | ContractLens couldn't run: invalid arguments, an invalid configuration, or problems in the OpenAPI document. |

Good to know:

- The configuration file takes `spec`, plus every run setting described in the next section, such as `timeout`, `headers` and `allowUnsafeMethods`.
- `spec` is relative to the configuration file. Paths on the command line are relative to the current folder.
- `${NAME}` is replaced with the environment variable `NAME` anywhere in the configuration. If one isn't set, ContractLens stops before sending anything and says which one is missing.
- Windows PowerShell 5.1 adds an invisible "byte order mark" when `>` saves the JSON report to a file, and some JSON tools reject it. PowerShell 7 and Git Bash save the file without one.

### Testing a running API from your code

The `check` command is built on `runScenarios`, which you can also call yourself. Describe the requests to send as scenarios. ContractLens sends them to your API one at a time, in order, and checks each response against the contract:

```ts
import { createReport, formatReport, loadOpenApiDocument, runScenarios } from 'contractlens';

const api = await loadOpenApiDocument('openapi.yaml');
const results = await runScenarios(api, {
  baseUrl: 'http://localhost:3000/api',
  scenarios: [
    { name: 'List doctors', method: 'GET', path: '/doctors', expectedStatus: 200 },
    { name: 'Get a doctor', method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 42 }, expectedStatus: 200 },
    { name: 'Get a missing doctor', method: 'GET', path: '/doctors/{doctorId}', pathParams: { doctorId: 999 }, expectedStatus: 404 },
  ],
});

console.log(formatReport(createReport({ document: api, scenarios: results })));
```

```text
CONTRACTLENS REPORT

Contract: Doctor Directory API 1.0.0 (openapi.yaml)

------------------------------------------------------------

Scenario: List doctors
Endpoint: GET /doctors
Response: 200 application/json (65 ms)
Matched:  GET /doctors (listDoctors), response 200
Result:   PASSED

No mismatches found.

------------------------------------------------------------

Scenario: Get a doctor
Endpoint: GET /doctors/42
Response: 200 application/json (6 ms)
Matched:  GET /doctors/{doctorId} (getDoctor), response 200
Result:   FAILED (3 errors, 1 warning)

MISMATCHES FOUND: 4

1. Field:    id
   Problem:  Wrong type (error)
   Expected: integer
   Received: string "42"

...

------------------------------------------------------------

Scenario: Get a missing doctor
Endpoint: GET /doctors/999
Response: 404 application/json (9 ms)
Matched:  GET /doctors/{doctorId} (getDoctor), response 404
Result:   PASSED

No mismatches found.

------------------------------------------------------------

SUMMARY

Responses checked: 3
Passed:            2
Failed:            1
Errors:            3
Warnings:          1

...

RESULT: VALIDATION FAILED
```

A scenario can have these fields:

| Field            | Meaning |
| ---------------- | ------- |
| `name`           | A name for reports. Defaults to the method and path. |
| `method`         | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD` or `OPTIONS`. |
| `path`           | The path after the base URL, such as `/doctors/{doctorId}`. |
| `pathParams`     | Values for the path's parameters, such as `{ doctorId: 42 }`. |
| `query`          | Query parameters, such as `{ page: 2 }`. A list sends the parameter once for each value. |
| `headers`        | Extra request headers. |
| `body`           | The request body. Text is sent as it is, and anything else is sent as JSON. |
| `auth`           | Authentication for this scenario, instead of the run's. |
| `expectedStatus` | The status code the response should have, or a list of acceptable ones. |
| `timeout`        | How long to wait for the response, in milliseconds. |

The run itself takes a `baseUrl`, the `scenarios`, and optionally `headers` and `auth` for every request, a `timeout` (10 seconds by default), `severities`, and `allowUnsafeMethods`.

Authentication can be:

- `{ type: 'bearer', token }`, which sends `Authorization: Bearer <token>`.
- `{ type: 'basic', username, password }`, which sends HTTP Basic authentication.
- `{ type: 'apiKey', name, value, in }`, which sends an API key in a header, or in the query string when `in` is `'query'`.
- `{ type: 'none' }`, which sends no authentication. Use it in a scenario to check how the API answers anonymous requests.

Keep secrets out of your code, for example with `token: process.env.API_TOKEN`. An API key sent in the query string is left out of results and reports.

**Safety.** ContractLens is careful not to change data by accident:

- It only sends the scenarios you configure. It never sends a request just because the contract lists an endpoint.
- It checks the whole configuration first. If anything is wrong, it sends nothing at all and lists every problem.
- Each scenario must match an operation the contract documents, so a mistyped path never reaches your server.
- `POST`, `PUT`, `PATCH` and `DELETE` requests can change data, so they only run when you set `allowUnsafeMethods: true`.

**Good to know:**

- Redirects aren't followed. A redirect is part of what an endpoint returns, so it's checked against the contract like any other response.
- Requests ask for JSON with `Accept: application/json`, unless a scenario sets its own `Accept` header.
- A request that gets no response, because of a timeout or a server that can't be reached, fails with a plain explanation, such as "Could not connect to localhost:3000: the connection was refused. Is the server running?"
- A scenario can't use data from an earlier response yet, such as the ID of a doctor that a previous scenario created.

### Checking a response and reporting the result

Give ContractLens the request's method and path, and the response's status code, content type and parsed body. Then turn the result into a report:

```ts
import { createReport, formatReport, loadOpenApiDocument, validateResponse } from 'contractlens';

const api = await loadOpenApiDocument('openapi.yaml');
const result = validateResponse(api, {
  method: 'GET',
  path: '/doctors/42',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

console.log(formatReport(createReport({ document: api, results: [result] })));
```

```text
CONTRACTLENS REPORT

Contract: Doctor Directory API 1.0.0 (openapi.yaml)

------------------------------------------------------------

Endpoint: GET /doctors/42
Response: 200 application/json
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

------------------------------------------------------------

SUMMARY

Responses checked: 1
Passed:            0
Failed:            1
Errors:            3
Warnings:          1

By category:
  Wrong type:          2
  Missing property:    1
  Unexpected property: 1

RESULT: VALIDATION FAILED
```

A report can cover many responses: pass all their results to `createReport`. The report is plain data, so you can also save it as JSON instead of printing it.

If you have the body as text, pass it as `bodyText` instead of `body`. ContractLens parses it as JSON when the content type is JSON, and reports a body that isn't valid JSON. To check the status code as well, pass the status you expect, for example `validateResponse(api, response, { expectedStatus: 200 })`.

`validateResponse` returns the same information as data. `result.valid` is `true` when no mismatch is an error. Each mismatch in `result.mismatches` has a `kind`, a `severity`, a `path` into the body such as `["doctors", 0, "id"]`, what was `expected`, what was `received`, and a `message`. Mismatches are listed in the order of the response body, and missing properties come last.

### Severities

Each mismatch is an **error** or a **warning**. Errors are differences that can break a client. Warnings are differences a client usually survives, or responses that couldn't be fully checked. Only errors make a check fail.

| Severity | Kinds of mismatch |
| -------- | ----------------- |
| error    | `path-not-found`, `method-not-documented`, `status-not-documented`, `unexpected-status`, `content-type-not-documented`, `missing-body`, `invalid-json`, `missing-property`, `wrong-type`, `invalid-value`, `invalid-format`, `constraint`, `no-matching-schema` |
| warning  | `unexpected-property`, `unexpected-body`, `content-type-ambiguous` |

You can change the severity of any kind, or turn it off:

```ts
validateResponse(api, response, {
  severities: { 'unexpected-property': 'error', 'invalid-format': 'off' },
});
```

### Problems with the contract itself

When the OpenAPI document itself is broken, ContractLens throws an error instead of returning mismatches. Pass those errors to `createReport` as `specificationErrors`. The report lists them in their own section, so they're never confused with problems in the API's responses:

```ts
import { ContractLensError, createReport, formatReport, loadOpenApiDocument } from 'contractlens';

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
   Problem:  Unknown type "integr". Valid types are: string, number, integer, boolean, array, object.
```

### What ContractLens checks

- **The response as a whole:** that the path, method, status code and content type are documented, and that a body is present exactly when the contract documents one.
- **Properties:** missing required properties, wrong types and unexpected properties, at any depth inside objects and arrays.
- **Values:** allowed values (`enum` and `const`), formats such as `date-time`, `email` and `uuid`, number limits and `multipleOf`, string lengths and patterns, array sizes, duplicates and `contains`, and the number of properties in an object.
- **Combined schemas:** `allOf`, `oneOf`, `anyOf`, `not` and `if`/`then`/`else`. When a value matches none of the schemas in a `oneOf` or `anyOf`, only the problems of the closest schema are reported.

Rules worth knowing:

- **Unexpected properties.** When an object's schema lists its properties and says nothing about others, any other property is reported as unexpected. Plain JSON Schema would allow it, but extra and renamed properties are exactly what ContractLens is meant to catch. To allow other properties, set `additionalProperties: true` or give it a schema.
- **`nullable` in OpenAPI 3.0** means that `null` is allowed as well as whatever else the schema allows. That includes `nullable` next to `$ref` and with `allOf`. OpenAPI 3.1 has no `nullable`, so write `type: [string, "null"]` there.
- **Write-only properties,** such as passwords, aren't required in responses, even when they're listed as required.

### Loading a document

```ts
import { loadOpenApiDocument } from 'contractlens';

const api = await loadOpenApiDocument('openapi.yaml');

console.log(api.info.title); // Doctor Directory API

for (const operation of api.operations) {
  const statusCodes = operation.responses.map((response) => response.statusCode);
  console.log(operation.method.toUpperCase(), operation.path, statusCodes);
  // GET /doctors/{doctorId} [ '200', '404' ]
}
```

If you already have the document as an object, for example from `JSON.parse`, use `parseOpenApiDocument(data)` instead.

- **File formats:** `.json`, `.yaml` and `.yml`. Syntax errors report their line and column.
- **Versions:** OpenAPI 3.0 and 3.1. Swagger 2.0 documents are rejected with a suggestion to convert them.
- **References:** `$ref` references inside the document are followed, including references to other references and schemas that refer to themselves.
- **Checks:** ContractLens checks the parts of the document it relies on: the version, `info`, paths and their parameters, operations, responses, media types and schemas. It reports every problem it finds, with its location.

Not supported yet:

- References to other files or URLs, such as `$ref: './schemas/doctor.yaml'`. Combine the files into a single document first.
- References to named anchors, such as `$ref: '#doctor'`. Use a path such as `#/components/schemas/Doctor`.
- OpenAPI 3.2.

### Finding the contract for a response

`validateResponse` does this for you, but you can also look up the part of the contract that applies to a response yourself:

```ts
import { loadOpenApiDocument, resolveResponse } from 'contractlens';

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

## Planned functionality

None of these features exist yet.

- Ready-made setups for running ContractLens in GitHub Actions and GitLab CI/CD.
- Publishing the package to npm.

## Development status

| Stage | Description                        | Status      |
| ----- | ---------------------------------- | ----------- |
| 1     | Project foundation                 | Done        |
| 2     | OpenAPI document loading           | Done        |
| 3     | API contract resolver              | Done        |
| 4     | Core response validation engine    | Done        |
| 5     | Validation report engine           | Done        |
| 6     | Active HTTP testing                | Done        |
| 7     | CLI development                    | Done        |
| 8     | Testing and reliability            | Done        |
| 9     | CI/CD integration                  | Not started |
| 10    | Documentation and npm publishing   | Not started |

## Local development

You need Node.js 22.12 or newer.

```bash
npm install          # install the development tools
npm run build        # compile src/ into dist/
npm run dev          # recompile automatically whenever you save a file
npm test             # run the tests once
npm run typecheck    # check types in src/ and tests/ without compiling
node dist/cli.js check   # run the command-line tool after building
```

### Tests

| Command                 | What it does |
| ----------------------- | ------------ |
| `npm test`              | Runs the unit and integration tests once, in a few seconds. They need no network access: requests go to small test servers on your own computer. |
| `npm run test:watch`    | Runs the same tests again whenever you save a file. |
| `npm run test:coverage` | Runs the same tests and measures coverage: which lines of `src/` the tests run. It fails if coverage drops below the thresholds in `vitest.config.ts`. Open `coverage/index.html` to see each file line by line. |
| `npm run test:package`  | Builds and packs the package, installs it into a new project, and runs the real `contractlens` command there, the way users will. It takes about 20 seconds and needs network access to install dependencies. |

The tests are in `tests/`, in folders that match the ones in `src/`. `tests/integration/` checks realistic contracts from start to finish, and `tests/fixtures/openapi/` holds the OpenAPI documents the tests use.
