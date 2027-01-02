import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  getConsent: vi.fn(),
  getFlowState: vi.fn(),
  submitConsent: vi.fn(),
  presentHeld: vi.fn(),
}));

vi.mock("./useConsentApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./useConsentApi")>()),
  getConsent: api.getConsent,
  getFlowState: api.getFlowState,
  submitConsent: api.submitConsent,
  presentHeld: api.presentHeld,
}));

import {
  VECTOR_ROOT,
  vectorInclusion,
  vectorOpening,
} from "../../utils/profileTree.testing";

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
      .mockResolvedValueOnce({
        step: AuthorizationStep.APPROVED,
        continuationUri: "/continue",
      });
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
      [],
      [],
      false,
    );
  });

  // The invitation is accepted only by an answer of its own: approving waits
  // for it, either answer signs in, and a review read anew asks again.
  // Bug prevented: a sign-in that told the site whose invitation it was
  // without the holder saying so.
  it.each([true, false])(
    "asks whether the invitation is accepted (%s)",
    async (accepted) => {
      const invited = {
        ...review(1n, [EMAIL]),
        invitation: { siteName: "Recipes", applicationName: "" },
      };
      api.getConsent.mockResolvedValue(invited);
      api.submitConsent.mockRejectedValueOnce(new Error("ABORTED"));
      api.getFlowState.mockResolvedValue(AWAITING);
      const c = useConsentReview(() => "op", leave);
      await c.load();

      expect(c.complete.value).toBe(false);
      c.linkInvitation.value = accepted;
      expect(c.complete.value).toBe(true);
      await c.decide(ConsentDecision.APPROVE);

      expect(api.submitConsent.mock.calls[0][5]).toBe(accepted);
      expect(c.linkInvitation.value).toBeNull();
      expect(c.complete.value).toBe(false);
    },
  );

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
      step: AuthorizationStep.APPROVED,
      continuationUri: "/continue",
    });
    await c.checkAgain();
    expect(leave).toHaveBeenLastCalledWith({
      step: AuthorizationStep.APPROVED,
      continuationUri: "/continue",
    });
  });

  // An approval presents each shared value the review opened for the site,
  // checked against the reviewed root first; a value not shared is not
  // presented. Bug prevented: the page sending a value the issuer's version
  // does not commit to, or one the holder chose not to share.
  it("presents only the shared values whose openings hold", async () => {
    const given = await vectorOpening("given_name");
    const phone = await vectorOpening("phone_number");
    const shown = {
      ...review(1n, [
        { ...EMAIL, name: "given_name", value: "Dmitry", opening: given },
        { ...PHONE, value: "+380501234567", opening: phone },
      ]),
      root: VECTOR_ROOT,
    };
    api.getConsent.mockResolvedValue(shown);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "/c",
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();
    c.choices.phone_number = ClaimSharing.NONE;

    await c.decide(ConsentDecision.APPROVE);

    expect(api.submitConsent).toHaveBeenCalledWith(
      shown,
      ConsentDecision.APPROVE,
      [
        { name: "given_name", sharing: ClaimSharing.SUBSCRIBED },
        { name: "phone_number", sharing: ClaimSharing.NONE },
      ],
      [given],
      [],
      false,
    );
  });

  // A confirmation presented without its value is approvable: the review
  // gives its place, an approval sends that place, checked against the
  // reviewed root first, and never a value. Bug prevented: a required
  // confirmation shown as missing, or the page dropping it from the approval.
  it("presents a confirmation by its place alone", async () => {
    const phone = await vectorInclusion("phone_number");
    const shown = {
      ...review(1n, [
        {
          name: "phone_number",
          level: 1,
          allowed: [ClaimSharing.STATIC],
          type: 1,
          inclusion: phone,
        },
      ]),
      root: VECTOR_ROOT,
    };
    api.getConsent.mockResolvedValue(shown);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "/c",
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();
    expect(c.parts.value.requiredMissing).toEqual([]);
    expect(c.complete.value).toBe(true);

    await c.decide(ConsentDecision.APPROVE);

    expect(api.submitConsent).toHaveBeenCalledWith(
      shown,
      ConsentDecision.APPROVE,
      [{ name: "phone_number", sharing: ClaimSharing.STATIC }],
      [],
      [phone],
      false,
    );
  });

  // A place that does not lead to the reviewed root, here a substituted
  // path, is never sent: nothing is shared.
  it("sends no confirmation whose place does not hold", async () => {
    const phone = await vectorInclusion("phone_number");
    api.getConsent.mockResolvedValue({
      ...review(1n, [
        {
          name: "phone_number",
          level: 1,
          allowed: [ClaimSharing.STATIC],
          type: 1,
          inclusion: { ...phone, siblings: [...phone.siblings].reverse() },
        },
      ]),
      root: VECTOR_ROOT,
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);

    expect(api.submitConsent).not.toHaveBeenCalled();
    expect(c.error.value).not.toBeNull();
  });

  // An opening that does not lead to the reviewed root: nothing is sent and
  // the holder is told nothing was shared.
  it("sends no approval whose opening does not hold", async () => {
    const given = await vectorOpening("given_name");
    api.getConsent.mockResolvedValue({
      ...review(1n, [
        {
          ...EMAIL,
          name: "given_name",
          value: "Mallory",
          opening: { ...given, value: new TextEncoder().encode("Mallory") },
        },
      ]),
      root: VECTOR_ROOT,
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);

    expect(api.submitConsent).not.toHaveBeenCalled();
    expect(c.error.value).not.toBeNull();
  });

  // An operation the holder's consent already covers asks for nothing: its
  // held values are presented without a review, once their openings lead to
  // the held root, and the page follows the continuation. Bug prevented: a
  // choice shown or a decision recorded for a standing consent.
  it("presents a held disclosure without a review", async () => {
    const given = await vectorOpening("given_name");
    const held = {
      ...review(1n, []),
      step: AuthorizationStep.AWAITING_PRESENTATION,
      presentation: {
        revision: 2n,
        root: VECTOR_ROOT,
        shared: [given],
        attested: [await vectorInclusion("phone_number")],
      },
    };
    api.getConsent.mockResolvedValue(held);
    const presented = {
      step: AuthorizationStep.PRESENTED,
      continuationUri: "/c",
    };
    api.presentHeld.mockResolvedValue(presented);
    const c = useConsentReview(() => "op", leave);
    await c.load();

    expect(api.presentHeld).toHaveBeenCalledWith(held);
    expect(api.submitConsent).not.toHaveBeenCalled();
    expect(c.review.value).toBeNull();
    expect(leave).toHaveBeenLastCalledWith(presented);
  });

  // A held value whose opening does not lead to the held root is never
  // presented.
  it("presents nothing whose opening does not hold", async () => {
    const given = await vectorOpening("given_name");
    api.getConsent.mockResolvedValue({
      ...review(1n, []),
      step: AuthorizationStep.AWAITING_PRESENTATION,
      presentation: {
        revision: 2n,
        root: VECTOR_ROOT,
        shared: [{ ...given, leafIndex: 3 }],
        attested: [],
      },
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    expect(api.presentHeld).not.toHaveBeenCalled();
    expect(c.failure.value).not.toBeNull();
  });

  // A held confirmation whose place does not lead to the held root is never
  // presented either. Bug prevented: a held presentation carrying a place
  // the issuer's version does not commit to.
  it("presents no held confirmation whose place does not hold", async () => {
    const phone = await vectorInclusion("phone_number");
    api.getConsent.mockResolvedValue({
      ...review(1n, []),
      step: AuthorizationStep.AWAITING_PRESENTATION,
      presentation: {
        revision: 2n,
        root: VECTOR_ROOT,
        shared: [],
        attested: [{ ...phone, leafIndex: phone.leafIndex + 1 }],
      },
    });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    expect(api.presentHeld).not.toHaveBeenCalled();
    expect(c.failure.value).not.toBeNull();
  });

  // A state that neither continues nor ends the operation is a failure.
  it("fails a decided state that says nowhere to go", async () => {
    api.getConsent.mockResolvedValue(review(1n, [EMAIL]));
    api.submitConsent.mockResolvedValue({ step: AuthorizationStep.APPROVED });
    const c = useConsentReview(() => "op", leave);
    await c.load();

    await c.decide(ConsentDecision.APPROVE);

    expect(c.review.value).toBeNull();
    expect(c.failure.value).toBe("The issuer did not say where to continue");
  });
});
