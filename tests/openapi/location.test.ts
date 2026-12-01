import { describe, expect, it } from 'vitest';
import { formatLocation } from '../../src/openapi/location.js';

describe('formatLocation', () => {
  it('formats locations like JavaScript property access', () => {
    expect(formatLocation(['paths', '/doctors/{doctorId}', 'get', 'responses', '200'])).toBe(
      'paths["/doctors/{doctorId}"].get.responses["200"]',
    );
    expect(formatLocation(['components', 'schemas', 'Doctor', 'allOf', 0, '$ref'])).toBe(
      'components.schemas.Doctor.allOf[0].$ref',
    );
  });

  it('names the top of the document', () => {
    expect(formatLocation([])).toBe('(document root)');
  });
});
