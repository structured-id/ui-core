import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const api = vi.hoisted(() => ({
  getConsent: vi.fn(),
  getFlowState: vi.fn(),
  submitConsent: vi.fn(),
}));

// Wire enum values, as protobuf-ts generates them; hoisted with the mock.
const { SHARING, DECISION } = vi.hoisted(() => ({
  SHARING: { UNSPECIFIED: 0, NONE: 1, STATIC: 2, SUBSCRIBED: 3 },
  DECISION: { UNSPECIFIED: 0, APPROVE: 1, DENY: 2 },
}));

// Only the calls to the issuer are replaced: the review reading, the names
// shown and the shared review and decision logic are the library's own.
vi.mock("../../composables/useConsentApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../composables/useConsentApi")>()),
  ClaimSharing: SHARING,
  ConsentDecision: DECISION,
  getConsent: api.getConsent,
  getFlowState: api.getFlowState,
  submitConsent: api.submitConsent,
}));

// A refusal is shown by the page's own text, never the server's message.
vi.mock("../../../utils/rpcRefusal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../utils/rpcRefusal")>()),
  refusalMessage: (_e: unknown, fallback: string) => fallback,
}));

vi.mock("../../index", async () => {
  const consent = await import("../../composables/useConsentApi");
  const review = await import("../../composables/useConsentReview");
  return {
    ClaimSharing: consent.ClaimSharing,
    ConsentDecision: consent.ConsentDecision,
    AuthorizationStep: consent.AuthorizationStep,
    asksVerification: consent.asksVerification,
    confirmsAlone: consent.confirmsAlone,
    consentVerificationLabel: consent.consentVerificationLabel,
    consentClaimLabel: consent.consentClaimLabel,
    consentConfirmationLabel: consent.consentConfirmationLabel,
    consentScopeLabel: consent.consentScopeLabel,
    invitationText: consent.invitationText,
    invitedAs: consent.invitedAs,
    consentSharingLabel: consent.consentSharingLabel,
    consentValueLabel: consent.consentValueLabel,
    useConsentReview: review.useConsentReview,
  };
});

const query: Record<string, string> = {};
vi.mock("vue-router", () => ({ useRoute: () => ({ query }) }));

import ConsentPage from "./ConsentPage.vue";
import { AuthorizationStep } from "../../composables/useConsentApi";
import { ClaimType } from "@structured-id/proto/sid/v1/common/claims";
import { fieldLeaf, innerNode, leafNode } from "../../../utils/profileTree";

const OPERATION = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d9e";

// Required, only subscribed sharing allowed.
const EMAIL = {
  name: "email",
  level: 1,
  allowed: [SHARING.SUBSCRIBED],
  type: ClaimType.DATA,
  value: "alice@sid.example.com",
};
// Optional, the value once or not at all.
const PHONE = {
  name: "phone_number",
  level: 3,
  allowed: [SHARING.NONE, SHARING.STATIC],
  type: ClaimType.DATA,
  value: "+15550100",
};
// Optional, the value once or with its later changes.
const NAME = {
  name: "name",
  level: 3,
  allowed: [SHARING.NONE, SHARING.STATIC, SHARING.SUBSCRIBED],
  type: ClaimType.DATA,
  value: "Alice",
};

const REVIEW = {
  operationId: { value: new Uint8Array(16) },
  revision: 3n,
  csrfToken: new Uint8Array([1]),
  issuer: "https://sid.example.com",
  clientId: "app",
  clientName: "App",
  resource: "",
  scopes: ["openid"],
  identityDisplayName: "alice",
  claims: [EMAIL, PHONE],
};

/** A claim the profile has no value for: only not sharing it is allowed. */
function missing(name: string, level: number) {
  return { name, level, allowed: [SHARING.NONE], type: ClaimType.DATA };
}

/**
 * A requested verification the review offers nothing for: no value, no
 * place, only not sharing it; its type and request kept.
 */
function unverifiable(
  name: string,
  level: number,
  type: ClaimType,
  requiresVerification: boolean,
) {
  return {
    name,
    level,
    allowed: [SHARING.NONE],
    type,
    requiresVerification,
  };
}

