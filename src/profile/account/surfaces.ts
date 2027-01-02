import { createWebHistory, type Router, type RouterHistory } from "vue-router";
import {
  checkBffSession,
  initAccountApi,
  initBff,
  initGrpc,
  startBffLogin,
  useAuthStore,
} from "../../index";

/** The account pages' mount under the installation's path. */
const ACCOUNT = "/account";

/**
 * The installation's path on the page's origin, as the UI host serving the
 * pages names their mount in the shell's `<base href>`: empty for an
 * installation at the origin's root (`/account/`), its issuer path for one
 * reached through it on a shared host (`/i/<handle>/account/`). A shell
 * without one leaves the page's own address, which is any page under the
 * mount, or the mount itself without its final slash.
 */
export function accountSitePrefix(baseUri: string = document.baseURI): string {
  const path = new URL(baseUri).pathname;
  const at = `${path}/`.lastIndexOf(`${ACCOUNT}/`);
  return at > 0 ? path.slice(0, at) : "";
}

/** The account pages' mount on the page's origin, the same from every page. */
export function accountMount(): URL {
  return new URL(`${accountSitePrefix()}${ACCOUNT}/`, window.location.origin);
}

/**
 * Two surfaces on the page's own origin, under the installation's path:
 * - its sign-in surface at `<prefix>/api`, where the ceremonies run and the
 *   issuer's session cookie lives;
 * - the account pages' browser adapter and API under their own mount
 *   (`<prefix>/account/api`), which hold the account session and add its
 *   bearer; the page sends its cookie and the session's CSRF token.
 */
export function startAccountSurfaces(
  prefix: string = accountSitePrefix(),
): void {
  initGrpc({ baseUrl: `${window.location.origin}${prefix}/api` });
  initBff(`${prefix}${ACCOUNT}`);
  initAccountApi({ baseUrl: `${prefix}${ACCOUNT}/api` });
}

/**
 * The router history of the account pages: the routes name their paths from
 * `/account`, under the installation's path, never under the shell's
 * `<base href>` itself, which the history would read when given no base.
 */
export function accountHistory(
  prefix: string = accountSitePrefix(),
): RouterHistory {
  return createWebHistory(prefix || "/");
}

/**
 * Reads the account session at start. A self-service page without one
 * starts sign-in through the account adapter and comes back to the same
 * page; the ceremony pages need no account session.
 */
export async function guardAccountSession(router: Router): Promise<void> {
  const auth = useAuthStore();
  try {
    const userInfo = await checkBffSession();
    if (userInfo) auth.setBffSession(userInfo);
  } catch {
    // Unreachable adapter: a self-service page starts sign-in below.
  }
  router.beforeEach((to, _from, next) => {
    if (to.matched.some((r) => r.meta.public) || auth.isAuthenticated) {
      next();
      return;
    }
    // The page's path on the origin, the installation's path included: the
    // route's own path starts at `/account`.
    startBffLogin(undefined, router.resolve(to.fullPath).href);
  });
}
