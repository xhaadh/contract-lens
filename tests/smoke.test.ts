import { describe, expect, it } from 'vitest';

describe('project foundation', () => {
  it('runs tests in a Node.js environment', () => {
    expect(process.versions.node).toBeTypeOf('string');
  });

  it('can import the main entry point', async () => {
    // We import "index.js" even though the file is index.ts. That is the name
    // the file will have after compiling, and TypeScript and Vitest both know
    // to find index.ts when running from source.
    const contractlens = await import('../src/index.js');

    expect(contractlens).toBeTypeOf('object');
  });
});
