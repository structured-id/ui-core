import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";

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
  // What the page leaves the challenge in.
  setError: vi.fn(),
  reset: vi.fn(),
  // What the installation answers this page about passkeys; null is a read
  // that got no answer.
  offer: null as null | {
    passkey: boolean;
    passkeyPages?: { signInUrl: string; registrationUrl: string };
  },
  loadOffer: vi.fn(),
}));

/** A refusal as the RPC layer reads it. */
class Refused extends Error {
  constructor(readonly reasonCode: number) {
    super("refused");
  }
}

/** A browser's passkey failure, as the shared ceremony tells it. */
const PasskeyError = vi.hoisted(
  () =>
    class PasskeyError extends Error {
      constructor(readonly failure: string) {
        super(failure);
      }
    },
);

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
  ...(await vi.importActual<object>("../../composables/usePasskeyStepUp")),
  useSignInOffer: () => {
    const offer = ref<typeof api.offer>(null);
    const failed = ref(false);
    return {
      offer,
      failed,
      load: api.loadOffer.mockImplementation(() => {
        offer.value = api.offer;
        failed.value = api.offer === null;
      }),
    };
  },
  SidSignInPending: {
    name: "SidSignInPending",
    props: ["failed", "title"],
    emits: ["retry"],
    template: "<section />",
  },
  SidMfaChallenge: {
    name: "SidMfaChallenge",
    props: ["methods", "title", "subtitle"],
    emits: ["select-method", "submit-totp", "submit-recovery"],
    methods: {
      setLoading: () => {},
      setError: (message: string | null) => api.setError(message),
      setSuccess: () => {},
      reset: () => api.reset(),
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
  PasskeyError,
  commandOutcomeUnknown: (e: unknown) => !(e instanceof Refused),
  createPasskey: api.createPasskey,
  getPasskey: api.getPasskey,
  refusalMessage: (_e: unknown, fallback: string) => fallback,
  rpcRefusal: (e: unknown) =>
    e instanceof Refused ? { reasonCode: e.reasonCode, metadata: {} } : null,
}));

const RD = "https://sid.example.com/admin/users";
vi.mock("vue-router", () => ({ useRoute: () => ({ query: { rd: RD } }) }));

import {
  StepUpMethod,
  TotpAlgorithm,
  TotpEnrollmentChallenge,
} from "@structured-id/proto/sid/v1/authn/auth";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";
import jsQR from "jsqr";

import MfaPage from "./MfaPage.vue";

/** An enrollment as the server answers it, with the RFC 6238 SHA-1 seed. */
const ENROLLMENT = TotpEnrollmentChallenge.create({
  sharedSecret: new TextEncoder().encode("12345678901234567890"),
  issuer: "Acme ID",
  accountName: "alice@example.com",
  algorithm: TotpAlgorithm.SHA1,
  digits: 6,
  periodSeconds: 30,
});

/**
 * What an authenticator app reads from the QR image `src`: its dark squares
 * drawn as pixels, then decoded by an independent QR reader.
 */
