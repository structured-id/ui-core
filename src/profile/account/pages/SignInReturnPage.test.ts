import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const page = vi.hoisted(() => ({ returnToRequest: vi.fn() }));

vi.mock("../../index", () => ({
  useLoginSuccess: () => ({ returnToRequest: page.returnToRequest }),
}));

import SignInReturnPage from "./SignInReturnPage.vue";

const slot = { template: "<div><slot /></div>" };

function shown() {
  return mount(SignInReturnPage, {
    global: {
      stubs: {
        CeremonyFrame: slot,
        QCard: slot,
        QCardSection: slot,
        QBtn: {
          name: "QBtn",
          props: ["label", "loading"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
}

describe("SignInReturnPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // What is tested: the page asks once when it opens, says the sign-in
  // stands when nobody answered, and asks again only on the user's retry.
  // Bug prevented: a user signing in a second time for a request that only
  // could not be read, or a page asking an overloaded issuer in a loop.
  it("repeats only the read, on the user's retry", async () => {
    page.returnToRequest
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const w = shown();
    const retry = () => w.findComponent({ name: "QBtn" });
    expect(retry().props("loading")).toBe(true);
    await flushPromises();
    expect(page.returnToRequest).toHaveBeenCalledOnce();
    expect(retry().props("loading")).toBe(false);
    expect(w.text()).toContain("You do not need to sign in again");

    await w.find('[data-test="return-retry"]').trigger("click");
    await flushPromises();
    expect(page.returnToRequest).toHaveBeenCalledTimes(2);
    expect(w.text()).toContain("Returning to the page you came from");
  });
});
