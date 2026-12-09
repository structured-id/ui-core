/**
 * The installation's own browser session, as the administration console uses
 * it: the console calls the installation's API at `<installation>/api` with
 * the session cookie the installation set when the user signed in, and echoes
 * the session's CSRF token on every call. No application session, no tokens
 * in the page.
 *
 * Usage:
 *   1. `initInstallationSession(installationUrl)` at boot
 *   2. `checkInstallationSession()` reads the session and its CSRF token
 *   3. `installationTransport()` carries the console's API calls
 *   4. `installationSignInUrl(page)` is where a signed-out user signs in;
 *      `installationAccountUrl()` where they manage their account
 *   5. `endInstallationSession()` signs out of the installation
 */
import { GrpcWebFetchTransport } from "@protobuf-ts/grpcweb-transport";
import {
  RpcError,
  type RpcInterceptor,
  type RpcTransport,
} from "@protobuf-ts/runtime-rpc";
import { AuthServiceClient } from "@structured-id/proto/sid/v1/authn/auth.client";
import { operationContext } from "./operationContext";
import { decodedStatusMessages } from "./statusMessage";

/** The signed-in installation session as the console sees it. */
export interface InstallationSession {
  /** Whether the session's Profile administers the installation now. */
  administrator: boolean;
  /** When the session ends at the latest. */
  expiresAt: Date | null;
}

let _base: string | null = null;
/**
 * How a signed-out user signs in: at the installation's account pages
 * (`undefined`), at the start the console's host names (a URL), or nowhere
 * now, the host offering no sign-in (`null`).
 */
let _signIn: string | null | undefined = undefined;
let _transport: RpcTransport | null = null;
/** The CSRF token of the session read last; browser-only state. */
let _csrf: string | null = null;

/** The session's CSRF token on every call's metadata. */
const csrf: RpcInterceptor = {
  interceptUnary(next, method, input, options) {
    return next(method, input, withCsrf(options));
  },
  interceptServerStreaming(next, method, input, options) {
    return next(method, input, withCsrf(options));
  },
};

function withCsrf<T extends { meta?: Record<string, string | string[]> }>(
  options: T,
): T {
  return _csrf
    ? { ...options, meta: { ...options.meta, "x-csrf-token": _csrf } }
    : options;
}

/**
 * Set up the installation at `installationUrl` (its public URL, or a hosted
 * site's issuer URL). The cookie travels with the calls: the console may be
 * on a sibling host of the same site, whose calls are cross-origin.
 * `signInUrl` is the sign-in start the console's host names for a site
 * reached through its issuer path, `null` when that host offers none now;
 * left out, the installation's account pages sign in.
 */
export function initInstallationSession(
  installationUrl: string,
  signInUrl?: string | null,
): void {
  _base = installationUrl.replace(/\/+$/, "");
  _signIn = signInUrl;
  _csrf = null;
  _transport = new GrpcWebFetchTransport({
    baseUrl: `${_base}/api`,
    fetchInit: { credentials: "include" },
    interceptors: [csrf, operationContext(), decodedStatusMessages()],
  });
}

/** The transport of the console's API calls. Throws before set-up. */
export function installationTransport(): RpcTransport {
  if (!_transport) {
    throw new Error(
      "installation session not initialized. Call initInstallationSession() at boot.",
    );
  }
  return _transport;
}

/**
 * Read the session with `GetBrowserSession`, keeping its CSRF token for the
 * calls that follow. Null when signed out (UNAUTHENTICATED); any other
 * failure is thrown, so an outage never reads as a signed-out user.
 */
export async function checkInstallationSession(): Promise<InstallationSession | null> {
  const client = new AuthServiceClient(installationTransport());
  try {
    const { response } = await client.getBrowserSession({});
    _csrf = response.csrfToken || null;
    const seconds = response.expiresAt?.seconds;
    return {
      administrator: response.administrator,
      expiresAt:
        seconds === undefined ? null : new Date(Number(seconds) * 1000),
    };
  } catch (err) {
    if (err instanceof RpcError && err.code === "UNAUTHENTICATED") {
      _csrf = null;
      return null;
    }
    throw err;
  }
}

/**
 * Sign out of the installation: the session the console acts in ends and
 * its cookie is cleared. Resolves once it has ended; a session already gone
 * (UNAUTHENTICATED) counts as ended. Any other failure is thrown, so the page
 * never shows a signed-out state while the session lives on.
 */
export async function endInstallationSession(): Promise<void> {
  const client = new AuthServiceClient(installationTransport());
  try {
    await client.endBrowserSession({});
  } catch (err) {
    if (!(err instanceof RpcError && err.code === "UNAUTHENTICATED")) {
      throw err;
    }
  }
  _csrf = null;
}

function base(): string {
  if (_base === null) {
    throw new Error(
      "installation session not initialized. Call initInstallationSession() at boot.",
    );
  }
  return _base;
}

/**
 * Where a signed-out user signs in to come back to `returnTo`, the page they
 * opened: the start the host names, with `returnTo` as its `rd` (the site
 * checks it is a page of its console), or the installation's account pages;
 * null when the host offers no sign-in now.
 */
export function installationSignInUrl(returnTo: string): string | null {
  const own = `${base()}/account/`;
  if (_signIn === undefined) return own;
  if (_signIn === null) return null;
  const start = new URL(_signIn);
  start.searchParams.set("rd", returnTo);
  return start.toString();
}

/**
 * The installation's account pages, where the user manages and ends the
 * session the console acts in; null for a site whose host names its own
 * sign-in, which has none.
 */
export function installationAccountUrl(): string | null {
  return _signIn === undefined ? `${base()}/account/` : null;
}
