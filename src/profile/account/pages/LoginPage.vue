<template>
  <ceremony-frame>
    <q-banner
      v-if="request === 'refused'"
      class="bg-grey-3"
      rounded
      data-test="request-refused"
    >
      This sign-in request is no longer valid here. Start again from the
      application you were signing in to.
    </q-banner>
    <sid-sign-in-pending
      v-else-if="request === 'reading' || request === 'failed'"
      :failed="request === 'failed'"
      @retry="loadContext"
    />
    <q-banner
      v-else-if="!localAdmitted && !connections.length"
      class="bg-grey-3"
      rounded
      data-test="no-branch"
    >
      This application cannot be signed in to from this page.
    </q-banner>
    <sign-in-connection-list
      v-else-if="!localAdmitted"
      :connections="connections"
      :leaving="leaving"
      @choose="signInThrough"
    />
    <sid-sign-in-pending v-else-if="!offer" :failed="failed" @retry="loadOffer">
      <template v-if="connections.length" #footer>
        <sign-in-connection-list
          :connections="connections"
          :leaving="leaving"
          :disable="passkeyLoading || otherWay"
          @choose="signInThrough"
        />
      </template>
    </sid-sign-in-pending>
    <sid-login-form
      v-else
      :subtitle="clientName ? `to continue to ${clientName}` : undefined"
      :login-fn="loginPassingCaptcha"
      local-login
      :password-sign-in="offer.password"
      :disable="passkeyLoading || leaving !== null"
      :remembered-logins="logins"
      :register-url="
        offer.registration
          ? withContinuation(registrationPage, route.query)
          : undefined
      "
      @success="onLoginSuccess"
      @forget-login="forget"
      @identifier-focus="offerPasskeyIfServed"
    >
      <template #below-form="{ identifier }">
        <div
          v-if="offer.password && offer.passwordReset"
          class="text-right q-mt-xs"
        >
          <router-link
            :to="withContinuation('/account/reset', route.query)"
            class="text-caption text-primary"
            data-test="forgot-password"
          >
            Forgot password?
          </router-link>
        </div>
        <template v-if="offer.passkey">
          <q-btn
            label="Continue with passkey"
            icon="sym_o_passkey"
            outline
            no-caps
            color="primary"
            class="full-width"
            :class="offer.password ? 'q-mt-md' : undefined"
            :loading="passkeyLoading"
            :disable="otherWay"
            data-test="passkey"
            @click="signInWithPasskey(identifier)"
          />
          <q-banner
            v-if="passkeyError"
            class="bg-negative text-white q-mt-md"
            rounded
            dense
            data-test="passkey-error"
          >
            {{ passkeyError }}
          </q-banner>
        </template>
        <passkey-page-link
          v-else-if="offer.passkeyPages"
          :href="passkeyPageAddress(offer.passkeyPages.signInUrl, route.query)"
          :class="offer.password ? 'q-mt-md' : undefined"
        />
        <!-- A third-party CAPTCHA the issuer asks a sign-in to pass. -->
        <div ref="captchaBox" class="q-mt-md" data-test="captcha" />
      </template>
      <template v-if="connections.length" #footer>
        <sign-in-connection-list
          :connections="connections"
          :leaving="leaving"
          :disable="passkeyLoading || otherWay"
          @choose="signInThrough"
        />
      </template>
    </sid-login-form>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { STEP_UP_PATH, withContinuation } from "../continuation";
import {
  SECOND_FACTOR_PATH,
  SidLoginForm,
  SidSignInPending,
  useCaptchaWidget,
  useLoginSuccess,
  usePasskeySignIn,
  useRememberedLogins,
  useSignInConnections,
  useSignInContext,
  useSignInOffer,
} from "../../index";
import { arrivedInvitation } from "../arrivedInvitation";
import { passkeyPageAddress } from "../passkeyPage";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import PasskeyPageLink from "../components/PasskeyPageLink.vue";
import SignInConnectionList from "../components/SignInConnectionList.vue";
import { useAccountAuth } from "../config";
import { accountSitePrefix } from "../surfaces";

const route = useRoute();
const router = useRouter();
const { login, prewarm } = useAccountAuth();

// A CAPTCHA the issuer asks a sign-in to pass: its widget, if any, is shown
// on this page, and the sign-in is made again once it is passed.
const { captchaBox, captcha } = useCaptchaWidget();

// The logins used on this installation's sign-in page in this browser.
const { logins, used, forget } = useRememberedLogins(accountSitePrefix());

