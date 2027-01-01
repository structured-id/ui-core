import { commandOutcomeUnknown, rpcReason } from "../../utils/rpcRefusal";

/**
 * Whether `e` is the issuer's own answer refusing a continuation: SID states
 * every refusal with its reason (`google.rpc.ErrorInfo`). A failure without
 * one never reached the issuer, and one whose status says the issuer cannot
 * answer now decided nothing: both are worth a retry.
 */
export function refusesTheContinuation(e: unknown): boolean {
  return rpcReason(e) !== null && !commandOutcomeUnknown(e);
}
