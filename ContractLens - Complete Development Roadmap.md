We are building ContractLens, a Node.js and TypeScript npm package for validating API responses against OpenAPI specifications.

I want you to follow a structured, milestone-based development roadmap.

Do not implement everything at once.

Complete each stage, verify it works, explain what we accomplished and wait for my instruction before proceeding to the next stage.

Here is our development roadmap.

## STAGE 1 – Project Foundation

Goal: Set up the Node.js package and establish its architecture.

Tasks:
- Initialize the npm project.
- Configure TypeScript.
- Configure ES modules.
- Establish a clean folder structure.
- Configure build scripts.
- Configure automated testing using Vitest.
- Create the initial CLI entry point.
- Configure package exports.
- Create a basic README.

Deliverable: A working, buildable TypeScript npm package skeleton.

## STAGE 2 – OpenAPI Understanding and Document Loading

Goal: Teach ContractLens to read API specifications.

Tasks:
- Understand OpenAPI document structure.
- Support YAML and JSON files.
- Load OpenAPI documents.
- Validate document structure.
- Handle invalid specification files.
- Understand paths, methods and responses.
- Understand response schemas.
- Handle reusable schemas and $ref references.

Deliverable: ContractLens can load and understand an OpenAPI document.

## STAGE 3 – API Contract Resolver

Goal: Identify the correct response schema for an API request.

Tasks:
- Match HTTP methods.
- Match API paths.
- Handle dynamic path parameters.
- Identify expected HTTP status codes.
- Identify response content types.
- Extract the correct response schema.
- Handle missing endpoints and missing response definitions.

Deliverable: Given an HTTP method, endpoint and status code, ContractLens can identify the expected response schema.

## STAGE 4 – Core Response Validation Engine

Goal: Build the central functionality of ContractLens.

Tasks:
- Accept an actual API response.
- Validate it against the expected schema.
- Detect missing properties.
- Detect incorrect data types.
- Detect unexpected properties.
- Validate nested objects.
- Validate arrays.
- Validate enums and other supported schema constraints.
- Handle nullable fields appropriately.

Use AJV where appropriate.

Deliverable: A working validation engine that can compare expected and actual responses.

## STAGE 5 – Validation Report Engine

Goal: Make validation results understandable.

Tasks:
- Generate validation summaries.
- Display endpoint information.
- Display expected and actual values or types.
- Show exact property paths.
- Categorize errors.
- Distinguish specification errors from API contract mismatches.
- Support different validation severities.

Deliverable: Clear and useful ContractLens reports.

## STAGE 6 – Active HTTP Testing

Goal: Allow ContractLens to test real backend APIs.

Tasks:
- Configure a base API URL.
- Create a test scenario configuration.
- Support GET, POST, PUT, PATCH and DELETE requests.
- Support query parameters.
- Support path parameters.
- Support request bodies.
- Support headers.
- Support authentication.
- Receive actual API responses.
- Send responses to the validation engine.
- Handle network errors and timeouts.

Important: Do not automatically execute every endpoint in an OpenAPI document. Execute explicitly configured test scenarios. Avoid accidental destructive operations.

Deliverable: ContractLens can send configured HTTP requests and validate their responses.

## STAGE 7 – CLI Development

Goal: Make ContractLens easy to use from the terminal.

Tasks:
- Build CLI commands using Commander.js.
- Implement a check command.
- Support configuration files.
- Support custom specification paths.
- Display validation reports.
- Support machine-readable JSON output.
- Return appropriate process exit codes.

Example:

npx contractlens check

Deliverable: Developers can run ContractLens from their project terminal.

## STAGE 8 – Testing and Reliability

Goal: Make ContractLens reliable.

Tasks:
- Write unit tests.
- Write integration tests.
- Test different OpenAPI documents.
- Test valid and invalid responses.
- Test missing fields.
- Test incorrect data types.
- Test nested schemas.
- Test dynamic endpoints.
- Test authentication and network failures.
- Test edge cases.

Deliverable: A properly tested package.

## STAGE 9 – CI/CD Integration

Goal: Integrate ContractLens into development pipelines.

Tasks:
- Support GitLab CI/CD.
- Support GitHub Actions.
- Configure validation commands.
- Fail the pipeline when critical contract mismatches are found.
- Generate machine-readable reports.
- Document CI/CD integration.

Deliverable: ContractLens can automatically validate API responses during CI/CD execution.

## STAGE 10 – Documentation and npm Publishing

Goal: Prepare ContractLens for public use.

Tasks:
- Write complete README documentation.
- Document installation.
- Document CLI usage.
- Document programmatic usage.
- Provide example OpenAPI documents.
- Provide example configurations.
- Include usage examples.
- Prepare npm package metadata.
- Add license information.
- Prepare the GitHub repository.
- Publish the package to npm.

Deliverable: A publicly installable npm package.

## STAGE 11 – Advanced Features

Explore these after the initial version is stable:

- Breaking-change detection between OpenAPI versions.
- API contract coverage.
- Advanced report formats.
- Custom validation rules.
- Better developer experience.
- Additional OpenAPI version support.

## Development rules

1. Follow the stages in order.
2. Never skip a stage without discussing it.
3. Do not implement future-stage features prematurely.
4. Explain new Node.js and TypeScript concepts simply.
5. Write maintainable code.
6. Add tests alongside functionality.
7. Verify the build and tests before completing each stage.
8. Keep documentation updated.
9. Tell me exactly what was completed and what remains.
10. Wait for my approval before starting the next stage.

Start by reviewing this roadmap and explaining the development process. Do not write project code yet.