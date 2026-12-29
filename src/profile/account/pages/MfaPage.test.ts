import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  pending: null as null | {
    secondFactors: number[];
    enrollableFactors: number[];
  },
  verifyTotp: vi.fn(),
  verifyRecoveryCode: vi.fn(),
  startTotpEnrollment: vi.fn(),
  finishTotpEnrollment: vi.fn(),
  webAuthnRegistrationStart: vi.fn(),
  finishSignInPasskeyRegistration: vi.fn(),
  requestStepUp: vi.fn(),
  completeStepUp: vi.fn(),
  createPasskey: vi.fn(),
  getPasskey: vi.fn(),
  onLoginSuccess: vi.fn(),
}));

/** A refusal as the RPC layer reads it. */
class Refused extends Error {
  constructor(readonly reasonCode: number) {
    super("refused");
  }
}

// StepUpMethod: TOTP 1, WEBAUTHN 2, RECOVERY_CODE 3.
// The passkey step is the real one, over the installation's calls.
vi.mock("../../composables/useAuthApi", () => ({
  webAuthnRegistrationStart: api.webAuthnRegistrationStart,
  finishSignInPasskeyRegistration: api.finishSignInPasskeyRegistration,
  requestStepUp: api.requestStepUp,
  completeStepUp: api.completeStepUp,
}));

vi.mock("../../index", async () => ({
  ...(await vi.importActual<object>("../../composables/useSignInPasskeyStep")),
  SidMfaChallenge: {
    name: "SidMfaChallenge",
    props: ["methods", "title", "subtitle"],
    emits: ["submit-totp", "submit-recovery"],
    methods: {
      setLoading: () => {},
      setError: () => {},
      setSuccess: () => {},
    },
    template: "<div />",
  },
  pendingSignIn: () => api.pending,
  verifyTotp: api.verifyTotp,
  verifyRecoveryCode: api.verifyRecoveryCode,
  startTotpEnrollment: api.startTotpEnrollment,
  finishTotpEnrollment: api.finishTotpEnrollment,
  useLoginSuccess: () => ({ onLoginSuccess: api.onLoginSuccess }),
}));

vi.mock("../../../index", () => ({
  PasskeyError: class PasskeyError extends Error {},
  commandOutcomeUnknown: (e: unknown) => !(e instanceof Refused),
  base32: () => "SECRET",
  createPasskey: api.createPasskey,
  getPasskey: api.getPasskey,
  totpKeyUri: () => "otpauth://totp/x",
  refusalMessage: (_e: unknown, fallback: string) => fallback,
  rpcRefusal: (e: unknown) =>
    e instanceof Refused ? { reasonCode: e.reasonCode, metadata: {} } : null,
}));

const RD = "https://sid.example.com/admin/users";
vi.mock("vue-router", () => ({ useRoute: () => ({ query: { rd: RD } }) }));

import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";

import MfaPage from "./MfaPage.vue";

const passthrough = { template: "<div><slot /><slot name='action' /></div>" };

function mountPage() {
  return mount(MfaPage, {
    global: {
      stubs: {
        CeremonyFrame: passthrough,
        QBanner: passthrough,
        QCard: passthrough,
        QCardSection: passthrough,
        QForm: { template: "<form><slot /></form>" },
        QInput: true,
        QCheckbox: true,
        QBtn: {
          name: "QBtn",
          props: ["to"],
          emits: ["click"],
          template: "<button @click=\"$emit('click')\" />",
        },
      },
    },
  });
}

function challenge(w: ReturnType<typeof mountPage>) {
  return w.findComponent({ name: "SidMfaChallenge" });
}