/** Field `name` holding `value`, opened at the root of a tree of 16 leaves. */
async function openingOf(name: string, value: Uint8Array) {
  const opening = {
    name,
    schemaVersion: "v1",
    value,
    salt: new Uint8Array(32).fill(7),
    leafIndex: 0,
    siblings: Array.from({ length: 4 }, () => new Uint8Array(32).fill(1)),
  };
  const leaf = await fieldLeaf("v1", name, opening.salt, value);
  let root = await leafNode(leaf!);
  for (const sibling of opening.siblings) root = await innerNode(root, sibling);
  return { root, opening };
}

const assign = vi.fn();

function mountPage() {
  return mount(ConsentPage, {
    global: {
      stubs: {
        CeremonyFrame: { template: "<div><slot /></div>" },
        QCard: { template: "<div><slot /></div>" },
        QCardSection: { template: "<div><slot /></div>" },
        QCardActions: { template: "<div><slot /></div>" },
        QList: { template: "<div><slot /></div>" },
        QItem: { template: "<div class='claim'><slot /></div>" },
        QItemSection: { template: "<div><slot /></div>" },
        QItemLabel: { template: "<div><slot /></div>" },
        QChip: { template: "<span><slot /></span>" },
        QSkeleton: true,
        QBanner: {
          template: "<div class='banner'><slot /><slot name='action' /></div>",
        },
        // One button per offered sharing; clicking it chooses that sharing.
        QOptionGroup: {
          props: ["modelValue", "options"],
          emits: ["update:modelValue"],
          template:
            "<div class='options'><button v-for='o in options' :key='o.value' class='option' :data-chosen='o.value === modelValue' @click=\"$emit('update:modelValue', o.value)\">{{ o.label }}</button></div>",
        },
        QBtn: {
          props: ["label", "disable"],
          emits: ["click"],
          template:
            "<button class='action' :disabled='disable' @click=\"$emit('click')\">{{ label }}</button>",
        },
      },
    },
  });
}

type Page = ReturnType<typeof mountPage>;

function action(w: Page, label: string) {
  return w.findAll("button.action").find((b) => b.text() === label)!;
}

/** The sharing options the page offers for the `n`th listed claim. */
function options(w: Page, n: number) {
  return w.findAll(".claim")[n].findAll(".option");
}

async function choose(w: Page, n: number, label: string) {
  await options(w, n)
    .find((o) => o.text() === label)!
    .trigger("click");
}

