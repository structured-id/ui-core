<template>
  <ceremony-frame>
    <q-banner v-if="!pending" class="bg-grey-3" rounded>
      There is no sign-in waiting for a second factor in this tab.
      <template #action>
        <q-btn flat label="Sign in" :to="signInAgain" />
      </template>
    </q-banner>

    <sid-sign-in-pending
      v-else-if="!placeKnown"
      title="Second factor"
      :failed="placeFailed"
      @retry="readPlace"
    />

    <q-card
      v-else-if="passkeyOwed && !passkeyHere && passkeyPage"
      flat
      bordered
      data-test="passkey-elsewhere"
    >
      <q-card-section>
        <div class="text-h6">Finish with your passkey</div>
        <div class="text-body2 text-grey-7">
          This account signs in with a passkey, which this page cannot use.
        </div>
      </q-card-section>
      <q-card-section>
        <passkey-page-link :href="passkeyPage" />
      </q-card-section>
    </q-card>

    <q-card
      v-else-if="passkeyOwed && passkeyHere"
      flat
      bordered
      data-test="passkey-owed"
    >
      <q-card-section>
        <div class="text-h6">
          {{ assertionOwed ? "Sign in with your passkey" : "Add a passkey" }}
        </div>
        <div class="text-body2 text-grey-7">
          {{
            assertionOwed
              ? "Use your passkey to finish signing in."
              : "This account must have a passkey to sign in. Create one on this device or a security key."
          }}
        </div>
      </q-card-section>
      <q-card-section>
        <q-btn
          color="primary"
          class="full-width"
          :label="assertionOwed ? 'Use passkey' : 'Add passkey'"
          :loading="passkeyBusy"
          data-test="passkey-action"
          @click="assertionOwed ? assertPasskey() : registerPasskey()"
        />
        <div v-if="passkeyError" class="text-negative text-body2 q-mt-sm">
          {{ passkeyError }}
        </div>
      </q-card-section>
    </q-card>

    <q-card v-else-if="enrolling" flat bordered>
      <q-card-section>
        <div class="text-h6">Set up an authenticator</div>
        <div class="text-body2 text-grey-7">
          This account needs a second factor before it signs in. Scan the code
          with an authenticator app or enter the key there, then enter the code
          the app shows.
        </div>
      </q-card-section>
      <q-card-section v-if="keyUri">
        <div class="text-center q-mb-md">
          <img
            :src="qrCode"
            alt="QR code to scan with the authenticator app"
            class="qr"
            data-test="totp-qr"
          />
        </div>
        <div class="text-caption text-grey-7">Key</div>
        <code class="text-body1 key">{{ secret }}</code>
        <div class="q-mt-sm">
          <q-btn flat dense no-caps :href="keyUri" label="Open in app" />
        </div>
      </q-card-section>
      <q-card-section v-if="recoveryCodes.length">
        <div class="text-subtitle2">Recovery codes</div>
        <div class="text-body2 text-grey-7">
          Save these codes now. Each signs you in once if you lose the
          authenticator; they are not shown again.
        </div>
        <div class="row q-col-gutter-sm q-mt-sm">
          <code
            v-for="rc in recoveryCodes"
            :key="rc"
            class="col-6 text-body2"
            >{{ rc }}</code
          >
        </div>
        <q-checkbox
          v-model="recoverySaved"
          class="q-mt-sm"
          label="I have saved these codes"
        />
      </q-card-section>
      <q-card-section>
        <q-form @submit="finishEnrollment">
          <q-input
            v-model="code"
            :label="enrolled ? 'Next code from the app' : 'Code from the app'"
            :hint="
              enrolled ? 'Added. Enter the next code to sign in.' : undefined
            "
            inputmode="numeric"
            autocomplete="one-time-code"
            outlined
            :error="!!error"
            :error-message="error ?? undefined"
          />
          <q-btn
            type="submit"
            color="primary"
            class="full-width q-mt-md"
            label="Continue"
            :loading="busy"
            :disable="!code || (recoveryCodes.length > 0 && !recoverySaved)"
          />
        </q-form>
      </q-card-section>
    </q-card>

    <q-banner v-else-if="methods.length === 0" class="bg-grey-3" rounded>
      This account's second factor cannot be used on this page.
      <template #action>
        <q-btn flat label="Sign in again" :to="signInAgain" />
      </template>
    </q-banner>

    <template v-else>
      <sid-mfa-challenge
        ref="challenge"
        title="Second factor"
        subtitle="Confirm it is you to finish signing in"
        :methods="methods"
        @select-method="onSelect"
        @submit-totp="verify(verifyTotp, $event)"
        @submit-recovery="verify(verifyRecoveryCode, $event)"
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
import { computed, onMounted, ref } from "vue";
import { useRoute } from "vue-router";
import { renderSVG } from "uqr";
import { StepUpMethod } from "@structured-id/proto/sid/v1/authn/auth";
import { base32, otpauthUri } from "@structured-id/proto/totp";
import {
  SidMfaChallenge,
  SidSignInPending,
  factorStepFailure,
  finishTotpEnrollment,
  pendingSignIn,
  startTotpEnrollment,
  useLoginSuccess,
  useSignInPasskeyStep,
  verifyRecoveryCode,
  verifyTotp,
  type MfaMethod,
  type MfaVerifyResult,
} from "../../index";
import { refusalMessage } from "../../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import PasskeyPageLink from "../components/PasskeyPageLink.vue";
import { withContinuation } from "../continuation";
import { usePasskeyPlace } from "../passkeyPage";

