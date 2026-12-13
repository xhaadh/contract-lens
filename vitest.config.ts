import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Look for test files in the tests/ folder.
    include: ['tests/**/*.test.ts'],
    // The package test builds, packs and installs ContractLens, which is slow and needs
    // network access. It has its own command: npm run test:package.
    exclude: [...configDefaults.exclude, 'tests/package/**'],
    // ContractLens runs in Node.js, so tests run in Node.js, not a simulated browser.
    environment: 'node',
    coverage: {
      provider: 'v8',
      // Measure the package's own code, not the tests. src/cli.ts only starts the command,
      // which the package test runs as a separate program, where coverage can't see it.
      include: ['src/**/*.ts'],
      exclude: ['src/cli.ts'],
      // A summary in the terminal, and a page for each file in coverage/index.html.
      reporter: ['text', 'html'],
      // `npm run test:coverage` fails when coverage drops below these percentages, which
      // are a little below what the tests reach now. Raise them as tests are added.
      thresholds: {
        statements: 97,
        branches: 90,
        functions: 97,
        lines: 97,
      },
    },
  },
});
