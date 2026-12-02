# ContractLens

> **Status: early development.** ContractLens can check API responses against an OpenAPI contract from your own code. It doesn't have a command-line tool or formatted reports yet. It is not published to npm.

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
3. It gets an actual API response. Today you provide the response yourself. Later, ContractLens will also be able to send requests you have configured.
4. It finds the matching endpoint, status code and response schema in the document.
5. It reports every place where the response differs from the contract.

ContractLens only reports problems. It never changes your frontend or backend code, and it never calls an API endpoint unless you have configured that call yourself.

## What works today

The package isn't published yet, but this is how it will be used.

### Checking a response

Give ContractLens the request's method and path, and the response's status code, content type and parsed body:

```ts
import { loadOpenApiDocument, validateResponse } from 'contractlens';

const api = await loadOpenApiDocument('openapi.yaml');
const result = validateResponse(api, {
  method: 'GET',
  path: '/doctors/42',
  status: 200,
  contentType: 'application/json',
  body: { id: '1', doctorName: 'Dr. John', specialization: 'Cardiology', consultationFee: '500' },
});

console.log(result.valid); // false
for (const mismatch of result.mismatches) {
  console.log(mismatch.path.join('.'), '|', mismatch.kind, '|', mismatch.message);
}
```

```text
id | wrong-type | Expected integer, but received string "1".
doctorName | unexpected-property | The contract doesn't define this property.
consultationFee | wrong-type | Expected number, but received string "500".
name | missing-property | Required property is missing. Expected string.
```

Each mismatch has a `kind`, a `path` into the body such as `["doctors", 0, "id"]`, what was `expected`, what was `received`, and a `message`. Mismatches are listed in the order of the response body, and missing properties come last.

What ContractLens checks:

- **The response as a whole:** that the path, method, status code and content type are documented, and that a body is present exactly when the contract documents one.
- **Properties:** missing required properties, wrong types and unexpected properties, at any depth inside objects and arrays.
- **Values:** allowed values (`enum` and `const`), formats such as `date-time`, `email` and `uuid`, number limits, string lengths and patterns, and array sizes and duplicates.
- **Combined schemas:** `allOf`, `oneOf` and `anyOf`. When a value matches none of the schemas in a `oneOf` or `anyOf`, only the problems of the closest schema are reported.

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
- **Checks:** ContractLens checks the parts of the document it relies on: the version, `info`, paths and their parameters, operations, responses, media types and schemas. It reports every problem it finds, with its location:

```text
Invalid OpenAPI document "openapi.yaml": 3 problems found.
  - paths["/doctors"].get.responses.ok: Invalid status code "ok". Use a status code such as "200", a range such as "2XX", or "default".
  - components.schemas.Doctor.properties.id.type: Unknown type "integr". Valid types are: string, number, integer, boolean, array, object.
  - components.schemas.Doctor.properties.name.required: Expected a list of property names, but found a boolean. To make a property required, add its name to the "required" list of the object that contains it.
```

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

When nothing in the contract applies, `result.ok` is `false`, and `result.reason` and `result.message` explain why:

```text
path-not-found: The contract has no path that matches "/nurses".
method-not-documented: The contract documents /doctors, but not for DELETE. Documented methods: GET, POST.
status-not-documented: GET /doctors/{doctorId} doesn't document status 500. Documented: 200, 404.
content-type-not-documented: The 200 response of GET /doctors/{doctorId} doesn't document the content type "text/html". Documented: application/json.
```

A fifth reason, `content-type-ambiguous`, means no content type was given and ContractLens can't tell which of the response's media types to use.

## Planned functionality

None of these features exist yet.

- Readable reports, plus JSON output for other tools.
- Sending configured HTTP requests to a running API and checking the responses.
- A command-line tool.
- Exit codes that let CI/CD pipelines fail when the contract is broken.

## Development status

| Stage | Description                        | Status      |
| ----- | ---------------------------------- | ----------- |
| 1     | Project foundation                 | Done        |
| 2     | OpenAPI document loading           | Done        |
| 3     | API contract resolver              | Done        |
| 4     | Core response validation engine    | Done        |
| 5     | Validation report engine           | Not started |
| 6     | Active HTTP testing                | Not started |
| 7     | CLI development                    | Not started |
| 8     | Testing and reliability            | Not started |
| 9     | CI/CD integration                  | Not started |
| 10    | Documentation and npm publishing   | Not started |

## Local development

You need Node.js 22.12 or newer.

```bash
npm install          # install the development tools
npm run build        # compile src/ into dist/
npm run dev          # recompile automatically whenever you save a file
npm test             # run the tests once
npm run test:watch   # re-run the tests whenever you save a file
npm run typecheck    # check types in src/ and tests/ without compiling
node dist/cli.js     # run the command-line tool after building
```
