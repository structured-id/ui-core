import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  getConsent: vi.fn(),
  getFlowState: vi.fn(),
  submitConsent: vi.fn(),
}));

// Wire enum values, as protobuf-ts generates them; hoisted with the mock.
const { SHARING, DECISION } = vi.hoisted(() => ({
  SHARING: { UNSPECIFIED: 0, NONE: 1, STATIC: 2, SUBSCRIBED: 3 },
  DECISION: { UNSPECIFIED: 0, APPROVE: 1, DENY: 2 },
}));

vi.mock("@structured-id/ui-core/profile", async () => {
  // The review reading and the claim names are the library's own.
  const consent = await vi.importActual<
    typeof import("../../../../src/profile/composables/useConsentApi")
  >("../../../../src/profile/composables/useConsentApi");
  return {
    ClaimSharing: SHARING,
    ConsentDecision: DECISION,
    AuthorizationStep: consent.AuthorizationStep,
    consentClaimLabel: consent.consentClaimLabel,
    consentReviewParts: consent.consentReviewParts,
    getConsent: api.getConsent,
    getFlowState: api.getFlowState,
    submitConsent: api.submitConsent,
  };
});

vi.mock("@structured-id/ui-core", () => ({
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

const query: Record<string, string> = {};
vi.mock("vue-router", () => ({ useRoute: () => ({ query }) }));

import ConsentPage from "./ConsentPage.vue";

const OPERATION = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e";

const REVIEW = {
  operationId: { value: new Uint8Array(16) },
  revision: 3n,
  csrfToken: new Uint8Array([1]),
  issuer: "https://sid.example.com",
  clientId: "app",
  clientName: "App",
  resource: "",
  scopes: ["openid"],
  identityDisplayName: "alice",
  claims: [
    // Required, only subscribed sharing allowed.
    {
      name: "email",
      level: 1,
      allowed: [SHARING.SUBSCRIBED],
      type: 0,
      value: "alice@sid.example.com",
    },
    // Optional, static allowed.
    {
      name: "phone",
      level: 2,
      allowed: [SHARING.NONE, SHARING.STATIC],
      type: 0,
      value: "+15550100",
    },
  ],
};

/** A claim the profile has no value for: only not sharing it is allowed. */
function missing(name: string, level: number) {
  return { name, level, allowed: [SHARING.NONE], type: 0 };
}

function allow(w: ReturnType<typeof mountPage>) {
  return w.findAll("button").find((b) => b.text() === "Allow")!;
}

const assign = vi.fn();

function mountPage() {
  return mount(ConsentPage, {
    global: {
      stubs: {
        CeremonyFrame: { template: "<div><slot /></div>" },
        QCard: { template: "<div><slot /></div>" },
        QCardSection: { template: "<div><slot /></div>" },
        QCardActions: { template: "<div><slot /></div>" },
        QList: { template: "<div><slot /></div>" },
        QItem: { template: "<div><slot /></div>" },
        QItemSection: { template: "<div><slot /></div>" },
        QItemLabel: { template: "<div><slot /></div>" },
        QChip: { template: "<span><slot /></span>" },
        QSkeleton: true,
        QBanner: { template: "<div class='banner'><slot /></div>" },
        QToggle: {
          props: ["modelValue", "disable"],
          emits: ["update:modelValue"],
          template:
            "<input type='checkbox' :checked='modelValue' :disabled='disable' @change=\"$emit('update:modelValue', $event.target.checked)\" />",
        },
        QBtn: {
          props: ["label", "disable"],
          emits: ["click"],
          template:
            "<button :disabled='disable' @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
}

describe("ConsentPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.operation = OPERATION;
    vi.stubGlobal("location", {
      origin: "https://sid.example.com",
      assign,
    });
  });

  // An approval sends one choice per reviewed claim: a shared claim with the
  // sharing it allows (static preferred), a declined optional one as none;
  // then the browser follows the issuer's continuation.
  it("approves with one choice per claim and continues", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockResolvedValue({
      step: 2,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    await w.findAll("input")[1].setValue(false);
    await w
      .findAll("button")
      .find((b) => b.text() === "Allow")!
      .trigger("click");
    await flushPromises();

    expect(api.submitConsent).toHaveBeenCalledWith(REVIEW, DECISION.APPROVE, [
      { name: "email", sharing: SHARING.SUBSCRIBED },
      { name: "phone", sharing: SHARING.NONE },
    ]);
    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=x",
    );
  });

  // A required claim cannot be switched off on the page.
  it("does not let a required claim be declined", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    const w = mountPage();
    await flushPromises();

    expect(w.findAll("input")[0].attributes("disabled")).toBeDefined();
  });

  // The continuation is the issuer's own endpoint; an address on another
  // origin is never followed.
  it("refuses to follow a continuation to another origin", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockResolvedValue({
      step: 3,
      continuationUri: "https://evil.example.org/x",
    });
    const w = mountPage();
    await flushPromises();

    await w
      .findAll("button")
      .find((b) => b.text() === "Deny")!
      .trigger("click");
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find(".banner").text()).toContain("elsewhere");
  });

  // A reload after the decision finds the operation decided: the page
  // continues where the issuer says instead of reviewing again.
  it("continues an operation already decided", async () => {
    api.getConsent.mockRejectedValue(new Error("FAILED_PRECONDITION"));
    api.getFlowState.mockResolvedValue({
      step: 2,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=y",
    });
    mountPage();
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=y",
    );
  });

  // The page shows what the application receives. A claim it asked for
  // that the profile has no value for is not a row with a dead switch: one
  // line names what will not be received, by a readable name. The decision
  // still carries an entry for it, as not shared.
  // Regression: an application asking for profile and email showed a user
  // with none of them six rows of raw claim names, each with a disabled
  // switch and no explanation.
  it("names what the application will not receive instead of listing empty rows", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [
        REVIEW.claims[0],
        missing("given_name", 3),
        missing("family_name", 3),
      ],
    });
    api.submitConsent.mockResolvedValue({
      step: 2,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    expect(w.findAll("input")).toHaveLength(1);
    const absent = w.find('[data-test="consent-absent"]').text();
    expect(absent).toContain("First name");
    expect(absent).toContain("Last name");
    expect(w.text()).not.toContain("given_name");

    await allow(w).trigger("click");
    await flushPromises();
    expect(api.submitConsent.mock.calls[0][2]).toEqual([
      { name: "email", sharing: SHARING.SUBSCRIBED },
      { name: "given_name", sharing: SHARING.NONE },
      { name: "family_name", sharing: SHARING.NONE },
    ]);
  });

  // An application that asked for details the profile has none of receives
  // the sign-in alone, and the page says so rather than show an empty list.
  it("says the application receives the sign-in alone when the profile has nothing asked for", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [missing("given_name", 3), missing("email", 3)],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-sign-in-only"]').exists()).toBe(true);
    expect(w.findAll("input")).toHaveLength(0);
    expect(allow(w).attributes("disabled")).toBeUndefined();
  });

  // A claim the application requires stays a visible condition when the
  // profile has no value for it: approving cannot complete the sign-in, so
  // the page names what is missing and offers no approval, only Deny.
  it("shows a required claim the profile lacks as an unmet condition", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [REVIEW.claims[1], missing("email", 1)],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-required-missing"]').text()).toContain(
      "Email",
    );
    expect(w.find('[data-test="consent-absent"]').exists()).toBe(false);
    expect(allow(w).attributes("disabled")).toBeDefined();
    const deny = w.findAll("button").find((b) => b.text() === "Deny")!;
    expect(deny.attributes("disabled")).toBeUndefined();
  });

  // A decision whose answer was lost may have been recorded: the
  // operation's state decides, and a recorded decision continues at the
  // issuer.
  // Regression: the page reported a failure although the decision stood.
  it("continues a decision that was recorded although its answer was lost", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockResolvedValue({
      step: 2,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=late",
    });
    const w = mountPage();
    await flushPromises();

    await allow(w).trigger("click");
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=late",
    );
    expect(w.find(".banner").exists()).toBe(false);
  });

  // A decision that was not recorded keeps the review and says so: the
  // operation still awaits it.
  it("keeps the review when the decision was not recorded", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockRejectedValue(new Error("ABORTED"));
    api.getFlowState.mockResolvedValue({ step: 1 });
    const w = mountPage();
    await flushPromises();

    await allow(w).trigger("click");
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find('[data-test="consent-error"]').text()).toContain(
      "not recorded",
    );
    expect(allow(w).exists()).toBe(true);
  });
});
