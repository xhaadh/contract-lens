import { defineConfig } from 'vitest/config';

// Settings for `npm run test:package`, which tests the packed package.
// It builds, packs and installs ContractLens, so it gets much more time than other tests.
export default defineConfig({
  test: {
    include: ['tests/package/**/*.test.ts'],
    environment: 'node',
    // Building and installing can take a minute or more on a slow connection.
    hookTimeout: 300_000,
    testTimeout: 60_000,
  },
});
