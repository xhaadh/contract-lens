import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Look for test files in the tests/ folder.
    include: ['tests/**/*.test.ts'],
    // ContractLens runs in Node.js, so tests run in Node.js, not a simulated browser.
    environment: 'node',
  },
});
