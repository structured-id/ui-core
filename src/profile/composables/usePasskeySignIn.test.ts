import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { effectScope } from "vue";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { base64encode } from "@protobuf-ts/runtime";
import { SessionId } from "@structured-id/ids";
import { Any } from "@structured-id/proto/google/protobuf/any";
import { Status } from "@structured-id/proto/google/rpc/status";
import { ErrorInfo } from "@structured-id/proto/google/rpc/error_details";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";

const SESSION = SessionId.parse("0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d20");

vi.mock("./useAuthApi", () => ({
  webAuthnAuthenticationStart: vi.fn(),
  webAuthnAuthenticationFinish: vi.fn(),
  verifyCaptcha: vi.fn(),
}));

// The browser's ceremony is stubbed; the refusals and their texts stay real.
const { getPasskey, passkeyAutofillAvailable } = vi.hoisted(() => ({
  getPasskey: vi.fn(),
  passkeyAutofillAvailable: vi.fn(),
}));
vi.mock("../../index", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getPasskey,
  passkeyAutofillAvailable,
}));

import { PasskeyError, REFUSAL_TEXTS } from "../../index";
import {
  verifyCaptcha,
  webAuthnAuthenticationFinish,
  webAuthnAuthenticationStart,
} from "./useAuthApi";
import { spendCaptchaPass } from "../captchaPass";
import { usePasskeySignIn } from "./usePasskeySignIn";
import {
  CaptchaChallenge,
  CaptchaKind,
} from "@structured-id/proto/sid/v1/common/errors";

/** A finish refused with CAPTCHA_REQUIRED and a 1-bit proof of work. */
function captchaRequired(): RpcError {
  const status = Status.create({
    code: 9,
    message: "captcha",
    details: [
      Any.pack(
        ErrorInfo.create({
          domain: "structured.id",
          reason: "CAPTCHA_REQUIRED",
          metadata: {},
        }),
        ErrorInfo,
      ),
      Any.pack(
        CaptchaChallenge.create({
          challengeId: "aa:1:1:sig",
          kind: CaptchaKind.SID_POW,
          difficulty: 1,
        }),
        CaptchaChallenge,
      ),
    ],
  });
  return new RpcError("captcha", "FAILED_PRECONDITION", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

const encode = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value));

/** The server's options: the RequestChallengeResponse JSON, `publicKey` inside. */
const serverOptions = encode({
  publicKey: { challenge: "AQID", rpId: "sid.example.com" },
});

/** The developer's message a refusal carries; the page never shows it. */
const MESSAGE = "challenge%20store%20unreachable%20at%2010.0.0.7";

/** A call refused with SID's `reason`, as the gRPC-Web transport raises it. */
function refused(reason: string): RpcError {
  const status = Status.create({
    code: 14,
    message: MESSAGE,
    details: [
      Any.pack(
        ErrorInfo.create({ domain: "structured.id", reason, metadata: {} }),
        ErrorInfo,
      ),
    ],
  });
  return new RpcError(MESSAGE, "UNAVAILABLE", {
    "grpc-status-details-bin": base64encode(Status.toBinary(status)),
  });
}

/** A ceremony the server completes with `assertion`. */
function served(assertion: Uint8Array) {
  vi.mocked(webAuthnAuthenticationStart).mockResolvedValue({
    options: serverOptions,
  } as never);
  vi.mocked(webAuthnAuthenticationFinish).mockResolvedValue({
    sessionId: SESSION,
    pending: null,
  } as never);
  getPasskey.mockResolvedValue(assertion);
}

