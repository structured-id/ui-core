/**
 * Proving a session, or the pending sign-in, with its passkey: the issuer's
 * challenge, the browser's assertion and the completion that delivers the
 * new session cookie.
 */
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import type { StepUpChallengeId } from "@structured-id/ids";
import {
  PasskeyError,
  commandOutcomeUnknown,
  getPasskey,
  refusalMessage,
} from "../../index";
import { completeStepUp, requestStepUp, type SteppingUp } from "./useAuthApi";

/**
 * The message for a failed passkey step: `fallback` is for a refusal, never
 * for a cancelled prompt or a call that got no answer.
 */
export function passkeyStepFailure(e: unknown, fallback: string): string {
  if (e instanceof PasskeyError && e.failure === "cancelled") {
    return "The passkey request was cancelled or timed out";
  }
  return factorStepFailure(e, fallback);
}

/**
 * The message for a failed step of any factor: `fallback` is for a refusal,
 * never for a call that got no answer, which may have been accepted and is
 * repeated as it was.
 */
export function factorStepFailure(e: unknown, fallback: string): string {
  return refusalMessage(
    e,
    commandOutcomeUnknown(e)
      ? "The server did not answer. Try again to continue"
      : fallback,
  );
}

/**
 * The step for the session `by` names. `proveWithPasskey` resolves once the
 * issuer completed it and throws what stopped it. A completion whose outcome
 * is unknown is kept: the next call sends the same one, without another
 * prompt, and an issuer that committed it delivers its result again. Any
 * answer of the issuer ends that attempt.
 */
export function usePasskeyStepUp(by: SteppingUp) {
  let sent: { challengeId: StepUpChallengeId; assertion: Uint8Array } | null =
    null;

  async function proveWithPasskey(): Promise<void> {
    if (!sent) {
      const started = await requestStepUp(StepUpMethod.WEBAUTHN, by);
      if (
        !started.challengeId ||
        started.challenge.oneofKind !== "webauthnOptions"
      ) {
        throw new Error("The issuer sent no passkey challenge");
      }
      sent = {
        assertion: await getPasskey(started.challenge.webauthnOptions),
        challengeId: started.challengeId,
      };
    }
    try {
      await completeStepUp(
        StepUpMethod.WEBAUTHN,
        sent.challengeId,
        { webauthnAssertion: sent.assertion },
        by,
      );
      sent = null;
    } catch (e) {
      if (!commandOutcomeUnknown(e)) sent = null;
      throw e;
    }
  }

  return { proveWithPasskey };
}
