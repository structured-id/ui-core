/**
 * Adding a passkey to the signed-in account: the installation decides whether
 * this session may enroll one, the device creates it, and only a finished
 * registration counts.
 */
import { ref } from "vue";
import { ProfileType } from "@structured-id/proto/sid/v1/identity/identity";
import {
  PasskeyError,
  createPasskey,
  refusalMessage,
  type PasskeyCreation,
} from "../../index";
import {
  webAuthnRegistrationFinish,
  webAuthnRegistrationStart,
} from "./useAuthApi";
import { fetchCurrentProfile } from "./useIdentityApi";
import { signInOfferApi } from "./useSignInOffer";

/** Whether this browser can create a passkey at all. */
export function passkeysSupported(): boolean {
  return typeof PublicKeyCredential !== "undefined";
}

/**
 * Whether the signed-in account may be offered a passkey here: the browser
 * creates them, the installation serves them, and the account is a local
 * one. An identity received from another issuer signs in with that issuer's
 * credentials and registers none here.
 */
export async function passkeyRegistrationOffered(): Promise<boolean> {
  if (!passkeysSupported()) return false;
  const [offer, profile] = await Promise.all([
    signInOfferApi().read(),
    fetchCurrentProfile(),
  ]);
  return offer.passkey && profile.profileType !== ProfileType.FEDERATED;
}

/** What the user chose for the passkey. */
export interface PasskeyChoice extends PasskeyCreation {
  /** Its name in the account's sign-in methods. */
  label?: string;
}

/** What each way a ceremony ended without a passkey tells the user. */
const FAILURE_TEXTS = {
  cancelled: "No passkey was added: the request was cancelled or timed out",
  "already-registered":
    "The passkey provider you chose already holds a passkey for this account",
  failed: "The passkey was not added",
} as const;

/**
 * The registration ceremony of a page: `adding` while it runs, then
 * `onAdded`, or `error` with why no passkey was added.
 */
export function usePasskeyRegistration(onAdded: () => void | Promise<void>) {
  const adding = ref(false);
  const error = ref<string | null>(null);

  /** Add a passkey, named `label` and created where `creation` says. */
  async function addPasskey({ label, ...creation }: PasskeyChoice = {}) {
    if (adding.value) return;
    adding.value = true;
    error.value = null;
    try {
      const started = await webAuthnRegistrationStart(label);
      await webAuthnRegistrationFinish(
        await createPasskey(started.options, creation),
        label,
      );
      await onAdded();
    } catch (e) {
      if (!(e instanceof PasskeyError)) {
        error.value = refusalMessage(e, FAILURE_TEXTS.failed);
      } else if (e.failure !== "aborted") {
        // A request the page stopped itself has nothing to tell.
        error.value = FAILURE_TEXTS[e.failure];
      }
    } finally {
      adding.value = false;
    }
  }

  return { adding, error, addPasskey };
}