function scan(src: string): string | undefined {
  const svg = atob(src.replace("data:image/svg+xml;base64,", ""));
  const side = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)![1]);
  const pixels = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [, x, y, size] of svg.matchAll(/M(\d+),(\d+)h(\d+)/g)) {
    for (let row = Number(y); row < Number(y) + Number(size); row++) {
      for (let col = Number(x); col < Number(x) + Number(size); col++) {
        pixels.fill(0, (row * side + col) * 4, (row * side + col) * 4 + 3);
      }
    }
  }
  return jsQR(pixels, side, side)?.data;
}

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
    api.offer = { passkey: true };
  });

  // What is tested: on a page whose origin admits no passkey, a sign-in that
  // takes only one leads to the installation's own page with its request; one
  // that also takes a code offers the code here and the passkey there.
  // Bug prevented: a passkey prompt on an application's page that the
  // installation always refuses, or a sign-in with no way on.
  it("uses a passkey on the page that admits it", () => {
    api.offer = {
      passkey: false,
      passkeyPages: {
        signInUrl: "https://login.example.com/account/login",
        registrationUrl: "https://login.example.com/account/register",
      },
    };
    const there = `https://login.example.com/account/login?rd=${encodeURIComponent(RD)}`;
    const link = (w: ReturnType<typeof mountPage>) =>
      w.find("[data-test=passkey-page]").attributes("href");

    for (const owed of [
      { secondFactors: [StepUpMethod.WEBAUTHN], enrollableFactors: [] },
      { secondFactors: [], enrollableFactors: [StepUpMethod.WEBAUTHN] },
    ]) {
      api.pending = owed;
      const only = mountPage();
      expect(only.find("[data-test=passkey-owed]").exists()).toBe(false);
      expect(link(only)).toBe(there);
    }

    api.pending = {
      secondFactors: [StepUpMethod.WEBAUTHN, StepUpMethod.TOTP],
      enrollableFactors: [],
    };
    const both = mountPage();
    expect(
      (challenge(both).props("methods") as { type: string }[]).map(
        (m) => m.type,
      ),
    ).toEqual(["totp"]);
    expect(link(both)).toBe(there);
  });

  // No page of the installation runs the ceremony either: the page says so.
  it("says a passkey cannot be used where no page admits it", () => {
    api.offer = { passkey: false };
    api.pending = {
      secondFactors: [StepUpMethod.WEBAUTHN],
      enrollableFactors: [],
    };
    const w = mountPage();
    expect(w.find("[data-test=passkey-owed]").exists()).toBe(false);
    expect(w.find("[data-test=passkey-page]").exists()).toBe(false);
    expect(w.text()).toContain("cannot be used on this page");
  });

  // What is tested: without the installation's answer the page prompts for
  // no passkey and lets the user ask again; a sign-in by code needs none.
  it("asks again where the passkey is used after no answer", async () => {
    api.offer = null;
    api.pending = {
      secondFactors: [StepUpMethod.WEBAUTHN],
      enrollableFactors: [],
    };
    const w = mountPage();
    const waiting = w.findComponent({ name: "SidSignInPending" });
    expect(waiting.props("failed")).toBe(true);

    api.offer = { passkey: true };
    waiting.vm.$emit("retry");
    await flushPromises();
    expect(w.find("[data-test=passkey-owed]").exists()).toBe(true);

    api.loadOffer.mockClear();
    api.pending = { secondFactors: [StepUpMethod.TOTP], enrollableFactors: [] };
    expect(challenge(mountPage()).exists()).toBe(true);
    expect(api.loadOffer).not.toHaveBeenCalled();
  });

  // Every factor of the account the issuer accepts is offered.
  // Bug prevented: a user holding their passkey but not their authenticator
  // could not finish the sign-in.
  it("offers the account's passkey, authenticator and recovery codes", () => {
    api.pending = {
      secondFactors: [
        StepUpMethod.WEBAUTHN,
        StepUpMethod.TOTP,
        StepUpMethod.RECOVERY_CODE,
      ],
      enrollableFactors: [],
    };
    const w = mountPage();
    const types = (challenge(w).props("methods") as { type: string }[]).map(
      (m) => m.type,
    );
    expect(types).toEqual(["webauthn", "totp", "recovery"]);
  });

  // A cancelled passkey prompt returns to the factors, and the code of the
  // same pending sign-in still finishes it.
  // Bug prevented: a user who cannot use the passkey here left without the
  // code the issuer also accepts.
  it("finishes with a code after a cancelled passkey", async () => {
    api.pending = {
      secondFactors: [StepUpMethod.WEBAUTHN, StepUpMethod.TOTP],
      enrollableFactors: [],
    };
    api.requestStepUp.mockResolvedValue({
      challengeId: "c",
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "assert" },
    });
    api.getPasskey.mockRejectedValue(new PasskeyError("cancelled"));
    api.verifyTotp.mockResolvedValue({ sessionId: "s" });
    const w = mountPage();

    challenge(w).vm.$emit("select-method", "webauthn");
    await flushPromises();
    expect(api.reset).toHaveBeenCalledOnce();
    expect(api.setError).toHaveBeenLastCalledWith(
      "The passkey request was cancelled or timed out",
    );
    expect(api.completeStepUp).not.toHaveBeenCalled();

    challenge(w).vm.$emit("submit-totp", "123456");
    await flushPromises();
    expect(api.verifyTotp).toHaveBeenCalledExactlyOnceWith("123456");
    expect(api.onLoginSuccess).toHaveBeenCalledExactlyOnceWith({
      sessionId: "s",
    });
  });

  // The passkey chosen among the factors proves the pending sign-in; a
  // refused one returns to the factors with the reason and may be retried.
  it("finishes with the passkey chosen among the factors", async () => {
    api.pending = {
      secondFactors: [StepUpMethod.WEBAUTHN, StepUpMethod.TOTP],
      enrollableFactors: [],
    };
    api.requestStepUp.mockResolvedValue({
      challengeId: "c",
      challenge: { oneofKind: "webauthnOptions", webauthnOptions: "assert" },
    });
    api.getPasskey
      .mockRejectedValueOnce(new Refused(ErrorReason.INVALID_STATE))
      .mockResolvedValueOnce("assertion");
    api.completeStepUp.mockResolvedValue({});
    const w = mountPage();

    challenge(w).vm.$emit("select-method", "webauthn");
    await flushPromises();
    expect(api.onLoginSuccess).not.toHaveBeenCalled();
    expect(api.reset).toHaveBeenCalledOnce();
    expect(api.setError).toHaveBeenLastCalledWith(
      "The passkey was not accepted",
    );

    challenge(w).vm.$emit("select-method", "webauthn");
    await flushPromises();
    expect(api.completeStepUp).toHaveBeenCalledExactlyOnceWith(
      StepUpMethod.WEBAUTHN,
      "c",
      { webauthnAssertion: "assertion" },
      "pending",
    );
    expect(api.onLoginSuccess).toHaveBeenCalledOnce();
  });

  // A code whose answer was lost is not reported as wrong; the same code
  // sent again goes on to the registration the sign-in still owes.
  // Bug prevented: the user told their accepted code was wrong, or sent to
  // the application without the passkey the policy requires.
  it("continues to the registration after a lost answer", async () => {
    api.pending = { secondFactors: [StepUpMethod.TOTP], enrollableFactors: [] };
    api.verifyTotp
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValueOnce({ enrollableFactors: [StepUpMethod.WEBAUTHN] });
    const w = mountPage();

    challenge(w).vm.$emit("submit-totp", "123456");
    await flushPromises();
    expect(api.setError).toHaveBeenLastCalledWith(
      "The server did not answer. Try again to continue",
    );

    challenge(w).vm.$emit("submit-totp", "123456");
    await flushPromises();
    expect(w.find("[data-test=passkey-owed]").exists()).toBe(true);
    expect(api.onLoginSuccess).not.toHaveBeenCalled();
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
  // sign-in surface first: the key to type in, and the key URI an app opens,
  // percent-encoded (Key Uri Format). Bug prevented: an issuer's space sent
  // as "+", which the app then shows in the account's name.
  it("starts the authenticator setup when the account has no factor", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue(ENROLLMENT);
    const w = mountPage();
    await flushPromises();

    expect(api.startTotpEnrollment).toHaveBeenCalledWith("sign-in");
    expect(w.text()).toContain("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(w.find("[href]").attributes("href")).toBe(
      "otpauth://totp/Acme%20ID:alice%40example.com" +
        "?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Acme%20ID" +
        "&algorithm=SHA1&digits=6&period=30",
    );
  });

  // The authenticator app is usually on another device: it scans the same
  // enrollment the link opens. Bug prevented: a computer's user left with a
  // link that opens nothing and a long key to type into the phone.
  it("shows the enrollment as a QR code of the same key URI", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue(ENROLLMENT);
    const w = mountPage();
    await flushPromises();

    expect(scan(w.get("[data-test=totp-qr]").attributes("src")!)).toBe(
      w.find("[href]").attributes("href"),
    );
  });

  // An enrollment an app would misread is refused as a whole.
  // Bug prevented: a QR code or key that enrolls codes the server refuses.
  it("shows nothing to enroll when the enrollment lacks its secret", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue({
      ...ENROLLMENT,
      sharedSecret: new Uint8Array(),
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find("[data-test=totp-qr]").exists()).toBe(false);
    expect(w.find("[href]").exists()).toBe(false);
    // The code field carries the reason.
    expect(w.html()).toContain("The authenticator cannot be set up");
  });

  // Regression: the recovery codes a first factor's enrollment returns were
  // dropped, so they were never shown and recovery-code sign-in was useless.
  it("shows the enrollment's recovery codes", async () => {
    api.pending = { secondFactors: [], enrollableFactors: [1] };
    api.startTotpEnrollment.mockResolvedValue(ENROLLMENT);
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
