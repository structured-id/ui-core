<template>
  <ceremony-frame>
    <q-banner
      v-if="finished"
      class="bg-grey-3 text-dark"
      rounded
      data-test="consent-finished"
    >
      {{ finished }}
    </q-banner>

    <q-card v-else-if="!review && !failure" flat bordered class="q-pa-lg">
      <q-skeleton type="text" width="70%" />
      <q-skeleton type="text" class="q-mt-md" />
      <q-skeleton type="QBtn" class="q-mt-lg" />
    </q-card>

    <q-banner v-else-if="failure" class="bg-negative text-white" rounded>
      {{ failure }}
    </q-banner>

    <q-card v-else-if="review" flat bordered>
      <q-card-section>
        <div class="text-h6" data-test="consent-question">{{ question }}</div>
      </q-card-section>

      <q-card-section v-if="review.scopes.length">
        <div class="text-subtitle2">Access</div>
        <q-chip v-for="scope in review.scopes" :key="scope" dense>
          {{ scope }}
        </q-chip>
      </q-card-section>

      <q-card-section v-if="unconfirmed">
        <q-banner
          class="bg-warning text-dark"
          rounded
          dense
          data-test="consent-unconfirmed"
        >
          We could not confirm whether your choice was saved. Nothing more is
          sent until that is known.
          <template #action>
            <q-btn
              flat
              label="Check again"
              :loading="checking"
              @click="checkAgain"
            />
          </template>
        </q-banner>
      </q-card-section>

      <q-card-section v-if="error">
        <q-banner
          class="bg-negative text-white"
          rounded
          dense
          data-test="consent-error"
        >
          {{ error }}
        </q-banner>
      </q-card-section>

      <q-card-section v-if="parts.requiredMissing.length">
        <q-banner
          class="bg-warning text-dark"
          rounded
          dense
          data-test="consent-required-missing"
        >
          This application requires {{ labels(parts.requiredMissing) }}, and
          your profile has none. Add it to your profile, then start again from
          the application.
        </q-banner>
      </q-card-section>

      <q-card-section v-if="parts.offered.length">
        <div class="text-subtitle2">Information shared</div>
        <q-list dense>
          <q-item v-for="claim in parts.offered" :key="claim.name">
            <q-item-section>
              <q-item-label>{{ consentClaimLabel(claim.name) }}</q-item-label>
              <q-item-label caption>{{ claim.value }}</q-item-label>
              <q-item-label v-if="claim.justification" caption>
                {{ claim.justification }}
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-option-group
                v-model="choices[claim.name]"
                :options="sharingOptions(claim)"
                :disable="unconfirmed"
                type="radio"
                dense
              />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card-section>
      <q-card-section
        v-else-if="!parts.requiredMissing.length"
        class="text-body2"
        data-test="consent-sign-in-only"
      >
        The application learns that you signed in and receives no details from
        your profile.
      </q-card-section>

      <q-card-section
        v-if="parts.absent.length"
        class="text-caption text-grey-7"
        data-test="consent-absent"
      >
        It also asked for {{ labels(parts.absent) }}. Your profile has none, so
        nothing is shared.
      </q-card-section>

      <q-card-actions align="right">
        <q-btn
          flat
          label="Deny"
          :loading="deciding === ConsentDecision.DENY"
          :disable="deciding !== null || unconfirmed"
          @click="decide(ConsentDecision.DENY)"
        />
        <q-btn
          color="primary"
          label="Allow"
          :loading="deciding === ConsentDecision.APPROVE"
          :disable="deciding !== null || unconfirmed || !complete"
          @click="decide(ConsentDecision.APPROVE)"
        />
      </q-card-actions>
    </q-card>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from "vue";
import { useRoute } from "vue-router";
import {
  AuthorizationStep,
  ClaimSharing,
  ConsentDecision,
  consentClaimLabel,
  consentReviewParts,
  consentSharingLabel,
  getConsent,
  getFlowState,
  submitConsent,
  type ClaimChoice,
  type ConsentClaim,
  type ConsentDetails,
  type FlowState,
} from "../../index";
import { refusalMessage } from "../../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";

const route = useRoute();
const operation =
  typeof route.query.operation === "string" ? route.query.operation : "";

const review = ref<ConsentDetails | null>(null);
const failure = ref<string | null>(null);
/**
 * What a request with nothing left to decide or continue is: said instead of
 * the review, and never as a failure.
 */
const finished = ref<string | null>(null);
const deciding = ref<ConsentDecision | null>(null);
/** Why the last decision was not recorded; the review stays to decide again. */
const error = ref<string | null>(null);
/**
 * A decision was sent and neither its answer nor the operation's state
 * arrived: it may stand. No other decision is sent until the state is read.
 */
const unconfirmed = ref(false);
const checking = ref(false);
/** The sharing chosen for each claim the profile has a value for. */
const choices = reactive<Record<string, ClaimSharing>>({});

/**
 * The question the review asks: the application, and the identity signing
 * in when the issuer names one (for the user's own recognition).
 */
