// The Community account application is the shared account pages and
// nothing of its own: it routes the common pages with no edition page, its
// ceremonies run on the public password client and its dialogs are Quasar's.
// Bug prevented: an edition's pages, or a password client the Community
// delivery does not ship, ending up in the Community build.
import { beforeEach, describe, expect, it, vi } from "vitest";

const account = vi.hoisted(() => ({
  accountRoutes: vi.fn(() => []),
  accountHistory: vi.fn(() => ({})),
  startAccountSurfaces: vi.fn(),
  configureAccount: vi.fn(),
  quasarAccountDialogs: vi.fn(() => "quasar dialogs"),
}));
const loadZkppClient = vi.hoisted(() => vi.fn());
const createRouter = vi.hoisted(() => vi.fn(() => ({})));
const quasar = vi.hoisted(() => ({
  Notify: { create: vi.fn() },
  Dialog: { create: vi.fn() },
}));

vi.mock("#q-app", () => ({
  defineBoot: (fn: unknown) => fn,
  defineRouter: (fn: unknown) => fn,
}));
vi.mock("vue-router", () => ({ createRouter }));
vi.mock("quasar", () => quasar);
vi.mock("@structured-id/ui-core", () => ({ reloadOnStaleChunk: vi.fn() }));
vi.mock("@structured-id/ui-core/profile/account", () => account);
vi.mock("@structured-id/opaque", () => ({ loadZkppClient }));

import router from "./router";
import grpc from "./boot/grpc";

describe("the Community account delivery", () => {
  beforeEach(() => vi.clearAllMocks());

  it("routes the common account pages and no page of its own", () => {
    (router as unknown as () => unknown)();
    expect(account.accountRoutes).toHaveBeenCalledWith();
    expect(createRouter).toHaveBeenCalledWith(
      expect.objectContaining({ routes: [] }),
    );
  });

  it("runs the ceremonies on the public password client and Quasar's dialogs", () => {
    (grpc as unknown as () => void)();
    expect(account.startAccountSurfaces).toHaveBeenCalledWith();
    expect(account.quasarAccountDialogs).toHaveBeenCalledWith({
      notify: quasar.Notify.create,
      dialog: quasar.Dialog.create,
    });
    const { passwordClient, dialogs } = account.configureAccount.mock
      .calls[0][0] as { passwordClient: () => unknown; dialogs: unknown };
    expect(dialogs).toBe("quasar dialogs");
    expect(loadZkppClient).not.toHaveBeenCalled();
    passwordClient();
    expect(loadZkppClient).toHaveBeenCalledTimes(1);
  });
});
