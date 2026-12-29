/**
 * Passkey sign-in: the WebAuthn assertion ceremony at the issuer the sign-in
 * surface addresses, for the login the user typed or, with none, a
 * discoverable passkey that names its account itself. The page offers the
 * latter by itself in its login field's autofill, and either from a button.
 * The finish request gets the issuer's session like any other sign-in. The
 * browser side uses the browser's own JSON forms of the options and the
 * response (WebAuthn Level 3, 5.1.4), never a hand-built copy.
 */
import { getCurrentScope, onScopeDispose, ref } from "vue";
import type { SessionId } from "@structured-id/ids";
import {
  PasskeyError,
  getPasskey,
  passkeyAutofillAvailable,
  refusalMessage,
} from "../../index";
import {
  verifyCaptcha,
  webAuthnAuthenticationFinish,
  webAuthnAuthenticationStart,
} from "./useAuthApi";
import { onPageRestored } from "../pageRestored";
import type { PendingSignIn } from "../pendingSignIn";
import {
  withCaptcha,
  type CaptchaOptions,
  type CaptchaVerifier,
} from "./useCaptcha";

/** What the finished ceremony gives the caller. */
export interface PasskeySignIn {
  sessionId: SessionId;
  /** The second factor the sign-in still owes; null when it is complete. */
  pending: PendingSignIn | null;
}

/** How long the issuer keeps the challenge of a started ceremony. */
const CHALLENGE_LIFE_MS = 5 * 60 * 1000;

/**
 * How long an offer waiting in the autofill is kept when the field is
 * focused again; the last minute is left for the device's confirmation.
 */
const OFFER_FRESH_MS = CHALLENGE_LIFE_MS - 60 * 1000;

/** The issuer's side of the ceremony. */
export interface PasskeyIssuer {
  /**
   * A new challenge with the browser's options: for `login` as typed, or for
   * a passkey that names its account itself.
   */
  start: (login?: string) => Promise<{ options: Uint8Array }>;
  /**
   * Verify the assertion that signs a challenge of `start`; carries the
   * metadata of `spendCaptchaPass`, the pass of a CAPTCHA solved for it.
   */
  finish: (assertion: Uint8Array) => Promise<PasskeySignIn>;
  /** Exchange a CAPTCHA this issuer asked for, solved, for its pass. */
  verifyCaptcha: CaptchaVerifier;
}

/** The installation's own sign-in service. */
const installation: PasskeyIssuer = {
  start: webAuthnAuthenticationStart,
  async finish(assertion) {
    const finished = await webAuthnAuthenticationFinish(assertion);
    return { sessionId: finished.sessionId, pending: finished.pending };
  },
  verifyCaptcha,
};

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
  issuer: PasskeyIssuer = installation,
): Promise<PasskeySignIn> {
  const principal = login || undefined;
  return withCaptcha(
    async () => {
      const started = await issuer.start(principal);
      return issuer.finish(await getPasskey(started.options));
    },
    { ...captcha, verify: issuer.verifyCaptcha },
  );
}

/** Options of {@link usePasskeySignIn}. */
export interface PasskeySignInOptions {
  /**
   * Continues the sign-in: the page's ordinary success handler. `login` is
   * the one the ceremony was for, null when the passkey named its account.
   */
  onSuccess: (
    result: PasskeySignIn,
    login: string | null,
  ) => void | Promise<void>;
  /**
   * Where the ceremonies run, the offer's and the button's; the
   * installation's own sign-in service by default.
   */
  issuer?: PasskeyIssuer;
  /** The text shown for a refused sign-in; by its reason by default. */
  refusalText?: (error: unknown) => string;
  /** The button's ceremony; {@link passkeyCeremony} by default. */
  ceremony?: (
    login?: string | null,
    captcha?: CaptchaOptions,
  ) => Promise<PasskeySignIn>;
  /** How the page passes a CAPTCHA the issuer asks for. */
  captcha?: CaptchaOptions;
}

/**
 * Runs another way of signing in with the page's waiting passkey offer
 * withdrawn; the offer is made again when that way fails.
 */
export type WithoutPasskeyOffer = <T>(signIn: () => Promise<T>) => Promise<T>;

/** Whether the user or the page ended the request: there is nothing to tell. */
function dismissed(e: unknown): boolean {
  return (
    e instanceof PasskeyError &&
    (e.failure === "cancelled" || e.failure === "aborted")
  );
}

