import { describe, expect, it } from 'vitest';
import {
  compareSpecificity,
  matchPathTemplate,
  parsePathTemplate,
  splitPath,
  type PathTemplate,
} from '../../src/openapi/path-template.js';

/** Parses a template that should be valid. */
function parse(path: string): PathTemplate {
  const result = parsePathTemplate(path);
  if (!result.ok) {
    throw new Error(`Expected a valid template, but got: ${result.message}`);
  }
  return result.template;
}

/** Matches a real path against a template. */
function match(template: string, path: string): Record<string, string> | undefined {
  return matchPathTemplate(parse(template), splitPath(path));
}

/** Sorts templates from most to least specific. */
function sortBySpecificity(paths: string[]): string[] {
  return paths
    .map(parse)
    .sort(compareSpecificity)
    .map((template) => template.path);
}

describe('parsePathTemplate', () => {
  it('records the shape of a template, without parameter names', () => {
    expect(parse('/doctors/{doctorId}/files/{name}.{extension}').shape).toBe('/doctors/{}/files/{}.{}');
  });

  it.each([
    ['doctors', 'Paths must start with "/", such as "/doctors".'],
    ['/doctors/{doctorId', 'Path parameter "{doctorId" is missing its closing "}".'],
    ['/doctors/doctorId}', 'Unexpected "}". Path parameters are written in braces, such as {doctorId}.'],
    ['/doctors/{}', 'Path parameter "{}" has no name. Put a name between the braces, such as {doctorId}.'],
    ['/doctors/{doctor{Id}}', 'Unexpected "{" inside a path parameter in "{doctor{Id}}".'],
    ['/doctors/{id}/visits/{id}', 'Path parameter {id} is used more than once. Each parameter in a path needs its own name.'],
  ])('rejects %s', (path, message) => {
    expect(parsePathTemplate(path)).toEqual({ ok: false, message });
  });
});

describe('matchPathTemplate', () => {
  it('matches fixed paths exactly', () => {
    expect(match('/doctors', '/doctors')).toEqual({});
    expect(match('/', '/')).toEqual({});
    expect(match('/doctors', '/doctor')).toBeUndefined();
    expect(match('/doctors', '/doctors/')).toBeUndefined();
  });

  it('returns the values of path parameters', () => {
    expect(match('/doctors/{doctorId}/visits/{visitId}', '/doctors/42/visits/7')).toEqual({
      doctorId: '42',
      visitId: '7',
    });
  });

  it('only matches paths with the same number of segments', () => {
    expect(match('/doctors/{doctorId}', '/doctors')).toBeUndefined();
    expect(match('/doctors/{doctorId}', '/doctors/42/visits')).toBeUndefined();
  });

  it('does not match an empty parameter value', () => {
    expect(match('/doctors/{doctorId}', '/doctors/')).toBeUndefined();
  });

  it('matches several parameters in one segment', () => {
    expect(match('/files/{name}.{extension}', '/files/report.final.pdf')).toEqual({
      name: 'report.final',
      extension: 'pdf',
    });
  });

  it('decodes percent-encoded values', () => {
    expect(match('/doctors/{name}', '/doctors/Dr.%20John')).toEqual({ name: 'Dr. John' });
    // An encoded slash belongs to the value. It doesn't start a new segment.
    expect(match('/files/{name}', '/files/a%2Fb')).toEqual({ name: 'a/b' });
  });

  it('compares fixed text with the decoded path', () => {
    expect(match('/cafés', '/caf%C3%A9s')).toEqual({});
  });

  it('keeps malformed percent-encoding as written', () => {
    expect(match('/discounts/{amount}', '/discounts/100%')).toEqual({ amount: '100%' });
  });

  it('treats characters such as "." in fixed text literally', () => {
    expect(match('/v1.0/doctors', '/v1.0/doctors')).toEqual({});
    expect(match('/v1.0/doctors', '/v1x0/doctors')).toBeUndefined();
  });
});

describe('compareSpecificity', () => {
  it('puts fixed segments before parameters', () => {
    expect(sortBySpecificity(['/doctors/{doctorId}', '/doctors/me'])).toEqual(['/doctors/me', '/doctors/{doctorId}']);
  });

  it('puts fixed text mixed with parameters between the two', () => {
    expect(sortBySpecificity(['/files/{file}', '/files/{name}.json', '/files/latest'])).toEqual([
      '/files/latest',
      '/files/{name}.json',
      '/files/{file}',
    ]);
  });

  it('lets the first segment that differs decide', () => {
    expect(sortBySpecificity(['/{collection}/me', '/books/{bookId}'])).toEqual(['/books/{bookId}', '/{collection}/me']);
  });
});
