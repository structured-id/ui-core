/**
 * Shared post-login success handler.
 *
 * A sign-in that an authorization request sent the user to (`rd`, the
 * continuation of that request at the issuer) returns the browser there: the
 * ceremony has set the issuer's IdP session cookie, and the authorization
 * endpoint completes the request with it. A direct sign-in the installation's
 * console sent the user to returns to the console page they opened, once the
 * installation confirms it is one of its console's. Any other `rd` is
 * ignored, so the sign-in page never redirects to an address nobody
 * validated. An installation that cannot be asked right now refused nothing:
 * the sign-in goes on to the return page, which keeps the request and asks
 * again when the user retries.
 *
 * Otherwise the app's own session comes from its BFF: the handler reads it
 * from the BFF's /auth/userinfo and navigates within the app.
 */
import type { SessionId } from "@structured-id/ids";
import { useRouter } from "vue-router";
import { useAuthStore } from "../../index";
import { checkBffSession } from "../../index";
import type { PendingSignIn } from "../pendingSignIn";
import { signInEntryOf } from "../signInEntry";
import { refusesTheContinuation } from "./continuationRefusal";
import { readSignInContext } from "./useAuthApi";
import { dropForeignPush } from "./useBrowserPush";

export interface LoginSuccessResult {
  sessionId?: SessionId;
  /** The second factor the sign-in still owes; absent or null when complete. */
  pending?: PendingSignIn | null;
}

/**
 * The app's page that completes a sign-in owing its second factor, reading
 * what it owes from `pendingSignIn()`.
 */
export const SECOND_FACTOR_PATH = "/account/login/mfa";

/**
 * The app's page a completed sign-in waits on while the installation cannot
 * confirm where to return to: it calls `returnToRequest` when it opens and
 * on a retry.
 */
export const SIGN_IN_RETURN_PATH = "/account/login/return";

/** Options of {@link useLoginSuccess}. */
export interface LoginSuccessOptions {
  /** The app's second-factor page; {@link SECOND_FACTOR_PATH} by default. */
  secondFactorPath?: string;
  /** The app's return page; {@link SIGN_IN_RETURN_PATH} by default. */
  returnPath?: string;
  /**
   * Origin this sign-in page is served at, the installation's own or an
   * application's frontend (e.g. `https://sid.example.com`): a request of an
   * issuer at it is returned to as it is, one at another origin once the
   * installation confirms it. Without it, `rd` is never followed.
   */
  issuerOrigin?: string;
  /**
   * Has the installation confirm where to return to; rejects for an address
   * it does not confirm. Its sign-in surface by default.
   */
  readContext?: (continuation: string) => Promise<unknown>;
  /** Leave the app for an absolute URL; defaults to `window.location.assign`. */
  leaveTo?: (url: string) => void;
}

/**
 * Path of an issuer's authorization endpoint: `/i/<32 hex>/oauth2/authorize`
 * for a path-addressed issuer, `/oauth2/authorize` for a base issuer at the
 * origin's root (the platform's, or a standalone installation's).
 */
const AUTHORIZE_PATH = /^(\/i\/[0-9a-f]{32})?\/oauth2\/authorize$/;

/** `url` is an issuer's authorization endpoint, at whatever host serves it. */
export function isAuthorizationEndpoint(url: URL): boolean {
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    AUTHORIZE_PATH.test(url.pathname)
  );
}

/** Prefix of the reference a kept authorization request is continued by. */
const REQUEST_URI_PREFIX = "urn:ietf:params:oauth:request_uri:";

/**
 * `rd` when it is exactly the continuation of an authorization request at an
 * issuer of `issuerOrigin`: that origin, an issuer's authorization endpoint
 * (path-addressed or at the root), and no parameter but `client_id` and
 * `request_uri`. Anything else is null.
 */
