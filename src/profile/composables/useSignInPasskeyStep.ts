/**
 * The passkey step of a pending sign-in: the registration its policy requires
 * of an account without one, then that passkey's assertion when the issuer
 * asks for it. The pending record names the step still owed, so a page opened
 * again resumes it.
 */
import { ref } from "vue";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";
import {
  PasskeyError,
  createPasskey,
  getPasskey,
  refusalMessage,
  rpcRefusal,
} from "../../index";
import {
  completeStepUp,
  finishSignInPasskeyRegistration,
  requestStepUp,
  webAuthnRegistrationStart,
} from "./useAuthApi";
import type { LoginSuccessResult } from "./useLoginSuccess";
import type { PasskeyChoice } from "./usePasskeyRegistration";

/** The message for a failed passkey step; a cancelled prompt says so. */
function failureText(e: unknown, fallback: string): string {
  return e instanceof PasskeyError && e.failure === "cancelled"
    ? "The passkey request was cancelled or timed out"
    : refusalMessage(e, fallback);
}

/**
 * The step for a page: `onSignedIn` is its ordinary success handler. With
 * `asserting` the sign-in already owes the assertion alone.
 */
export function useSignInPasskeyStep(
  onSignedIn: (result?: LoginSuccessResult) => void | Promise<void>,
  asserting = false,
) {
  /** The passkey is registered, or the account's; what remains is to use it. */
  const assertionOwed = ref(asserting);
  const busy = ref(false);
  const error = ref<string | null>(null);

  /**
   * The passkey the authenticator created, until the issuer answers its
   * finish: a finish without an answer is repeated with it.
   */
  let created: { passkey: Uint8Array; label?: string } | null = null;

  /** Finish the sign-in with an assertion of its passkey. */
  async function assert() {
    try {
      const started = await requestStepUp(StepUpMethod.WEBAUTHN, "pending");
      if (
        !started.challengeId ||
        started.challenge.oneofKind !== "webauthnOptions"
      ) {
        throw new Error("The issuer sent no passkey challenge");
      }
      const assertion = await getPasskey(started.challenge.webauthnOptions);
      // The session cookie arrives with the answer.
      await completeStepUp(
        StepUpMethod.WEBAUTHN,
        started.challengeId,
        { webauthnAssertion: assertion },
        "pending",
      );
      await onSignedIn();
    } catch (e) {
      error.value = failureText(e, "The passkey was not accepted");
    }
  }

  /**
   * Register the passkey the sign-in owes. It completes the sign-in when
   * nothing else is owed; when the passkey raised what the sign-in must
   * prove, the browser asks for its assertion at once.
   */
  async function register({ label, ...creation }: PasskeyChoice) {
    try {
      if (!created) {
        const started = await webAuthnRegistrationStart(label, "sign-in");
        created = {
          passkey: await createPasskey(started.options, creation),
          label,
        };
      }
      const sessionId = await finishSignInPasskeyRegistration(
        created.passkey,
        created.label,
      );
      created = null;
      await onSignedIn({ sessionId });
    } catch (e) {
      const refusal = rpcRefusal(e);
      // The issuer answered: this attempt is over. Without an answer the
      // finish may not have arrived, or its answer was lost: the same passkey
      // is sent again, which the issuer registers once.
      if (refusal) created = null;
      if (refusal?.reasonCode === ErrorReason.STEP_UP_REQUIRED) {
        assertionOwed.value = true;
        await assert();
      } else {
        error.value = failureText(e, "The passkey could not be added");
      }
    }
  }

  /** Run one ceremony at a time, the last failure cleared. */
  async function run(ceremony: () => Promise<void>) {
    if (busy.value) return;
    busy.value = true;
    error.value = null;
    try {
      await ceremony();
    } finally {
      busy.value = false;
    }
  }

  return {
    assertionOwed,
    busy,
    error,
    registerPasskey: (choice: PasskeyChoice = {}) =>
      run(() => register(choice)),
    assertPasskey: () => run(assert),
  };
}
