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
          {{ consentScopeLabel(scope) }}
        </q-chip>
      </q-card-section>

      <q-card-section v-if="review.invitation" data-test="consent-invitation">
        <div class="text-subtitle2">Invitation</div>
        <div class="text-body2">{{ invitationText(review.invitation) }}</div>
        <div class="text-caption text-grey-7 q-mb-sm">
          Sent to {{ invitedAs(review.invitation) }}. Accepting tells
          {{ review.invitation.siteName || "the inviting site" }} that this is
          your account there. You can sign in without accepting.
        </div>
        <q-option-group
          v-model="linkInvitation"
          :options="[
            { value: true, label: 'Accept with this account' },
            { value: false, label: 'Sign in only' },
          ]"
          :disable="unconfirmed"
          type="radio"
          dense
        />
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

      <q-card-section v-if="requiredUnverifiable.length">
        <q-banner
          class="bg-warning text-dark"
          rounded
          dense
          data-test="consent-required-unverifiable"
        >
          This application requires {{ verifications(requiredUnverifiable) }},
          which is not available. It cannot sign you in with this profile.
        </q-banner>
      </q-card-section>
      <q-card-section v-if="requiredValueless.length">
        <q-banner
          class="bg-warning text-dark"
          rounded
          dense
          data-test="consent-required-missing"
        >
          This application requires {{ labels(requiredValueless) }}, and your
          profile has none. Add it to your profile, then start again from the
          application.
        </q-banner>
      </q-card-section>

      <q-card-section v-if="parts.offered.length">
        <div class="text-subtitle2">Information shared</div>
        <q-list dense>
          <q-item v-for="claim in parts.offered" :key="claim.name">
            <q-item-section>
              <q-item-label
                v-if="confirmsAlone(claim)"
                data-test="consent-confirmation"
              >
                {{ consentConfirmationLabel(claim.name) }}
              </q-item-label>
              <template v-else>
                <q-item-label
                  :data-test="
                    claim.requiresVerification
                      ? 'consent-verified-value'
                      : 'consent-value'
                  "
                >
                  {{ consentValueLabel(claim) }}
                </q-item-label>
                <q-item-label caption>{{ claim.value }}</q-item-label>
              </template>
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
        v-else-if="approvedBefore.length"
        data-test="consent-approved-before"
      >
        <div class="text-subtitle2">Information you approved before</div>
        <div class="text-body2">
          The application receives these details as you approved them. Nothing
          else from your profile is shared.
        </div>
        <q-list dense>
          <q-item v-for="detail in approvedBefore" :key="detail.name">
            <q-item-section>
              <q-item-label>{{ detail.label }}</q-item-label>
              <q-item-label v-if="detail.value !== undefined" caption>
                {{ detail.value }}
              </q-item-label>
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
        v-if="absentUnverifiable.length"
        class="text-caption text-grey-7"
        data-test="consent-absent-unverifiable"
      >
        It also asked for {{ verifications(absentUnverifiable) }}, which is not
        available, so it is not shared.
      </q-card-section>
      <q-card-section
        v-if="absentValueless.length"
        class="text-caption text-grey-7"
        data-test="consent-absent"
      >
        It also asked for {{ labels(absentValueless) }}. Your profile has none,
        so nothing is shared.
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
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import {
  AuthorizationStep,
  ConsentDecision,
  asksVerification,
  confirmsAlone,
  consentClaimLabel,
  consentConfirmationLabel,
  consentScopeLabel,
  consentSharingLabel,
  consentValueLabel,
  consentVerificationLabel,
  invitationText,
  invitedAs,
  useConsentReview,
  type ConsentClaim,
  type FlowState,
} from "../../index";
import { isAuthorizationEndpoint } from "../../composables/useLoginSuccess";
import CeremonyFrame from "../components/CeremonyFrame.vue";

const route = useRoute();
const operation =
  typeof route.query.operation === "string" ? route.query.operation : "";

/**
 * What a request with nothing left to decide or continue is: said instead of
 * the review, and never as a failure.
 */
const finished = ref<string | null>(null);

// The review, its choices and the one decision, as every consent page makes
// them; this page follows the issuer's continuation.
const {
  review,
  choices,
  linkInvitation,
  parts,
  approvedBefore,
  complete,
  deciding,
  failure,
  error,
  unconfirmed,
  checking,
  load,
  decide,
  checkAgain,
} = useConsentReview(() => operation, leave);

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

function labels(claims: ConsentClaim[]): string {
  return claims.map((claim) => consentClaimLabel(claim.name)).join(", ");
}

function verifications(claims: ConsentClaim[]): string {
  return claims.map((claim) => consentVerificationLabel(claim.name)).join(", ");
}

// A requested verification the review offers nothing for is said to be
// unavailable, never a value the profile lacks: the holder may have the value
// without a standing verification of it.
const requiredUnverifiable = computed(() =>
  parts.value.requiredMissing.filter(asksVerification),
);
const requiredValueless = computed(() =>
  parts.value.requiredMissing.filter((claim) => !asksVerification(claim)),
);
const absentUnverifiable = computed(() =>
  parts.value.absent.filter(asksVerification),
);
const absentValueless = computed(() =>
  parts.value.absent.filter((claim) => !asksVerification(claim)),
);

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
 * Follow the issuer's continuation of the operation, as this page's own
 * installation answered it. It is on this origin or, where these pages are
 * served apart from their issuer, the issuer's authorization endpoint;
 * anything else is not followed.
 */
function continueWith(state: FlowState): boolean {
  if (!state.continuationUri) return false;
  const target = new URL(state.continuationUri, window.location.origin);
  if (
    target.origin !== window.location.origin &&
    !isAuthorizationEndpoint(target)
  ) {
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
function leave(state: FlowState): boolean {
  if (continueWith(state)) return true;
  finished.value = finishedText(state);
  return finished.value !== null;
}

onMounted(() => {
  if (!operation) {
    failure.value = "This page needs the authorization it reviews";
    return;
  }
  void load();
});
</script>
