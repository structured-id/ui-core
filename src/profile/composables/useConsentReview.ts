/**
 * The holder's review of a browser authorization and the one decision it
 * makes, as every consent page shows it: the review read for the operation,
 * the sharing chosen for its values, the decision sent with that review's
 * revision, and the operation's state read first whenever the outcome of a
 * decision is not known. The page keeps its own navigation: `leave` follows
 * a state that continues or ends the operation.
 */
import { computed, reactive, ref } from "vue";
import {
  AuthorizationStep,
  ClaimSharing,
  ConsentDecision,
  consentClaimLabel,
  consentConfirmationLabel,
  consentReviewParts,
  getConsent,
  getFlowState,
  inclusionsHold,
  openingsHold,
  presentHeld,
  presentedInclusions,
  presentedOpenings,
  submitConsent,
  type ConsentDetails,
  type FlowState,
  type HeldPresentation,
} from "./useConsentApi";
import { refusalMessage } from "../../utils/rpcRefusal";

/**
 * Follows `state`: leaves for its continuation or shows that the operation
 * ended. `false` when the state says neither.
 */
export type ConsentLeave = (state: FlowState) => boolean;

/** Review and decide the operation `reference` names. */
export function useConsentReview(reference: () => string, leave: ConsentLeave) {
  /** The review shown; none while it is read, or when it cannot be. */
  const review = ref<ConsentDetails | null>(null);
  /** The sharing chosen for each value of the shown review. */
  const choices = reactive<Record<string, ClaimSharing>>({});
  /**
   * Whether the user accepts the invitation the review shows as this account;
   * none until they say so. Decided apart from the sign-in: approving alone
   * tells the site nothing about the invitation.
   */
  const linkInvitation = ref<boolean | null>(null);
  const loading = ref(false);
  const deciding = ref<ConsentDecision | null>(null);
  /** Why the review cannot be shown, or the operation cannot go on. */
  const failure = ref<string | null>(null);
  /** Why the last decision was not recorded; the review read anew stays. */
  const error = ref<string | null>(null);
  /**
   * A decision was sent and neither its answer nor the operation's state
   * arrived: it may stand. No other decision is sent until the state is read.
   */
  const unconfirmed = ref(false);
  const checking = ref(false);

  const parts = computed(() =>
    review.value
      ? consentReviewParts(review.value)
      : { offered: [], absent: [], requiredMissing: [] },
  );

  /**
   * What the application receives of a disclosure approved before, when only
   * the application is decided: each value, and each confirmation without
   * one. Empty for any other review.
   */
  const approvedBefore = computed(() => {
    const held = review.value?.presentation;
    if (!held) return [];
    const text = new TextDecoder();
    return [
      ...held.shared.map((opening) => ({
        name: opening.name,
        label: consentClaimLabel(opening.name),
        value: text.decode(opening.value),
      })),
      ...held.attested.map((inclusion) => ({
        name: inclusion.name,
        label: consentConfirmationLabel(inclusion.name),
        value: undefined,
      })),
    ];
  });

  /**
   * Every value has its sharing chosen, a shown invitation its answer, and
   * nothing required is missing: an approval without a required value cannot
   * complete the sign-in.
   */
  const complete = computed(
    () =>
      parts.value.requiredMissing.length === 0 &&
      (!review.value?.invitation || linkInvitation.value !== null) &&
      parts.value.offered.every((claim) => choices[claim.name] !== undefined),
  );

  /** Follow `state`; one that neither continues nor ends is a failure. */
  function settle(state: FlowState) {
    review.value = null;
    if (!leave(state)) {
      failure.value = "The issuer did not say where to continue";
    }
  }

  /**
   * Read the review. No review is shown while it is read, and none after a
   * read that fails: a decision is only ever made on the review just read.
   * Its choices are made from it alone, preselected only where it allows a
   * single sharing. An operation already decided continues where it says.
   */
  async function load() {
    loading.value = true;
    review.value = null;
    failure.value = null;
    for (const name of Object.keys(choices)) delete choices[name];
    linkInvitation.value = null;
    try {
      const details = await getConsent(reference());
      if (details.step === AuthorizationStep.AWAITING_PRESENTATION) {
        await present(details);
        return;
      }
      // What the review says is already approved is shown only as the
      // disclosure's root commits to it.
      if (details.presentation && !(await heldHolds(details.presentation))) {
        failure.value = "Your details could not be checked for this sign-in";
        return;
      }
      for (const claim of consentReviewParts(details).offered) {
        if (claim.allowed.length === 1) choices[claim.name] = claim.allowed[0];
      }
      review.value = details;
    } catch (e) {
      try {
        const state = await getFlowState(reference());
        if (leave(state)) return;
      } catch {
        // The review's own refusal says more.
      }
      failure.value = refusalMessage(
        e,
        "This authorization cannot be reviewed",
      );
    } finally {
      loading.value = false;
    }
  }

  /** Whether every value and confirmation of `held` leads to its root. */
  async function heldHolds(held: HeldPresentation): Promise<boolean> {
    return (
      (await openingsHold(held.root, held.shared)) &&
      (await inclusionsHold(held.root, held.attested))
    );
  }

  /**
   * Present the held disclosure `details` gives, an operation the holder's
   * consent already covers: nothing is shown and nothing is chosen. Each
   * value is presented only once its opening leads to the root it is
   * presented from, and each confirmation only once its place does;
   * otherwise nothing is sent.
   */
  async function present(details: ConsentDetails) {
    const held = details.presentation;
    if (!held || !(await heldHolds(held))) {
      failure.value = "Your details could not be checked for this sign-in";
      return;
    }
    settle(await presentHeld(details));
  }

  /**
   * Whether the operation was decided after a decision whose answer did not
   * arrive: the page then follows its state. Throws when the state cannot be
   * read.
   */
  async function decided(): Promise<boolean> {
    const state = await getFlowState(reference());
    if (
      state.step === AuthorizationStep.AWAITING_CONSENT ||
      state.step === AuthorizationStep.AWAITING_PRESENTATION
    ) {
      return false;
    }
    settle(state);
    return true;
  }

  /** Send `decision` for the shown review, with its choices for an approval. */
  async function decide(decision: ConsentDecision) {
    const shown = review.value;
    if (!shown || unconfirmed.value || deciding.value !== null) return;
    deciding.value = decision;
    error.value = null;
    // A value the review shows without a choice is not shared.
    const chosen = shown.claims.map((claim) => ({
      name: claim.name,
      sharing: choices[claim.name] ?? ClaimSharing.NONE,
    }));
    // Each value and each confirmation an approval presents to the site is
    // checked against the root of the version reviewed before it is sent.
    const approve = decision === ConsentDecision.APPROVE;
    const presented = approve ? presentedOpenings(shown, chosen) : [];
    const attested = approve ? presentedInclusions(shown, chosen) : [];
    if (
      !(await openingsHold(shown.root, presented)) ||
      !(await inclusionsHold(shown.root, attested))
    ) {
      error.value = "Your details could not be checked. Nothing was shared.";
      deciding.value = null;
      return;
    }
    try {
      settle(
        await submitConsent(
          shown,
          decision,
          chosen,
          presented,
          attested,
          shown.invitation !== undefined && linkInvitation.value === true,
        ),
      );
    } catch (e) {
      // The answer may have been lost after the decision was recorded: the
      // operation's state says whether it stands, never this failure.
      try {
        if (await decided()) return;
      } catch {
        unconfirmed.value = true;
        return;
      }
      // Still awaiting a decision: this one was not recorded, perhaps for a
      // review that changed since. The review is read anew to decide again.
      await load();
      error.value = refusalMessage(
        e,
        "Your choice was not recorded. Review it and decide again.",
      );
    } finally {
      deciding.value = null;
    }
  }

  /** Read the operation's state again after an outcome that was not known. */
  async function checkAgain() {
    checking.value = true;
    try {
      if (await decided()) return;
      // Nothing was saved: the review is read anew. The notice stays until
      // it is, so nothing is decided on the old review meanwhile.
      await load();
      unconfirmed.value = false;
    } catch {
      // Still not known; the notice stays.
    } finally {
      checking.value = false;
    }
  }

  return {
    review,
    choices,
    linkInvitation,
    parts,
    approvedBefore,
    complete,
    loading,
    deciding,
    failure,
    error,
    unconfirmed,
    checking,
    load,
    decide,
    checkAgain,
  };
}
