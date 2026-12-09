import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory, createRouter } from "vue-router";
import { RpcError } from "@protobuf-ts/runtime-rpc";

const mocks = vi.hoisted(() => ({
  checkInstallationSession: vi.fn(),
  initInstallationSession: vi.fn(),
  initGrpc: vi.fn(),
  useApiTransport: vi.fn(),
  installationTransport: vi.fn(() => ({ name: "installation" })),
  installationSignInUrl: vi.fn<(page: string) => string | null>(
    () => "https://sid.example.com/account/",
  ),
  auth: { isAuthenticated: false, setInstallationSession: vi.fn() },
}));

vi.mock("@structured-id/ui-core", () => ({
  checkInstallationSession: mocks.checkInstallationSession,
  initGrpc: mocks.initGrpc,
  initInstallationSession: mocks.initInstallationSession,
  installationSignInUrl: mocks.installationSignInUrl,
  installationTransport: mocks.installationTransport,
  useApiTransport: mocks.useApiTransport,
  useAuthStore: () => mocks.auth,
}));

import {
  consoleIssuerHandle,
  guardConsole,
  retryPage,
  setupConsoleTransports,
} from "./console";

const blank = { render: () => null };
const router = () =>
  createRouter({
    history: createMemoryHistory("/admin/"),
    routes: [
      { path: "/users", component: blank },
      {
        path: "/unavailable",
        name: "console-unavailable",
        component: blank,
        meta: { public: true },
      },
      {
        path: "/no-sign-in",
        name: "console-no-sign-in",
        component: blank,
        meta: { public: true },
      },
    ],
  });

/** The console's `config.json` answering `config`. */
function configured(config: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, json: async () => config }),
  );
}

/** Where the guard of `r` takes a navigation to /users. */
async function opened(r: ReturnType<typeof router>): Promise<string> {
  await r.push("/users").catch(() => undefined);
  return r.currentRoute.value.path;
}

describe("trying again", () => {
  // The unavailable page keeps the console page the user opened, query
  // included, and trying again opens it under the console's mount. Bug
  // prevented: "Try again" after an outage landing on the start page
  // instead of the page the administrator was opening.
  it("returns to the page the user opened", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await setupConsoleTransports();
    const r = router();
    await guardConsole(r);
    await r.push("/users?tab=keys").catch(() => undefined);
    expect(r.currentRoute.value.path).toBe("/unavailable");
    const from = r.currentRoute.value.query.from;
    expect(from).toBe("/users?tab=keys");
    expect(retryPage(r, from)).toBe(
      `${window.location.origin}/admin/users?tab=keys`,
    );
    vi.unstubAllGlobals();
  });

  // A public page that acts with the installation (signed out, no sign-in
  // offered) is not opened while the console is unavailable: it shows the
  // unavailable page instead. Bug prevented: a reloaded signed-out page
  // whose Sign in button throws because nothing was set up.
  it("keeps the signed-out page behind an unavailable console", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await setupConsoleTransports();
    const r = createRouter({
      history: createMemoryHistory("/admin/"),
      routes: [
        {
          path: "/signed-out",
          name: "signed-out",
          component: blank,
          meta: { public: true },
        },
        {
          path: "/unavailable",
          name: "console-unavailable",
          component: blank,
          meta: { public: true },
        },
      ],
    });
    await guardConsole(r);
    await r.push("/signed-out").catch(() => undefined);
    expect(r.currentRoute.value.path).toBe("/unavailable");
    vi.unstubAllGlobals();
  });

  // The address checked is the one the browser would load, normalized:
  // dot segments that climb out of the console's mount (to another site's
  // console on the same host) open this console's start page instead.
  it("keeps the normalized address under the console's mount", () => {
    const origin = window.location.origin;
    const r = router();
    for (const from of [
      "/../../i/00000000000000000000000000000000/admin/",
      "/%2e%2e/%2e%2e/i/00000000000000000000000000000000/admin/",
      "/users/../../other/",
    ]) {
      expect(retryPage(r, from), from).toBe(`${origin}/admin/`);
    }
    expect(retryPage(r, "/users/../users?tab=keys")).toBe(
      `${origin}/admin/users?tab=keys`,
    );
  });

  // A console at the root of its own host: the address loaded is the very
  // one checked, absolute, so a normalized path starting with two slashes
  // stays on this origin. Bug prevented: "/x/..//evil.example.com/y"
  // normalized to "//evil.example.com/y" and loaded as another host.
  it("loads the checked address at a root mount", () => {
    const origin = window.location.origin;
    const r = createRouter({
      history: createMemoryHistory("/"),
      routes: [{ path: "/users", component: blank }],
    });
    for (const from of ["/x/..//evil.example.com/y", "/users?tab=keys"]) {
      const loaded = new URL(retryPage(r, from));
      expect(loaded.origin, from).toBe(origin);
    }
    expect(retryPage(r, "/users?tab=keys")).toBe(`${origin}/users?tab=keys`);
  });

  // Only a page of this console: anything else, another origin included,
  // opens the console's start page.
  it("opens only a page of this console", () => {
    const r = router();
    for (const from of [
      undefined,
      "",
      "//evil.example.com/x",
      "https://evil.example.com/",
      ["/users"],
    ]) {
      expect(retryPage(r, from)).toBe(`${window.location.origin}/admin/`);
    }
  });
});

