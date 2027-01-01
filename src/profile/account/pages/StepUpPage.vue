<template>
  <ceremony-frame>
    <sid-sign-in-pending
      v-if="!placeKnown"
      title="Confirm it is you"
      :failed="placeFailed"
      @retry="readPlace"
    />

    <q-card
      v-else-if="methods.length === 0 && passkeyPage"
      flat
      bordered
      data-test="passkey-elsewhere"
    >
      <q-card-section>
        <div class="text-h6">Confirm it is you</div>
        <div class="text-body2 text-grey-7">
          This application asks for your passkey, which this page cannot use.
        </div>
      </q-card-section>
      <q-card-section>
        <passkey-page-link :href="passkeyPage" />
      </q-card-section>
    </q-card>

    <q-banner
      v-else-if="methods.length === 0"
      class="bg-grey-3"
      rounded
      data-test="no-step-up"
    >
      This request needs a stronger sign-in than your session has, and none of
      your account's factors can provide it here.
      <template #action>
        <q-btn
          flat
          label="Sign in again"
          :to="withContinuation('/account/login', route.query)"
        />
      </template>
    </q-banner>

    <template v-else>
      <sid-mfa-challenge
        ref="challenge"
        title="Confirm it is you"
        subtitle="This application asks for a stronger sign-in"
        :methods="methods"
        @select-method="onSelect"
        @submit-totp="verify(StepUpMethod.TOTP, { totpCode: $event })"
        @submit-recovery="
          verify(StepUpMethod.RECOVERY_CODE, { recoveryCode: $event })
        "
      />
      <passkey-page-link
        v-if="passkeyPage"
        :href="passkeyPage"
        class="q-mt-md"
      />
    </template>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import {
  SidMfaChallenge,
  SidSignInPending,
  StepUpMethod,
  completeStepUp,
  factorStepFailure,
  passkeyStepFailure,
  signInStepUp,
  useLoginSuccess,
  usePasskeyStepUp,
  type MfaMethod,
} from "../../index";
import { withContinuation } from "../continuation";
import { usePasskeyPlace } from "../passkeyPage";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import PasskeyPageLink from "../components/PasskeyPageLink.vue";

const route = useRoute();

// Once stepped up, the same request continues at its issuer (`rd`).
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

/** The factors this page performs, of those the issuer offered. */
const OFFERED: Partial<Record<StepUpMethod, MfaMethod>> = {
  [StepUpMethod.WEBAUTHN]: {
    type: "webauthn",
    icon: "sym_o_passkey",
    label: "Passkey or security key",
    description: "Phishing-resistant, highest assurance",
    color: "positive",
    recommended: true,
  },
  [StepUpMethod.TOTP]: {
    type: "totp",
    icon: "sym_o_timer",
    label: "Authenticator app",
    description: "Enter the code your app shows",
    color: "primary",
  },
  [StepUpMethod.RECOVERY_CODE]: {
    type: "recovery",
    icon: "sym_o_vpn_key",
    label: "Recovery code",
    description: "Use one of your saved codes",
    color: "grey-8",
  },
};

// Exactly the methods the issuer offered this session for the request,
// with its CSRF token; nothing is offered without that offer.
const allowed = (signInStepUp()?.allowedMethods ?? []).flatMap(
  (m) => OFFERED[m] ?? [],
);

// A passkey among them is used here, or on the installation's own page,
// which goes on with the same request.
const {
  known: placeKnown,
  failed: placeFailed,
  load: readPlace,
  here: passkeyHere,
  elsewhere: passkeyPage,
} = usePasskeyPlace(() => allowed.some((method) => method.type === "webauthn"));
const methods = computed<MfaMethod[]>(() =>
  allowed.filter((method) => method.type !== "webauthn" || passkeyHere.value),
);

const challenge = ref<InstanceType<typeof SidMfaChallenge> | null>(null);

const { proveWithPasskey } = usePasskeyStepUp("sign-in");

async function verify(
  method: StepUpMethod,
  proof: Parameters<typeof completeStepUp>[2],
) {
  challenge.value?.setLoading(true);
  challenge.value?.setError(null);
  try {
    // The new session cookie arrives with the answer.
    await completeStepUp(method, undefined, proof, "sign-in");
    challenge.value?.setSuccess();
    await onLoginSuccess();
  } catch (e) {
    challenge.value?.setError(
      factorStepFailure(e, "The code was not accepted"),
    );
  } finally {
    challenge.value?.setLoading(false);
  }
}

/** A passkey runs its ceremony as soon as it is chosen. */
async function onSelect(method: string) {
  if (method !== "webauthn") return;
  challenge.value?.setLoading(true);
  challenge.value?.setError(null);
  try {
    await proveWithPasskey();
    challenge.value?.setSuccess();
    await onLoginSuccess();
  } catch (e) {
    // Back to the offered methods: the passkey phase has no retry of its
    // own, so the user retries or picks another factor from the list.
    challenge.value?.reset();
    challenge.value?.setError(
      passkeyStepFailure(e, "The passkey was not accepted"),
    );
  } finally {
    challenge.value?.setLoading(false);
  }
}
</script>
