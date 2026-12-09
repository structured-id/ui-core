import type { Router } from "vue-router";
import {
  checkInstallationSession,
  initGrpc,
  initInstallationSession,
  installationSignInUrl,
  installationTransport,
  useApiTransport,
  useAuthStore,
} from "@structured-id/ui-core";
import { consoleBase } from "#admin/base";

/** What the console's host names in its `config.json`. */
interface ConsoleConfig {
  /** The installation the console administers. */
  installationUrl: string;
  /**
   * The sign-in start of a site reached through its issuer path, or `null`
   * when that host offers none now; left out, the installation's account
   * pages sign in.
   */
  signInUrl?: string | null;
}

/** `value` when it is a non-empty string. */
function text(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/**
 * The console's configuration as its host serves it in `config.json`: the
 * installation it administers (the console may sit on a sibling host or
 * under a hosted site's issuer path) and how a signed-out user signs in.
 * Null when it cannot be read or names no installation: the page's own
 * origin is never assumed, since on a shared host it is no site's.
 */
async function consoleConfig(): Promise<ConsoleConfig | null> {
  try {
    const answer = await fetch(`${consoleBase()}config.json`, {
      credentials: "same-origin",
    });
    if (!answer.ok) return null;
    const config: unknown = await answer.json();
    if (typeof config !== "object" || config === null) return null;
    const named = config as Record<string, unknown>;
    const installationUrl = text(named.installationUrl);
    if (!installationUrl) return null;
    if (!("signInUrl" in named)) return { installationUrl };
    return {
      installationUrl,
      signInUrl: named.signInUrl === null ? null : text(named.signInUrl),
    };
  } catch {
    return null;
  }
}

/** Whether the console could not be set up or read its session now. */
let unavailable = false;

/** The handle of the issuer the console administers; "" for a root one. */
let issuerHandle = "";

/**
 * The handle of the issuer the console's installation is addressed by: the
 * segment after `/i/` of a site reached through its issuer path, empty for
 * an installation's root-addressed base issuer.
 */
export function consoleIssuerHandle(): string {
  return issuerHandle;
}

/** The issuer handle of `installationUrl`, empty for a root address. */
function handleOf(installationUrl: string): string {
  const [first, handle] = new URL(installationUrl).pathname
    .split("/")
    .filter(Boolean);
  return first === "i" && handle ? handle : "";
}

/**
 * Point the console at its installation: every API call goes to the
 * installation's `/api` in its own browser session, with the session's
 * CSRF token. The installation's sign-in surface at the same `/api` carries
 * the steps that act in a context of their own rather than the session (the
 * first password of the installation's local Work, admitted by its
 * enrollment context's CSRF token). Call before reading the session.
 * Without a usable configuration nothing is set up and the console shows
 * itself unavailable.
 */
export async function setupConsoleTransports(): Promise<void> {
  const config = await consoleConfig();
  unavailable = config === null;
  if (config === null) return;
  initInstallationSession(config.installationUrl, config.signInUrl);
  useApiTransport(installationTransport());
  issuerHandle = handleOf(config.installationUrl);
  initGrpc({ baseUrl: `${config.installationUrl.replace(/\/+$/, "")}/api` });
}

/**
 * Read the installation session and guard `router`: a page that needs a
 * session, without one, sends the user to the installation's sign-in,
 * naming that page to come back to, or says that none is offered now. A
 * console that could not be set up, or could not read the session, shows
 * itself unavailable and starts no sign-in. The console keeps no token
 * itself; the installation's API decides each call by the session's
 * current authority.
 */
export async function guardConsole(router: Router): Promise<void> {
  const auth = useAuthStore();
  if (!unavailable) {
    try {
      if (await checkInstallationSession()) auth.setInstallationSession();
    } catch {
      // Not a signed-out user: the installation could not answer.
      unavailable = true;
    }
  }
  router.beforeEach((to) => {
    // The page opened, kept for trying again.
    const from = { from: to.fullPath };
    // The pages that act with the installation (signing in again) wait for
    // it like every console page.
    const acting = to.name === "signed-out" || to.name === "console-no-sign-in";
    if (unavailable && acting) {
      return { name: "console-unavailable", query: from };
    }
    if (to.meta.public || to.name === "not-found") return true;
    if (unavailable) return { name: "console-unavailable", query: from };
    if (auth.isAuthenticated) return true;
    const page = new URL(router.resolve(to).href, window.location.origin);
    const signIn = installationSignInUrl(page.toString());
    if (signIn === null) return { name: "console-no-sign-in", query: from };
    window.location.assign(signIn);
    return false;
  });
}

/**
 * The absolute address to load when trying again: the console page `from`
 * names (query kept), else the console's start page. The address is
 * checked as the browser normalizes it (dot segments, encoded ones
 * included), and that very checked URL is what is loaded: another origin,
 * or a path out of the console's mount (another site's console on the same
 * host), opens the start page.
 */
export function retryPage(router: Router, from: unknown): string {
  const start = new URL(router.resolve("/").href, window.location.origin);
  // A network-path reference (`//host/...`) is no console page.
  if (
    typeof from !== "string" ||
    !from.startsWith("/") ||
    from.startsWith("//")
  ) {
    return start.toString();
  }
  let page: URL;
  try {
    page = new URL(router.resolve(from).href, window.location.origin);
  } catch {
    return start.toString();
  }
  const inside =
    page.origin === start.origin && page.pathname.startsWith(start.pathname);
  return inside ? page.toString() : start.toString();
}