describe("console set-up", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    mocks.auth.isAuthenticated = false;
  });

  // The console's API calls go to the installation its host's config.json
  // names, which may sit on another host of the site than the console.
  it("calls the installation the console's configuration names", async () => {
    configured({ installationUrl: "https://sid.example.com" });
    await setupConsoleTransports();
    expect(mocks.initInstallationSession).toHaveBeenCalledWith(
      "https://sid.example.com",
      undefined,
    );
    expect(mocks.useApiTransport).toHaveBeenCalledWith({
      name: "installation",
    });
  });

  // The installation's sign-in surface sits at the same `/api` and carries
  // no session CSRF: the local Work's first password is admitted by its
  // enrollment context's own token. Bug prevented: the registration steps
  // sent through the session transport, whose session token replaced the
  // context's, so the first password was always refused.
  it("serves the installation's sign-in surface at its /api", async () => {
    const site = "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b/";
    configured({ installationUrl: site });
    await setupConsoleTransports();
    expect(mocks.initGrpc).toHaveBeenCalledWith({
      baseUrl: "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b/api",
    });
  });

  // The issuer the console administers is addressed by its handle on a
  // shared host and by none at an installation's root. Bug prevented: a
  // hosted console listing the root issuer's signing keys.
  it("names the issuer it administers", async () => {
    configured({
      installationUrl:
        "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b",
    });
    await setupConsoleTransports();
    expect(consoleIssuerHandle()).toBe("c33049901234268c3b5523658a5fb92b");
    configured({ installationUrl: "https://sid.example.com" });
    await setupConsoleTransports();
    expect(consoleIssuerHandle()).toBe("");
  });

  // A hosted site's console also learns the sign-in start its host names,
  // or that it offers none now (null).
  it("takes the sign-in start the configuration names", async () => {
    const site = "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b";
    configured({
      installationUrl: site,
      signInUrl: `${site}/auth/federation/start`,
    });
    await setupConsoleTransports();
    expect(mocks.initInstallationSession).toHaveBeenCalledWith(
      site,
      `${site}/auth/federation/start`,
    );
    configured({ installationUrl: site, signInUrl: null });
    await setupConsoleTransports();
    expect(mocks.initInstallationSession).toHaveBeenLastCalledWith(site, null);
  });

  // A configuration that cannot be read, or names no installation, sets up
  // nothing: no call with the session's cookie goes anywhere, the session is
  // not read, no sign-in starts, and every page shows the console as
  // unavailable, ready to try again. Bug prevented: a hosted console on a
  // shared host falling back to the page's origin, the shared root, and
  // calling its /api with the browser's session.
  it("is unavailable without its configuration", async () => {
    for (const fetched of [
      vi.fn().mockRejectedValue(new Error("offline")),
      vi.fn().mockResolvedValue({ ok: false, json: async () => ({}) }),
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => {
          throw new SyntaxError("not JSON");
        },
      }),
    ]) {
      vi.clearAllMocks();
      vi.stubGlobal("fetch", fetched);
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign });
      await setupConsoleTransports();
      expect(mocks.initInstallationSession).not.toHaveBeenCalled();
      expect(mocks.useApiTransport).not.toHaveBeenCalled();
      expect(mocks.initGrpc).not.toHaveBeenCalled();
      const r = router();
      await guardConsole(r);
      expect(await opened(r)).toBe("/unavailable");
      expect(mocks.checkInstallationSession).not.toHaveBeenCalled();
      expect(assign).not.toHaveBeenCalled();
    }
  });

  // A signed-in installation session admits the console with no second
  // sign-in.
  it("admits the installation's session", async () => {
    configured({ installationUrl: "https://sid.example.com" });
    await setupConsoleTransports();
    mocks.checkInstallationSession.mockResolvedValueOnce({
      administrator: true,
      expiresAt: null,
    });
    await guardConsole(router());
    expect(mocks.auth.setInstallationSession).toHaveBeenCalled();
  });

  // A session that cannot be read now is no signed-out user: the console
  // shows itself unavailable and starts no sign-in. Bug prevented: an outage
  // of the installation read as a missing session, sending the user to sign
  // in again.
  it("tells an outage from a signed-out user", async () => {
    configured({ installationUrl: "https://sid.example.com" });
    await setupConsoleTransports();
    mocks.checkInstallationSession.mockRejectedValueOnce(
      new RpcError("down", "UNAVAILABLE"),
    );
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const r = router();
    await guardConsole(r);
    expect(await opened(r)).toBe("/unavailable");
    expect(assign).not.toHaveBeenCalled();
  });

  // Signed out, a page that needs a session sends the user to the
  // installation's sign-in, naming that page to come back to. Bug
  // prevented: a deep link lost to the console's start page after signing
  // in.
  it("sends a signed-out user to the installation's sign-in", async () => {
    configured({ installationUrl: "https://sid.example.com" });
    await setupConsoleTransports();
    mocks.checkInstallationSession.mockResolvedValueOnce(null);
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const r = router();
    await guardConsole(r);
    void r.push("/users");
    await vi.waitFor(() => expect(assign).toHaveBeenCalled());
    expect(assign).toHaveBeenCalledWith("https://sid.example.com/account/");
    expect(mocks.installationSignInUrl).toHaveBeenCalledWith(
      `${window.location.origin}/admin/users`,
    );
    expect(mocks.auth.setInstallationSession).not.toHaveBeenCalled();
  });

  // Signed out where the host offers no sign-in now, the console says so and
  // sends the user nowhere.
  it("says when no sign-in is offered", async () => {
    configured({ installationUrl: "https://sid.example.com", signInUrl: null });
    await setupConsoleTransports();
    mocks.checkInstallationSession.mockResolvedValueOnce(null);
    mocks.installationSignInUrl.mockReturnValueOnce(null);
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const r = router();
    await guardConsole(r);
    expect(await opened(r)).toBe("/no-sign-in");
    expect(assign).not.toHaveBeenCalled();
  });
});
