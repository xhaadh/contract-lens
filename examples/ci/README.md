# ContractLens in CI/CD

These files show how to check an API against its OpenAPI contract in a CI/CD pipeline. "Running ContractLens in CI/CD" in the [main README](../../README.md#running-contractlens-in-cicd) explains how it works.

| File                       | What it is |
| -------------------------- | ---------- |
| `github-actions.yml`       | A GitHub Actions workflow for your project. Copy it to `.github/workflows/contract-check.yml`. |
| `gitlab-ci.yml`            | A GitLab CI/CD job for your project. Copy it into your `.gitlab-ci.yml`. |
| `doctors-api.mjs`          | A small example API: the doctor directory from the main README. It only needs Node.js. |
| `openapi.yaml`             | The example API's contract. |
| `contractlens.config.yaml` | The requests ContractLens sends to the example API. |

This repository's own pipeline, [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml), starts the example API and checks it on every push. It also starts a copy that breaks the contract, and makes sure that ContractLens fails the pipeline for it.

## Try it on your computer

From the root of the repository:

```bash
npm run build
node examples/ci/doctors-api.mjs
```

Then, in a second terminal:

```bash
node dist/cli.js check --config examples/ci/contractlens.config.yaml --junit-report reports/contractlens.xml
```

Every check passes, and the exit code is 0. Stop the API with Ctrl+C, start it again with `--break-contract`, and run the check again: it now finds the mismatches from the main README's example, and the exit code is 1.
