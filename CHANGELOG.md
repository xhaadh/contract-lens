# Changelog

All notable changes to ContractLens are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [semantic versioning](https://semver.org/).

## [Unreleased]

## [0.1.1] - 2026-12-13

### Fixed

- A username or password in the base URL, such as `http://ada:secret@localhost:3000/api`, is now rejected before any request is sent. Before, the request failed, and the password appeared in the printed report and in the saved report files. Give the username and password with `auth` instead. Messages about an invalid base URL no longer repeat it when it contains an `@`.

## [0.1.0] - 2026-12-13

The first public release.

### Added

- **The `contractlens check` command.** It sends the requests described in a configuration file to an API, checks every response against the OpenAPI contract, and prints a report. Exit code 0 means every check passed, 1 means a response broke the contract or got no response, and 2 means ContractLens couldn't run.
- **Configuration files** in YAML or JSON, with environment variables (`${NAME}`), headers, bearer, basic and API key authentication, timeouts, and severities. The `--spec` and `--base-url` options replace the file's OpenAPI document and API address.
- **Reports** as text, as JSON with `--json`, and saved as files with `--json-report` and `--junit-report`, for CI/CD tools such as GitLab, Jenkins and Azure DevOps.
- **The library,** with TypeScript types: `loadOpenApiDocument`, `parseOpenApiDocument`, `resolveResponse`, `validateResponse`, `runScenarios`, `createReport`, `formatReport` and `formatJUnitReport`.
- **OpenAPI 3.0 and 3.1** documents in JSON or YAML, with `$ref` references inside the document. Problems in a document are reported with their location.
- **Checks** of paths, methods, status codes, content types and bodies: missing, unexpected and wrongly typed properties, allowed values, formats, limits, and `allOf`, `oneOf`, `anyOf`, `not` and `if`/`then`/`else`. There are 16 kinds of mismatch, and each is an error or a warning, which you can change.
- **Safety:** ContractLens only sends the requests you configure, checks the whole configuration before sending anything, and only sends `POST`, `PUT`, `PATCH` and `DELETE` requests when `allowUnsafeMethods` is `true`.
- **Examples:** a runnable example API with its contract and configuration, scripts that use the library, a contract in OpenAPI 3.0, and CI/CD templates for GitHub Actions and GitLab.

[Unreleased]: https://github.com/xhaadh/contract-lens/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/xhaadh/contract-lens/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/xhaadh/contract-lens/releases/tag/v0.1.0
