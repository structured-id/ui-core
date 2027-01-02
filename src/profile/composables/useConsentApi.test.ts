import { describe, it, expect, vi, beforeEach } from "vitest";
import { AuthorizationOperationId } from "@structured-id/ids";
import {
  AuthorizationStep,
  ClaimRequestLevel,
  ClaimSharing,
  ConsentDecision,
  confirmsAlone,
  consentClaimLabel,
  consentConfirmationLabel,
  consentValueLabel,
  consentReviewParts,
  consentSharingLabel,
  getConsent,
  getFlowState,
  invitationText,
  invitedAs,
  presentedInclusions,
  submitConsent,
  type ConsentClaim,
  type ConsentDetails,
  type InvitationLink,
} from "./useConsentApi";

const mockGetConsent = vi.fn();
const mockSubmitConsent = vi.fn();
const mockGetFlowState = vi.fn();

vi.mock("../../index", () => ({
  getTransport: vi.fn(),
}));

vi.mock("@structured-id/proto/sid/v1/authn/auth_flow.client", () => ({
  // Called with `new`: a constructor mock must be a `function`, not an arrow.
  AuthFlowServiceClient: vi.fn().mockImplementation(function () {
    return {
      getConsent: mockGetConsent,
      submitConsent: mockSubmitConsent,
      getFlowState: mockGetFlowState,
    };
  }),
}));

const REFERENCE = "019290a4-7b3c-7d2e-8f00-112233445566";
const WIRE = AuthorizationOperationId.parse(REFERENCE).toWire();

function review(): ConsentDetails {
  return {
    operationId: WIRE,
    revision: 4n,
    csrfToken: new Uint8Array([1, 2, 3]),
    issuer: "https://sid.example.com",
    clientId: "app",
    clientName: "App",
    resource: "https://api.sid.example.com",
    scopes: ["openid", "email"],
    claims: [],
    identityDisplayName: "Alice",
    step: AuthorizationStep.AWAITING_CONSENT,
    root: new Uint8Array(),
  };
}

