<template>
  <q-form class="q-gutter-md" @submit="onVerify">
    <q-banner v-if="error" class="bg-negative text-white" rounded>
      {{ error }}
    </q-banner>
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
</template>

<script setup lang="ts">
/**
 * The code mailed to confirm an address of a registration: entered, refused
 * with its reason, or sent anew. The address is confirmed for the
 * registration this page started, whoever else holds the message.
 */
import { ref } from "vue";
import type { OtpSessionId } from "@structured-id/ids";
import { refusalMessage } from "../../index";
import {
  resendEmailRegistration,
  verifyEmailRegistration,
} from "../composables/useAuthApi";

const props = withDefaults(
  defineProps<{
    /** The code's session, from the registration's start. */
    session: OtpSessionId;
    /** The address the code went to, masked by the installation. */
    maskedTarget: string;
    codeLength?: number;
  }>(),
  { codeLength: 6 },
);

const emit = defineEmits<{
  /** Confirmed; `csrf` admits the registration's next steps. */
  confirmed: [csrf: string];
}>();

const busy = ref(false);
const error = ref<string | null>(null);
const code = ref("");

async function run(action: () => Promise<unknown>, fallback: string) {
  busy.value = true;
  error.value = null;
  try {
    await action();
  } catch (e) {
    error.value = refusalMessage(e, fallback);
  } finally {
    busy.value = false;
  }
}

function onVerify() {
  return run(async () => {
    const confirmed = await verifyEmailRegistration(
      props.session,
      code.value.trim(),
    );
    emit("confirmed", confirmed.browserCsrf ?? "");
  }, "The code could not be confirmed");
}

function onResend() {
  return run(
    () => resendEmailRegistration(props.session),
    "A new code could not be sent",
  );
}
</script>
