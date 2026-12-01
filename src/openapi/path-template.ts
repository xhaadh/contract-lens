/**
 * Path templates are paths with parameters in braces, such as
 * "/doctors/{doctorId}". A parameter stands for one segment of a real path,
 * so "/doctors/42" matches that template with doctorId = "42".
 */

/** One segment of a template, meaning the text between two slashes, ready for matching. */
interface TemplateSegment {
  /** Matches one segment of a real path. Each parameter is a capture group. */
  readonly pattern: RegExp;
  /** The parameter names, in the same order as the pattern's capture groups. */
  readonly parameterNames: readonly string[];
  /**
   * How specific the segment is: 2 for fixed text such as "doctors", 1 for
   * text mixed with parameters such as "{name}.json", 0 for a lone parameter.
   */
  readonly specificity: number;
}

/** A path template, parsed so it can be matched against real paths. */
export interface PathTemplate {
  /** The template as written, such as "/doctors/{doctorId}". */
  readonly path: string;
  /**
   * The template without parameter names, such as "/doctors/{}". Two
   * templates with the same shape match exactly the same paths.
   */
  readonly shape: string;
  readonly segments: readonly TemplateSegment[];
}

export type PathTemplateResult =
  | { readonly ok: true; readonly template: PathTemplate }
  | { readonly ok: false; readonly message: string };

type SegmentResult =
  | { readonly ok: true; readonly segment: TemplateSegment; readonly shape: string }
  | { readonly ok: false; readonly message: string };

/** Splits a segment into parameters such as {doctorId}, runs of fixed text, and stray braces. */
const SEGMENT_TOKENS = /\{([^{}]*)\}|[^{}]+|[{}]/g;

/** Parses a template such as "/doctors/{doctorId}", or explains what is wrong with it. */
export function parsePathTemplate(path: string): PathTemplateResult {
  if (!path.startsWith('/')) {
    return { ok: false, message: `Paths must start with "/", such as "/${path}".` };
  }

  const names: string[] = [];
  const segments: TemplateSegment[] = [];
  const shapes: string[] = [];
  for (const text of path.slice(1).split('/')) {
    const result = parseSegment(text, names);
    if (!result.ok) {
      return result;
    }
    segments.push(result.segment);
    shapes.push(result.shape);
  }
  return { ok: true, template: { path, shape: `/${shapes.join('/')}`, segments } };
}

function parseSegment(text: string, names: string[]): SegmentResult {
  let pattern = '';
  let shape = '';
  let hasFixedText = false;
  const parameterNames: string[] = [];

  for (const token of text.matchAll(SEGMENT_TOKENS)) {
    const [whole, name] = token;
    if (whole === '}') {
      return { ok: false, message: 'Unexpected "}". Path parameters are written in braces, such as {doctorId}.' };
    }
    if (whole === '{') {
      const message = text.includes('}', token.index)
        ? `Unexpected "{" inside a path parameter in "${text}".`
        : `Path parameter "${text.slice(token.index)}" is missing its closing "}".`;
      return { ok: false, message };
    }
    if (name === undefined) {
      // Fixed text, such as "doctors".
      hasFixedText = true;
      pattern += escapeRegExp(whole);
      shape += whole;
      continue;
    }
    if (name === '') {
      return { ok: false, message: 'Path parameter "{}" has no name. Put a name between the braces, such as {doctorId}.' };
    }
    if (names.includes(name)) {
      return {
        ok: false,
        message: `Path parameter {${name}} is used more than once. Each parameter in a path needs its own name.`,
      };
    }
    names.push(name);
    parameterNames.push(name);
    pattern += '(.+)';
    shape += '{}';
  }

  const specificity = parameterNames.length === 0 ? 2 : hasFixedText ? 1 : 0;
  // The "s" flag lets a parameter value contain any character, even an encoded line break.
  return { ok: true, segment: { pattern: new RegExp(`^${pattern}$`, 's'), parameterNames, specificity }, shape };
}

/** Makes characters such as "." match themselves in a regular expression. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits a real path such as "/doctors/Dr.%20John" into decoded segments:
 * ["doctors", "Dr. John"]. The path is split before decoding, so an
 * encoded slash ("%2F") stays inside its segment.
 */
export function splitPath(path: string): string[] {
  return path.slice(1).split('/').map(decodeSegment);
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    // A malformed escape such as "100%" is kept as written.
    return segment;
  }
}

/**
 * Matches the segments of a real path against a template. Returns the
 * parameter values, such as { doctorId: "42" }, or undefined if the path
 * doesn't match.
 */
export function matchPathTemplate(
  template: PathTemplate,
  segments: readonly string[],
): Record<string, string> | undefined {
  if (segments.length !== template.segments.length) {
    return undefined;
  }
  const values: [string, string][] = [];
  for (const [index, segment] of template.segments.entries()) {
    const match = segment.pattern.exec(segments[index] ?? '');
    if (match === null) {
      return undefined;
    }
    segment.parameterNames.forEach((name, group) => {
      values.push([name, match[group + 1] ?? '']);
    });
  }
  // Object.fromEntries creates plain properties, even for unusual names such as "__proto__".
  return Object.fromEntries(values);
}

/**
 * Orders templates from most to least specific, for use with Array.sort.
 * Segments are compared from left to right, and the first difference
 * decides: fixed text beats text mixed with parameters, which beats a lone
 * parameter. So "/doctors/me" comes before "/doctors/{doctorId}".
 */
export function compareSpecificity(a: PathTemplate, b: PathTemplate): number {
  const length = Math.min(a.segments.length, b.segments.length);
  for (let index = 0; index < length; index++) {
    const difference = (b.segments[index]?.specificity ?? 0) - (a.segments[index]?.specificity ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  return 0;
}
