import { beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@protobuf-ts/runtime-rpc";

const mocks = vi.hoisted(() => ({
  getBrowserSession: vi.fn(),
  endBrowserSession: vi.fn(),
}));

vi.mock("@structured-id/proto/sid/v1/authn/auth.client", () => ({
  AuthServiceClient: class {
    getBrowserSession = mocks.getBrowserSession;
    endBrowserSession = mocks.endBrowserSession;
  },
}));

import {
  checkInstallationSession,
  endInstallationSession,
  initInstallationSession,
  installationAccountUrl,
  installationSignInUrl,
  installationTransport,
} from "./useInstallationSession";

describe("installation session", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    initInstallationSession("https://sid.example.com/");
  });

  // The session read answers whether one is signed in and whether it
  // administers; its expiry is a date.
  it("reads the session", async () => {
    mocks.getBrowserSession.mockResolvedValueOnce({
      response: {
        csrfToken: "t",
        administrator: true,
        expiresAt: { seconds: 1_900_000_000n, nanos: 0 },
      },
    });
    await expect(checkInstallationSession()).resolves.toEqual({
      administrator: true,
      expiresAt: new Date(1_900_000_000_000),
    });
  });

  // Signed out is null; an outage is thrown, never read as signed out.
  it("tells signed out from an outage", async () => {
    mocks.getBrowserSession.mockRejectedValueOnce(
      new RpcError("no session", "UNAUTHENTICATED"),
    );
    await expect(checkInstallationSession()).resolves.toBeNull();
    mocks.getBrowserSession.mockRejectedValueOnce(
      new RpcError("down", "UNAVAILABLE"),
    );
    await expect(checkInstallationSession()).rejects.toBeInstanceOf(RpcError);
  });

  // Signing out ends the session server-side; a session already gone is
  // signed out too; an outage is thrown, so the console never shows itself
  // signed out while the session lives on. Bug prevented: a Sign out that
  // only cleared the page's state, leaving the session to sign the user
  // straight back in.
  it("signs out by ending the session", async () => {
    mocks.endBrowserSession.mockResolvedValueOnce({ response: {} });
    await expect(endInstallationSession()).resolves.toBeUndefined();
    expect(mocks.endBrowserSession).toHaveBeenCalledTimes(1);
    mocks.endBrowserSession.mockRejectedValueOnce(
      new RpcError("no session", "UNAUTHENTICATED"),
    );
    await expect(endInstallationSession()).resolves.toBeUndefined();
    mocks.endBrowserSession.mockRejectedValueOnce(
      new RpcError("down", "UNAVAILABLE"),
    );
    await expect(endInstallationSession()).rejects.toBeInstanceOf(RpcError);
  });

  // An installation on its own URL signs in at its sign-in page, returning to
  // the console page the user opened, on its own host or a relocated
  // console's; the account link has no doubled slash. Bug prevented: the
  // opened page dropped, so an administrator who signed in for the console
  // ended in their account.
  it("signs in at the installation's own page and returns to the console", () => {
    for (const page of [
      "https://sid.example.com/admin/users?tab=roles",
      "https://admin.example.com/users",
    ]) {
      const signIn = new URL(installationSignInUrl(page)!);
      expect(`${signIn.origin}${signIn.pathname}`).toBe(
        "https://sid.example.com/account/login",
      );
      expect([...signIn.searchParams]).toEqual([["rd", page]]);
    }
    expect(installationAccountUrl()).toBe("https://sid.example.com/account/");
    expect(installationTransport()).toBeDefined();
  });

  // A site reached through its issuer path signs in at the start its host
  // names, returning to the page the user opened, the start's own query
  // kept; it has no account pages to link. Bug prevented: a hosted console
  // sending its signed-out user to account pages the site does not have.
  it("signs in at the start the host names", () => {
    const site = "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b";
    initInstallationSession(site, `${site}/auth/federation/start`);
    const page = `${site}/admin/applications?tab=oidc`;
    const start = new URL(installationSignInUrl(page)!);
    expect(`${start.origin}${start.pathname}`).toBe(
      `${site}/auth/federation/start`,
    );
    expect(start.searchParams.get("rd")).toBe(page);
    expect(installationAccountUrl()).toBeNull();

    initInstallationSession(
      site,
      "https://sid.example.com/account/login?federated=1",
    );
    const offered = new URL(installationSignInUrl(page)!);
    expect(offered.searchParams.get("federated")).toBe("1");
    expect(offered.searchParams.get("rd")).toBe(page);
  });

  // A host offering no sign-in now names none: never the account pages the
  // site does not have. Bug prevented: a signed-out user sent to a missing
  // /account/ while the site's sign-in is unavailable.
  it("names no sign-in when the host offers none", () => {
    const site = "https://sid.example.com/i/c33049901234268c3b5523658a5fb92b";
    initInstallationSession(site, null);
    expect(installationSignInUrl(`${site}/admin/`)).toBeNull();
    expect(installationAccountUrl()).toBeNull();
  });
});
