// The Community account application is the shared account pages and
// nothing of its own: it routes the common pages with no edition page, and
// its ceremonies run on the public password client. Bug prevented: an
// edition's pages, or a password client the Community delivery does not
// ship, ending up in the Community build.
import { beforeEach, describe, expect, it, vi } from "vitest";

const profile = vi.hoisted(() => ({
  accountRoutes: vi.fn(() => []),
  accountHistory: vi.fn(() => ({})),
  startAccountSurfaces: vi.fn(),
  configureAccountAuth: vi.fn(),
}));
const loadZkppClient = vi.hoisted(() => vi.fn());
const createRouter = vi.hoisted(() => vi.fn(() => ({})));

vi.mock("#q-app", () => ({
  defineBoot: (fn: unknown) => fn,
  defineRouter: (fn: unknown) => fn,
}));
vi.mock("vue-router", () => ({ createRouter }));
vi.mock("@structured-id/ui-core", () => ({ reloadOnStaleChunk: vi.fn() }));
vi.mock("@structured-id/ui-core/profile", () => profile);
vi.mock("@structured-id/opaque", () => ({ loadZkppClient }));

import router from "./router";
import grpc from "./boot/grpc";

describe("the Community account delivery", () => {
  beforeEach(() => vi.clearAllMocks());

  it("routes the common account pages and no page of its own", () => {
    (router as unknown as () => unknown)();
    expect(profile.accountRoutes).toHaveBeenCalledWith();
    expect(createRouter).toHaveBeenCalledWith(
      expect.objectContaining({ routes: [] }),
    );
  });

  it("runs the ceremonies on the public password client", () => {
    (grpc as unknown as () => void)();
    expect(profile.startAccountSurfaces).toHaveBeenCalledWith();
    const load = profile.configureAccountAuth.mock.calls[0][0] as () => unknown;
    expect(loadZkppClient).not.toHaveBeenCalled();
    load();
    expect(loadZkppClient).toHaveBeenCalledTimes(1);
  });
});
