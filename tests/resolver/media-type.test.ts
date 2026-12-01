import { describe, expect, it } from 'vitest';
import { matchMediaType, parseMediaType, pickDefaultMediaType } from '../../src/resolver/media-type.js';

/** Builds media type definitions from their names. */
function definitions(...mediaTypes: string[]): { mediaType: string }[] {
  return mediaTypes.map((mediaType) => ({ mediaType }));
}

describe('parseMediaType', () => {
  it('ignores letter case and parameters such as charset', () => {
    expect(parseMediaType('Application/JSON; charset=UTF-8')).toEqual({ type: 'application', subtype: 'json' });
  });

  it.each(['json', '', 'application/', 'a/b/c'])('returns undefined for "%s"', (value) => {
    expect(parseMediaType(value)).toBeUndefined();
  });
});

describe('matchMediaType', () => {
  const documented = definitions('*/*', 'image/*', 'image/png');

  it('prefers an exact match', () => {
    expect(matchMediaType('image/png', documented)).toEqual({ mediaType: 'image/png' });
  });

  it('falls back to "type/*", then to "*/*"', () => {
    expect(matchMediaType('image/gif', documented)).toEqual({ mediaType: 'image/*' });
    expect(matchMediaType('text/plain', documented)).toEqual({ mediaType: '*/*' });
  });

  it('returns undefined when nothing matches', () => {
    expect(matchMediaType('text/html', definitions('application/json'))).toBeUndefined();
    expect(matchMediaType('not a media type', documented)).toBeUndefined();
  });

  it('does not treat JSON-based types as plain JSON', () => {
    expect(matchMediaType('application/problem+json', definitions('application/json'))).toBeUndefined();
  });
});

describe('pickDefaultMediaType', () => {
  it('picks the only documented media type', () => {
    expect(pickDefaultMediaType(definitions('text/csv'))).toEqual({ mediaType: 'text/csv' });
  });

  it('picks the only JSON media type among several', () => {
    expect(pickDefaultMediaType(definitions('application/xml', 'application/json'))).toEqual({
      mediaType: 'application/json',
    });
    expect(pickDefaultMediaType(definitions('text/html', 'application/problem+json'))).toEqual({
      mediaType: 'application/problem+json',
    });
  });

  it('refuses to guess between several candidates', () => {
    expect(pickDefaultMediaType(definitions('application/pdf', 'text/csv'))).toBeUndefined();
    expect(pickDefaultMediaType(definitions('application/json', 'application/problem+json'))).toBeUndefined();
  });

  it('returns undefined when nothing is documented', () => {
    expect(pickDefaultMediaType([])).toBeUndefined();
  });
});