describe("MfaPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.pending = null;
  });

  // Only the factors this page completes are offered, of those the account
  // has: a passkey second factor is not offered here.
  it("offers the account's authenticator and recovery codes", () => {
    api.pending = { secondFactors: [2, 1, 3], enrollableFactors: [] };
    const w = mountPage();
    const types = (challenge(w).props("methods") as { type: string }[]).map(
      (m) => m.type,
    );
    expect(types).toEqual(["totp", "recovery"]);
  });

  // A verified code that delivered the session continues the sign-in.
  it("continues the sign-in once a code delivers the session", async () => {
    api.pending = { secondFactors: [1], enrollableFactors: [] };
    api.verifyTotp.mockResolvedValue({ sessionId: "s" });
    const w = mountPage();

    challenge(w).vm.$emit("submit-totp", "123456");
    await flushPromises();

    expect(api.verifyTotp).toHaveBeenCalledWith("123456");
    expect(api.onLoginSuccess).toHaveBeenCalledWith({ sessionId: "s" });
  });

  // A refused code keeps the user on the page.
  it("stays on the page when the code is refused", async () => {
    api.pending = { secondFactors: [1], enrollableFactors: [] };
    api.verifyTotp.mockRejectedValue(new Error("refused"));
    const w = mountPage();

    challenge(w).vm.$emit("submit-totp", "000000");
    await flushPromises();

    expect(api.onLoginSuccess).not.toHaveBeenCalled();
  });

  // An account with no factor yet sets up an authenticator on the
  // sign-in surface first.
  it("starts the authenticator setup when the account has no factor", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue({
      sharedSecret: new Uint8Array(),
    });
    const w = mountPage();
    await flushPromises();

    expect(api.startTotpEnrollment).toHaveBeenCalledWith("sign-in");
    expect(w.text()).toContain("SECRET");
  });

  // Regression: the recovery codes a first factor's enrollment returns were
  // dropped, so they were never shown and recovery-code sign-in was useless.
  it("shows the enrollment's recovery codes", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue({
      sharedSecret: new Uint8Array(),
    });
    api.finishTotpEnrollment.mockResolvedValue({
      recoveryCodes: ["AAAA-1111", "BBBB-2222"],
    });
    const w = mountPage();
    await flushPromises();

    await w.find("form").trigger("submit");
    await flushPromises();

    expect(w.text()).toContain("AAAA-1111");
    expect(w.text()).toContain("BBBB-2222");
  });

  // A sign-in whose policy requires a passkey the account lacks registers
  // it within the pending sign-in; a registration that leaves nothing owed
  // delivers the session and continues the sign-in.
  // Bug prevented: the page offered nothing for a required passkey, so the
  // sign-in could never complete.
  it("registers the required passkey and continues with its session", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [2] };
    api.webAuthnRegistrationStart.mockResolvedValue({ options: "opts" });
    api.createPasskey.mockResolvedValue("created");
    api.finishSignInPasskeyRegistration.mockResolvedValue("s");
    const w = mountPage();

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationStart).toHaveBeenCalledWith(
      undefined,
      "sign-in",
    );
    expect(api.createPasskey).toHaveBeenCalledWith("opts", {});
    expect(api.finishSignInPasskeyRegistration).toHaveBeenCalledWith(
      "created",
      undefined,
    );
    expect(api.onLoginSuccess).toHaveBeenCalledWith({ sessionId: "s" });
    expect(api.startTotpEnrollment).not.toHaveBeenCalled();
  });

  // A passkey that raised what the sign-in must prove is asked for once
  // more: the same pending sign-in completes with its assertion, and the
  // session cookie arrives with that answer.
  // Bug prevented: a stored passkey and no way to finish the sign-in.
  it("finishes with the new passkey's assertion when the issuer asks for it", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [2] };
    api.webAuthnRegistrationStart.mockResolvedValue({ options: "opts" });
    api.createPasskey.mockResolvedValue("created");
    api.finishSignInPasskeyRegistration.mockRejectedValue(
      new Refused(ErrorReason.STEP_UP_REQUIRED),
    );
    api.requestStepUp.mockResolvedValue({
      challengeId: "c",
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "assert" },
    });
    api.getPasskey.mockResolvedValue("assertion");
    api.completeStepUp.mockResolvedValue({});
    const w = mountPage();

    // The browser asks for it by itself; a cancelled request leaves the
    // button to ask again, never a second registration.
    api.getPasskey.mockRejectedValueOnce(new Error("cancelled"));
    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();
    expect(api.getPasskey).toHaveBeenCalledOnce();
    expect(api.onLoginSuccess).not.toHaveBeenCalled();
    expect(w.text()).toContain("Sign in with your passkey");

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationStart).toHaveBeenCalledOnce();
    expect(api.requestStepUp).toHaveBeenCalledWith(2, "pending");
    expect(api.getPasskey).toHaveBeenCalledWith("assert");
    expect(api.completeStepUp).toHaveBeenCalledWith(
      2,
      "c",
      { webauthnAssertion: "assertion" },
      "pending",
    );
    expect(api.onLoginSuccess).toHaveBeenCalledOnce();
  });

  // A finish whose answer did not arrive is repeated with the passkey the
  // authenticator already created; only an answer from the issuer ends that
  // attempt. Bug prevented: a transient failure made the user create a
  // second passkey, leaving an unused one in the authenticator.
  it("repeats a lost finish with the passkey already created", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [2] };
    api.webAuthnRegistrationStart.mockResolvedValue({ options: "opts" });
    api.createPasskey.mockResolvedValue("created");
    api.finishSignInPasskeyRegistration
      .mockRejectedValueOnce(new Error("network error"))
      .mockResolvedValueOnce("s");
    const w = mountPage();

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();
    expect(api.onLoginSuccess).not.toHaveBeenCalled();

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationStart).toHaveBeenCalledOnce();
    expect(api.createPasskey).toHaveBeenCalledOnce();
    expect(api.finishSignInPasskeyRegistration).toHaveBeenCalledTimes(2);
    expect(api.finishSignInPasskeyRegistration).toHaveBeenLastCalledWith(
      "created",
      undefined,
    );
    expect(api.onLoginSuccess).toHaveBeenCalledWith({ sessionId: "s" });
  });

  // A refusal is the issuer's answer: the next attempt starts over.
  it("starts over after the issuer refused the finish", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [2] };
    api.webAuthnRegistrationStart.mockResolvedValue({ options: "opts" });
    api.createPasskey.mockResolvedValue("created");
    api.finishSignInPasskeyRegistration
      .mockRejectedValueOnce(new Refused(ErrorReason.INVALID_STATE))
      .mockResolvedValueOnce("s");
    const w = mountPage();

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();
    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationStart).toHaveBeenCalledTimes(2);
    expect(api.createPasskey).toHaveBeenCalledTimes(2);
  });

  // A verified code that leaves only the registration goes on to it rather
  // than waiting for a session that is not coming.
  it("goes on to the passkey once a code leaves only the registration", async () => {
    api.pending = { secondFactors: [1], enrollableFactors: [] };
    api.verifyTotp.mockResolvedValue({ enrollableFactors: [2] });
    const w = mountPage();

    challenge(w).vm.$emit("submit-totp", "123456");
    await flushPromises();

    expect(api.onLoginSuccess).not.toHaveBeenCalled();
    expect(w.find("[data-test=passkey-owed]").exists()).toBe(true);
  });

  // Regression: after a reload the page lost the assertion the issuer had
  // asked for and offered nothing. A sign-in completed by its passkey asks
  // for that passkey and finishes the same sign-in with it.
  it("asks for the passkey a reloaded sign-in still owes", async () => {
    api.pending = { secondFactors: [2], enrollableFactors: [] };
    api.requestStepUp.mockResolvedValue({
      challengeId: "c",
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "assert" },
    });
    api.getPasskey.mockResolvedValue("assertion");
    api.completeStepUp.mockResolvedValue({});
    const w = mountPage();
    expect(w.text()).toContain("Sign in with your passkey");

    await w.find("[data-test=passkey-action]").trigger("click");
    await flushPromises();

    expect(api.webAuthnRegistrationStart).not.toHaveBeenCalled();
    expect(api.completeStepUp).toHaveBeenCalledWith(
      2,
      "c",
      { webauthnAssertion: "assertion" },
      "pending",
    );
    expect(api.onLoginSuccess).toHaveBeenCalledOnce();
  });

  // A sign-in that may also finish with a code offers the code; the passkey
  // assertion is the step only when nothing else on this page completes it.
  it("offers the codes of a sign-in that also accepts a passkey", () => {
    api.pending = { secondFactors: [2, 1], enrollableFactors: [] };
    const w = mountPage();
    expect(w.find("[data-test=passkey-owed]").exists()).toBe(false);
    expect(challenge(w).exists()).toBe(true);
  });

  // Without a pending sign-in in this tab there is nothing to complete.
  it("says there is no sign-in to complete without one", () => {
    const w = mountPage();
    expect(w.text()).toContain("no sign-in waiting");
  });

  // Starting again keeps the page or request the sign-in was made for.
  // Bug prevented: a sign-in begun anew here ending in the account instead
  // of the console page or application that sent the user.
  it("starts again for the same waiting page", () => {
    for (const pending of [
      null,
      { secondFactors: [99], enrollableFactors: [] },
    ]) {
      api.pending = pending;
      const again = mountPage().findComponent({ name: "QBtn" });
      expect(again.props("to")).toBe(
        `/account/login?rd=${encodeURIComponent(RD)}`,
      );
    }
  });
});
