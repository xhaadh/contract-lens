# Contributing to ContractLens

Thank you for helping! Bug reports, ideas, documentation fixes and code are all welcome.

- **Found a bug?** [Open an issue](https://github.com/xhaadh/contract-lens/issues) with the ContractLens version (`npx contractlens --version`), your Node.js version, the command you ran, and what it printed. If you can, include the smallest OpenAPI document and configuration that show the problem. Leave out tokens and other secrets.
- **Have an idea?** Open an issue to discuss it before you write the code, so we can agree on the approach first.
- **Want to change code?** Read on.

## Setting up

You need [Node.js](https://nodejs.org/) 22.12 or newer, and Git.

```bash
git clone https://github.com/xhaadh/contract-lens.git
cd contract-lens
npm install          # install the development tools
npm run build        # compile src/ into dist/
```

To try the command-line tool from your copy, run `node dist/cli.js`:

```bash
node dist/cli.js check --config examples/doctors/contractlens.config.yaml
```

Don't use `npx contractlens` inside this repository. The package isn't installed in its own `node_modules`, so npx would download the unrelated package named `contractlens` from npm instead.

## Commands

| Command                 | What it does |
| ----------------------- | ------------ |
| `npm run build`         | Compiles `src/` into `dist/`. |
| `npm run dev`           | Compiles again whenever you save a file. |
| `npm run typecheck`     | Checks the types in `src/` and `tests/`, without compiling. |
| `npm test`              | Runs the unit and integration tests once, in a few seconds. They need no network access: requests go to small test servers on your own computer. |
| `npm run test:watch`    | Runs the same tests again whenever you save a file. |
| `npm run test:coverage` | Runs the same tests and measures coverage: which lines of `src/` the tests run. It fails if coverage drops below the thresholds in `vitest.config.ts`. Open `coverage/index.html` to see each file line by line. |
| `npm run test:package`  | Builds and packs the package, installs it into a new project, runs the real `contractlens` command there, and runs the [examples](examples/) against it, the way users will. It takes about 20 seconds, and needs network access to install dependencies. |

## How the code is organised

| Folder or file     | What it does |
| ------------------ | ------------ |
| `src/index.ts`     | The public API: everything the package exports. Anything not exported here is internal, and can change freely. |
| `src/cli.ts`       | Starts the `contractlens` command. |
| `src/cli/`         | The command line: its options, the `check` command, the configuration file, report files and exit codes. |
| `src/openapi/`     | Reads OpenAPI documents, checks them, and follows `$ref` references. |
| `src/resolver/`    | Finds the operation, response and media type in the contract that apply to a response. |
| `src/validation/`  | Checks a response against the contract, using [AJV](https://ajv.js.org/) for schemas, and turns its errors into mismatches with severities. |
| `src/scenarios/`   | Checks a run's configuration, and sends its requests. |
| `src/report/`      | Builds reports, and formats them as text and as JUnit XML. |
| `src/files/`       | Reads JSON and YAML files. |
| `tests/`           | The tests, in folders that match the ones in `src/`. `tests/integration/` checks realistic contracts from start to finish, `tests/fixtures/openapi/` holds the OpenAPI documents the tests use, and `tests/package/` tests the packed package. |
| `examples/`        | Examples for users. The package test runs them, so they must keep working. |

## Making a change

1. Create a branch from `main`.
2. Make the change, and add or update tests for it. Every bug fix needs a test that fails without the fix.
3. Update the documentation: the [README](README.md) for anything users see, and the "Unreleased" section of the [CHANGELOG](CHANGELOG.md).
4. Check everything:

   ```bash
   npm run typecheck
   npm run build
   npm run test:coverage
   npm run test:package
   ```

5. Open a pull request that explains what changed and why.

Some principles the code follows:

- **Messages are for people.** Errors, mismatches and reports explain the problem in plain language, and say what was expected and what was found.
- **Safety first.** ContractLens never sends a request that isn't configured, never sends anything when the configuration has a problem, and never changes the user's code.
- **Small modules.** Each file has one job, and a comment at the top that says what it is.
- **Strict TypeScript.** The project uses ES modules and TypeScript's strictest settings. Use `import type` for imports that are only types.
- **Few dependencies.** Add a new one only when it's clearly worth it, and explain why in the pull request.

## Continuous integration

GitHub Actions runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml) on every push to `main` and on every pull request:

- **Test:** type-checks, builds, and runs `npm run test:coverage` and `npm run test:package`. It runs on Linux with Node.js 22.12.0, the oldest version ContractLens supports, and with the latest Node.js 22, 24 and 26. It also runs on Windows and macOS with Node.js 26.
- **Check the example API:** starts the example API in [`examples/doctors/`](examples/doctors/), and checks it with ContractLens, as a user's pipeline would. It also checks a copy of the API that breaks the contract, and fails unless ContractLens exits with code 1. The reports are saved with the run, under "Artifacts".

`.gitattributes` makes Git use LF line endings in every checkout, so Windows runs the tests on the same files as Linux and macOS.

## Releasing a new version

For maintainers. ContractLens follows [semantic versioning](https://semver.org/). Before 1.0.0, a change that breaks existing users raises the minor version, such as 0.1.0 to 0.2.0.

1. Make sure CI passes on `main`.
2. In [CHANGELOG.md](CHANGELOG.md), turn "Unreleased" into the new version and today's date, and add a link for it at the bottom.
3. Update the version in `package.json` and `package-lock.json`:

   ```bash
   npm version minor --no-git-tag-version   # or patch, or major
   ```

4. Commit, tag and push:

   ```bash
   git commit -am "Release 0.2.0"
   git tag v0.2.0
   git push origin main v0.2.0
   ```

5. Wait for CI to pass on that commit. Then publish:

   ```bash
   npm login     # once, with the npm account that owns the @xhaadh scope
   npm publish   # runs the type check, the tests and the build first
   ```

6. On GitHub, create a release from the tag, with the changelog entry as its description.

## Roadmap

ContractLens was built in stages:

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
| 9     | CI/CD integration                  | Done        |
| 10    | Documentation and npm publishing   | Done        |
| 11    | Advanced features                  | Planned     |

Ideas for the advanced features, once the first version is stable: detecting breaking changes between two versions of a contract, measuring how much of a contract the scenarios cover, more report formats, custom validation rules, a better developer experience, and support for more OpenAPI versions.