/**
 * The password sign-in, passing a CAPTCHA the issuer asks for. The waiting
 * passkey offer ends before it.
 */
function loginPassingCaptcha(
  identifier: string,
  password: string,
  onStep?: (step: number) => void,
) {
  return withoutPasskeyOffer(async () => {
    const result = await login(identifier, password, onStep, captcha);
    used(identifier, "password", result);
    return result;
  });
}

// Back to the authorization request the issuer sent the browser here for
// (`rd`, at this page's origin or confirmed by the installation) or the
// console page the installation confirms, or into the account pages.
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

// The request the browser was sent here to complete (`rd`), as its issuer
// confirms it without taking it. Nothing starts for a request the issuer
// refused; a live session short of the request's requirements is stepped up
// on its own page instead of signing in again.
const {
  state: request,
  context,
  load: readContext,
} = useSignInContext(() => route.query.rd);

/** The requesting application's name, as its registration gives it. */
const clientName = computed(() => context.value?.clientName ?? "");

/**
 * Where a user without an account registers: the requesting application's own
 * page, or the installation's. The issuer names the former as an absolute URL
 * or leaves the field out; it never sends an empty one.
 */
const registrationPage = computed(
  () => context.value?.registrationUrl ?? "/account/register",
);

/**
 * The issuer admits its local sign-in for this request; a direct sign-in to
 * the account always has it.
 */
const localAdmitted = computed(
  () => request.value === "direct" || !!context.value?.local,
);

/**
 * Where the request's issuer is: this page's own origin, or, on a page an
 * application's frontend serves, the one the installation confirmed.
 */
const issuerOrigin = computed(() =>
  request.value === "confirmed" && context.value
    ? new URL(context.value.issuer).origin
    : window.location.origin,
);

// The issuers this installation registered for signing in through, for the
// request the browser was sent here to complete, confirmed by their own read.
// For a confirmed request they are offered only when its issuer admits its
// federated entry.
const {
  connections: registered,
  leaving,
  load,
  signInThrough,
} = useSignInConnections(() => route.query.rd, issuerOrigin, {
  withoutPasskeyOffer: (leave) => withoutPasskeyOffer(leave),
  invitation: () => arrivedInvitation(route.query.rd),
});
const connections = computed(() =>
  request.value === "confirmed" && !context.value?.federation
    ? []
    : registered.value,
);

/**
 * The page the browser's sign-in at the issuer goes on with: the step-up of
 * its live session, or the step a sign-in pending for this request owes.
 */
const nextPage = computed(() => {
  if (context.value?.stepUp) return STEP_UP_PATH;
  return context.value?.pending ? SECOND_FACTOR_PATH : null;
});

/** Read the request; a sign-in already begun continues on its own page. */
async function loadContext() {
  await readContext();
  // Read with the page for an issuer at its own origin; for another one only
  // now, when it is confirmed.
  if (issuerOrigin.value !== window.location.origin) void load();
  if (request.value === "confirmed" && nextPage.value) {
    await router.replace(withContinuation(nextPage.value, route.query));
  }
}

// What this installation offers on its sign-in page. No form is shown before
// it answers: account creation, password recovery, the password form and the
// passkey button appear only when it offers them. Registration by an
// invitation or the installation's claim token keeps its own address.
const { offer, failed, load: loadOffer } = useSignInOffer();

// A passkey for the login typed, or with an empty field one that names its
// account itself; it continues as any other sign-in.
const {
  signInWithPasskey,
  offerPasskey,
  withoutPasskeyOffer,
  loading: passkeyLoading,
  otherWay,
  error: passkeyError,
} = usePasskeySignIn({
  onSuccess: (result, login) => {
    // A passkey that named its account itself leaves no login to suggest.
    if (login) used(login, "passkey", result);
    return onLoginSuccess(result);
  },
  captcha,
});

/** The sign-in form is shown and the installation offers passkeys in it. */
const passkeyServed = computed(
  () => localAdmitted.value && !nextPage.value && !!offer.value?.passkey,
);

/** Offer the browser's passkeys in the login field. */
function offerPasskeyIfServed() {
  if (passkeyServed.value) void offerPasskey();
}

// As soon as the form is there, without waiting for the user.
watch(passkeyServed, offerPasskeyIfServed, { flush: "post" });

// The password client loads while the user types.
onMounted(() => {
  // An invitation opened before belongs to this sign-in, or to none.
  arrivedInvitation(route.query.rd);
  void prewarm();
  void loadContext();
  void load();
  void loadOffer();
});
</script>
