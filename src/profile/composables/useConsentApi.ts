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
  type FieldInclusion,
  type FieldOpening,
  type FlowState,
  type HeldPresentation,
  type InvitationLink,
} from "@structured-id/proto/sid/v1/authn/auth_flow";
import type { InviteDisplay } from "@structured-id/proto/sid/v1/common/types";
import {
  ClaimRequestLevel,
  ClaimType,
} from "@structured-id/proto/sid/v1/common/claims";
import { opensAt, placedAt } from "../../utils/profileTree";

function client(): AuthFlowServiceClient {
  return new AuthFlowServiceClient(getTransport());
}

export { AuthorizationStep, ClaimSharing, ConsentDecision };
export type {
  ClaimChoice,
  ConsentClaim,
  ConsentDetails,
  FieldInclusion,
  FieldOpening,
  FlowState,
  HeldPresentation,
  InvitationLink,
};

/**
 * Whether every one of `inclusions` places its commitment at `root`, checked
 * here before anything is presented: a confirmation the issuer's version
 * does not commit to is never sent on.
 */
export async function inclusionsHold(
  root: Uint8Array,
  inclusions: FieldInclusion[],
): Promise<boolean> {
  for (const inclusion of inclusions) {
    if (!(await placedAt(root, inclusion))) return false;
  }
  return true;
}

/**
 * Whether `claim` is a confirmation the site receives without its value:
 * the review gives its place and no value.
 */
export function confirmsAlone(claim: ConsentClaim): boolean {
  return claim.inclusion !== undefined && claim.value === undefined;
}

/**
 * The places an approval of `review` with `choices` presents, in ascending
 * order of name: each confirmation shared that the review placed for the
 * site, without its value.
 */
export function presentedInclusions(
  review: ConsentDetails,
  choices: ClaimChoice[],
): FieldInclusion[] {
  return review.claims
    .filter(
      (claim) =>
        claim.inclusion !== undefined &&
        choices.some(
          (choice) =>
            choice.name === claim.name && choice.sharing !== ClaimSharing.NONE,
        ),
    )
    .map((claim) => claim.inclusion as FieldInclusion)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Whether every one of `openings` opens its value at `root`, checked here
 * before anything is presented: a value the issuer's version does not commit
 * to is never sent on.
 */
export async function openingsHold(
  root: Uint8Array,
  openings: FieldOpening[],
): Promise<boolean> {
  for (const opening of openings) {
    if (!(await opensAt(root, opening))) return false;
  }
  return true;
}

/**
 * The openings an approval of `review` with `choices` presents, in ascending
 * order of name: each value shared that the review opened for the site.
 */
export function presentedOpenings(
  review: ConsentDetails,
  choices: ClaimChoice[],
): FieldOpening[] {
  return review.claims
    .filter(
      (claim) =>
        claim.opening !== undefined &&
        choices.some(
          (choice) =>
            choice.name === claim.name && choice.sharing !== ClaimSharing.NONE,
        ),
    )
    .map((claim) => claim.opening as FieldOpening)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export { ClaimRequestLevel };

/** A review as a page shows it; every reviewed claim is in exactly one part. */
export interface ConsentReviewParts {
  /**
   * Claims approving can share: the profile holds a value for each, or its
   * source confirms it without the value.
   */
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
    // A confirmation presented without its value is approvable by its place.
    if (claim.value !== undefined || confirmsAlone(claim))
      parts.offered.push(claim);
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
 * How a value `claim` shares is named: a value the request accepts only with
 * its source's verification says that the verification goes with it. The
 * review names what is asked; an unprovable verification arrives with no
 * value and is never offered.
 */
export function consentValueLabel(claim: ConsentClaim): string {
  const label = consentClaimLabel(claim.name);
  return claim.requiresVerification
    ? `${label} · with its verification`
    : label;
}

/**
 * Whether `claim` asks for a verification: a confirmation, or a value the
 * request accepts only with its source's verification. Read from what the
 * request asks, never from an opening the review may carry.
 */
export function asksVerification(claim: ConsentClaim): boolean {
  return claim.type === ClaimType.ATTESTATION || claim.requiresVerification;
}

/**
 * How a requested verification of claim `name` that the review offers no
 * sharing for is named: the verification, never the bare value, and nothing
 * about whether a value is held or why the verification is unavailable.
 */
export function consentVerificationLabel(name: string): string {
  return `${consentClaimLabel(name)} verification`;
}

/** What the site does not receive with a confirmation of claim `name`. */
const WITHHELD: Record<string, string> = {
  email: "address",
  phone_number: "number",
};

/**
 * How a confirmation of claim `name` presented without its value is shown:
 * what the site learns, and that the value stays with the holder.
 */
export function consentConfirmationLabel(name: string): string {
  return `${consentClaimLabel(name)} verified · ${WITHHELD[name] ?? "value"} not shared`;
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

/** What the scopes of the installation's own APIs allow, as the user reads it. */
const SCOPE_LABELS: Record<string, string> = {
  "enrollment.acceptance.read": "See which invitation you accepted",
};

/** How scope `name` is shown to the user; an unknown scope keeps its name. */
export function consentScopeLabel(name: string): string {
  return SCOPE_LABELS[name] ?? name;
}

/**
 * What `invitation` invites to, as one line: the inviting application's own
 * words where it gave them, otherwise the application or the site by name.
 */
export function invitationText(invitation: {
  siteName: string;
  applicationName: string;
  display?: InviteDisplay;
}): string {
  const { display, applicationName, siteName } = invitation;
  if (display) {
    return `${display.inviterName} invited you to ${display.destinationName}`;
  }
  const to = applicationName || siteName;
  return to ? `You are invited to ${to}` : "You are invited";
}

/** The name or address the invitation of a review was sent to. */
export function invitedAs(invitation: InvitationLink): string {
  const { destination } = invitation;
  switch (destination.oneofKind) {
    case "email":
      return destination.email;
    case "username":
      return destination.username;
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
 * reviewed claim for an approval, the openings of the values it presents and
 * the places of the confirmations it presents without value, both checked by
 * the caller. `linkInvitation` accepts the invitation the review showed as
 * this account. A repeated identical decision answers the committed state.
 */
export async function submitConsent(
  review: ConsentDetails,
  decision: ConsentDecision,
  choices: ClaimChoice[],
  presented: FieldOpening[] = [],
  attested: FieldInclusion[] = [],
  linkInvitation = false,
): Promise<FlowState> {
  const approve = decision === ConsentDecision.APPROVE;
  const { response } = await client().submitConsent({
    operationId: review.operationId,
    revision: review.revision,
    csrfToken: review.csrfToken,
    decision,
    choices: approve ? choices : [],
    presented: approve ? presented : [],
    attested: approve ? attested : [],
    linkInvitation: approve && linkInvitation,
  });
  return response;
}

/**
 * Present the held disclosure of `review`, an operation awaiting only that:
 * no decision, the openings and places it gave, checked by the caller. A
 * repeat answers the committed state.
 */
export async function presentHeld(review: ConsentDetails): Promise<FlowState> {
  const { response } = await client().submitConsent({
    operationId: review.operationId,
    revision: review.revision,
    csrfToken: review.csrfToken,
    decision: ConsentDecision.UNSPECIFIED,
    choices: [],
    presented: review.presentation?.shared ?? [],
    attested: review.presentation?.attested ?? [],
    linkInvitation: false,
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