describe("ConsentPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.operation = OPERATION;
    vi.stubGlobal("location", {
      origin: "https://sid.example.com",
      assign,
    });
  });

  // The review asks one complete question naming the application and, when
  // the issuer gives one, the identity signing in. Bug prevented: without a
  // display name the sentence ended after "as".
  it.each([
    ["alice", "App", "Allow App to sign you in as alice?"],
    ["", "App", "Allow App to sign you in?"],
    ["  ", "", "Allow app to sign you in?"],
  ])(
    "asks a complete question (identity %j, client name %j)",
    async (identity, clientName, question) => {
      api.getConsent.mockResolvedValue({
        ...REVIEW,
        identityDisplayName: identity,
        clientName,
      });
      const w = mountPage();
      await flushPromises();

      expect(w.find("[data-test='consent-question']").text()).toBe(question);
    },
  );

  // An approval names the sharing the user saw and chose for every claim
  // with a value: a claim with one allowed sharing has it chosen already,
  // one with several stays undecided until the user picks, and Allow waits
  // for it. Then the browser follows the issuer's continuation.
  it("approves with the sharing chosen for each claim and continues", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    expect(action(w, "Allow").attributes("disabled")).toBeDefined();
    await choose(w, 1, "Don't share");
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();

    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(api.submitConsent).toHaveBeenCalledWith(
      REVIEW,
      DECISION.APPROVE,
      [
        { name: "email", sharing: SHARING.SUBSCRIBED },
        { name: "phone_number", sharing: SHARING.NONE },
      ],
      [],
      [],
      false,
    );
    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=x",
    );
  });

  // The page shows who invited the user, where the invitation went, and asks
  // for an answer of its own, with neither one chosen; the access to read the
  // accepted invitation is named in words. Without an invitation nothing is
  // asked.
  it("asks about the invitation apart from the sign-in", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [EMAIL],
      scopes: ["openid", "enrollment.acceptance.read"],
      invitation: {
        siteName: "Recipes",
        applicationName: "Kitchen",
        display: { inviterName: "Bob", destinationName: "Sunday dinner" },
        destination: { oneofKind: "email", email: "alice@sid.example.com" },
      },
    });
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    const asked = w.find("[data-test='consent-invitation']");
    expect(asked.text()).toContain("Bob invited you to Sunday dinner");
    expect(asked.text()).toContain("Sent to alice@sid.example.com");
    expect(w.text()).toContain("See which invitation you accepted");
    const answers = asked.findAll(".option");
    expect(answers.map((o) => o.attributes("data-chosen"))).toEqual([
      "false",
      "false",
    ]);
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();

    await answers[0].trigger("click");
    await action(w, "Allow").trigger("click");
    await flushPromises();
    expect(api.submitConsent.mock.calls[0][5]).toBe(true);
  });

  it("asks about no invitation when the review has none", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    const w = mountPage();
    await flushPromises();
    expect(w.find("[data-test='consent-invitation']").exists()).toBe(false);
  });

  // The page says what each sharing means and lets the user choose between
  // the value once and the value with its later changes when the
  // application offers both.
  // Regression: a switch shared the claim without saying how; with both
  // modes allowed it silently took the snapshot, and with only updates
  // allowed it subscribed the application without a word about updates.
  it("shows each sharing by what it means and submits the one chosen", async () => {
    api.getConsent.mockResolvedValue({ ...REVIEW, claims: [EMAIL, NAME] });
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    // Only updates are allowed for the email: named as such, chosen already.
    expect(options(w, 0).map((o) => o.text())).toEqual([
      "Share and keep updated",
    ]);
    expect(options(w, 0)[0].attributes("data-chosen")).toBe("true");
    expect(options(w, 1).map((o) => o.text())).toEqual([
      "Don't share",
      "Share once",
      "Share and keep updated",
    ]);

    await choose(w, 1, "Share and keep updated");
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(api.submitConsent.mock.calls[0][2]).toEqual([
      { name: "email", sharing: SHARING.SUBSCRIBED },
      { name: "name", sharing: SHARING.SUBSCRIBED },
    ]);
  });

  // A required claim offers its supported sharing modes and no way to leave
  // it out: required claims are confirmed together or the request is denied.
  it("does not let a required claim be declined", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [
        {
          ...EMAIL,
          allowed: [SHARING.STATIC, SHARING.SUBSCRIBED],
        },
      ],
    });
    const w = mountPage();
    await flushPromises();

    expect(options(w, 0).map((o) => o.text())).toEqual([
      "Share once",
      "Share and keep updated",
    ]);
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();
    await choose(w, 0, "Share once");
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });

  // The continuation is an issuer's authorization endpoint; any other address
  // on another origin is never followed.
  it.each([
    "https://evil.example.org/x",
    "http://issuer.example.com/oauth2/authorize?op=x",
    "https://u:p@issuer.example.com/oauth2/authorize?op=x",
  ])("refuses to follow a continuation to %s", async (continuationUri) => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.DENIED,
      continuationUri,
    });
    const w = mountPage();
    await flushPromises();

    await action(w, "Deny").trigger("click");
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find(".banner").text()).toContain("elsewhere");
  });

  // What is tested: account pages served at an address of their own follow
  // the decision to the issuer's authorization endpoint at its address.
  // Bug prevented: such pages recording the decision and then refusing the
  // installation's own continuation, so no sign-in ever completed.
  it("follows the issuer's authorization endpoint at its own address", async () => {
    const continuationUri =
      "https://issuer.example.com/oauth2/authorize?client_id=c&request_uri=u";
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.DENIED,
      continuationUri,
    });
    const w = mountPage();
    await flushPromises();

    await action(w, "Deny").trigger("click");
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(continuationUri);
  });

  // A reload after the decision finds the operation decided: the page
  // continues where the issuer says instead of reviewing again.
  it("continues an operation already decided", async () => {
    api.getConsent.mockRejectedValue(new Error("FAILED_PRECONDITION"));
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=y",
    });
    mountPage();
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=y",
    );
  });

  // A request that is finished has no continuation and no review to read:
  // the page says what its state means instead of a generic refusal. A
  // completed request issued its one code or delivered its denial, so the
  // page claims neither; an approved or declined one still has a
  // continuation and is followed.
  // Regression (seen in a browser): the page of a completed request said
  // "You have not given consent to this site."
  it.each([
    [AuthorizationStep.COMPLETED, "already completed"],
    [AuthorizationStep.EXPIRED, "has expired"],
  ])("says what a finished request's state %i means", async (step, told) => {
    api.getConsent.mockRejectedValue(new Error("NOT_FOUND"));
    api.getFlowState.mockResolvedValue({ step, continuationUri: "" });
    const w = mountPage();
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find("[data-test='consent-finished']").text()).toContain(told);
    expect(w.findAll("button.action")).toHaveLength(0);
  });

  // A stale page (a second tab) sends a decision for a request another tab
  // already completed: it ends on the same statement, never on "the issuer
  // did not say where to continue".
  it("ends a decision on a request completed elsewhere with its state", async () => {
    api.getConsent.mockResolvedValue(REVIEW);
    api.submitConsent.mockRejectedValue(new Error("FAILED_PRECONDITION"));
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.COMPLETED,
      continuationUri: "",
    });
    const w = mountPage();
    await flushPromises();
    await choose(w, 1, "Don't share");
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find("[data-test='consent-finished']").text()).toContain(
      "already completed",
    );
    expect(w.text()).not.toContain("did not say where to continue");
  });

  // The page shows what the application receives. A claim it asked for
  // that the profile has no value for is not a row with nothing to choose:
  // one line names what will not be received, by a readable name. The
  // decision still carries an entry for it, as not shared.
  // Regression: an application asking for profile and email showed a user
  // with none of them six rows of raw claim names, each with a disabled
  // switch and no explanation.
  it("names what the application will not receive instead of listing empty rows", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [EMAIL, missing("given_name", 3), missing("family_name", 3)],
    });
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    await flushPromises();

    expect(w.findAll(".claim")).toHaveLength(1);
    const absent = w.find('[data-test="consent-absent"]').text();
    expect(absent).toContain("First name");
    expect(absent).toContain("Last name");
    expect(w.text()).not.toContain("given_name");

    await action(w, "Allow").trigger("click");
    await flushPromises();
    expect(api.submitConsent.mock.calls[0][2]).toEqual([
      { name: "email", sharing: SHARING.SUBSCRIBED },
      { name: "given_name", sharing: SHARING.NONE },
      { name: "family_name", sharing: SHARING.NONE },
    ]);
  });

  // An application that asked for details the profile has none of receives
  // the sign-in alone, and the page says so rather than show an empty list.
  it("says the application receives the sign-in alone when the profile has nothing asked for", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [missing("given_name", 3), missing("email", 3)],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-sign-in-only"]').exists()).toBe(true);
    expect(w.findAll(".claim")).toHaveLength(0);
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });

  // Only the application is decided when the disclosure approved before for
  // its organization answers its request: the page lists what the
  // application receives from it, offers no choice of it, and the approval
  // carries none of it. Bug prevented: a page saying that no details are
  // given right before the approved ones are sent.
  it("shows the details approved before when only the application is decided", async () => {
    const value = new TextEncoder().encode("Alice");
    const given = await openingOf("given_name", value);
    const review = {
      ...REVIEW,
      step: AuthorizationStep.AWAITING_CONSENT,
      claims: [],
      presentation: {
        revision: 2n,
        root: given.root,
        shared: [given.opening],
        attested: [],
      },
    };
    api.getConsent.mockResolvedValue(review);
    api.submitConsent.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=x",
    });
    const w = mountPage();
    // The openings are hashed off the microtask queue.
    await vi.waitFor(() => expect(action(w, "Allow")).toBeDefined());

    const approved = w.find('[data-test="consent-approved-before"]');
    expect(approved.text()).toContain("First name");
    expect(approved.text()).toContain("Alice");
    expect(w.findAll(".options")).toHaveLength(0);
    expect(w.find('[data-test="consent-sign-in-only"]').exists()).toBe(false);

    await action(w, "Allow").trigger("click");
    await flushPromises();
    expect(api.submitConsent).toHaveBeenCalledWith(
      review,
      DECISION.APPROVE,
      [],
      [],
      [],
      false,
    );
  });

  // A detail whose opening does not lead to the disclosure's root is not
  // shown as approved, and nothing can be decided on it.
  it("shows no approved detail its root does not commit to", async () => {
    const given = await openingOf(
      "given_name",
      new TextEncoder().encode("Alice"),
    );
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      step: AuthorizationStep.AWAITING_CONSENT,
      claims: [],
      presentation: {
        revision: 2n,
        root: new Uint8Array(32),
        shared: [given.opening],
        attested: [],
      },
    });
    const w = mountPage();
    await vi.waitFor(() =>
      expect(w.find(".banner").text()).toContain("could not be checked"),
    );

    expect(w.text()).not.toContain("Alice");
    expect(action(w, "Allow")).toBeUndefined();
  });

  // An approved disclosure that shares nothing of the request leaves the
  // sign-in alone, and the page says so.
  it("says the application receives the sign-in alone when the approval shares nothing", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      step: AuthorizationStep.AWAITING_CONSENT,
      claims: [],
      presentation: {
        revision: 2n,
        root: new Uint8Array(32),
        shared: [],
        attested: [],
      },
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-sign-in-only"]').exists()).toBe(true);
    expect(w.find('[data-test="consent-approved-before"]').exists()).toBe(
      false,
    );
  });

  // A claim the application requires stays a visible condition when the
  // profile has no value for it: approving cannot complete the sign-in, so
  // the page names what is missing and offers no approval, only Deny.
  it("shows a required claim the profile lacks as an unmet condition", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [{ ...PHONE, allowed: [SHARING.STATIC] }, missing("email", 1)],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-required-missing"]').text()).toContain(
      "Email",
    );
    expect(w.find('[data-test="consent-absent"]').exists()).toBe(false);
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();
    expect(action(w, "Deny").attributes("disabled")).toBeUndefined();
  });

  // A required confirmation the site receives without the address is shown
  // as what it is, approvable, never as a missing value; the address does not
  // appear. Bug prevented: a confirmation alone read as a value the profile
  // lacks, blocking the approval it asks for.
  it("shows a confirmation without its value as verified and approvable", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [
        {
          name: "email",
          level: 1,
          allowed: [SHARING.STATIC],
          type: ClaimType.ATTESTATION,
          inclusion: {
            name: "email",
            schemaVersion: "v1",
            commitment: new Uint8Array(32),
            leafIndex: 1,
            siblings: [],
          },
        },
      ],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-confirmation"]').text()).toBe(
      "Email verified · address not shared",
    );
    expect(w.find('[data-test="consent-required-missing"]').exists()).toBe(
      false,
    );
    expect(w.text()).not.toContain("@");
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });

  // A required verification the review offers nothing for is said to be
  // unavailable: no claim that the profile lacks the value, no advice to
  // add it, and approving stays blocked. Bug prevented: a holder with an
  // address but no standing confirmation told to add the address.
  it("blocks approval on a required verification that is unavailable", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [
        { ...PHONE, allowed: [SHARING.STATIC] },
        unverifiable("email", 1, ClaimType.ATTESTATION, false),
      ],
    });
    const w = mountPage();
    await flushPromises();

    const banner = w.find('[data-test="consent-required-unverifiable"]');
    expect(banner.text()).toContain("Email verification");
    expect(banner.text()).toContain("not available");
    expect(banner.text()).not.toContain("has none");
    expect(banner.text()).not.toContain("Add it");
    expect(w.find('[data-test="consent-required-missing"]').exists()).toBe(
      false,
    );
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();
    expect(action(w, "Deny").attributes("disabled")).toBeUndefined();
  });

  // An optional verification that is unavailable, whether a confirmation or
  // a value asked with its verification, is passed over without refusing
  // the sign-in and without offering the bare value instead.
  it("passes over an optional verification that is unavailable", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [
        { ...PHONE, allowed: [SHARING.STATIC] },
        unverifiable("email", 3, ClaimType.DATA, true),
        missing("name", 3),
      ],
    });
    const w = mountPage();
    await flushPromises();

    const unavailable = w.find('[data-test="consent-absent-unverifiable"]');
    expect(unavailable.text()).toContain("Email verification");
    expect(unavailable.text()).not.toContain("has none");
    expect(w.find('[data-test="consent-absent"]').text()).toContain("Name");
    expect(w.find('[data-test="consent-absent"]').text()).not.toContain(
      "Email",
    );
    expect(w.find('[data-test="consent-value"]').text()).toBe("Phone");
    expect(w.find('[data-test="consent-verified-value"]').exists()).toBe(false);
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });

  // The three forms a claim is shared in are told apart: a bare value, a
  // value asked with its verification, and a confirmation alone. Bug
  // prevented: a value whose verification goes with it shown as a bare
  // value, hiding from the holder that a statement of its source is shared.
  it("names a value asked with its verification apart from a bare one", async () => {
    api.getConsent.mockResolvedValue({
      ...REVIEW,
      claims: [{ ...EMAIL, requiresVerification: true }, PHONE],
    });
    const w = mountPage();
    await flushPromises();

    expect(w.find('[data-test="consent-verified-value"]').text()).toBe(
      "Email · with its verification",
    );
    expect(w.text()).toContain("alice@sid.example.com");
    expect(w.find('[data-test="consent-value"]').text()).toBe("Phone");
    expect(w.find('[data-test="consent-confirmation"]').exists()).toBe(false);
  });

  // A decision whose answer was lost may have been recorded: the
  // operation's state decides, and a recorded decision continues at the
  // issuer.
  // Regression: the page reported a failure although the decision stood.
  it("continues a decision that was recorded although its answer was lost", async () => {
    api.getConsent.mockResolvedValue({ ...REVIEW, claims: [EMAIL] });
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=late",
    });
    const w = mountPage();
    await flushPromises();

    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=late",
    );
    expect(w.find(".banner").exists()).toBe(false);
  });

  // The issuer answered that the operation still awaits a decision: this
  // one was not recorded, and the review stays to decide again.
  it("keeps the review when the decision was not recorded", async () => {
    api.getConsent.mockResolvedValue({ ...REVIEW, claims: [EMAIL] });
    api.submitConsent.mockRejectedValue(new Error("ABORTED"));
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    const w = mountPage();
    await flushPromises();

    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(assign).not.toHaveBeenCalled();
    expect(w.find('[data-test="consent-error"]').text()).toContain(
      "not recorded",
    );
    expect(w.find('[data-test="consent-unconfirmed"]').exists()).toBe(false);
    expect(action(w, "Allow").exists()).toBe(true);
  });

  // Regression: a decision refused because the profile changed after the
  // review was read kept the old review and its choices, so every next
  // decision was sent for the old revision and refused again, or decided on
  // values the user no longer saw. The review is read anew: current values,
  // its revision, and no choice carried from the old one.
  it("reads the review anew when the decision was not recorded", async () => {
    const changed = {
      ...REVIEW,
      revision: 4n,
      claims: [EMAIL, { ...PHONE, value: "+15550199" }],
    };
    api.getConsent.mockResolvedValueOnce(REVIEW).mockResolvedValueOnce(changed);
    api.submitConsent
      .mockRejectedValueOnce(new Error("ABORTED"))
      .mockResolvedValueOnce({
        step: AuthorizationStep.APPROVED,
        continuationUri: "https://sid.example.com/oauth2/authorize?op=y",
      });
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    const w = mountPage();
    await flushPromises();
    await choose(w, 1, "Share once");
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(api.getConsent).toHaveBeenCalledTimes(2);
    expect(w.text()).toContain("+15550199");
    expect(w.find('[data-test="consent-error"]').text()).toContain(
      "not recorded",
    );
    // The changed phone number's sharing is asked again.
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();

    await choose(w, 1, "Don't share");
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(api.submitConsent).toHaveBeenLastCalledWith(
      changed,
      DECISION.APPROVE,
      [
        { name: "email", sharing: SHARING.SUBSCRIBED },
        { name: "phone_number", sharing: SHARING.NONE },
      ],
      [],
      [],
      false,
    );
  });

  // A value removed from the profile since the review was shown is not in
  // the review read anew, and the next decision shares nothing for it.
  it("shares nothing for a value removed since the review was shown", async () => {
    api.getConsent
      .mockResolvedValueOnce(REVIEW)
      .mockResolvedValueOnce({ ...REVIEW, revision: 4n, claims: [EMAIL] });
    api.submitConsent
      .mockRejectedValueOnce(new Error("ABORTED"))
      .mockResolvedValueOnce({
        step: AuthorizationStep.APPROVED,
        continuationUri: "https://sid.example.com/oauth2/authorize?op=z",
      });
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    const w = mountPage();
    await flushPromises();
    await choose(w, 1, "Share once");
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(w.text()).not.toContain("+15550100");
    await action(w, "Allow").trigger("click");
    await flushPromises();
    expect(api.submitConsent).toHaveBeenLastCalledWith(
      { ...REVIEW, revision: 4n, claims: [EMAIL] },
      DECISION.APPROVE,
      [{ name: "email", sharing: SHARING.SUBSCRIBED }],
      [],
      [],
      false,
    );
  });

  // Regression: a review that could not be read anew after a refused
  // decision left the old review and its Allow on the page.
  it("offers no decision after a refresh that fails", async () => {
    api.getConsent
      .mockResolvedValueOnce({ ...REVIEW, claims: [EMAIL] })
      .mockRejectedValueOnce(new Error("UNAVAILABLE"));
    api.submitConsent.mockRejectedValueOnce(new Error("ABORTED"));
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    const w = mountPage();
    await flushPromises();
    await action(w, "Allow").trigger("click");
    await flushPromises();

    expect(action(w, "Allow")).toBeUndefined();
    expect(api.submitConsent).toHaveBeenCalledOnce();
  });

  // Neither the decision's answer nor the operation's state arrived: whether
  // the choice was saved is not known. The page says exactly that, offers no
  // second decision, and checks again when asked; a choice that was saved
  // then continues at the issuer.
  // Regression: the page said the decision was not recorded, inviting a
  // second decision on one that may already stand.
  it("says the outcome is not known yet and checks again", async () => {
    api.getConsent.mockResolvedValue({ ...REVIEW, claims: [EMAIL] });
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    const w = mountPage();
    await flushPromises();

    await action(w, "Allow").trigger("click");
    await flushPromises();

    const unconfirmed = w.find('[data-test="consent-unconfirmed"]');
    expect(unconfirmed.text()).toContain("could not confirm");
    expect(w.text()).not.toContain("not recorded");
    expect(action(w, "Allow").attributes("disabled")).toBeDefined();
    expect(action(w, "Deny").attributes("disabled")).toBeDefined();
    expect(assign).not.toHaveBeenCalled();

    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.APPROVED,
      continuationUri: "https://sid.example.com/oauth2/authorize?op=found",
    });
    await action(w, "Check again").trigger("click");
    await flushPromises();

    expect(assign).toHaveBeenCalledWith(
      "https://sid.example.com/oauth2/authorize?op=found",
    );
  });

  // Regression: checking again cleared the notice before the review was read
  // anew, so the old review and its choices could be decided on meanwhile.
  // Nothing can be decided until the new review is shown.
  it("offers no decision while the review is read anew", async () => {
    api.getConsent.mockResolvedValueOnce({ ...REVIEW, claims: [EMAIL] });
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    const w = mountPage();
    await flushPromises();
    await action(w, "Allow").trigger("click");
    await flushPromises();

    let deliver!: (review: unknown) => void;
    api.getConsent.mockReturnValueOnce(
      new Promise((resolve) => (deliver = resolve)),
    );
    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    await action(w, "Check again").trigger("click");
    await flushPromises();

    for (const label of ["Allow", "Deny"]) {
      const button = action(w, label);
      expect(!button || button.attributes("disabled") !== undefined).toBe(true);
    }

    deliver({ ...REVIEW, revision: 4n, claims: [EMAIL] });
    await flushPromises();
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });

  // Checking again finds the operation still awaiting a decision: nothing
  // was saved, and the review is read anew to decide.
  it("returns to the review when checking again finds nothing saved", async () => {
    api.getConsent.mockResolvedValue({ ...REVIEW, claims: [EMAIL] });
    api.submitConsent.mockRejectedValue(new Error("UNAVAILABLE"));
    api.getFlowState.mockRejectedValueOnce(new Error("UNAVAILABLE"));
    const w = mountPage();
    await flushPromises();
    await action(w, "Allow").trigger("click");
    await flushPromises();

    api.getFlowState.mockResolvedValue({
      step: AuthorizationStep.AWAITING_CONSENT,
    });
    await action(w, "Check again").trigger("click");
    await flushPromises();

    expect(w.find('[data-test="consent-unconfirmed"]').exists()).toBe(false);
    expect(api.getConsent).toHaveBeenCalledTimes(2);
    expect(action(w, "Allow").attributes("disabled")).toBeUndefined();
  });
});
