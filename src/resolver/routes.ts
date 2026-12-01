/**
 * Finds which documented path a request path belongs to.
 */
import { InvalidOpenApiDocumentError } from '../openapi/errors.js';
import {
  compareSpecificity,
  matchPathTemplate,
  parsePathTemplate,
  splitPath,
  type PathTemplate,
} from '../openapi/path-template.js';
import type { OpenApiDocument, OperationDefinition } from '../openapi/types.js';

/** A documented path with its operations, ready for matching. */
export interface Route {
  readonly template: PathTemplate;
  readonly operations: readonly OperationDefinition[];
}

/** A route that matched a request path, with the values of its path parameters. */
export interface RouteMatch {
  readonly route: Route;
  readonly pathParameters: Readonly<Record<string, string>>;
}

/**
 * Routes are built once per document and remembered here. A WeakMap doesn't
 * keep a document alive, so it is freed once nothing else uses it.
 */
const routeCache = new WeakMap<OpenApiDocument, readonly Route[]>();

/** Finds the most specific documented path that matches a request path such as "/doctors/42". */
export function findRoute(document: OpenApiDocument, path: string): RouteMatch | undefined {
  const segments = splitPath(path);
  for (const route of routesOf(document)) {
    const pathParameters = matchPathTemplate(route.template, segments);
    if (pathParameters !== undefined) {
      return { route, pathParameters };
    }
  }
  return undefined;
}

function routesOf(document: OpenApiDocument): readonly Route[] {
  let routes = routeCache.get(document);
  if (routes === undefined) {
    routes = buildRoutes(document);
    routeCache.set(document, routes);
  }
  return routes;
}

function buildRoutes(document: OpenApiDocument): Route[] {
  const operationsByPath = new Map<string, OperationDefinition[]>();
  for (const operation of document.operations) {
    const operations = operationsByPath.get(operation.path);
    if (operations === undefined) {
      operationsByPath.set(operation.path, [operation]);
    } else {
      operations.push(operation);
    }
  }

  const routes: Route[] = [];
  for (const [path, operations] of operationsByPath) {
    const result = parsePathTemplate(path);
    if (!result.ok) {
      // Loaded documents are already checked, so this only happens for documents built by hand.
      throw new InvalidOpenApiDocumentError([{ location: ['paths', path], message: result.message }], document.source);
    }
    routes.push({ template: result.template, operations });
  }
  // Most specific first, so "/doctors/me" is tried before "/doctors/{doctorId}".
  return routes.sort((a, b) => compareSpecificity(a.template, b.template));
}