const question = computed(() => {
  if (!review.value) return "";
  const app = review.value.clientName || review.value.clientId;
  const identity = review.value.identityDisplayName.trim();
  return identity
    ? `Allow ${app} to sign you in as ${identity}?`
    : `Allow ${app} to sign you in?`;
});

/** The review by what a decision can do with each claim. */
const parts = computed(() =>
  review.value
    ? consentReviewParts(review.value)
    : { offered: [], absent: [], requiredMissing: [] },
);

/**
 * Every claim with a value has its sharing chosen, and nothing required is
 * missing: an approval without a required claim cannot complete the sign-in.
 */
const complete = computed(
  () =>
    parts.value.requiredMissing.length === 0 &&
    parts.value.offered.every((claim) => choices[claim.name] !== undefined),
);

function labels(claims: ConsentClaim[]): string {
  return claims.map((claim) => consentClaimLabel(claim.name)).join(", ");
}

/**
 * The sharing modes the review allows for `claim`, each named by what it
 * does. A required claim's list has no way to leave it out.
 */
function sharingOptions(claim: ConsentClaim) {
  return claim.allowed.map((sharing) => ({
    value: sharing,
    label: consentSharingLabel(sharing),
  }));
}

/**
 * Follow the issuer's continuation of the operation. It is the issuer's own
 * authorization endpoint on this origin, never an address from the client;
 * anything else is not followed.
 */
function continueWith(state: FlowState): boolean {
  if (!state.continuationUri) return false;
  const target = new URL(state.continuationUri, window.location.origin);
  if (target.origin !== window.location.origin) {
    failure.value = "The issuer answered with a continuation elsewhere";
    return true;
  }
  window.location.assign(target.toString());
  return true;
}

/**
 * What `state` means once nothing continues it. A completed operation issued
 * its one code or delivered its denial: the page claims neither.
 */
function finishedText(state: FlowState): string | null {
  switch (state.step) {
    case AuthorizationStep.COMPLETED:
      return "This sign-in request was already completed. Return to the application; if it does not show you signed in, start again from it.";
    case AuthorizationStep.EXPIRED:
      return "This sign-in request has expired. Start again from the application.";
    default:
      return null;
  }
}

/**
 * Leave with what `state` says, or say what a finished operation is; false
 * when the state says neither.
 */
function settle(state: FlowState): boolean {
  if (continueWith(state)) return true;
  finished.value = finishedText(state);
  return finished.value !== null;
}

/** Leave with what a decided operation's `state` says. */
function finish(state: FlowState) {
  if (!settle(state)) {
    failure.value = "The issuer did not say where to continue";
  }
}

/**
 * The review of the operation; an operation already decided (a reload, a
 * lost answer) continues where the issuer says.
 */
async function load() {
  if (!operation) {
    failure.value = "This page needs the authorization it reviews";
    return;
  }
  try {
    const details = await getConsent(operation);
    for (const name of Object.keys(choices)) delete choices[name];
    for (const claim of consentReviewParts(details).offered) {
      // Chosen in advance only where the review allows nothing else.
      if (claim.allowed.length === 1) choices[claim.name] = claim.allowed[0];
    }
    review.value = details;
  } catch (e) {
    try {
      if (settle(await getFlowState(operation))) return;
    } catch {
      // The review's own refusal says more.
    }
    failure.value = refusalMessage(e, "This authorization cannot be reviewed");
  }
}

/**
 * What the issuer holds for the operation after a decision whose answer did
 * not arrive: `true` when it was decided (the page leaves), `false` when it
 * still awaits a decision. Throws when the state cannot be read.
 */
async function decided(): Promise<boolean> {
  const state = await getFlowState(operation);
  if (state.step === AuthorizationStep.AWAITING_CONSENT) return false;
  finish(state);
  return true;
}

async function decide(decision: ConsentDecision) {
  if (!review.value) return;
  deciding.value = decision;
  error.value = null;
  try {
    const sent: ClaimChoice[] = review.value.claims.map((claim) => ({
      name: claim.name,
      // A claim without a value has no choice: it is not shared.
      sharing: choices[claim.name] ?? ClaimSharing.NONE,
    }));
    finish(await submitConsent(review.value, decision, sent));
  } catch (e) {
    // The answer may have been lost after the decision was recorded: the
    // operation's state says whether it stands, never this failure.
    try {
      if (await decided()) return;
    } catch {
      // Neither answer arrived: the outcome is not known.
      unconfirmed.value = true;
      return;
    }
    // Still awaiting a decision: this one was not recorded, perhaps for a
    // review the profile has changed since. The review is read anew, so the
    // next decision is made on the current values and revision, with no
    // choice carried from the old one.
    await load();
    error.value = refusalMessage(e, "The decision was not recorded");
  } finally {
    deciding.value = null;
  }
}

/** Read the operation's state again after an outcome that was not known. */
async function checkAgain() {
  checking.value = true;
  try {
    if (await decided()) return;
    // Nothing was saved: the review is read anew to decide. The notice stays
    // until it is, so nothing is decided on the old review meanwhile.
    await load();
    unconfirmed.value = false;
  } catch {
    // Still not known; the notice stays.
  } finally {
    checking.value = false;
  }
}

onMounted(() => void load());
</script>
