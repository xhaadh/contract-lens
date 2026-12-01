# ContractLens

> **Status: early development.** ContractLens can load OpenAPI documents and find the part of the contract that applies to a response, but it can't check response bodies yet. It is not published to npm.

ContractLens is a Node.js tool that will check whether real API responses match the API contract your team agreed on. The contract is written as an [OpenAPI](https://www.openapis.org/) document.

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

Here `id` and `consultationFee` have the wrong type, `name` is missing, and `doctorName` is unexpected. Teams usually find mismatches like these late, while manually testing the application. ContractLens aims to find them automatically and explain what needs to change.

## How it will work

1. Your team describes the API in an OpenAPI document, written in YAML or JSON.
2. ContractLens reads that document.
3. It gets an actual API response. You can either provide one, or let ContractLens send a request you have configured.
4. It finds the matching endpoint, status code and response schema in the document.
5. It reports every place where the response differs from the contract.

ContractLens only reports problems. It never changes your frontend or backend code, and it never calls an API endpoint unless you have configured that call yourself.

## What works today

ContractLens can load an OpenAPI document, check it, and find the part of it that applies to an actual response. The package isn't published yet, but this is how it will be used.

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
- OpenAPI 3.2.

### Finding the contract for a response

Give ContractLens the request's method and path, and the response's status code and content type. It finds the operation, the documented response, and the schema the response body must match:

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

- Detect missing properties, wrong data types and unexpected properties, including inside nested objects and arrays.
- Produce readable reports, plus JSON output for other tools.
- Send configured HTTP requests to a running API and validate the responses.
- A command-line tool.
- Exit codes that let CI/CD pipelines fail when the contract is broken.

## Development status

| Stage | Description                        | Status      |
| ----- | ---------------------------------- | ----------- |
| 1     | Project foundation                 | Done        |
| 2     | OpenAPI document loading           | Done        |
| 3     | API contract resolver              | Done        |
| 4     | Core response validation engine    | Not started |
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
