/**
 * How serious each kind of mismatch is.
 */
import { describeValue, isJsonObject } from '../openapi/values.js';
import type { Mismatch, MismatchKind, Severity, UnratedMismatch, ValidateOptions } from './types.js';

/**
 * The severity of each kind of mismatch, unless options say otherwise.
 * Errors are differences that can break a client. Warnings are differences
 * a client usually survives, or a response that couldn't be fully checked.
 */
export const DEFAULT_SEVERITIES: Readonly<Record<MismatchKind, Severity>> = Object.freeze({
  'path-not-found': 'error',
  'method-not-documented': 'error',
  'status-not-documented': 'error',
  'unexpected-status': 'error',
  'content-type-not-documented': 'error',
  'content-type-ambiguous': 'warning',
  'missing-body': 'error',
  'unexpected-body': 'warning',
  'invalid-json': 'error',
  'missing-property': 'error',
  'unexpected-property': 'warning',
  'wrong-type': 'error',
  'invalid-value': 'error',
  'invalid-format': 'error',
  constraint: 'error',
  'no-matching-schema': 'error',
});

const SETTINGS: readonly string[] = ['error', 'warning', 'off'];

/** Gives each mismatch its severity, and leaves out the kinds that are turned off. */
export function rateMismatches(
  mismatches: readonly UnratedMismatch[],
  severities: ValidateOptions['severities'] = {},
): Mismatch[] {
  const rated: Mismatch[] = [];
  for (const { kind, path, expected, received, message } of mismatches) {
    const severity = severities[kind] ?? DEFAULT_SEVERITIES[kind];
    if (severity !== 'off') {
      rated.push({ kind, severity, path, expected, received, message });
    }
  }
  return rated;
}

/** Catches mistakes in severity settings, such as a misspelled kind, with a message that says how to fix them. */
export function checkSeverities(severities: unknown): void {
  if (severities === undefined) {
    return;
  }
  if (!isJsonObject(severities)) {
    throw new TypeError(
      `Expected "severities" to be an object such as { "unexpected-property": "error" }, but got ${describeValue(severities)}.`,
    );
  }
  for (const [kind, setting] of Object.entries(severities)) {
    if (!Object.hasOwn(DEFAULT_SEVERITIES, kind)) {
      throw new TypeError(
        `Unknown mismatch kind "${kind}" in "severities". Valid kinds are: ${Object.keys(DEFAULT_SEVERITIES).join(', ')}.`,
      );
    }
    if (typeof setting !== 'string' || !SETTINGS.includes(setting)) {
      throw new TypeError(
        `Expected the severity of "${kind}" to be "error", "warning" or "off", but got ${describeValue(setting)}.`,
      );
    }
  }
}
