I want to build a Node.js developer tool called **ContractLens**.

Act as a senior Node.js engineer and software architect. Help me build this project as a real, production-quality open-source npm package.

## 1. The problem we're solving

In many software development teams, frontend and backend developers work independently.

A typical workflow looks like this:

1. UI/UX designers create the application designs.
2. Frontend developers receive the designs and start building the UI.
3. Frontend developers use dummy data while backend APIs are being developed.
4. Backend developers implement APIs based on the application's requirements.
5. Backend developers share the API endpoints and response structures.
6. Frontend developers integrate these APIs into the application.

Problems frequently occur during API integration.

For example, the frontend expects:

{
  "id": 1,
  "name": "Dr. John",
  "specialization": "Cardiology",
  "consultationFee": 500
}

But the backend returns:

{
  "id": "1",
  "doctorName": "Dr. John",
  "specialization": "Cardiology",
  "consultationFee": "500"
}

This creates integration problems:
- Incorrect data types.
- Missing fields.
- Unexpected fields.
- Different property names.
- Incompatible response structures.
- Incorrect HTTP status codes.

Developers often discover these problems only after integrating the APIs and testing the application.

I want to build a tool that helps developers identify these problems automatically.

## 2. What is ContractLens?

ContractLens is a Node.js package that validates actual API responses against predefined API contracts.

We'll use the OpenAPI specification as our contract format.

The OpenAPI document describes:
- Available API endpoints.
- HTTP methods.
- Expected HTTP status codes.
- Response content types.
- Response structures.
- Required fields.
- Expected data types.
- Other schema constraints.

ContractLens reads this specification and checks whether actual API responses follow the documented contract.

## 3. How ContractLens should work

The general workflow:

1. A development team creates an OpenAPI YAML or JSON document.
2. The document represents the agreed API contract.
3. A developer configures ContractLens with the OpenAPI document.
4. ContractLens obtains actual API responses.
5. It identifies the corresponding endpoint and response schema.
6. It validates the actual response against the expected schema.
7. It generates a readable validation report.

Example report:

CONTRACTLENS REPORT

Endpoint: GET /doctors
Status: FAILED

MISMATCHES FOUND: 3

1. Field: id
   Expected: integer
   Received: string

2. Field: name
   Expected: string
   Received: missing

3. Field: consultationFee
   Expected: number
   Received: string

RESULT: VALIDATION FAILED

ContractLens should identify problems, explain them and help developers understand what needs to be corrected.

It should NOT automatically modify frontend or backend code.

## 4. How will ContractLens obtain API responses?

There will be two possible ways:

### A. Offline validation

Developers provide an actual API response to ContractLens.

ContractLens validates that response against the OpenAPI specification.

This will help us develop and test our core validation engine.

### B. Active API testing

ContractLens sends HTTP requests to the backend API, receives responses and validates them.

An important consideration: OpenAPI does not always contain enough information to safely execute every endpoint.

Therefore, developers should explicitly configure test scenarios containing information such as:
- HTTP method.
- Endpoint path.
- Path parameters.
- Query parameters.
- Request body.
- Authentication details.
- Expected status code.

ContractLens must not automatically execute potentially destructive API operations simply because they appear in an OpenAPI document.

## 5. Expected features

Our initial version should support:

1. Reading OpenAPI YAML and JSON files.
2. Validating OpenAPI documents.
3. Resolving API endpoints and their response schemas.
4. Comparing actual responses against expected schemas.
5. Identifying missing properties.
6. Identifying incorrect data types.
7. Identifying unexpected properties.
8. Validating nested objects and arrays.
9. Checking expected HTTP status codes.
10. Checking response content types.
11. Generating readable validation reports.
12. Providing a CLI.
13. Providing a programmatic Node.js API.
14. Returning appropriate process exit codes for CI/CD integration.

Additional future features may include breaking-change detection between different API specification versions and API contract coverage reports.

## 6. Technology stack

Use the following technologies:

- Node.js – Runtime.
- TypeScript – Development language.
- OpenAPI – API contract format.
- AJV – JSON Schema validation.
- Vitest – Automated testing.
- Commander.js – CLI.
- npm – Package management and publishing.

Choose additional dependencies only when genuinely necessary. Explain their purpose before introducing them.

## 7. Project quality expectations

I want ContractLens to be a proper npm package.

Follow these principles:

- TypeScript strict mode.
- Modular architecture.
- Clean and maintainable code.
- Meaningful error messages.
- Proper error handling.
- Comprehensive automated tests.
- Good documentation.
- Clear public APIs.
- No unnecessary dependencies.
- No unnecessary abstraction.
- Proper npm package configuration.

Do not put all the logic into one file.

## 8. Your role

Act as my technical mentor throughout development.

I'm familiar with frontend development, React and Next.js, but I'm learning Node.js backend development and npm package architecture.

Explain backend concepts in simple language.

When implementing something:
- Explain what we are building.
- Explain why we need it.
- Show me how it works.
- Then implement it.
- Explain how to test it.

Do not rush through multiple development stages.

Build this project incrementally, ensuring each stage works before moving forward.

Our ultimate goal is to publish ContractLens as a usable npm package that other developers can install and use in their projects.