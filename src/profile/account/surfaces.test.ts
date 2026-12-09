import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRouter } from "vue-router";
import { flushPromises } from "@vue/test-utils";

const index = vi.hoisted(() => ({
  checkBffSession: vi.fn(),
  startBffLogin: vi.fn(),
  auth: { isAuthenticated: false, setBffSession: vi.fn() },
}));

vi.mock("../../index", () => ({
  checkBffSession: index.checkBffSession,
  startBffLogin: index.startBffLogin,
  initAccountApi: vi.fn(),
  initBff: vi.fn(),
  initGrpc: vi.fn(),
  useAuthStore: () => index.auth,
}));

import { accountHistory, guardAccountSession } from "./surfaces";

const page = { template: "<div />" };

async function openSignedOut(prefix: string, path: string) {
  const router = createRouter({
    history: accountHistory(prefix),
    routes: [
      { path: "/account/login", component: page, meta: { public: true } },
      { path: "/account/security", component: page },
    ],
  });
  await guardAccountSession(router);
  // A sign-in leaves the page, so that navigation never settles: only the
  // guard's run is awaited.
  void router.push(path);
  await flushPromises();
}

describe("the account session guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    index.checkBffSession.mockResolvedValue(null);
  });

  // What is tested: a signed-out visit to a self-service page signs in and
  // returns to that page under the installation's path. Bug prevented: a
  // site on a shared host returning to the host's /account/security, outside
  // its own installation, after sign-in.
  it("returns to the page under the installation's path", async () => {
    await openSignedOut("/i/0123abcd", "/account/security?tab=keys");
    expect(index.startBffLogin).toHaveBeenCalledWith(
      undefined,
      "/i/0123abcd/account/security?tab=keys",
    );
  });

  it("returns to the page of an installation at the origin's root", async () => {
    await openSignedOut("", "/account/security");
    expect(index.startBffLogin).toHaveBeenCalledWith(
      undefined,
      "/account/security",
    );
  });

  it("lets a ceremony page open without an account session", async () => {
    await openSignedOut("/i/0123abcd", "/account/login");
    expect(index.startBffLogin).not.toHaveBeenCalled();
  });
});