describe("usePasskeySignIn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // What is tested: the finish carries the browser's own response JSON, and
  // the caller hears of the sign-in only once the server verified it.
  // Bug prevented: a hand-built assertion without clientExtensionResults,
  // which the issuer's strict WebAuthn reading refuses.
  it("finishes with the browser's own assertion, then reports success", async () => {
    const assertion = encode({ id: "cred", clientExtensionResults: {} });
    served(assertion);
    const onSuccess = vi.fn();

    const { signInWithPasskey, loading, error } = usePasskeySignIn({
      onSuccess,
    });
    await signInWithPasskey();

    expect(getPasskey).toHaveBeenCalledWith(serverOptions);
    expect(vi.mocked(webAuthnAuthenticationFinish).mock.calls[0]).toEqual([
      assertion,
    ]);
    expect(onSuccess).toHaveBeenCalledWith(
      { sessionId: SESSION, pending: null },
      null,
    );
    expect(loading.value).toBe(false);
    expect(error.value).toBeNull();
  });

  // What is tested: a typed login goes to the start unchanged and nowhere
  // else (the start binds it to the ceremony; the finish names no account),
  // and an empty field sends none, which asks for a discoverable passkey.
  // Bug prevented: an empty login sent as a login, which resolves to no
  // account instead of letting the passkey name its own; a finish that names
  // an account the server no longer reads.
  it("signs in for the typed login as typed, or discoverable without one", async () => {
    const assertion = encode({ id: "cred", clientExtensionResults: {} });
    served(assertion);

    const { signInWithPasskey } = usePasskeySignIn({ onSuccess: vi.fn() });
    await signInWithPasskey("devauth-admin");
    expect(vi.mocked(webAuthnAuthenticationStart).mock.calls[0]).toEqual([
      "devauth-admin",
    ]);
    expect(vi.mocked(webAuthnAuthenticationFinish).mock.calls[0]).toEqual([
      assertion,
    ]);

    for (const empty of [null, undefined, ""]) {
      vi.mocked(webAuthnAuthenticationStart).mockClear();
      vi.mocked(webAuthnAuthenticationFinish).mockClear();
      await signInWithPasskey(empty);
      expect(vi.mocked(webAuthnAuthenticationStart).mock.calls[0]).toEqual([
        undefined,
      ]);
      expect(vi.mocked(webAuthnAuthenticationFinish).mock.calls[0]).toEqual([
        assertion,
      ]);
    }
  });

  // What is tested: a typed login the issuer does not resolve is a refused
  // sign-in, shown by its reason.
  // Bug prevented: a quiet retry as a discoverable passkey, which could sign
  // in another account than the one typed.
  it("refuses an unresolved login without trying another passkey", async () => {
    vi.mocked(webAuthnAuthenticationStart).mockRejectedValue(
      refused("AUTHENTICATION_FAILED"),
    );
    const onSuccess = vi.fn();
    const { signInWithPasskey, error } = usePasskeySignIn({ onSuccess });
    await signInWithPasskey("nobody-here");

    expect(webAuthnAuthenticationStart).toHaveBeenCalledTimes(1);
    expect(getPasskey).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(error.value).toBe(REFUSAL_TEXTS[ErrorReason.AUTHENTICATION_FAILED]);
  });

  // What is tested: a passkey sign-in the issuer asks to solve a CAPTCHA
  // first passes it and runs the ceremony again, its first challenge spent.
  // Bug prevented: a sign-in asked for a CAPTCHA that could never go on.
  it("passes a CAPTCHA the issuer asks for and signs in again", async () => {
    const assertion = encode({ id: "cred", clientExtensionResults: {} });
    served(assertion);
    vi.mocked(webAuthnAuthenticationFinish).mockRejectedValueOnce(
      captchaRequired(),
    );
    vi.mocked(verifyCaptcha).mockResolvedValue({
      verified: true,
      bypassToken: "pass-1",
    } as never);
    const onSuccess = vi.fn();

    const { signInWithPasskey, error } = usePasskeySignIn({ onSuccess });
    await signInWithPasskey();

    expect(webAuthnAuthenticationStart).toHaveBeenCalledTimes(2);
    expect(webAuthnAuthenticationFinish).toHaveBeenCalledTimes(2);
    expect(verifyCaptcha).toHaveBeenCalledWith(
      "aa:1:1:sig",
      expect.any(String),
    );
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(error.value).toBeNull();
  });

  // What is tested: a cancelled prompt ends quietly and nothing is finished.
  // Bug prevented: the user's own choice shown to them as an error, or
  // reported as a sign-in.
  it("ends a cancelled prompt without an error or a sign-in", async () => {
    vi.mocked(webAuthnAuthenticationStart).mockResolvedValue({
      options: serverOptions,
    } as never);
    getPasskey.mockRejectedValue(new PasskeyError("cancelled", "cancelled"));
    const onSuccess = vi.fn();

    const { signInWithPasskey, error } = usePasskeySignIn({ onSuccess });
    await signInWithPasskey();

    expect(onSuccess).not.toHaveBeenCalled();
    expect(webAuthnAuthenticationFinish).not.toHaveBeenCalled();
    expect(error.value).toBeNull();
  });

  // What is tested: a refusal is shown by its reason.
  // Bug prevented: the server's developer message, with its internal detail,
  // shown to the user signing in.
  it("shows a refusal by its reason, never the server's message", async () => {
    vi.mocked(webAuthnAuthenticationStart).mockRejectedValue(
      refused("DEPENDENCY_UNAVAILABLE"),
    );
    const { signInWithPasskey, error } = usePasskeySignIn({
      onSuccess: vi.fn(),
    });
    await signInWithPasskey();

    expect(error.value).toBe(REFUSAL_TEXTS[ErrorReason.DEPENDENCY_UNAVAILABLE]);
    expect(error.value).not.toContain("10.0.0.7");
  });
});

