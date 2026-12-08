import type { ValidateOptions, ValidationResult } from '../validation/types.js';

/** How requests prove who is calling the API. */
export type Authentication =
  /** Sends `Authorization: Bearer <token>`. */
  | { readonly type: 'bearer'; readonly token: string }
  /** Sends `Authorization: Basic ...` with the username and password. */
  | { readonly type: 'basic'; readonly username: string; readonly password: string }
  /** Sends an API key in a header (the default) or in the query string. */
  | { readonly type: 'apiKey'; readonly name: string; readonly value: string; readonly in?: 'header' | 'query' }
  /** Sends no authentication, for example to check a 401 response. */
  | { readonly type: 'none' };

/** A value for a path or query parameter. */
export type ParameterValue = string | number | boolean;

/** One request to send to the API, and what to expect from it. */
export interface Scenario {
  /** A name for reports, such as "Get a doctor". Defaults to the method and path. */
  readonly name?: string;
  /** The HTTP method, such as "GET". POST, PUT, PATCH and DELETE also need allowUnsafeMethods. */
  readonly method: string;
  /** The path, relative to the base URL. It may contain parameters, such as "/doctors/{doctorId}". */
  readonly path: string;
  /** Values for the path's parameters, such as { doctorId: 42 }. */
  readonly pathParams?: Readonly<Record<string, ParameterValue>>;
  /** Query parameters, such as { page: 2 }. A list sends the parameter once for each value. */
  readonly query?: Readonly<Record<string, ParameterValue | readonly ParameterValue[]>>;
  /** Request headers for this scenario. They take priority over all others. */
  readonly headers?: Readonly<Record<string, string>>;
  /** The request body. Text is sent as it is, and anything else is sent as JSON. */
  readonly body?: unknown;
  /** Authentication for this scenario, instead of the run's. */
  readonly auth?: Authentication;
  /** The status code the response should have, or a list of acceptable ones. */
  readonly expectedStatus?: number | readonly number[];
  /** How long to wait for the response, in milliseconds. */
  readonly timeout?: number;
}

/** Everything runScenarios needs. */
export interface RunConfig {
  /** Where the API is, such as "http://localhost:3000/api". Scenario paths are added to it. */
  readonly baseUrl: string;
  /** The requests to send, in order. */
  readonly scenarios: readonly Scenario[];
  /** Headers to send with every request. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Authentication for every request, unless a scenario has its own. */
  readonly auth?: Authentication;
  /** How long to wait for each response, in milliseconds. The default is 10 seconds. */
  readonly timeout?: number;
  /** Allows POST, PUT, PATCH and DELETE requests, which can change data on the server. */
  readonly allowUnsafeMethods?: boolean;
  /** Changes how serious kinds of mismatch are, as in validateResponse. */
  readonly severities?: ValidateOptions['severities'];
}

/** The request a scenario sent. Secrets, such as an API key in the query string, are left out. */
export interface SentRequest {
  /** The HTTP method, in capitals. */
  readonly method: string;
  /** The path and query string, relative to the base URL, such as "/doctors?page=2". */
  readonly path: string;
  /** The full URL. */
  readonly url: string;
}

/** Why a request got no response. */
export interface RequestFailure {
  /** "timeout" when the response took too long, "network" when the server couldn't be reached. */
  readonly kind: 'timeout' | 'network';
  readonly message: string;
}

interface ScenarioOutcome {
  /** The scenario's name, or its method and path when it has none. */
  readonly name: string;
  readonly request: SentRequest;
  /** How long the request took, in milliseconds. */
  readonly durationMs: number;
}

/** A scenario that got a response, with the response checked against the contract. */
export interface CompletedScenario extends ScenarioOutcome {
  readonly validation: ValidationResult;
}

/** A scenario that got no response. */
export interface FailedScenario extends ScenarioOutcome {
  readonly error: RequestFailure;
}

/** What happened when a scenario ran. It has `validation` if a response arrived, and `error` if not. */
export type ScenarioResult = CompletedScenario | FailedScenario;
