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
      <passkey-page-link
        v-else-if="passkeyPage"
        class="q-mt-sm"
        label="Create an account with a passkey instead"
        :href="passkeyPage"
      />
      <q-banner v-if="ownPage" class="bg-grey-3 q-mt-sm" rounded>
        This invitation is confirmed on the sign-in service's own page.
        <template #action>
          <q-btn
            flat
            no-caps
            label="Continue there"
            :href="ownPage"
            data-test="own-registration-page"
          />
        </template>
      </q-banner>
    </template>

    <q-dialog :model-value="!!confirming" persistent>
      <q-card v-if="confirming" style="width: 400px; max-width: 90vw">
        <q-card-section>
          <div class="text-h6">Confirm your email</div>
          <div class="text-body2 text-grey q-mt-xs">
            Your invitation was sent to this address. Enter the code from our
            new message to continue.
          </div>
        </q-card-section>
        <q-card-section>
          <sid-email-code
            :session="confirming.session"
            :masked-target="confirming.maskedTarget"
            :code-length="confirming.codeLength"
            @confirmed="confirming.confirmed"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancel" @click="confirming.cancelled()" />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { OtpSessionId } from "@structured-id/ids";
import {
  AdministratorClaim,
  EnrollmentMode,
  SidEmailCode,
  SidPasskeyRegistration,
  SidRegistrationForm,
  getEnrollmentPolicy,
  getInstanceStatus,
  passkeysSupported,
  readRegistrationSettings,
  startEmailRegistration,
  useLoginSuccess,
  type LoginSuccessResult,
  type PasswordOperationProgress,
  type RegistrationExtras,
  type RegistrationSettings,
} from "../../index";
import {
  refusalMessage,
  registrationRequirement,
  rpcReason,
  startBffLogin,
  useAuthStore,
} from "../../../index";
import { invitationReference, keepInvitation } from "../arrivedInvitation";
import { passkeyPageAddress } from "../passkeyPage";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import PasskeyPageLink from "../components/PasskeyPageLink.vue";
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
/**
 * Where the installation makes passkeys: on this page, on its own pages, or
 * nowhere; not assumed before it says so.
 */
const passkeys = ref<Pick<RegistrationSettings, "passkeys" | "passkeyPages">>({
  passkeys: false,
});
/**
 * That registration takes an email and ends in a passkey: possible where an
 * email registers and the browser can make one.
 */
const passkeyCanRegister = computed(
  () =>
    passkeysSupported() &&
    (claimRequired.value || !!admitted.value?.principalTypes.includes("email")),
);
const passkeyRegisters = computed(
  () => passkeys.value.passkeys && passkeyCanRegister.value,
);
/**
 * The installation's own registration page, where this page's origin admits
 * no passkey: said before a code is mailed, not after.
 */
const passkeyPage = computed(() =>
  passkeys.value.passkeyPages && passkeyCanRegister.value
    ? passkeyPageAddress(
        passkeys.value.passkeyPages.registrationUrl,
        route.query,
      )
    : null,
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
  passkeys.value = { passkeys: false };
  try {
    const status = await getInstanceStatus();
    claimRequired.value = status.claim === AdministratorClaim.OPEN;
    if (claimRequired.value) {
      state.value = "open";
      // Settings that cannot be read leave the claim its password form.
      passkeys.value = await readRegistrationSettings().catch(() => ({
        passkeys: false,
      }));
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
    passkeys.value = settings;
    state.value = "open";
  } catch (e) {
    unavailableText.value = refusalMessage(
      e,
      "The installation cannot be reached",
    );
    state.value = "unavailable";
  }
}

/** The code asked for while a registration waits for its confirmed address. */
const confirming = shallowRef<{
  session: OtpSessionId;
  maskedTarget: string;
  codeLength: number;
  confirmed: (csrf: string) => void;
  cancelled: () => void;
} | null>(null);
/**
 * The address confirmed on this page, whose registration is not finished: a
 * form submitted again goes on with it.
 */
let confirmed: { identifier: string; csrf: string } | null = null;
/**
 * The installation's own registration page with this page's invitation, once
 * an address could not be confirmed here: the browser drops the
 * registration's cookie on a page of another site.
 */
const ownPage = ref<string | null>(null);

/** Mail a code to `identifier` and wait for the user to enter it. */
async function confirmAddress(
  identifier: string,
  inviteCode: string | undefined,
): Promise<string> {
  let started;
  try {
    started = await startEmailRegistration(identifier, { inviteCode });
  } catch (e) {
    const pages = passkeys.value.passkeyPages;
    if (pages && rpcReason(e) === "FEATURE_NOT_CONFIGURED") {
      ownPage.value = passkeyPageAddress(pages.registrationUrl, {
        ...route.query,
        invite: inviteCode ?? null,
      });
      throw new Error("This address cannot be confirmed on this page", {
        cause: e,
      });
    }
    throw e;
  }
  try {
    return await new Promise<string>((resolve, reject) => {
      confirming.value = {
        session: started.otpSessionId,
        maskedTarget: started.maskedTarget,
        codeLength: started.codeLength || 6,
        confirmed: resolve,
        cancelled: () => reject(new Error("The address was not confirmed")),
      };
    });
  } finally {
    confirming.value = null;
  }
}

/**
 * Create the account, then sign in with the same password: the new account
 * has no session until it signs in, and a sign-in owing a second factor
 * continues on the factor page. An invitation mailed to the address admits
 * it only once a code of this registration confirmed it: whoever holds the
 * invitation may have been forwarded it.
 */
async function registerAndSignIn(
  identifier: string,
  password: string,
  extras: RegistrationExtras,
  onProgress?: (p: PasswordOperationProgress) => void,
) {
  ownPage.value = null;
  const held = confirmed?.identifier === identifier ? confirmed.csrf : null;
  try {
    await register(
      identifier,
      password,
      held === null ? extras : { ...extras, enrollmentCsrf: held },
      onProgress,
    );
  } catch (e) {
    if (registrationRequirement(e) !== "verified_email") throw e;
    const csrf = await confirmAddress(identifier, extras.inviteCode);
    confirmed = { identifier, csrf };
    await register(
      identifier,
      password,
      { ...extras, enrollmentCsrf: csrf },
      onProgress,
    );
  }
  confirmed = null;
  signedIn = await login(identifier, password);
}

async function afterRegistration() {
  if (signedIn) await onLoginSuccess(signedIn);
}

/**
 * An invitation another installation delivered is for the account its notice
 * reached: this page's form has nothing for it. The user signs in with that
 * account, and the sign-in names the invitation.
 */
async function enterWith(invitation: string) {
  if (useAuthStore().isAuthenticated) {
    await router.replace("/account");
    return;
  }
  keepInvitation(invitation);
  startBffLogin(undefined, router.resolve("/account").href);
}

onMounted(() => {
  const invitation = invitationReference(route.query.invitation);
  if (invitation) {
    void enterWith(invitation);
    return;
  }
  void prewarm();
  void load();
});
</script>
