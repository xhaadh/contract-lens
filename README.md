# ContractLens

> **Status: early development.** ContractLens can load and check OpenAPI documents, but it can't validate API responses yet. It is not published to npm.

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

ContractLens can load an OpenAPI document, check it, and list the operations it defines. The package isn't published yet, but this is how it will be used:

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
- **Checks:** ContractLens checks the parts of the document it relies on: the version, `info`, paths, operations, responses, media types and schemas. It reports every problem it finds, with its location:

```text
Invalid OpenAPI document "openapi.yaml": 3 problems found.
  - paths["/doctors"].get.responses.ok: Invalid status code "ok". Use a status code such as "200", a range such as "2XX", or "default".
  - components.schemas.Doctor.properties.id.type: Unknown type "integr". Valid types are: string, number, integer, boolean, array, object.
  - components.schemas.Doctor.properties.name.required: Expected a list of property names, but found a boolean. To make a property required, add its name to the "required" list of the object that contains it.
```

Not supported yet:

- References to other files or URLs, such as `$ref: './schemas/doctor.yaml'`. Combine the files into a single document first.
- OpenAPI 3.2.

## Planned functionality

None of these features exist yet.

- Find the expected response schema for a request, including paths with parameters such as `/doctors/{id}`.
- Detect missing properties, wrong data types and unexpected properties, including inside nested objects and arrays.
- Check HTTP status codes and response content types.
- Produce readable reports, plus JSON output for other tools.
- Send configured HTTP requests to a running API and validate the responses.
- A command-line tool.
- Exit codes that let CI/CD pipelines fail when the contract is broken.

## Development status

| Stage | Description                        | Status      |
| ----- | ---------------------------------- | ----------- |
| 1     | Project foundation                 | Done        |
| 2     | OpenAPI document loading           | Done        |
| 3     | API contract resolver              | Not started |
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
