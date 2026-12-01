import { describe, expect, it } from 'vitest';
import { followReferences, parseLocalReference, resolveReference } from '../../src/openapi/references.js';

describe('parseLocalReference', () => {
  it('splits a reference into the keys it points through', () => {
    expect(parseLocalReference('#/components/schemas/Doctor')).toEqual(['components', 'schemas', 'Doctor']);
  });

  it('decodes "~1" as "/" and "~0" as "~"', () => {
    expect(parseLocalReference('#/paths/~1doctors~1{doctorId}')).toEqual(['paths', '/doctors/{doctorId}']);
    expect(parseLocalReference('#/components/schemas/Doctor~0v2')).toEqual(['components', 'schemas', 'Doctor~v2']);
    // "~01" is an escaped "~" followed by "1", not an escaped "/".
    expect(parseLocalReference('#/names/~01')).toEqual(['names', '~1']);
  });

  it('decodes percent-encoded characters', () => {
    expect(parseLocalReference('#/paths/~1doctors~1%7BdoctorId%7D')).toEqual(['paths', '/doctors/{doctorId}']);
    expect(parseLocalReference('#/components/schemas/My%20Schema')).toEqual(['components', 'schemas', 'My Schema']);
  });

  it.each(['other.yaml#/components/schemas/Doctor', 'https://example.com/api.json', '#doctor', '#/bad%zzEncoding'])(
    'returns undefined for %s, which is not a JSON Pointer into this document',
    (ref) => {
      expect(parseLocalReference(ref)).toBeUndefined();
    },
  );
});

describe('resolveReference', () => {
  const document = {
    components: { schemas: { Doctor: { type: 'object' } } },
    tags: [{ name: 'doctors' }],
  };

  it('returns the value and its location', () => {
    expect(resolveReference(document, '#/components/schemas/Doctor')).toEqual({
      ok: true,
      value: { type: 'object' },
      location: ['components', 'schemas', 'Doctor'],
    });
  });

  it('uses numbers for positions in arrays', () => {
    expect(resolveReference(document, '#/tags/0')).toEqual({ ok: true, value: { name: 'doctors' }, location: ['tags', 0] });
  });

  it('explains which part of the reference is missing', () => {
    expect(resolveReference(document, '#/components/schemas/Doctr')).toEqual({
      ok: false,
      message: 'Reference "#/components/schemas/Doctr" can\'t be resolved, because components.schemas has no "Doctr".',
    });
    expect(resolveReference(document, '#/componets/schemas/Doctor')).toEqual({
      ok: false,
      message: 'Reference "#/componets/schemas/Doctor" can\'t be resolved, because the document has no "componets".',
    });
  });

  it('does not find built-in object properties such as "constructor"', () => {
    expect(resolveReference(document, '#/components/constructor').ok).toBe(false);
  });

  it('rejects references to other files', () => {
    expect(resolveReference(document, 'schemas.yaml#/Doctor')).toEqual({
      ok: false,
      message:
        'References to other files or URLs, such as "schemas.yaml#/Doctor", are not supported yet. ' +
        'Combine the files into a single document first.',
    });
  });

  it('rejects references that are not JSON Pointers', () => {
    expect(resolveReference(document, '#Doctor')).toEqual({
      ok: false,
      message: 'Invalid reference "#Doctor". References must point inside this document, such as "#/components/schemas/Doctor".',
    });
  });
});

describe('followReferences', () => {
  const document = {
    components: {
      responses: {
        NotFound: { description: 'Not found.' },
        Missing: { $ref: '#/components/responses/NotFound' },
        LoopA: { $ref: '#/components/responses/LoopB' },
        LoopB: { $ref: '#/components/responses/LoopA' },
      },
    },
  };

  it('returns values that are not references unchanged', () => {
    const value = { description: 'OK' };

    expect(followReferences(document, value, ['start'])).toEqual({ ok: true, value, location: ['start'] });
  });

  it('follows a chain of references to the end', () => {
    expect(followReferences(document, { $ref: '#/components/responses/Missing' }, ['start'])).toEqual({
      ok: true,
      value: { description: 'Not found.' },
      location: ['components', 'responses', 'NotFound'],
    });
  });

  it('detects references that loop back on themselves', () => {
    expect(followReferences(document, { $ref: '#/components/responses/LoopA' }, ['start'])).toEqual({
      ok: false,
      location: ['components', 'responses', 'LoopB', '$ref'],
      message: 'Reference "#/components/responses/LoopA" is part of a loop that never reaches a definition.',
    });
  });

  it('reports a $ref that is not a string', () => {
    expect(followReferences(document, { $ref: 42 }, ['start'])).toEqual({
      ok: false,
      location: ['start', '$ref'],
      message: 'Expected a reference such as "#/components/responses/NotFound", but found the number 42.',
    });
  });
});