/** Passkey sign-in for a page: `loading` while it runs, then `onSuccess`. */
export function usePasskeySignIn(options: PasskeySignInOptions) {
  const issuer = options.issuer ?? installation;
  // The server's message is never shown.
  const refusalText =
    options.refusalText ?? ((e) => refusalMessage(e, "Sign-in failed"));
  const loading = ref(false);
  const error = ref<string | null>(null);

  /** The offer waiting in the autofill; one at a time. */
  let offer: { stop: AbortController; since: number } | null = null;
  /**
   * Another way of signing in is under way, or signed in: no passkey is
   * offered or asked for. The page disables that other way while `loading`.
   */
  const otherWay = ref(false);

  /** End the waiting offer: it can no longer sign anyone in. */
  function withdrawPasskeyOffer() {
    offer?.stop.abort();
    offer = null;
  }

  /** Continue with what `ceremony` signed in, or show why it was refused. */
  async function complete(
    login: string | null,
    ceremony: () => Promise<PasskeySignIn>,
  ) {
    loading.value = true;
    error.value = null;
    try {
      await options.onSuccess(await ceremony(), login);
    } catch (e) {
      if (!dismissed(e)) error.value = refusalText(e);
    } finally {
      loading.value = false;
    }
  }

  /** Sign in with a passkey, for `login` when one was typed. */
  async function signInWithPasskey(login?: string | null) {
    if (loading.value || otherWay.value) return;
    // The browser runs one request at a time, and the waiting one is not
    // bound to this login.
    withdrawPasskeyOffer();
    await complete(login || null, () =>
      options.ceremony
        ? options.ceremony(login, options.captcha)
        : passkeyCeremony(login, options.captcha, issuer),
    );
  }

  /**
   * Offer the browser's passkeys in the login field's autofill
   * (`autocomplete="username webauthn"`), without a prompt. Called when the
   * form is ready and whenever its login field is focused: an offer still
   * usable is kept, one that ended or whose challenge is about to expire is
   * replaced. An offer that cannot be made leaves the page as it is, with
   * its button.
   */
  async function offerPasskey() {
    if (loading.value || otherWay.value) return;
    if (offer && Date.now() - offer.since < OFFER_FRESH_MS) return;
    withdrawPasskeyOffer();
    const mine = { stop: new AbortController(), since: Date.now() };
    offer = mine;
    let assertion: Uint8Array;
    try {
      // The offer is kept: a browser without autofill is asked once.
      if (!(await passkeyAutofillAvailable())) return;
      const started = await issuer.start();
      assertion = await getPasskey(started.options, {
        conditional: true,
        signal: mine.stop.signal,
      });
    } catch {
      if (offer === mine) offer = null;
      return;
    }
    // Withdrawn while the device confirmed: another way in took over.
    if (offer !== mine) return;
    offer = null;
    // A field left focused keeps its offer past the challenge's life; the
    // issuer would refuse that assertion.
    let picked: Uint8Array | null =
      Date.now() - mine.since < CHALLENGE_LIFE_MS ? assertion : null;
    await complete(null, () =>
      withCaptcha(
        async () => {
          const first = picked;
          picked = null;
          // The challenge expired, or a CAPTCHA refusal spent it: ask again.
          return issuer.finish(
            first ?? (await getPasskey((await issuer.start()).options)),
          );
        },
        { ...options.captcha, verify: issuer.verifyCaptcha },
      ),
    );
  }

  /**
   * Run another way of signing in: the waiting offer ends before it, and is
   * made again when it did not sign in.
   */
  const withoutPasskeyOffer: WithoutPasskeyOffer = async (signIn) => {
    const offered = offer !== null;
    withdrawPasskeyOffer();
    otherWay.value = true;
    try {
      return await signIn();
    } catch (e) {
      otherWay.value = false;
      if (offered) void offerPasskey();
      throw e;
    }
  };

  if (getCurrentScope()) onScopeDispose(withdrawPasskeyOffer);
  // Left for another issuer and come back: that way did not sign in here.
  onPageRestored(() => (otherWay.value = false));

  return {
    signInWithPasskey,
    offerPasskey,
    withoutPasskeyOffer,
    loading,
    otherWay,
    error,
  };
}
