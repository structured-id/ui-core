/**
 * The prompt to register a passkey after a sign-in without one. Whether it is
 * shown, and how prominently, is the installation's decision, counted from
 * the dismissals it recorded; the page adds no rule of its own.
 */
import { computed, ref } from "vue";
import {
  PasskeyPromptMode,
  type PasskeyPromptState,
} from "@structured-id/proto/sid/v1/identity/identity";
import {
  dismissPasskeyPrompt,
  fetchPasskeyPromptState,
} from "./useIdentityApi";
import { passkeysSupported } from "./usePasskeyRegistration";

/** How the prompt is shown. */
export type PasskeyPromptForm = "banner" | "modal";

/** The prompt of a signed-in page. */
export function usePasskeyPrompt() {
  const state = ref<PasskeyPromptState | null>(null);
  /** Answered on this page: dismissed, or a passkey was added. */
  const answered = ref(false);

  /** The policy requires a passkey: the prompt cannot be dismissed. */
  const required = computed(
    () => state.value?.mode === PasskeyPromptMode.REQUIRED,
  );

  /** How to show the prompt now; null shows none. */
  const form = computed<PasskeyPromptForm | null>(() => {
    if (answered.value || !state.value) return null;
    switch (state.value.decision) {
      case "modal":
        // A dialog nobody can close would hold the whole page.
        return required.value ? "banner" : "modal";
      case "banner":
        return "banner";
      default:
        return null;
    }
  });

  /** Ask the installation; without an answer nothing is prompted. */
  async function load() {
    if (answered.value || !passkeysSupported()) return;
    try {
      state.value = await fetchPasskeyPromptState();
    } catch {
      state.value = null;
    }
  }

  /** The user has a passkey now. */
  function added() {
    answered.value = true;
  }

  /**
   * Put the prompt off. It closes at once; a dismissal the installation could
   * not record leaves the prompt to its next sign-in, uncounted.
   */
  async function dismiss() {
    answered.value = true;
    try {
      await dismissPasskeyPrompt();
    } catch {
      // Nothing to tell: the user asked only to close it.
    }
  }

  return { form, required, load, added, dismiss };
}
