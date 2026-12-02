/**
 * A position inside an OpenAPI document, written as the keys that lead to it
 * from the top of the document. For example:
 * ["paths", "/doctors", "get", "responses", "200"]
 *
 * Numbers are positions in arrays, such as the 0 in ["allOf", 0].
 */
export type DocumentLocation = readonly (string | number)[];

/** Keys that can be written after a dot in JavaScript, such as `responses`. */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/**
 * Formats a location for people to read, in the style of JavaScript
 * property access: paths["/doctors"].get.responses["200"]
 *
 * `rootLabel` names the top level, which has no keys to show.
 */
export function formatLocation(location: DocumentLocation, rootLabel = '(document root)'): string {
  if (location.length === 0) {
    return rootLabel;
  }
  return location
    .map((key, index) => {
      if (typeof key === 'number') {
        return `[${key}]`;
      }
      if (IDENTIFIER.test(key)) {
        return index === 0 ? key : `.${key}`;
      }
      return `[${JSON.stringify(key)}]`;
    })
    .join('');
}
