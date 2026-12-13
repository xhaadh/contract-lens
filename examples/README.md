# ContractLens examples

| Folder                 | What it shows |
| ---------------------- | ------------- |
| [doctors/](doctors/)   | A small API you can run, its OpenAPI 3.1 contract in YAML, a configuration file for the `contractlens check` command, and scripts that use ContractLens from code. |
| [orders/](orders/)     | An OpenAPI 3.0 contract in JSON, with allowed values, formats, limits, a nullable property and `oneOf`, and a script that finds several kinds of mismatch. |
| [ci/](ci/)             | A GitHub Actions workflow and a GitLab CI/CD job that check an API in a pipeline. |

## Running the examples

The scripts import ContractLens by its package name, `@xhaadh/contractlens`. In this repository, that name points to the compiled code in `dist/`, so build it first. From the root of the repository:

```bash
npm install
npm run build
```

Every command below runs from the root of the repository. Inside this repository, run the command-line tool as `node dist/cli.js`. In your own project, after `npm install --save-dev @xhaadh/contractlens`, it's `npx contractlens`.

### Checking responses without an API

These scripts give ContractLens a response, so they need no running API. Each one prints a report, and exits with 1 because a response breaks the contract on purpose.

| Command | What it does |
| ------- | ------------ |
| `node examples/doctors/validate-response.mjs` | Checks the response from the story in the main README: two wrong types, a missing property and an unexpected one. |
| `node examples/doctors/check-mock-data.mjs` | Checks the mock data in [doctors/mocks/](doctors/mocks/), the kind of JSON files a frontend is built against before the real API exists. `doctor.json` has a mistake. |
| `node examples/orders/validate-response.mjs` | Checks three responses from the Order API: one that matches, one with four mistakes, and one with a status code the contract doesn't document. |

### Testing the running example API

Start the example API. It keeps running until you press Ctrl+C:

```bash
node examples/doctors/api.mjs
```

Then, in a second terminal, check it with the command-line tool and the configuration file:

```bash
node dist/cli.js check --config examples/doctors/contractlens.config.yaml
```

or from code, with `runScenarios`:

```bash
node examples/doctors/run-scenarios.mjs
```

Both pass, with exit code 0. Now stop the API, and start it so that it breaks the contract the way the backend in the main README's story does:

```bash
node examples/doctors/api.mjs --break-contract
```

Both checks now fail, with exit code 1.

`api.mjs` takes `--port <number>` to run on another port than 3000. Then give ContractLens the address too: `--base-url http://localhost:4000/api` for the command, or the `BASE_URL` environment variable for `run-scenarios.mjs`.

## The files

**[doctors/](doctors/)**

| File | What it is |
| ---- | ---------- |
| `openapi.yaml` | The contract: list, find, get and add doctors. |
| `api.mjs` | The API. It only needs Node.js, and it keeps its data in memory. |
| `contractlens.config.yaml` | The requests the `check` command sends, with comments on each setting. |
| `run-scenarios.mjs` | Sends requests to the API from code, and prints a report. |
| `validate-response.mjs` | Checks one response that you give it. |
| `check-mock-data.mjs` | Checks the JSON files in `mocks/`. |

**[orders/](orders/)**

| File | What it is |
| ---- | ---------- |
| `openapi.json` | The contract: one endpoint that returns an order. |
| `validate-response.mjs` | Checks three responses that you give it. |

**[ci/](ci/)**: see its [README](ci/README.md).
