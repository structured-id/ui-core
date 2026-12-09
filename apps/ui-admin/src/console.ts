import type { Router } from "vue-router";
import {
  checkInstallationSession,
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
  /** The sign-in start of a site reached through its issuer path. */
  signInUrl?: string;
}

/** `value` when it is a non-empty string. */
function text(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

/**
 * The console's configuration: the `installationUrl` its host's
 * `config.json` names (the console may sit on a sibling host or under a
 * hosted site's issuer path), else the page's own origin, and the sign-in
 * start it names, if any.
 */
async function consoleConfig(): Promise<ConsoleConfig> {
  try {
    const answer = await fetch(`${consoleBase()}config.json`, {
      credentials: "same-origin",
    });
    if (answer.ok) {
      const config: unknown = await answer.json();
      const named =
        typeof config === "object" && config !== null
          ? (config as Record<string, unknown>)
          : {};
      const installationUrl = text(named.installationUrl);
      if (installationUrl) {
        return { installationUrl, signInUrl: text(named.signInUrl) };
      }
    }
  } catch {
    // An unreadable configuration leaves the page's own origin.
  }
  return { installationUrl: window.location.origin };
}

/**
 * Point the console at its installation: every API call goes to the
 * installation's `/api` in its own browser session, with the session's
 * CSRF token. Call before reading the session.
 */
export async function setupConsoleTransports(): Promise<void> {
  const config = await consoleConfig();
  initInstallationSession(config.installationUrl, config.signInUrl);
  useApiTransport(installationTransport());
}

/**
 * Read the installation session and guard `router`: a page that needs a
 * session, without one, sends the user to the installation's sign-in,
 * naming that page to come back to. The console keeps no token itself; the
 * installation's API decides each call by the session's current authority.
 */
export async function guardConsole(router: Router): Promise<void> {
  const auth = useAuthStore();
  try {
    if (await checkInstallationSession()) auth.setInstallationSession();
  } catch {
    // Unreachable installation: the guard below sends the user to sign in.
  }
  router.beforeEach((to, _from, next) => {
    if (to.meta.public || to.name === "not-found" || auth.isAuthenticated) {
      next();
      return;
    }
    const page = new URL(router.resolve(to).href, window.location.origin);
    window.location.assign(installationSignInUrl(page.toString()));
  });
}
