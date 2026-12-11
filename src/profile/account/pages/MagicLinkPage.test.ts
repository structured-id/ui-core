import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  query: {} as Record<string, unknown>,
  verifyMagicLink: vi.fn(),
  onLoginSuccess: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("vue-router", () => ({
  useRoute: () => ({ path: "/account/verify", query: api.query }),
  useRouter: () => ({ replace: api.replace }),
}));
vi.mock("@structured-id/ids", () => ({
  MagicLinkId: { parse: (s: string) => s },
}));
vi.mock("../../index", () => ({
  verifyMagicLink: api.verifyMagicLink,
  useLoginSuccess: () => ({ onLoginSuccess: api.onLoginSuccess }),
}));
vi.mock("../../../index", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

import MagicLinkPage from "./MagicLinkPage.vue";

const passthrough = { template: "<div><slot /><slot name='action' /></div>" };

function mountPage() {
  return mount(MagicLinkPage, {
    global: {
      stubs: {
        CeremonyFrame: passthrough,
        QBanner: passthrough,
        QCard: passthrough,
        QCardSection: passthrough,
        QBtn: {
          props: ["label"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
}

function continueButton(w: ReturnType<typeof mountPage>) {
  return w.findAll("button").find((b) => b.text() === "Continue");
}

describe("MagicLinkPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.query = { session: "link", token: "secret" };
  });

  // Regression: the page spent the single-use link as soon as it loaded, so a
  // browser prerender or a mail scanner that runs the page's script consumed
  // it before the user did. Opening the link only shows the page, and its
  // token leaves the address bar (history, Referer).
  it("does not use the link when the page opens", async () => {
    mountPage();
    await flushPromises();
    expect(api.verifyMagicLink).not.toHaveBeenCalled();
    expect(api.replace).toHaveBeenCalledWith({ path: "/account/verify" });
  });

  // The user's own action uses the link and continues the sign-in.
  it("signs in when the user continues", async () => {
    api.verifyMagicLink.mockResolvedValue({ sessionId: "s" });
    const w = mountPage();
    await flushPromises();

    await continueButton(w)!.trigger("click");
    await flushPromises();

    expect(api.verifyMagicLink).toHaveBeenCalledWith("link", "secret");
    expect(api.onLoginSuccess).toHaveBeenCalledWith({ sessionId: "s" });
  });

  // A refused link says so and offers the sign-in page.
  it("says so when the link is refused", async () => {
    api.verifyMagicLink.mockRejectedValue(new Error("spent"));
    const w = mountPage();
    await flushPromises();

    await continueButton(w)!.trigger("click");
    await flushPromises();

    expect(w.text()).toContain("This sign-in link cannot be used");
    expect(api.onLoginSuccess).not.toHaveBeenCalled();
  });

  // A link without its parts is refused without a call.
  it("refuses an incomplete link without using it", async () => {
    api.query = { session: "link" };
    const w = mountPage();
    await flushPromises();

    expect(w.text()).toContain("This sign-in link is incomplete");
    expect(continueButton(w)).toBeUndefined();
    expect(api.verifyMagicLink).not.toHaveBeenCalled();
  });
});