describe("useConsentApi", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // The page reads the operation it was sent to by its reference only; the
  // session decides whether it may.
  it("reads the review of the referenced operation", async () => {
    mockGetConsent.mockResolvedValue({ response: review() });

    const got = await getConsent(REFERENCE);

    expect(mockGetConsent).toHaveBeenCalledWith({ operationId: WIRE });
    expect(got.revision).toBe(4n);
  });

  // A reference that is not an operation id is refused before any call.
  it("refuses a malformed reference without a call", async () => {
    await expect(getConsent("not-an-id")).rejects.toThrow();
    expect(mockGetConsent).not.toHaveBeenCalled();
  });

  // An approval carries the reviewed revision, its CSRF value and the
  // choices; a denial carries no choices.
  it("submits the decision on the reviewed revision", async () => {
    mockSubmitConsent.mockResolvedValue({
      response: {
        operationId: WIRE,
        step: AuthorizationStep.APPROVED,
        continuationUri: "https://sid.example.com/oauth2/authorize?operation=x",
      },
    });
    const choices = [{ name: "email", sharing: ClaimSharing.STATIC }];

    const state = await submitConsent(
      review(),
      ConsentDecision.APPROVE,
      choices,
    );

    expect(mockSubmitConsent).toHaveBeenCalledWith({
      operationId: WIRE,
      revision: 4n,
      csrfToken: new Uint8Array([1, 2, 3]),
      decision: ConsentDecision.APPROVE,
      choices,
      presented: [],
      attested: [],
      linkInvitation: false,
    });
    expect(state.step).toBe(AuthorizationStep.APPROVED);

    // A denial presents nothing, whatever was passed.
    const opening = {
      name: "email",
      schemaVersion: "v1",
      value: new Uint8Array([1]),
      salt: new Uint8Array(32),
      leafIndex: 0,
      siblings: [],
    };
    const place = {
      name: "email",
      schemaVersion: "v1",
      commitment: new Uint8Array(32),
      leafIndex: 0,
      siblings: [],
    };
    await submitConsent(
      review(),
      ConsentDecision.DENY,
      choices,
      [opening],
      [place],
      true,
    );
    expect(mockSubmitConsent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        decision: ConsentDecision.DENY,
        choices: [],
        presented: [],
        attested: [],
        linkInvitation: false,
      }),
    );
  });

  // The invitation is named in the inviting application's words, or by the
  // application or site alone; the address or name it went to is shown as
  // the issuer resolved it, and nothing is made up for an unknown one.
  it("names an invitation and whom it was sent to", () => {
    const sent = { siteName: "Recipes", applicationName: "Kitchen" };
    const display = { inviterName: "Bob", destinationName: "Sunday dinner" };
    expect(invitationText({ ...sent, display })).toBe(
      "Bob invited you to Sunday dinner",
    );
    expect(invitationText(sent)).toBe("You are invited to Kitchen");
    expect(invitationText({ ...sent, applicationName: "" })).toBe(
      "You are invited to Recipes",
    );
    expect(invitationText({ siteName: "", applicationName: "" })).toBe(
      "You are invited",
    );
    const to = (destination: InvitationLink["destination"]) =>
      invitedAs({ ...sent, destination });
    expect(to({ oneofKind: "email", email: "a@sid.example.com" })).toBe(
      "a@sid.example.com",
    );
    expect(to({ oneofKind: "username", username: "alice" })).toBe("alice");
    expect(to({ oneofKind: undefined })).toBe("");
  });

  // A confirmation presented without its value is offered, never a missing
  // value, and an approval presents its place, sorted by name, only when it
  // is shared. Bug prevented: a required confirmation blocking the approval,
  // or a place sent for a confirmation the holder declined.
  it("offers and presents a confirmation by its place", () => {
    const place = {
      name: "email",
      schemaVersion: "v1",
      commitment: new Uint8Array(32),
      leafIndex: 1,
      siblings: [],
    };
    const confirmed = {
      name: "email",
      level: ClaimRequestLevel.REQUIRED,
      allowed: [ClaimSharing.STATIC],
      type: 1,
      inclusion: place,
    };
    const shown = { ...review(), claims: [confirmed] } as never;
    expect(consentReviewParts(shown)).toEqual({
      offered: [confirmed],
      absent: [],
      requiredMissing: [],
    });
    expect(confirmsAlone(confirmed as never)).toBe(true);
    expect(
      presentedInclusions(shown, [
        { name: "email", sharing: ClaimSharing.STATIC },
      ]),
    ).toEqual([place]);
    expect(
      presentedInclusions(shown, [
        { name: "email", sharing: ClaimSharing.NONE },
      ]),
    ).toEqual([]);
    expect(consentConfirmationLabel("email")).toBe(
      "Email verified · address not shared",
    );
  });

  // A value the request accepts only with its source's verification is
  // named so; a bare value keeps its plain name.
  it("names a value asked with its verification", () => {
    expect(
      consentValueLabel({ name: "email", requiresVerification: true } as never),
    ).toBe("Email · with its verification");
    expect(
      consentValueLabel({
        name: "email",
        requiresVerification: false,
      } as never),
    ).toBe("Email");
  });

  it("reads the operation state after a reload", async () => {
    mockGetFlowState.mockResolvedValue({
      response: { operationId: WIRE, step: AuthorizationStep.AWAITING_CONSENT },
    });

    const state = await getFlowState(REFERENCE);

    expect(mockGetFlowState).toHaveBeenCalledWith({ operationId: WIRE });
    expect(state.step).toBe(AuthorizationStep.AWAITING_CONSENT);
  });

  it("propagates gRPC errors", async () => {
    mockGetConsent.mockRejectedValue(new Error("NOT_FOUND"));
    await expect(getConsent(REFERENCE)).rejects.toThrow("NOT_FOUND");
  });

  // A review is read once into what a page shows: the claims approving can
  // share (the profile has a value), the claims asked for that will not be
  // received, and the required claims the profile lacks, which no approval
  // can satisfy. Every reviewed claim is in exactly one of them, in order.
  // Regression: pages listed a claim without a value as a row with nothing
  // to choose, and a missing required claim looked like an optional one.
  it("reads a review into what can be shared, what is absent and what is required and missing", () => {
    const claim = (
      name: string,
      level: ClaimRequestLevel,
      value?: string,
    ): ConsentClaim => ({
      name,
      level,
      allowed:
        value === undefined ? [ClaimSharing.NONE] : [ClaimSharing.STATIC],
      type: 0,
      value,
      requiresVerification: false,
    });
    const details = review();
    details.claims = [
      claim("email", ClaimRequestLevel.REQUIRED, "alice@sid.example.com"),
      claim("given_name", ClaimRequestLevel.OPTIONAL),
      claim("phone_number", ClaimRequestLevel.REQUIRED),
      claim("name", ClaimRequestLevel.OPTIONAL, "Alice"),
      claim("department", ClaimRequestLevel.DEMANDED),
    ];

    const parts = consentReviewParts(details);

    const names = (claims: ConsentClaim[]) => claims.map((c) => c.name);
    expect(names(parts.offered)).toEqual(["email", "name"]);
    expect(names(parts.absent)).toEqual(["given_name", "department"]);
    expect(names(parts.requiredMissing)).toEqual(["phone_number"]);
  });

  // A standard claim is shown by a name the user reads; a claim this
  // library does not know keeps the name the application registered.
  it("names the standard claims for display", () => {
    expect(consentClaimLabel("given_name")).toBe("First name");
    expect(consentClaimLabel("preferred_username")).toBe("Username");
    expect(consentClaimLabel("email")).toBe("Email");
    expect(consentClaimLabel("department")).toBe("department");
  });

  // Each sharing is named by what it does, so a page never shares a claim
  // without saying whether the application also gets its later changes.
  it("names each sharing by what it means", () => {
    expect(consentSharingLabel(ClaimSharing.NONE)).toBe("Don't share");
    expect(consentSharingLabel(ClaimSharing.STATIC)).toBe("Share once");
    expect(consentSharingLabel(ClaimSharing.SUBSCRIBED)).toBe(
      "Share and keep updated",
    );
  });
});
