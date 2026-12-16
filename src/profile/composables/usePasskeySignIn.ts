/**
 * Passkey sign-in: the WebAuthn assertion ceremony at the issuer the sign-in
 * surface addresses, for the login the user typed or, with none, a
 * discoverable passkey that names its account itself. The finish request
 * gets the issuer's session like any other sign-in. The browser side uses
 * the browser's own JSON forms of the options and the response (WebAuthn
 * Level 3, 5.1.4), never a hand-built copy.
 */
import { ref } from "vue";
import type { SessionId } from "@structured-id/ids";
import { PasskeyError, getPasskey, refusalMessage } from "../../index";
import {
  webAuthnAuthenticationFinish,
  webAuthnAuthenticationStart,
} from "./useAuthApi";
import type { PendingSignIn } from "../pendingSignIn";
import { withCaptcha, type CaptchaOptions } from "./useCaptcha";

/** What the finished ceremony gives the caller. */
export interface PasskeySignIn {
  sessionId: SessionId;
  /** The second factor the sign-in still owes; null when it is complete. */
  pending: PendingSignIn | null;
}

/**
 * Run the whole ceremony: challenge, the device's assertion, verification.
 * The server finds the ceremony by the challenge the assertion signs.
 *
 * With `login` (as typed) the ceremony is for that account only: the issuer
 * binds it to the ceremony and accepts at the finish only a passkey of the
 * account it resolves to. Without one the passkey names its account itself
 * (discoverable). The start reveals nothing about whether the login exists.
 *
 * A sign-in the issuer asks to solve a CAPTCHA first runs the ceremony
 * again, its first challenge spent, once `captcha` passed it.
 */
export async function passkeyCeremony(
  login?: string | null,
  captcha?: CaptchaOptions,
): Promise<PasskeySignIn> {
  const principal = login || undefined;
  return withCaptcha(async () => {
    const started = await webAuthnAuthenticationStart(principal);
    const assertion = await getPasskey(started.options);
    const finished = await webAuthnAuthenticationFinish(assertion);
    return { sessionId: finished.sessionId, pending: finished.pending };
  }, captcha);
}

/** Options of {@link usePasskeySignIn}. */
export interface PasskeySignInOptions {
  /** Continues the sign-in: the page's ordinary success handler. */
  onSuccess: (result: PasskeySignIn) => void | Promise<void>;
  /** The ceremony; {@link passkeyCeremony} by default. */
  ceremony?: (
    login?: string | null,
    captcha?: CaptchaOptions,
  ) => Promise<PasskeySignIn>;
  /** How the page passes a CAPTCHA the issuer asks for. */
  captcha?: CaptchaOptions;
}

/** Passkey sign-in for a page: `loading` while it runs, then `onSuccess`. */
export function usePasskeySignIn(options: PasskeySignInOptions) {
  const loading = ref(false);
  const error = ref<string | null>(null);

  /** Sign in with a passkey, for `login` when one was typed. */
  async function signInWithPasskey(login?: string | null) {
    loading.value = true;
    error.value = null;
    try {
      await options.onSuccess(
        await (options.ceremony ?? passkeyCeremony)(login, options.captcha),
      );
    } catch (e) {
      // A refusal by its reason; the server's message is never shown.
      error.value =
        e instanceof PasskeyError && e.failure === "cancelled"
          ? "Request was cancelled or timed out"
          : refusalMessage(e, "Sign-in failed");
    } finally {
      loading.value = false;
    }
  }

  return { signInWithPasskey, loading, error };
}
