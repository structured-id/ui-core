import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";

const page = vi.hoisted(() => ({
  offered: null as null | { allowedMethods: number[] },
  completeStepUp: vi.fn(),
  requestStepUp: vi.fn(),
  getPasskey: vi.fn(),
  onLoginSuccess: vi.fn(),
  setError: vi.fn(),
  // The challenge's calls, in order, to see what the page leaves it in.
  calls: [] as string[],
  // What the installation answers this page about passkeys.
  offer: { passkey: true } as {
    passkey: boolean;
    passkeyPages?: { signInUrl: string; registrationUrl: string };
  },
}));

// The passkey step is the real one, over the installation's calls.
vi.mock("../../composables/useAuthApi", () => ({
  completeStepUp: page.completeStepUp,
  requestStepUp: page.requestStepUp,
}));

vi.mock("../../index", async () => {
  const proto = await import("@structured-id/proto/sid/v1/authn/auth");
  return {
    ...(await vi.importActual<object>("../../composables/usePasskeyStepUp")),
    useSignInOffer: () => {
      const offer = ref<typeof page.offer | null>(null);
      return {
        offer,
        failed: ref(false),
        load: () => {
          offer.value = page.offer;
        },
      };
    },
    SidSignInPending: { name: "SidSignInPending", template: "<section />" },
    SidMfaChallenge: {
      name: "SidMfaChallenge",
      props: ["methods", "title", "subtitle"],
      emits: ["select-method", "submit-totp", "submit-recovery"],
      template: "<section data-test='challenge' />",
      methods: {
        setLoading: vi.fn(),
        setError(msg: string | null) {
          page.calls.push(`error:${msg}`);
          page.setError(msg);
        },
        setSuccess: vi.fn(),
        reset() {
          page.calls.push("reset");
        },
      },
    },
    StepUpMethod: proto.StepUpMethod,
    completeStepUp: page.completeStepUp,
    signInStepUp: () => page.offered,
    useLoginSuccess: () => ({ onLoginSuccess: page.onLoginSuccess }),
  };
});