export function authorizationContinuation(
  rd: unknown,
  issuerOrigin: string,
): string | null {
  if (typeof rd !== "string") return null;
  let url: URL;
  let expected: string;
  try {
    url = new URL(rd);
    expected = new URL(issuerOrigin).origin;
  } catch {
    return null;
  }
  if (url.origin !== expected || url.username || url.password || url.hash) {
    return null;
  }
  if (!AUTHORIZE_PATH.test(url.pathname)) return null;
  const names = [...url.searchParams.keys()].sort();
  if (
    names.length !== 2 ||
    names[0] !== "client_id" ||
    names[1] !== "request_uri"
  ) {
    return null;
  }
  if (!url.searchParams.get("request_uri")?.startsWith(REQUEST_URI_PREFIX)) {
    return null;
  }
  if (!url.searchParams.get("client_id")) return null;
  return url.toString();
}

/**
 * `rd` when the installation confirms it now: a page of its console (one
 * moved while the user signed in is no longer returned to), or the
 * continuation of a request at its issuer's own origin, where the page is
 * served at another, as an application's frontend serves it. Null for
 * anything else, and without asking for an authorization endpoint's address
 * that is no continuation. Rejects when the installation gave no answer.
 */
async function confirmedReturn(
  rd: unknown,
  confirm: (continuation: string) => Promise<unknown>,
): Promise<string | null> {
  if (typeof rd !== "string") return null;
  let url: URL;
  try {
    url = new URL(rd);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (AUTHORIZE_PATH.test(url.pathname) && !authorizationContinuation(rd, rd)) {
    return null;
  }
  try {
    await confirm(rd);
    return rd;
  } catch (e) {
    if (refusesTheContinuation(e)) return null;
    throw e;
  }
}

/**
 * Create a login success handler: back to the authorization request or the
 * console page the user signs in for, or into the app at `redirectTo`.
 *
 * @example
 * ```vue
 * <script setup>
 * import { useLoginSuccess } from "@structured-id/ui-core/profile";
 * const { onLoginSuccess } = useLoginSuccess("/account", { issuerOrigin });
 * </script>
 * <template>
 *   <SidLoginForm :login-fn="login" @success="onLoginSuccess" />
 * </template>
 * ```
 */
export function useLoginSuccess(
  redirectTo: string,
  options: LoginSuccessOptions = {},
) {
  const auth = useAuthStore();
  const router = useRouter();

  async function onLoginSuccess(result?: LoginSuccessResult) {
    if (result?.pending) {
      // Not signed in yet: the second factor completes the sign-in, and the
      // authorization request it waits for goes along with its issuer's
      // route, so the factor page reads the same issuer.
      await router.push({
        path: options.secondFactorPath ?? SECOND_FACTOR_PATH,
        query: signInEntryOf(router.currentRoute.value.query),
      });
      return;
    }
    // The browser may still notify the user who signed in here before.
    await dropForeignPush("sign-in");
    if (!(await returnToRequest())) {
      await router.push({
        path: options.returnPath ?? SIGN_IN_RETURN_PATH,
        query: signInEntryOf(router.currentRoute.value.query),
      });
    }
  }

  /**
   * Leave for where the completed sign-in was going. `false` when the
   * installation gave no answer about it: nothing was decided, and the same
   * read may be made again, the sign-in itself never repeated.
   */
  async function returnToRequest(): Promise<boolean> {
    const { rd } = router.currentRoute.value.query;
    let back: string | null = null;
    if (options.issuerOrigin) {
      try {
        back =
          authorizationContinuation(rd, options.issuerOrigin) ??
          (await confirmedReturn(rd, options.readContext ?? readSignInContext));
      } catch {
        return false;
      }
    }
    if (back) {
      (options.leaveTo ?? ((url: string) => window.location.assign(url)))(back);
      return true;
    }

    try {
      const userInfo = await checkBffSession();
      if (userInfo) {
        auth.setBffSession(userInfo);
      }
    } catch {
      // Non-critical — navigation will succeed, route guard will re-check session
    }

    await router.push(redirectTo);
    return true;
  }

  return { onLoginSuccess, returnToRequest };
}
