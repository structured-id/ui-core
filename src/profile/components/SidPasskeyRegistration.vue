<template>
  <q-card flat bordered>
    <q-card-section>
      <div class="text-h6">Create an account with a passkey</div>
      <div class="text-body2 text-grey q-mt-xs">
        {{ STEP_HINTS[step] }}
      </div>
    </q-card-section>

    <q-card-section>
      <q-banner v-if="error" class="bg-negative text-white q-mb-md" rounded>
        {{ error }}
      </q-banner>

      <q-form v-if="step === 'address'" class="q-gutter-md" @submit="onStart">
        <q-input
          v-model="email"
          label="Email"
          type="email"
          autocomplete="email"
          outlined
          :rules="[(v: string) => !!v || 'Enter your email address']"
        />
        <q-input
          v-if="claimRequired"
          v-model="claimToken"
          label="Claim token"
          hint="From the service log: the account becomes the administrator"
          outlined
          :rules="[(v: string) => !!v || 'Enter the claim token']"
        />
        <q-input
          v-if="inviteRequired"
          v-model="inviteCode"
          label="Invite code"
          outlined
          :rules="[(v: string) => !!v || 'Enter your invite code']"
        />
        <q-btn
          type="submit"
          color="primary"
          label="Send code"
          class="full-width"
          :loading="busy"
        />
      </q-form>

      <q-form
        v-else-if="step === 'code'"
        class="q-gutter-md"
        @submit="onVerify"
      >
        <div class="text-body2">We sent a code to {{ maskedTarget }}.</div>
        <q-input
          v-model="code"
          label="Code"
          inputmode="numeric"
          autocomplete="one-time-code"
          outlined
          :maxlength="codeLength"
          :rules="[
            (v: string) =>
              v.length === codeLength || `Enter the ${codeLength}-digit code`,
          ]"
        />
        <q-btn
          type="submit"
          color="primary"
          label="Confirm"
          class="full-width"
          :loading="busy"
        />
        <q-btn
          flat
          color="primary"
          label="Send a new code"
          class="full-width"
          :disable="busy"
          @click="onResend"
        />
      </q-form>

      <div v-else-if="step === 'passkey'" class="q-gutter-md">
        <q-input
          v-model="label"
          label="Passkey name (optional)"
          hint="Shown when you manage your passkeys"
          outlined
        />
        <q-btn
          color="primary"
          icon="sym_o_passkey"
          label="Create passkey"
          class="full-width"
          :loading="busy"
          @click="onCreatePasskey"
        />
      </div>

      <div v-else class="text-body2">Signing you in…</div>
    </q-card-section>
  </q-card>
</template>

<script setup lang="ts">
/**
 * Registration without a password: a code mailed to the address confirms it,
 * and the account's first credential is a passkey created on this page.
 */
import { ref } from "vue";
import type { OtpSessionId } from "@structured-id/ids";
import {
  PasskeyError,
  commandOutcomeUnknown,
  createPasskey,
  refusalMessage,
} from "../../index";
import {
  passkeyRegistrationFinish,
  passkeyRegistrationStart,
  resendEmailRegistration,
  startEmailRegistration,
  verifyEmailRegistration,
} from "../composables/useAuthApi";
import {
  passkeyCeremony,
  type PasskeySignIn,
} from "../composables/usePasskeySignIn";

const props = defineProps<{
  /** The installation is not claimed yet: the claim token is asked for. */
  claimRequired: boolean;
  /** The installation registers by invite only. */
  inviteRequired: boolean;
  initialInviteCode?: string;
}>();

const emit = defineEmits<{
  /** The account exists and is signed in with its new passkey. */
  success: [signIn: PasskeySignIn];
  /** The account exists, but signing in with the passkey did not complete. */
  registered: [];
}>();

type Step = "address" | "code" | "passkey" | "signing-in";

const STEP_HINTS: Record<Step, string> = {
  address: "No password: your device keeps the key.",
  code: "Confirm that this address is yours.",
  passkey: "Your device creates the key and asks how to unlock it.",
  "signing-in": "Your account is ready.",
};

const step = ref<Step>("address");
const busy = ref(false);
const error = ref<string | null>(null);
const email = ref("");
const claimToken = ref("");
const inviteCode = ref(props.initialInviteCode ?? "");
const code = ref("");
const label = ref("");
const maskedTarget = ref("");
const codeLength = ref(6);
let codeSession: OtpSessionId | null = null;
/** The address the code went to: the account's once it is registered. */
let registeredEmail = "";

async function run(action: () => Promise<void>, fallback: string) {
  busy.value = true;
  error.value = null;
  try {
    await action();
  } catch (e) {
    error.value =
      e instanceof PasskeyError ? e.message : refusalMessage(e, fallback);
  } finally {
    busy.value = false;
  }
}

function onStart() {
  return run(async () => {
    const address = email.value.trim();
    // The claim token alone admits the first administrator; otherwise an
    // invitation goes with the request even where none is required.
    const started = await startEmailRegistration(address, {
      claimToken: props.claimRequired ? claimToken.value.trim() : undefined,
      inviteCode: props.claimRequired
        ? undefined
        : inviteCode.value.trim() || undefined,
    });
    registeredEmail = address;
    codeSession = started.otpSessionId;
    maskedTarget.value = started.maskedTarget;
    codeLength.value = started.codeLength || 6;
    code.value = "";
    step.value = "code";
  }, "The code could not be sent");
}

function onResend() {
  return run(async () => {
    if (codeSession) await resendEmailRegistration(codeSession);
  }, "A new code could not be sent");
}

function onVerify() {
  return run(async () => {
    if (!codeSession) return;
    await verifyEmailRegistration(codeSession, code.value.trim());
    step.value = "passkey";
  }, "The code could not be confirmed");
}

/**
 * The passkey the device created, until the issuer answers its finish: a
 * finish without an answer may have registered the account, and is repeated
 * with the same passkey.
 */
let created: { credential: Uint8Array; name?: string } | null = null;

function onCreatePasskey() {
  return run(async () => {
    if (!created) {
      const name = label.value.trim() || undefined;
      const started = await passkeyRegistrationStart(name);
      created = { credential: await createPasskey(started.options), name };
    }
    try {
      await passkeyRegistrationFinish(created.credential, created.name);
    } catch (e) {
      if (!commandOutcomeUnknown(e)) created = null;
      throw e;
    }
    created = null;
    step.value = "signing-in";
    // The registration opens no session: the account signs in with the
    // passkey it just created. The address binds the sign-in to it, as the
    // device may hold passkeys of other accounts here.
    try {
      emit("success", await passkeyCeremony(registeredEmail));
    } catch {
      emit("registered");
    }
  }, "The passkey could not be registered");
}
</script>