const route = useRoute();
/** The sign-in page, for the same request or console page. */
const signInAgain = computed(() =>
  withContinuation("/account/login", route.query),
);

const pending = pendingSignIn();
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

/** The factors this page completes a sign-in with, of those the account has. */
const OFFERED: Partial<Record<StepUpMethod, MfaMethod>> = {
  [StepUpMethod.WEBAUTHN]: {
    type: "webauthn",
    icon: "sym_o_passkey",
    label: "Passkey or security key",
    description: "Use the passkey of this account",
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

/** The account's factors this application has a step for. */
const factors = (pending?.secondFactors ?? []).flatMap((m) => OFFERED[m] ?? []);

/**
 * The passkey the sign-in completes with. It owes the assertion alone when
 * the pending record names the passkey as its one step (registered earlier
 * in this sign-in, or the account's); beside a code it is one of the factors
 * to choose from.
 */
const {
  assertionOwed,
  busy: passkeyBusy,
  error: passkeyError,
  registerPasskey,
  assertPasskey,
} = useSignInPasskeyStep(
  onLoginSuccess,
  factors.length > 0 && factors.every((factor) => factor.type === "webauthn"),
);
/**
 * The sign-in owes a passkey step: the registration its policy requires of
 * an account without one, or that passkey's assertion. The pending record
 * names it, so a reload resumes the same step.
 */
const passkeyOwed = ref(
  assertionOwed.value ||
    (!!pending &&
      pending.secondFactors.length === 0 &&
      pending.enrollableFactors.includes(StepUpMethod.WEBAUTHN)),
);
/**
 * Where a passkey this sign-in takes is used: here, or on the installation's
 * own page, which goes on with the same request.
 */
const {
  known: placeKnown,
  failed: placeFailed,
  load: readPlace,
  here: passkeyHere,
  elsewhere: passkeyPage,
} = usePasskeyPlace(
  () =>
    passkeyOwed.value || factors.some((factor) => factor.type === "webauthn"),
);
/** The factors to choose from on this page. */
const methods = computed<MfaMethod[]>(() =>
  factors.filter((factor) => factor.type !== "webauthn" || passkeyHere.value),
);
/** The account has no factor yet and may enroll an authenticator first. */
const enrolling = ref(
  !!pending &&
    pending.secondFactors.length === 0 &&
    !passkeyOwed.value &&
    pending.enrollableFactors.includes(StepUpMethod.TOTP),
);
const enrolled = ref(false);
/** The recovery codes the enrollment returned; the server keeps no plaintext. */
const recoveryCodes = ref<string[]>([]);
const recoverySaved = ref(false);
const keyUri = ref("");
/**
 * The key URI as a QR image, drawn here so the secret goes nowhere else; four
 * modules of quiet zone, as a QR Code requires (ISO/IEC 18004).
 */
const qrCode = computed(
  () =>
    `data:image/svg+xml;base64,${btoa(renderSVG(keyUri.value, { border: 4 }))}`,
);
const secret = ref("");
const code = ref("");
const busy = ref(false);
const error = ref<string | null>(null);

const challenge = ref<InstanceType<typeof SidMfaChallenge> | null>(null);

/**
 * Leave for where the sign-in was going once the session exists; a verified
 * factor that leaves only the passkey registration goes on to it.
 */
async function signedIn(result: MfaVerifyResult) {
  if (result.sessionId) {
    await onLoginSuccess({ sessionId: result.sessionId });
  } else if (result.enrollableFactors.includes(StepUpMethod.WEBAUTHN)) {
    enrolling.value = false;
    passkeyOwed.value = true;
  }
}

async function verify(
  check: (code: string) => Promise<MfaVerifyResult>,
  value: string,
) {
  challenge.value?.setLoading(true);
  challenge.value?.setError(null);
  try {
    const result = await check(value);
    challenge.value?.setSuccess();
    await signedIn(result);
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
  await assertPasskey();
  challenge.value?.setLoading(false);
  // Back to the offered factors: the user retries or picks another.
  if (passkeyError.value) {
    challenge.value?.reset();
    challenge.value?.setError(passkeyError.value);
  }
}

async function beginEnrollment() {
  try {
    const started = await startTotpEnrollment("sign-in");
    keyUri.value = otpauthUri(started);
    secret.value = base32(started.sharedSecret);
  } catch (e) {
    error.value = refusalMessage(e, "The authenticator cannot be set up");
  }
}

/**
 * The first code enrolls the authenticator; the sign-in then completes with
 * a fresh one, so the same code is never used twice.
 */
async function finishEnrollment() {
  busy.value = true;
  error.value = null;
  try {
    if (!enrolled.value) {
      const done = await finishTotpEnrollment(code.value, "sign-in");
      // A first factor comes with recovery codes, shown this once.
      recoveryCodes.value = done.recoveryCodes;
      enrolled.value = true;
      code.value = "";
      return;
    }
    await signedIn(await verifyTotp(code.value));
  } catch (e) {
    error.value = factorStepFailure(e, "The code was not accepted");
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  if (enrolling.value) void beginEnrollment();
});
</script>

<style scoped>
.key {
  word-break: break-all;
}
.qr {
  width: 220px;
  height: 220px;
}
</style>
