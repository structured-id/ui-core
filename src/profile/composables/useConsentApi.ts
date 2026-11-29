/**
 * Authorization consent interaction composable.
 *
 * Wraps AuthFlowServiceClient for the issuer's consent page: the review of
 * one authorization operation, the user's decision on the reviewed revision,
 * and the operation's durable state after a reload or a lost answer. The
 * browser's own IdP session authenticates every call; recording a decision
 * issues nothing, the page then follows the issuer continuation.
 */
import { getTransport } from "../../index";
import { AuthorizationOperationId } from "@structured-id/ids";
import { AuthFlowServiceClient } from "@structured-id/proto/sid/v1/authn/auth_flow.client";
import {
  AuthorizationStep,
  ClaimSharing,
  ConsentDecision,
  type ClaimChoice,
  type ConsentClaim,
  type ConsentDetails,
  type FlowState,
} from "@structured-id/proto/sid/v1/authn/auth_flow";
import { ClaimRequestLevel } from "@structured-id/proto/sid/v1/common/claims";

function client(): AuthFlowServiceClient {
  return new AuthFlowServiceClient(getTransport());
}

export { AuthorizationStep, ClaimSharing, ConsentDecision };
export type { ClaimChoice, ConsentClaim, ConsentDetails, FlowState };

export { ClaimRequestLevel };

/** A review as a page shows it; every reviewed claim is in exactly one part. */
export interface ConsentReviewParts {
  /** Claims approving can share: the profile holds a value for each. */
  offered: ConsentClaim[];
  /**
   * Claims the client asked for, can do without, and will not receive: the
   * profile holds no value. Not sharing them is no refusal.
   */
  absent: ConsentClaim[];
  /**
   * Claims the client requires that the profile holds no value for: no
   * approval of this review can complete the authorization.
   */
  requiredMissing: ConsentClaim[];
}

/** `review`'s claims by what a decision can do with each, in review order. */
export function consentReviewParts(review: ConsentDetails): ConsentReviewParts {
  const parts: ConsentReviewParts = {
    offered: [],
    absent: [],
    requiredMissing: [],
  };
  for (const claim of review.claims) {
    if (claim.value !== undefined) parts.offered.push(claim);
    else if (claim.level === ClaimRequestLevel.REQUIRED)
      parts.requiredMissing.push(claim);
    else parts.absent.push(claim);
  }
  return parts;
}

/** Display names of the standard claims (OIDC Core 1.0 §5.1). */
const CLAIM_LABELS: Record<string, string> = {
  name: "Name",
  given_name: "First name",
  family_name: "Last name",
  middle_name: "Middle name",
  preferred_username: "Username",
  email: "Email",
  phone_number: "Phone",
};

/** How claim `name` is shown to the user; an unknown claim keeps its name. */
export function consentClaimLabel(name: string): string {
  return CLAIM_LABELS[name] ?? name;
}

/**
 * What choosing `sharing` for a claim means, as the user reads it: the value
 * now, or the value now and its later changes.
 */
export function consentSharingLabel(sharing: ClaimSharing): string {
  switch (sharing) {
    case ClaimSharing.NONE:
      return "Don't share";
    case ClaimSharing.STATIC:
      return "Share once";
    case ClaimSharing.SUBSCRIBED:
      return "Share and keep updated";
    default:
      return "";
  }
}

/** The wire operation id of `reference`, the page's `operation` query value. */
function operationId(reference: string) {
  return AuthorizationOperationId.parse(reference).toWire();
}

/**
 * The review of the operation `reference`: what the client asks for, each
 * claim with its allowed sharing and the value approving discloses, the
 * revision and the CSRF value a decision on it carries.
 */
export async function getConsent(reference: string): Promise<ConsentDetails> {
  const { response } = await client().getConsent({
    operationId: operationId(reference),
  });
  return response;
}

/**
 * Record `decision` on the revision `review` showed, with one choice per
 * reviewed claim for an approval. A repeated identical decision answers the
 * committed state.
 */
export async function submitConsent(
  review: ConsentDetails,
  decision: ConsentDecision,
  choices: ClaimChoice[],
): Promise<FlowState> {
  const { response } = await client().submitConsent({
    operationId: review.operationId,
    revision: review.revision,
    csrfToken: review.csrfToken,
    decision,
    choices: decision === ConsentDecision.APPROVE ? choices : [],
  });
  return response;
}

/** The durable state of the operation `reference`, with its continuation while one is owed. */
export async function getFlowState(reference: string): Promise<FlowState> {
  const { response } = await client().getFlowState({
    operationId: operationId(reference),
  });
  return response;
}
