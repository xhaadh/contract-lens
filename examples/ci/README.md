# ContractLens in CI/CD

These files check an API against its OpenAPI contract in a CI/CD pipeline. [Running ContractLens in CI/CD](../../README.md#running-contractlens-in-cicd) in the main README explains how it works.

| File                 | What it is |
| -------------------- | ---------- |
| `github-actions.yml` | A GitHub Actions workflow for your project. Copy it to `.github/workflows/contract-check.yml`. |
| `gitlab-ci.yml`      | A GitLab CI/CD job for your project. Copy it into your `.gitlab-ci.yml`. |

Both expect ContractLens to be a development dependency of your project:

```bash
npm install --save-dev @xhaadh/contractlens
```

and a `contractlens.config.yaml` in the root of your project. [examples/doctors/contractlens.config.yaml](../doctors/contractlens.config.yaml) is an example.

This repository's own pipeline, [.github/workflows/ci.yml](../../.github/workflows/ci.yml), does the same with the example API in [examples/doctors/](../doctors/) on every push. It also starts a copy that breaks the contract, and makes sure that ContractLens fails the pipeline for it.

## Try it on your computer

From the root of the repository:

```bash
npm install
npm run build
node examples/doctors/api.mjs
```

Then, in a second terminal:

```bash
node dist/cli.js check --config examples/doctors/contractlens.config.yaml --junit-report reports/contractlens.xml
```

Every check passes, and the exit code is 0. `reports/contractlens.xml` holds the JUnit report a pipeline would keep.

Stop the API with Ctrl+C, start it again with `node examples/doctors/api.mjs --break-contract`, and run the check again. It now finds the mismatches from the main README's story, and the exit code is 1.
