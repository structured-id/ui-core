/**
 * The account API transport: gRPC-Web through the application's UI host on
 * the page's own origin. The host holds the session's tokens and adds the
 * Bearer token itself; the page sends only its session cookie and, on every
 * call, the session's CSRF token.
 *
 * Sign-in ceremonies are not account API calls: they go to SID's own sign-in
 * surface through `getTransport()`, where the IdP's session lives.
 */
import { GrpcWebFetchTransport } from "@protobuf-ts/grpcweb-transport";
import type { RpcInterceptor, RpcTransport } from "@protobuf-ts/runtime-rpc";
import { bffCsrfToken } from "./useBffAuth";
import {
  operationContext,
  type OperationContextOptions,
} from "./operationContext";
import { decodedStatusMessages } from "./statusMessage";

/** Where the account API is reached. */
export interface AccountApiConfig {
  /** The UI host's base URL: "" for the page's own origin, where it usually is. */
  baseUrl: string;
  /** How the API's operation periods are named beyond their number. */
  operations?: OperationContextOptions;
}

let _account: RpcTransport | null = null;

/** The CSRF token of the BFF session, added to every call's metadata. */
const csrf: RpcInterceptor = {
  interceptUnary(next, method, input, options) {
    const token = bffCsrfToken();
    return next(
      method,
      input,
      token
        ? { ...options, meta: { ...options.meta, "x-csrf-token": token } }
        : options,
    );
  },
  interceptServerStreaming(next, method, input, options) {
    const token = bffCsrfToken();
    return next(
      method,
      input,
      token
        ? { ...options, meta: { ...options.meta, "x-csrf-token": token } }
        : options,
    );
  },
};

/** Set up the account API transport. Call once at app startup. */
export function initAccountApi(config: AccountApiConfig): void {
  _account = new GrpcWebFetchTransport({
    baseUrl: config.baseUrl,
    // The BFF is on this origin; its cookie must not travel anywhere else.
    fetchInit: { credentials: "same-origin" },
    // The period read passes the CSRF interceptor too: it is the next link.
    // The status messages are decoded where the transport answers, under
    // every other interceptor.
    interceptors: [
      csrf,
      operationContext(config.operations),
      decodedStatusMessages(),
    ],
  });
}

/**
 * Carry the API calls on `transport` instead: a page that acts in the
 * installation's own session (the administration console) calls the
 * installation's API rather than an application host.
 */
export function useApiTransport(transport: RpcTransport): void {
  _account = transport;
}

/** The account API transport. Throws if it was not set up. */
export function getAccountTransport(): RpcTransport {
  if (!_account) {
    throw new Error(
      "account API transport not initialized. Call initAccountApi() at app startup.",
    );
  }
  return _account;
}

/** Drop the account API transport (tests, app teardown). */
export function closeAccountTransport(): void {
  _account = null;
}
