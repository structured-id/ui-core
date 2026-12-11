<template>
  <ceremony-frame>
    <q-banner
      v-if="methods.length === 0"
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

    <sid-mfa-challenge
      v-else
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
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import type { StepUpChallengeId } from "@structured-id/ids";
import {
  SidMfaChallenge,
  StepUpMethod,
  completeStepUp,
  requestStepUp,
  signInStepUp,
  useLoginSuccess,
  type MfaMethod,
} from "../../index";
import { PasskeyError, getPasskey, refusalMessage } from "../../../index";
import { withContinuation } from "../continuation";
import CeremonyFrame from "../components/CeremonyFrame.vue";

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
const methods = computed<MfaMethod[]>(() =>
  (signInStepUp()?.allowedMethods ?? []).flatMap((m) => OFFERED[m] ?? []),
);

const challenge = ref<InstanceType<typeof SidMfaChallenge> | null>(null);

async function verify(
  method: StepUpMethod,
  proof: Parameters<typeof completeStepUp>[2],
  challengeId?: StepUpChallengeId,
) {
  challenge.value?.setLoading(true);
  challenge.value?.setError(null);
  try {
    // The new session cookie arrives with the answer.
    await completeStepUp(method, challengeId, proof, "sign-in");
    challenge.value?.setSuccess();
    await onLoginSuccess();
  } catch (e) {
    // A refused passkey goes back to the methods, as a failed prompt does;
    // a refused code stays on its form for another try.
    if (method === StepUpMethod.WEBAUTHN) challenge.value?.reset();
    challenge.value?.setError(
      refusalMessage(
        e,
        method === StepUpMethod.WEBAUTHN
          ? "The passkey was not accepted"
          : "The code was not accepted",
      ),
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
    const started = await requestStepUp(StepUpMethod.WEBAUTHN, "sign-in");
    if (
      !started.challengeId ||
      started.challenge.oneofKind !== "webauthnOptions"
    ) {
      throw new Error("The issuer sent no passkey challenge");
    }
    const assertion = await getPasskey(started.challenge.webauthnOptions);
    await verify(
      StepUpMethod.WEBAUTHN,
      { webauthnAssertion: assertion },
      started.challengeId,
    );
  } catch (e) {
    // Back to the offered methods: the passkey phase has no retry of its
    // own, so the user retries or picks another factor from the list.
    challenge.value?.reset();
    challenge.value?.setError(
      e instanceof PasskeyError && e.failure === "cancelled"
        ? "The passkey request was cancelled or timed out"
        : refusalMessage(e, "The passkey was not accepted"),
    );
    challenge.value?.setLoading(false);
  }
}
</script>
