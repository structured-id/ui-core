import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  query: {} as Record<string, unknown>,
  verifyPasswordReset: vi.fn(),
  prewarm: vi.fn(),
  resetPassword: vi.fn(),
  onLoginSuccess: vi.fn(),
  push: vi.fn(),
  replace: vi.fn(),
}));

vi.mock("vue-router", () => ({
  useRoute: () => ({ path: "/account/reset/new", query: api.query }),
  useRouter: () => ({ push: api.push, replace: api.replace }),
}));
vi.mock("@structured-id/ids", () => ({
  ResetSessionId: { parse: (s: string) => s },
}));
vi.mock("../../index", () => ({
  verifyPasswordReset: api.verifyPasswordReset,
  useLoginSuccess: () => ({ onLoginSuccess: api.onLoginSuccess }),
}));
vi.mock("../../../index", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));
vi.mock("../config", () => ({
  useAccountAuth: () => ({
    resetPassword: api.resetPassword,
    prewarm: api.prewarm,
  }),
}));

import ResetNewPage from "./ResetNewPage.vue";

const passthrough = { template: "<div><slot /><slot name='action' /></div>" };

function mountPage() {
  return mount(ResetNewPage, {
    global: {
      stubs: {
        CeremonyFrame: passthrough,
        QBanner: passthrough,
        QCard: passthrough,
        QCardSection: passthrough,
        QForm: {
          name: "QForm",
          emits: ["submit"],
          template: "<form><slot /></form>",
        },
        QInput: true,
        QSkeleton: true,
        QLinearProgress: true,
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

describe("ResetNewPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.query = { session: "reset", token: "secret" };
  });

  // Regression: the page spent the single-use reset link as soon as it
  // loaded, so a browser prerender or a mail scanner that runs the page's
  // script consumed it before the user did. Opening the link only shows the
  // page, and its token leaves the address bar (history, Referer).
  it("does not use the link when the page opens", async () => {
    mountPage();
    await flushPromises();
    expect(api.verifyPasswordReset).not.toHaveBeenCalled();
    expect(api.replace).toHaveBeenCalledWith({ path: "/account/reset/new" });
  });

  // The user's own action uses the link and offers the new password form.
  it("asks for the new password once the user continues", async () => {
    api.verifyPasswordReset.mockResolvedValue({ history: {} });
    const w = mountPage();
    await flushPromises();

    await continueButton(w)!.trigger("click");
    await flushPromises();

    expect(api.verifyPasswordReset).toHaveBeenCalledWith("reset", "secret");
    expect(w.text()).toContain("Choose a new password");
  });

  /** The page after the user replaced the password, answered with `done`. */
  async function replaced(done: object) {
    api.verifyPasswordReset.mockResolvedValue({ history: {} });
    api.resetPassword.mockResolvedValue(done);
    const w = mountPage();
    await flushPromises();
    await continueButton(w)!.trigger("click");
    await flushPromises();
    w.findComponent({ name: "QForm" }).vm.$emit("submit");
    await flushPromises();
    return w;
  }

  // A reset asked for from an application offers the way back to it. Bug
  // prevented: the user left in the installation's account, with no link to
  // where the reset began.
  it("offers the return to the application the reset was asked from", async () => {
    const returnUrl = "https://app.example.net/welcome";
    const w = await replaced({ returnUrl });
    expect(w.text()).toContain("Your password is changed");
    expect(w.find('[data-test="return"]').attributes("href")).toBe(returnUrl);
    expect(api.push).not.toHaveBeenCalled();

    await w
      .findAll("button")
      .find((b) => b.text() === "Sign in")!
      .trigger("click");
    expect(api.push).toHaveBeenCalledWith("/account/login");
  });

  it("goes on to sign-in when no application waits", async () => {
    await replaced({});
    expect(api.push).toHaveBeenCalledWith("/account/login");
  });

  // A refused link says so and offers a new one.
  it("says so when the link is refused", async () => {
    api.verifyPasswordReset.mockRejectedValue(new Error("spent"));
    const w = mountPage();
    await flushPromises();

    await continueButton(w)!.trigger("click");
    await flushPromises();

    expect(w.text()).toContain("This reset link cannot be used");
  });

  // A link without its parts is refused without a call.
  it("refuses an incomplete link without using it", async () => {
    api.query = { token: "secret" };
    const w = mountPage();
    await flushPromises();

    expect(w.text()).toContain("This reset link is incomplete");
    expect(continueButton(w)).toBeUndefined();
    expect(api.verifyPasswordReset).not.toHaveBeenCalled();
  });
});
