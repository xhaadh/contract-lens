import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

/** The full path of a file in tests/fixtures/openapi, such as "doctors-3.0.yaml". */
export function fixturePath(name: string): string {
  return fileURLToPath(new URL(`./fixtures/openapi/${name}`, import.meta.url));
}

/** Any error class, such as OpenApiFileError. */
type ErrorClass<T extends Error> = new (...args: never[]) => T;

/** Calls `fn`, checks that it throws an error of the given class, and returns that error. */
export function captureError<T extends Error>(fn: () => unknown, errorClass: ErrorClass<T>): T {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(errorClass);
    return error as T;
  }
  return expect.fail(`Expected a ${errorClass.name} to be thrown, but nothing was thrown.`);
}

/** Waits for `promise`, checks that it fails with an error of the given class, and returns that error. */
export async function captureRejection<T extends Error>(promise: Promise<unknown>, errorClass: ErrorClass<T>): Promise<T> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(errorClass);
    return error as T;
  }
  return expect.fail(`Expected a ${errorClass.name}, but the promise succeeded.`);
}
