import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getConsent: vi.fn(),
  getFlowState: vi.fn(),
  submitConsent: vi.fn(),
}));

vi.mock("./useConsentApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useConsentApi")>()),
  getConsent: api.getConsent,
  getFlowState: api.getFlowState,
  submitConsent: api.submitConsent,
}));

import {
  AuthorizationStep,
  ClaimSharing,
  ConsentDecision,
} from "./useConsentApi";
import { useConsentReview } from "./useConsentReview";

// Required: only the value with its later changes.
const EMAIL = {
  name: "email",
  level: 1,
  allowed: [ClaimSharing.SUBSCRIBED],
  type: 0,
  value: "alice@sid.example.com",
};
// Optional: the value once or not at all.
const PHONE = {
  name: "phone_number",
  level: 3,
  allowed: [ClaimSharing.NONE, ClaimSharing.STATIC],
  type: 0,
  value: "+15550100",
};
// Asked for, but the profile has no value.
const ABSENT = {
  name: "family_name",
  level: 3,
  allowed: [ClaimSharing.NONE],
  type: 0,
};

function review(revision: bigint, claims: object[]) {
  return {
    operationId: { value: new Uint8Array(16) },
    revision,
    csrfToken: new Uint8Array([1]),
    issuer: "https://sid.example.com",
    clientId: "app",
    clientName: "App",
    resource: "",
    scopes: ["openid"],
    identityDisplayName: "alice",
    claims,
  };
}

const AWAITING = { step: AuthorizationStep.AWAITING_CONSENT };
const leave = vi.fn((state: { continuationUri?: string }) =>
  Boolean(state.continuationUri),
);

beforeEach(() => {
  vi.resetAllMocks();
  leave.mockImplementation((state) => Boolean(state.continuationUri));
});

describe("the consent review", () => {
  // Choices come from the review alone: a value with one allowed sharing is
  // chosen in advance, one with several waits for the holder, and a value the
  // profile lacks has no choice.
  it("preselects only a value with a single allowed sharing", async () => {
    api.getConsent.mockResolvedValue(review(1n, [EMAIL, PHONE, ABSENT]));
    const c = useConsentReview(() => "op", leave);
    await c.load();

    expect({ ...c.choices }).toEqual({ email: ClaimSharing.SUBSCRIBED });
    expect(c.complete.value).toBe(false);
  });

  // Regression: a choice made for a value of the old review was carried by
  // claim name into the review read anew. A value removed since has no
  // choice, and the next decision shares only what the new review shows.
  it("carries no choice for a value the new review no longer shows", async () => {
    api.getConsent
      .mockResolvedValueOnce(review(1n, [EMAIL, PHONE]))
      .mockResolvedValueOnce(review(2n, [EMAIL]));
    api.submitConsent
      .mockRejectedValueOnce(new Error("ABORTED"))
      .mockResolvedValueOnce({ step: 2, continuationUri: "/continue" });
    api.getFlowState.mockResolvedValue(AWAITING);
    const c = useConsentReview(() => "op", leave);
    await c.load();
    c.choices.phone_number = ClaimSharing.STATIC;

    await c.decide(ConsentDecision.APPROVE);

    expect(c.review.value?.revision).toBe(2n);
    expect(c.choices.phone_number).toBeUndefined();
    expect(c.error.value).not.toBeNull();
    await c.decide(ConsentDecision.APPROVE);
    expect(api.submitConsent).toHaveBeenLastCalledWith(
      review(2n, [EMAIL]),
      ConsentDecision.APPROVE,
      [{ name: "email", sharing: ClaimSharing.SUBSCRIBED }],
    );
  });

  // Regression: a review that could not be read anew left the old review on
  // the page, so its approval stayed available. A failed refresh shows no
  // review, and nothing can be decided.
  it("offers no decision after a refresh that fails", async () => {
    api.getConsent
      .mockResolvedValueOnce(review(1n, [EMAIL]))
      .mockRejectedValueOnce(new Error("UNAVAILABLE"));
    api.submitConsent.mockRejectedValueOnce(new Error("ABORTED"));
    api.getFlowState.mockResolvedValue(AWAITING);
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);

    expect(c.review.value).toBeNull();
    expect(c.failure.value).not.toBeNull();
    await c.decide(ConsentDecision.APPROVE);
    expect(api.submitConsent).toHaveBeenCalledOnce();
  });

  // A decision whose outcome is not known is not followed by another one;
  // the state read again resumes the decision that was recorded.
  it("sends no second decision while the outcome is not known", async () => {
    api.getConsent.mockResolvedValue(review(1n, [EMAIL]));
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);
    expect(c.unconfirmed.value).toBe(true);
    await c.decide(ConsentDecision.DENY);
    expect(api.submitConsent).toHaveBeenCalledOnce();

    api.getFlowState.mockResolvedValue({
      step: 2,
      continuationUri: "/continue",
    });
    await c.checkAgain();
    expect(leave).toHaveBeenLastCalledWith({
      step: 2,
      continuationUri: "/continue",
    });
  });

  // A state that neither continues nor ends the operation is a failure.
  it("fails a decided state that says nowhere to go", async () => {
    api.getConsent.mockResolvedValue(review(1n, [EMAIL]));
    api.submitConsent.mockResolvedValue({ step: 2 });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);

    expect(c.review.value).toBeNull();
    expect(c.failure.value).toBe("The issuer did not say where to continue");
  });
});
