/**
 * The authorization request a sign-in page was sent to complete, as its
 * issuer confirms it. The page sends its continuation (`rd`) to its own
 * installation's sign-in surface, never to the host `rd` names; the issuer
 * there checks the request it kept, its client and redirect URI, and answers
 * without taking the request, so showing or reloading the page consumes
 * nothing. Only a confirmed request lets the page start a ceremony for it.
 *
 * The answer names the requesting client, the branches the issuer admits for
 * this request, and a step-up when the browser's live session at that issuer
 * falls short of what the request requires: the page then steps that session
 * up instead of starting a new sign-in. A sign-in pending at the issuer for
 * the request goes on to the second-factor page with what it still owes.
 */
import { ref } from "vue";
import { rpcReason } from "../../utils/rpcRefusal";
import { readSignInContext, type SignInContextAnswer } from "./useAuthApi";
import { holdPendingSignIn } from "../pendingSignIn";
import { holdSignInStepUp } from "../signInStepUp";

/** Where the page stands with its continuation. */
export type SignInContextState =
  /** No continuation: a direct sign-in to the installation's account. */
  | "direct"
  /** The issuer has not answered yet. */
  | "reading"
  /** The issuer confirmed the request. */
  | "confirmed"
  /** The issuer refused the continuation: no ceremony starts for it. */
  | "refused"
  /** The issuer could not be reached; a retry reads again. */
  | "failed";

/** The read the page makes; the sign-in surface's issuer by default. */
export type ReadSignInContext = (
  continuation: string,
) => Promise<SignInContextAnswer>;

/**
 * Whether `e` is the issuer's own answer refusing the continuation: SID
 * states every refusal with its reason (`google.rpc.ErrorInfo`). A failure
 * without one never reached the issuer and is worth a retry.
 */
function refusesTheContinuation(e: unknown): boolean {
  return rpcReason(e) !== null;
}

/**
 * The sign-in page's confirmed request. `rd` gives the page's continuation
 * as it arrived; `load` reads it when the page opens and on a retry. A
 * step-up the issuer offers is held for the step-up page, a sign-in pending
 * there for the second-factor page, each with its CSRF token; an answer
 * without one leaves an earlier record in place, so a completion whose
 * answer was lost is repeated with the same token.
 */
export function useSignInContext(
  rd: () => unknown,
  read: ReadSignInContext = readSignInContext,
) {
  const state = ref<SignInContextState>("reading");
  const context = ref<SignInContextAnswer | null>(null);

  async function load() {
    const continuation = rd();
    context.value = null;
    if (typeof continuation !== "string" || !continuation) {
      state.value = "direct";
      return;
    }
    state.value = "reading";
    try {
      const answer = await read(continuation);
      if (answer.stepUp) holdSignInStepUp(answer.stepUp);
      if (answer.pending) holdPendingSignIn(answer.pending);
      context.value = answer;
      state.value = "confirmed";
    } catch (e) {
      state.value = refusesTheContinuation(e) ? "refused" : "failed";
    }
  }

  return { state, context, load };
}