describe("the passkey offer in the login field", () => {
  const assertion = encode({ id: "cred", clientExtensionResults: {} });

  /** The conditional requests the browser holds, as the page made them. */
  let waiting: {
    pick: (assertion: Uint8Array) => void;
    refuse: (e: unknown) => void;
    signal: AbortSignal;
  }[];

  beforeEach(() => {
    vi.clearAllMocks();
    served(assertion);
    // No pass left by a test whose stubbed finish sent none.
    spendCaptchaPass();
    passkeyAutofillAvailable.mockResolvedValue(true);
    waiting = [];
    // As the browser: a conditional request waits until the user picks a
    // passkey or the page stops it; a prompt answers at once.
    getPasskey.mockImplementation(
      (_options: Uint8Array, request?: { signal: AbortSignal }) =>
        request
          ? new Promise((resolve, reject) => {
              const { signal } = request;
              const stopped = () =>
                reject(new PasskeyError("aborted", "stopped"));
              if (signal.aborted) stopped();
              signal.addEventListener("abort", stopped);
              waiting.push({ pick: resolve, refuse: reject, signal });
            })
          : Promise.resolve(assertion),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** A page's passkey sign-in with its offer made. */
  async function offered() {
    const onSuccess = vi.fn();
    const scope = effectScope();
    const page = scope.run(() => usePasskeySignIn({ onSuccess }))!;
    void page.offerPasskey();
    await flushPromises();
    return { ...page, onSuccess, scope };
  }

  // What is tested: the offer asks for a discoverable passkey in the
  // autofill, shows nothing meanwhile, and a picked passkey signs in.
  // Bug prevented: a page that opens a prompt by itself, or keeps its button
  // spinning while nobody picked anything.
  it("signs in with a passkey picked from the autofill", async () => {
    const page = await offered();
    expect(vi.mocked(webAuthnAuthenticationStart).mock.calls).toEqual([[]]);
    expect(getPasskey).toHaveBeenCalledExactlyOnceWith(serverOptions, {
      conditional: true,
      signal: expect.any(AbortSignal),
    });
    expect(page.loading.value).toBe(false);

    waiting[0]!.pick(assertion);
    await flushPromises();
    expect(webAuthnAuthenticationFinish).toHaveBeenCalledExactlyOnceWith(
      assertion,
    );
    expect(page.onSuccess).toHaveBeenCalledExactlyOnceWith(
      { sessionId: SESSION, pending: null },
      null,
    );
  });

  // What is tested: a browser without autofill gets no challenge and no
  // error, and focusing the field again asks nothing.
  // Bug prevented: a challenge started on every focus of a browser that can
  // never use it.
  it("offers nothing where the browser has no autofill", async () => {
    passkeyAutofillAvailable.mockResolvedValue(false);
    const page = await offered();
    await page.offerPasskey();
    expect(passkeyAutofillAvailable).toHaveBeenCalledOnce();
    expect(webAuthnAuthenticationStart).not.toHaveBeenCalled();
    expect(page.error.value).toBeNull();
  });

  // What is tested: an offer that could not start, or that the user
  // dismissed, says nothing, asks nothing again by itself, and can be made
  // anew.
  // Bug prevented: an error on a page the user only opened, or a loop of
  // prompts after a cancellation.
  it("stays quiet when it cannot be made or is dismissed", async () => {
    vi.mocked(webAuthnAuthenticationStart).mockRejectedValueOnce(
      refused("DEPENDENCY_UNAVAILABLE"),
    );
    const page = await offered();
    expect(page.error.value).toBeNull();
    expect(getPasskey).not.toHaveBeenCalled();

    void page.offerPasskey();
    await flushPromises();
    waiting[0]!.refuse(new PasskeyError("cancelled", "cancelled"));
    await flushPromises();
    expect(page.error.value).toBeNull();
    expect(webAuthnAuthenticationStart).toHaveBeenCalledTimes(2);
    expect(webAuthnAuthenticationFinish).not.toHaveBeenCalled();
  });

  // What is tested: a refusal of the picked passkey is shown by its reason.
  // Bug prevented: a passkey the issuer refused that seems to do nothing.
  it("shows why the issuer refused the picked passkey", async () => {
    vi.mocked(webAuthnAuthenticationFinish).mockRejectedValue(
      refused("AUTHENTICATION_FAILED"),
    );
    const page = await offered();
    waiting[0]!.pick(assertion);
    await flushPromises();
    expect(page.error.value).toBe(
      REFUSAL_TEXTS[ErrorReason.AUTHENTICATION_FAILED],
    );
    expect(page.onSuccess).not.toHaveBeenCalled();
  });

  // What is tested: the button and another way of signing in each stop the
  // waiting offer first, also when its passkey is picked at that moment.
  // Bug prevented: an offer not bound to the typed login finishing instead
  // of, or after, the sign-in the user chose.
  it("ends before any other sign-in", async () => {
    const page = await offered();
    await page.signInWithPasskey("alice");
    expect(waiting[0]!.signal.aborted).toBe(true);
    expect(page.onSuccess).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      "alice",
    );

    const other = await offered();
    waiting[1]!.pick(assertion);
    vi.mocked(webAuthnAuthenticationFinish).mockClear();
    expect(await other.withoutPasskeyOffer(async () => "in")).toBe("in");
    await flushPromises();
    expect(waiting[1]!.signal.aborted).toBe(true);
    expect(webAuthnAuthenticationFinish).not.toHaveBeenCalled();
    // Signed in: the field's focus offers nothing any more.
    await other.offerPasskey();
    expect(waiting).toHaveLength(2);
  });

  // What is tested: while another way of signing in runs the passkey button
  // starts nothing, and works again once that one failed.
  // Bug prevented: two sign-ins finishing side by side, the page continuing
  // with whichever account came last.
  it("starts no passkey sign-in while another one runs", async () => {
    const page = await offered();
    vi.mocked(webAuthnAuthenticationStart).mockClear();
    let refuse!: (e: Error) => void;
    const password = page.withoutPasskeyOffer(
      () => new Promise((_, reject) => (refuse = reject)),
    );
    expect(page.otherWay.value).toBe(true);
    await page.signInWithPasskey("alice");
    expect(webAuthnAuthenticationStart).not.toHaveBeenCalled();

    refuse(new Error("wrong"));
    await expect(password).rejects.toThrow("wrong");
    expect(page.otherWay.value).toBe(false);
    await page.signInWithPasskey("alice");
    expect(page.onSuccess).toHaveBeenCalledOnce();
  });

  // What is tested: a sign-in that failed gives the offer back.
  // Bug prevented: a mistyped password leaving the page without its passkeys.
  it("is made again after another sign-in failed", async () => {
    const page = await offered();
    await expect(
      page.withoutPasskeyOffer(() => Promise.reject(new Error("wrong"))),
    ).rejects.toThrow("wrong");
    await flushPromises();
    expect(waiting).toHaveLength(2);
    expect(waiting[1]!.signal.aborted).toBe(false);
  });

  // What is tested: a page left for another way of signing in and restored on
  // Back takes a passkey again.
  // Bug prevented: a passkey button that starts nothing after returning from
  // an identity provider.
  it("is available again on a page the user comes back to", async () => {
    const page = await offered();
    await page.withoutPasskeyOffer(async () => "leaving");
    expect(page.otherWay.value).toBe(true);
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
    expect(page.otherWay.value).toBe(false);
    page.scope.stop();
  });

  // What is tested: leaving the page stops the offer.
  // Bug prevented: a passkey picked on another page finishing this sign-in.
  it("ends with its page", async () => {
    const page = await offered();
    page.scope.stop();
    expect(waiting[0]!.signal.aborted).toBe(true);
  });

  // What is tested: focusing the field keeps a usable offer and replaces one
  // whose challenge is about to expire.
  // Bug prevented: a challenge per focus, or an autofill that is refused
  // once the page stood open for five minutes.
  it("is renewed on focus only when its challenge is about to expire", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const page = await offered();
    void page.offerPasskey();
    await flushPromises();
    expect(waiting).toHaveLength(1);

    vi.setSystemTime(Date.now() + 4 * 60 * 1000);
    void page.offerPasskey();
    await flushPromises();
    expect(waiting.map((w) => w.signal.aborted)).toEqual([true, false]);
  });

  // What is tested: a passkey picked in a field that stayed focused past the
  // challenge's life signs in on a new challenge.
  // Bug prevented: the user's correct passkey refused as expired.
  it("asks again when its challenge expired before the pick", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const page = await offered();
    vi.setSystemTime(Date.now() + 5 * 60 * 1000);
    waiting[0]!.pick(encode({ id: "expired" }));
    await flushPromises();
    expect(webAuthnAuthenticationStart).toHaveBeenCalledTimes(2);
    expect(webAuthnAuthenticationFinish).toHaveBeenCalledExactlyOnceWith(
      assertion,
    );
    expect(page.onSuccess).toHaveBeenCalledOnce();
  });

  // What is tested: a page that names its own issuer has the offer and the
  // button both run there, and its refusals told in its own words.
  // Bug prevented: the offer starting at the installation's service while the
  // button signs in at the page's own.
  it("runs at the issuer the page names", async () => {
    const issuer = {
      start: vi.fn().mockResolvedValue({ options: serverOptions }),
      finish: vi.fn().mockResolvedValue({ sessionId: SESSION, pending: null }),
      verifyCaptcha: vi.fn(),
    };
    const onSuccess = vi.fn();
    const page = usePasskeySignIn({
      onSuccess,
      issuer,
      refusalText: (e) => `Refused: ${(e as Error).message}`,
    });
    void page.offerPasskey();
    await flushPromises();
    waiting[0]!.pick(assertion);
    await flushPromises();
    await page.signInWithPasskey("alice");
    expect(issuer.start.mock.calls).toEqual([[], ["alice"]]);
    expect(issuer.finish.mock.calls).toEqual([[assertion], [assertion]]);
    expect(onSuccess).toHaveBeenCalledTimes(2);

    issuer.finish.mockRejectedValue(new Error("not here"));
    await page.signInWithPasskey();
    expect(page.error.value).toBe("Refused: not here");
    expect(webAuthnAuthenticationStart).not.toHaveBeenCalled();
    expect(webAuthnAuthenticationFinish).not.toHaveBeenCalled();
  });

  // What is tested: a CAPTCHA the page's issuer asks for is answered there,
  // for the offer and the button, and the retry carries the pass it gave.
  // Bug prevented: the solution sent to the installation's service, which
  // never asked for it, so the sign-in could not complete.
  it("answers the CAPTCHA at the issuer that asked for it", async () => {
    const passes: Record<string, string>[] = [];
    const issuer = {
      start: vi.fn().mockResolvedValue({ options: serverOptions }),
      finish: vi.fn(async () => {
        const pass = spendCaptchaPass();
        passes.push(pass);
        if (!pass["captcha-pass"]) throw captchaRequired();
        return { sessionId: SESSION, pending: null };
      }),
      verifyCaptcha: vi.fn().mockResolvedValue({ bypassToken: "pass-1" }),
    };
    const onSuccess = vi.fn();
    const page = usePasskeySignIn({ onSuccess, issuer });
    getPasskey.mockResolvedValue(assertion);
    await page.offerPasskey();
    await page.signInWithPasskey();
    expect(issuer.verifyCaptcha.mock.calls.map(([id]) => id)).toEqual([
      "aa:1:1:sig",
      "aa:1:1:sig",
    ]);
    expect(verifyCaptcha).not.toHaveBeenCalled();
    const retried = [{}, { "captcha-pass": "pass-1" }];
    expect(passes).toEqual([...retried, ...retried]);
    expect(onSuccess).toHaveBeenCalledTimes(2);
  });
});
