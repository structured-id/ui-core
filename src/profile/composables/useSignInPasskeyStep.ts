/**
 * The passkey step of a pending sign-in: the registration its policy requires
 * of an account without one, then that passkey's assertion when the issuer
 * asks for it. The pending record names the step still owed, so a page opened
 * again resumes it.
 */
import { ref } from "vue";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";
import { commandOutcomeUnknown, createPasskey, rpcRefusal } from "../../index";
import {
  finishSignInPasskeyRegistration,
  webAuthnRegistrationStart,
} from "./useAuthApi";
import type { LoginSuccessResult } from "./useLoginSuccess";
import type { PasskeyChoice } from "./usePasskeyRegistration";
import { passkeyStepFailure, usePasskeyStepUp } from "./usePasskeyStepUp";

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
  const { proveWithPasskey } = usePasskeyStepUp("pending");

  /**
   * The passkey the authenticator created, until the issuer answers its
   * finish: a finish without an answer is repeated with it.
   */
  let created: { passkey: Uint8Array; label?: string } | null = null;

  /** Finish the sign-in with an assertion of its passkey. */
  async function assert() {
    try {
      await proveWithPasskey();
      await onSignedIn();
    } catch (e) {
      error.value = passkeyStepFailure(e, "The passkey was not accepted");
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
      // The issuer answered: this attempt is over. Without an answer the
      // finish may not have arrived, or its answer was lost: the same passkey
      // is sent again, which the issuer registers once.
      if (!commandOutcomeUnknown(e)) created = null;
      if (rpcRefusal(e)?.reasonCode === ErrorReason.STEP_UP_REQUIRED) {
        assertionOwed.value = true;
        await assert();
      } else {
        error.value = passkeyStepFailure(e, "The passkey could not be added");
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