vi.mock("../../../index", () => ({
  PasskeyError: class extends Error {},
  // A call either got the issuer's refusal or no answer at all.
  commandOutcomeUnknown: (e: Error) => e.message !== "refused",
  getPasskey: page.getPasskey,
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

const RD = "https://sid.example.com/oauth2/authorize?client_id=a";
vi.mock("vue-router", () => ({ useRoute: () => ({ query: { rd: RD } }) }));

import StepUpPage from "./StepUpPage.vue";

const stubs = {
  CeremonyFrame: { template: "<div><slot /></div>" },
  QBanner: { template: "<div><slot /><slot name='action' /></div>" },
  QBtn: {
    name: "QBtn",
    props: ["label", "to"],
    template: "<a :href='to'>{{ label }}</a>",
  },
};

async function shown() {
  const w = mount(StepUpPage, { global: { stubs } });
  await flushPromises();
  return w;
}

beforeEach(() => {
  vi.clearAllMocks();
  page.offered = {
    allowedMethods: [StepUpMethod.TOTP, StepUpMethod.RECOVERY_CODE],
  };
  page.calls.length = 0;
  page.offer = { passkey: true };
});

describe("a page whose origin admits no passkey", () => {
  // What is tested: a request that takes only a passkey leads to the
  // installation's own page with the request kept; one that also takes a
  // code offers the code here.
  // Bug prevented: a prompt whose answer the installation always refuses.
  it("leads to the page that uses it", async () => {
    page.offer = {
      passkey: false,
      passkeyPages: {
        signInUrl: "https://login.example.com/account/login",
        registrationUrl: "https://login.example.com/account/register",
      },
    };
    const there = `https://login.example.com/account/login?rd=${encodeURIComponent(RD)}`;
    for (const [allowedMethods, here] of [
      [[StepUpMethod.WEBAUTHN], null],
      [[StepUpMethod.WEBAUTHN, StepUpMethod.TOTP], ["totp"]],
    ] as const) {
      page.offered = { allowedMethods: [...allowedMethods] };
      const w = await shown();
      const challenge = w.findComponent({ name: "SidMfaChallenge" });
      expect(
        challenge.exists()
          ? (challenge.props("methods") as { type: string }[]).map(
              (m) => m.type,
            )
          : null,
      ).toEqual(here);
      expect(w.find('[data-test="passkey-page"]').attributes("href")).toBe(
        there,
      );
    }
  });
});

describe("a passkey attempt that fails", () => {
  // What is tested: a cancelled passkey prompt or a failed challenge returns
  // the user to the method list, with the reason shown.
  // Bug prevented: the page stuck in the passkey phase, which has neither a
  // retry nor a way to another offered factor, until a reload.
  it("goes back to the methods with the reason", async () => {
    page.offered = {
      allowedMethods: [StepUpMethod.WEBAUTHN, StepUpMethod.TOTP],
    };
    page.requestStepUp.mockRejectedValue(new Error("refused"));
    const w = await shown();
    w.findComponent({ name: "SidMfaChallenge" }).vm.$emit(
      "select-method",
      "webauthn",
    );
    await flushPromises();
    expect(page.calls.slice(-2)).toEqual([
      "reset",
      "error:The passkey was not accepted",
    ]);
  });

  // What is tested: an assertion the issuer refuses also returns to the
  // methods.
  // Bug prevented: the same dead end when the prompt succeeded but the
  // completion was refused.
  it("goes back to the methods when the issuer refuses the assertion", async () => {
    page.offered = { allowedMethods: [StepUpMethod.WEBAUTHN] };
    page.requestStepUp.mockResolvedValue({
      challengeId: { toWire: () => "c" },
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "{}" },
    });
    page.getPasskey.mockResolvedValue(new Uint8Array([1]));
    page.completeStepUp.mockRejectedValue(new Error("refused"));
    const w = await shown();
    w.findComponent({ name: "SidMfaChallenge" }).vm.$emit(
      "select-method",
      "webauthn",
    );
    await flushPromises();
    expect(page.onLoginSuccess).not.toHaveBeenCalled();
    expect(page.calls.slice(-2)).toEqual([
      "reset",
      "error:The passkey was not accepted",
    ]);
  });

  // What is tested: choosing the passkey again after a lost answer sends the
  // same completion, and the elevated session continues.
  // Bug prevented: a new challenge asked of a session the issuer already
  // replaced, which it refuses as ended.
  it("repeats a completion whose answer was lost", async () => {
    page.offered = { allowedMethods: [StepUpMethod.WEBAUTHN] };
    page.requestStepUp.mockResolvedValue({
      challengeId: { toWire: () => "c" },
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "{}" },
    });
    page.getPasskey.mockResolvedValue(new Uint8Array([1]));
    page.completeStepUp
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce({});
    const w = await shown();
    const challenge = w.findComponent({ name: "SidMfaChallenge" });
    challenge.vm.$emit("select-method", "webauthn");
    await flushPromises();
    challenge.vm.$emit("select-method", "webauthn");
    await flushPromises();
    expect(page.requestStepUp).toHaveBeenCalledOnce();
    expect(page.getPasskey).toHaveBeenCalledOnce();
    expect(page.completeStepUp).toHaveBeenCalledTimes(2);
    expect(page.onLoginSuccess).toHaveBeenCalledOnce();
  });
});

describe("stepping a live session up for the request it waits for", () => {
  // What is tested: the page offers exactly the methods the issuer offered.
  // Bug prevented: a factor offered that the issuer refuses for this
  // request, or one it offered left out.
  it("offers the issuer's methods", async () => {
    const w = await shown();
    const types = (
      w.findComponent({ name: "SidMfaChallenge" }).props("methods") as {
        type: string;
      }[]
    ).map((m) => m.type);
    expect(types).toEqual(["totp", "recovery"]);
  });

  // What is tested: a code steps the sign-in session up and the same
  // request continues at its issuer.
  // Bug prevented: a step-up made on the account's token instead of the
  // sign-in page's session, or a stepped-up session left on this page.
  it("steps the sign-in session up with a code and continues", async () => {
    page.completeStepUp.mockResolvedValue({});
    const w = await shown();
    w.findComponent({ name: "SidMfaChallenge" }).vm.$emit(
      "submit-totp",
      "123456",
    );
    await flushPromises();
    expect(page.completeStepUp).toHaveBeenCalledExactlyOnceWith(
      StepUpMethod.TOTP,
      undefined,
      { totpCode: "123456" },
      "sign-in",
    );
    expect(page.onLoginSuccess).toHaveBeenCalledOnce();
  });

  // What is tested: a refused code keeps the page, with the reason shown.
  // Bug prevented: leaving for the request with a session never stepped up.
  it("stays on a refused code", async () => {
    page.completeStepUp.mockRejectedValue(new Error("refused"));
    const w = await shown();
    w.findComponent({ name: "SidMfaChallenge" }).vm.$emit(
      "submit-totp",
      "000000",
    );
    await flushPromises();
    expect(page.onLoginSuccess).not.toHaveBeenCalled();
    expect(page.setError).toHaveBeenLastCalledWith("The code was not accepted");
  });

  // What is tested: a passkey starts its challenge on the sign-in session
  // and completes it with that challenge.
  // Bug prevented: an assertion sent without the challenge it answers.
  it("runs a passkey on the challenge the issuer sends", async () => {
    page.offered = { allowedMethods: [StepUpMethod.WEBAUTHN] };
    const challengeId = { toWire: () => "c" };
    page.requestStepUp.mockResolvedValue({
      challengeId,
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "{}" },
    });
    const assertion = new Uint8Array([1]);
    page.getPasskey.mockResolvedValue(assertion);
    page.completeStepUp.mockResolvedValue({});
    const w = await shown();
    w.findComponent({ name: "SidMfaChallenge" }).vm.$emit(
      "select-method",
      "webauthn",
    );
    await flushPromises();
    expect(page.requestStepUp).toHaveBeenCalledExactlyOnceWith(
      StepUpMethod.WEBAUTHN,
      "sign-in",
    );
    expect(page.completeStepUp).toHaveBeenCalledExactlyOnceWith(
      StepUpMethod.WEBAUTHN,
      challengeId,
      { webauthnAssertion: assertion },
      "sign-in",
    );
    expect(page.onLoginSuccess).toHaveBeenCalledOnce();
  });

  // What is tested: without an offer the page offers nothing and sends the
  // user back to sign in for the same request.
  // Bug prevented: a page guessing factors the issuer never offered.
  it("offers nothing without the issuer's offer", async () => {
    page.offered = null;
    const w = await shown();
    expect(w.findComponent({ name: "SidMfaChallenge" }).exists()).toBe(false);
    expect(w.find('[data-test="no-step-up"]').exists()).toBe(true);
  });
});
