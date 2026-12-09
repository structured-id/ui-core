import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({ loadZkppClient: vi.fn() }));
vi.mock("@structured-id/opaque", () => ({
  loadZkppClient: mocks.loadZkppClient,
}));

describe("passwordClient", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  // A console that sets no client runs the public TypeScript client.
  it("loads the public client by default", async () => {
    const publicClient = { kind: "public" };
    mocks.loadZkppClient.mockResolvedValueOnce(publicClient);
    const { loadPasswordClient } = await import("./passwordClient");

    expect(await loadPasswordClient()).toBe(publicClient);
  });

  // An extended console's client replaces the public one for every later
  // ceremony, the public one never loading. Bug prevented: a licensed
  // console's kernel ignored because a page loaded the public client itself.
  it("loads the client an extended console set", async () => {
    const kernel = { kind: "kernel" };
    const { loadPasswordClient, setPasswordClient } =
      await import("./passwordClient");
    setPasswordClient(() => Promise.resolve(kernel as never));

    expect(await loadPasswordClient()).toBe(kernel);
    expect(mocks.loadZkppClient).not.toHaveBeenCalled();
  });
});
