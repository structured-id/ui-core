<template>
  <ceremony-frame>
    <q-banner v-if="failure" class="bg-negative text-white" rounded>
      {{ failure }}
      <template #action>
        <q-btn flat label="Request a new link" to="/account/reset" />
      </template>
    </q-banner>

    <q-card v-else-if="!verified" flat bordered>
      <q-card-section>
        <div class="text-h6">Reset your password</div>
        <div class="text-body2 q-mt-sm">
          The link can be used once, in this browser.
        </div>
      </q-card-section>
      <q-card-section>
        <q-btn
          color="primary"
          class="full-width"
          label="Continue"
          :loading="busy"
          @click="open"
        />
      </q-card-section>
    </q-card>

    <q-card v-else-if="replaced" flat bordered>
      <q-card-section>
        <div class="text-h6">Your password is changed</div>
      </q-card-section>
      <q-card-section>
        <q-btn
          color="primary"
          class="full-width"
          no-caps
          label="Return to the application"
          :href="replaced.returnUrl"
          data-test="return"
        />
        <q-btn
          flat
          color="primary"
          class="full-width q-mt-sm"
          no-caps
          :label="replaced.sessionId ? 'Go to your account' : 'Sign in'"
          @click="proceed(replaced)"
        />
      </q-card-section>
    </q-card>

    <q-card v-else flat bordered>
      <q-card-section>
        <div class="text-h6">Choose a new password</div>
      </q-card-section>
      <q-card-section>
        <q-form @submit="replace">
          <q-input
            v-model="password"
            type="password"
            label="New password"
            autocomplete="new-password"
            outlined
            :rules="[(v: string) => !!v || 'Required']"
          />
          <q-input
            v-model="confirm"
            type="password"
            label="Confirm password"
            autocomplete="new-password"
            outlined
            class="q-mt-sm"
            :rules="[(v: string) => v === password || 'Passwords do not match']"
          />
          <q-linear-progress
            v-if="progress !== null"
            :value="progress"
            class="q-mt-md"
          />
          <div v-if="error" class="text-negative q-mt-sm">{{ error }}</div>
          <q-btn
            type="submit"
            color="primary"
            class="full-width q-mt-md"
            label="Set password"
            :loading="busy"
            :disable="!password || password !== confirm"
          />
        </q-form>
      </q-card-section>
    </q-card>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { onMounted, ref, shallowRef } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ResetSessionId } from "@structured-id/ids";
import { useLoginSuccess, verifyPasswordReset } from "../../index";
import { refusalMessage } from "../../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";
import { useAccountAuth } from "../config";

type VerifiedReset = Awaited<ReturnType<typeof verifyPasswordReset>>;

const route = useRoute();
const router = useRouter();
const { resetPassword, prewarm } = useAccountAuth();
type CompletedReset = Awaited<ReturnType<typeof resetPassword>>;
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

const verified = shallowRef<VerifiedReset | null>(null);
/** The completed reset of a user who can return to the application. */
const replaced = shallowRef<CompletedReset | null>(null);
const failure = ref<string | null>(null);
const password = ref("");
const confirm = ref("");
const busy = ref(false);
const progress = ref<number | null>(null);
const error = ref<string | null>(null);

let link: { id: ResetSessionId; token: string } | null = null;

/**
 * The mailed link names its reset (`session`) and carries its `token`.
 * Opening the page only reads them: the single-use link is spent by the
 * user's Continue, never by loading, so a prerender or a mail scanner
 * running the page cannot consume it. The token then leaves the address
 * bar, so it stays out of the history and of any Referer.
 */
onMounted(() => {
  void prewarm();
  const { session, token } = route.query;
  try {
    if (typeof session !== "string" || typeof token !== "string") throw 0;
    link = { id: ResetSessionId.parse(session), token };
  } catch {
    failure.value = "This reset link is incomplete";
  }
  void router.replace({ path: route.path });
});

async function open() {
  if (!link) return;
  busy.value = true;
  try {
    verified.value = await verifyPasswordReset(link.id, link.token);
  } catch (e) {
    failure.value = refusalMessage(e, "This reset link cannot be used");
  } finally {
    busy.value = false;
  }
}

/** A reset that signed the user in continues there; otherwise sign in anew. */
async function proceed(done: CompletedReset) {
  if (done.sessionId) {
    await onLoginSuccess({ sessionId: done.sessionId });
  } else {
    await router.push("/account/login");
  }
}

async function replace() {
  if (!verified.value) return;
  busy.value = true;
  error.value = null;
  try {
    const done = await resetPassword(
      verified.value.history,
      password.value,
      (p) => (progress.value = p.fraction),
    );
    if (done.returnUrl) {
      replaced.value = done;
    } else {
      await proceed(done);
    }
  } catch (e) {
    error.value = refusalMessage(e, "The password was not replaced");
  } finally {
    busy.value = false;
    progress.value = null;
  }
}
</script>
