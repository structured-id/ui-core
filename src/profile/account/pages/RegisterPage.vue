<template>
  <ceremony-frame>
    <q-card v-if="state === 'loading'" flat bordered class="q-pa-lg">
      <q-skeleton type="text" width="60%" />
      <q-skeleton type="QInput" class="q-mt-md" />
      <q-skeleton type="QInput" class="q-mt-md" />
      <q-skeleton type="QBtn" class="q-mt-md" />
    </q-card>

    <q-banner v-else-if="state === 'closed'" class="bg-grey-3" rounded>
      This installation does not accept registration. An administrator creates
      accounts.
      <template #action>
        <q-btn flat label="Sign in" :to="loginUrl" />
      </template>
    </q-banner>

    <q-banner
      v-else-if="state === 'unavailable'"
      class="bg-negative text-white"
      rounded
    >
      {{ unavailableText }}
      <template #action>
        <q-btn flat label="Retry" @click="load" />
      </template>
    </q-banner>

    <template v-else>
      <sid-passkey-registration
        v-if="withPasskey"
        :claim-required="claimRequired"
        :invite-required="inviteRequired"
        :initial-invite-code="initialInviteCode"
        @success="onLoginSuccess"
        @registered="router.push(loginUrl)"
      />
      <sid-registration-form
        v-else
        :register-fn="registerAndSignIn"
        :claim-required="claimRequired"
        :invite-required="inviteRequired"
        :initial-invite-code="initialInviteCode"
        :principal-types="admitted?.principalTypes"
        :username-min-length="admitted?.usernameMinLength"
        :login-url="loginUrl"
        @success="afterRegistration"
      />
      <q-btn
        v-if="passkeyRegisters"
        flat
        no-caps
        color="primary"
        class="full-width q-mt-sm"
        data-test="registration-switch"
        :label="
          withPasskey
            ? 'Create an account with a password instead'
            : 'Create an account with a passkey instead'
        "
        @click="withPasskey = !withPasskey"
      />
    </template>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  AdministratorClaim,
  EnrollmentMode,
  SidPasskeyRegistration,
  SidRegistrationForm,
  getEnrollmentPolicy,
  getInstanceStatus,
  passkeysSupported,
  readRegistrationSettings,
  useLoginSuccess,
  type LoginSuccessResult,
  type PasswordOperationProgress,
  type RegistrationExtras,
  type RegistrationSettings,
} from "../../index";
import { refusalMessage } from "../../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import { withContinuation } from "../continuation";
import { useAccountAuth } from "../config";

const route = useRoute();
const router = useRouter();
const loginUrl = withContinuation("/account/login", route.query);
const { register, login, prewarm } = useAccountAuth();
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

type State = "loading" | "open" | "closed" | "unavailable";
const state = ref<State>("loading");
const unavailableText = ref("");
const claimRequired = ref(false);
const inviteRequired = ref(false);
/**
 * What an ordinary registration admits here, as the installation publishes
 * it; none in the claim registration, which has its own admission.
 */
const admitted = ref<RegistrationSettings | undefined>(undefined);
const initialInviteCode =
  typeof route.query.invite === "string" ? route.query.invite : "";

/** Registering with an emailed code and a passkey instead of a password. */
const withPasskey = ref(false);
/** The installation serves passkeys; not assumed before it says so. */
const servesPasskeys = ref(false);
/**
 * That registration takes an email and ends in a passkey: offered where an
 * email registers and both the installation and the browser can make one.
 */
const passkeyRegisters = computed(
  () =>
    servesPasskeys.value &&
    passkeysSupported() &&
    (claimRequired.value || !!admitted.value?.principalTypes.includes("email")),
);

/** The sign-in the registration ended with, handed on once the form closes. */
let signedIn: LoginSuccessResult | null = null;

/**
 * What the installation admits now: while it waits for its first
 * administrator only the claim token does, whatever the enrollment mode;
 * afterwards the enrollment policy decides who may register, and the
 * installation's published settings with which principal.
 */
async function load() {
  state.value = "loading";
  admitted.value = undefined;
  servesPasskeys.value = false;
  try {
    const status = await getInstanceStatus();
    claimRequired.value = status.claim === AdministratorClaim.OPEN;
    if (claimRequired.value) {
      state.value = "open";
      // Settings that cannot be read leave the claim its password form.
      servesPasskeys.value = await readRegistrationSettings().then(
        (settings) => settings.passkeys,
        () => false,
      );
      return;
    }
    const policy = await getEnrollmentPolicy();
    if (policy.mode === EnrollmentMode.ADMIN_ONLY) {
      state.value = "closed";
      return;
    }
    // No assumed values: a form opens only with what the installation
    // published, and a read that fails is the outage below.
    const settings = await readRegistrationSettings();
    inviteRequired.value = policy.mode === EnrollmentMode.INVITE_ONLY;
    // A visitor starts only where the installation publishes registration
    // as open: the policy may admit visitors while the installation itself
    // takes no registration. An invitation is its own entry and is closed
    // to a visitor by its nature, so it does not wait for that.
    if (
      settings.principalTypes.length === 0 ||
      (!settings.open && !inviteRequired.value)
    ) {
      state.value = "closed";
      return;
    }
    admitted.value = settings;
    servesPasskeys.value = settings.passkeys;
    state.value = "open";
  } catch (e) {
    unavailableText.value = refusalMessage(
      e,
      "The installation cannot be reached",
    );
    state.value = "unavailable";
  }
}

/**
 * Create the account, then sign in with the same password: the new account
 * has no session until it signs in, and a sign-in owing a second factor
 * continues on the factor page.
 */
async function registerAndSignIn(
  identifier: string,
  password: string,
  extras: RegistrationExtras,
  onProgress?: (p: PasswordOperationProgress) => void,
) {
  await register(identifier, password, extras, onProgress);
  signedIn = await login(identifier, password);
}

async function afterRegistration() {
  if (signedIn) await onLoginSuccess(signedIn);
}

onMounted(() => {
  void prewarm();
  void load();
});
</script>
