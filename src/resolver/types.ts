import type {
  HttpMethod,
  MediaTypeDefinition,
  OperationDefinition,
  ResponseDefinition,
} from '../openapi/types.js';

/** Describes an actual API response, so ContractLens can find the part of the contract that applies to it. */
export interface ResponseLookup {
  /** The request's HTTP method, such as "GET". Any letter case works. */
  readonly method: string;
  /**
   * The request's path, such as "/doctors/42", relative to the API's base URL.
   * A query string such as "?page=2" is ignored.
   */
  readonly path: string;
  /** The response's HTTP status code, such as 200. */
  readonly status: number;
  /**
   * The response's Content-Type header, such as "application/json; charset=utf-8".
   * Leave it out if you don't know it, or if the response has no body.
   */
  readonly contentType?: string;
}

/** The part of the contract that applies to a response. */
export interface ResolvedResponse {
  readonly ok: true;
  /** The operation the request matched, such as GET /doctors/{doctorId}. */
  readonly operation: OperationDefinition;
  /** The values of the path's parameters, such as { doctorId: "42" }. */
  readonly pathParameters: Readonly<Record<string, string>>;
  /** The documented response for the status code. Its status code may be exact, a range such as "4XX", or "default". */
  readonly response: ResponseDefinition;
  /** The documented format of the body, including the schema it must match. Missing when the response documents no body. */
  readonly mediaType?: MediaTypeDefinition;
}

/** Why the contract has nothing that applies to a response. `message` explains it in plain language. */
export type ResolveFailure =
  | {
      readonly ok: false;
      /** No documented path matches the request path. */
      readonly reason: 'path-not-found';
      readonly message: string;
    }
  | {
      readonly ok: false;
      /** The path is documented, but not for this HTTP method. */
      readonly reason: 'method-not-documented';
      readonly message: string;
      /** The documented path that matched, such as "/doctors/{doctorId}". */
      readonly path: string;
      readonly documentedMethods: readonly HttpMethod[];
    }
  | {
      readonly ok: false;
      /** The operation documents no response for this status code, and no range or default response either. */
      readonly reason: 'status-not-documented';
      readonly message: string;
      readonly operation: OperationDefinition;
    }
  | {
      readonly ok: false;
      /**
       * "content-type-not-documented": the response's content type isn't documented.
       * "content-type-ambiguous": no content type was given, and the response documents several.
       */
      readonly reason: 'content-type-not-documented' | 'content-type-ambiguous';
      readonly message: string;
      readonly operation: OperationDefinition;
      readonly response: ResponseDefinition;
    };

/** The result of resolveResponse. Check `ok` to tell the two cases apart. */
export type ResolveResult = ResolvedResponse | ResolveFailure;
