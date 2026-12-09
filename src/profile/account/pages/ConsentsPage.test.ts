// Disconnecting an app withdraws the access the user granted, so the page
// asks first and disconnects only on confirmation, then reads the list
// again. Bug prevented: an app disconnected on a cancelled confirmation.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  listConsents: vi.fn(),
  disconnectSite: vi.fn(),
  confirm: vi.fn(),
}));

vi.mock("../../index", () => ({
  ConsentManager: {
    name: "ConsentManager",
    props: ["consents", "loading", "error"],
    emits: ["disconnect"],
    template: "<button @click=\"$emit('disconnect', 'site-1')\" />",
  },
  listConsents: api.listConsents,
  disconnectSite: api.disconnectSite,
}));

vi.mock("../../../index", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

vi.mock("../config", () => ({
  useAccountDialogs: () => ({
    notify: vi.fn(),
    confirm: api.confirm,
    prompt: vi.fn(),
  }),
}));

import ConsentsPage from "./ConsentsPage.vue";

async function disconnect() {
  const page = mount(ConsentsPage, {
    global: { stubs: { QPage: { template: "<div><slot /></div>" } } },
  });
  await flushPromises();
  await page.get("button").trigger("click");
  await flushPromises();
}

describe("ConsentsPage, disconnecting an app", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.listConsents.mockResolvedValue([]);
    api.disconnectSite.mockResolvedValue(undefined);
  });

  it("disconnects the app the user confirmed and reads the list again", async () => {
    api.confirm.mockResolvedValue(true);
    await disconnect();
    expect(api.confirm).toHaveBeenCalledTimes(1);
    expect(api.disconnectSite).toHaveBeenCalledWith("site-1");
    expect(api.listConsents).toHaveBeenCalledTimes(2);
  });

  it("keeps the app connected when the user cancels", async () => {
    api.confirm.mockResolvedValue(false);
    await disconnect();
    expect(api.disconnectSite).not.toHaveBeenCalled();
    expect(api.listConsents).toHaveBeenCalledTimes(1);
  });
});
