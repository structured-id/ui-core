<template>
  <q-card flat bordered data-test="local-account">
    <q-card-section class="row items-center">
      <div class="text-h6">Local administrator account</div>
    </q-card-section>
    <q-separator />

    <!-- The password is set: what it is for and where it signs in. -->
    <q-card-section v-if="enrolled" data-test="local-account-enrolled">
      <q-banner rounded class="bg-positive text-white">
        <template #avatar>
          <q-icon name="sym_o_check_circle" />
        </template>
        The local account's password is set.
      </q-banner>
      <p class="q-mt-md q-mb-none text-body2">
        {{ whereItSignsIn }}
      </p>
    </q-card-section>

    <!-- The step opened this administrator's enrollment: set the password. -->
    <q-form
      v-else-if="store.enrollment"
      data-test="local-account-password"
      @submit.prevent="setPassword"
    >
      <q-card-section class="q-gutter-md">
        <p class="text-body2 q-mb-none">
          Choose the sign-in name and the password of this site's local
          administrator account. It is created for you alone; your current
          sign-in keeps its administration.
        </p>
        <q-input
          v-model="login"
          label="Sign-in name"
          outlined
          dense
          autocomplete="username"
          :rules="[(v: string) => !!v.trim() || 'Enter a sign-in name']"
          data-test="local-account-name"
        />
        <q-input
          v-model="password"
          label="Password"
          type="password"
          outlined
          dense
          autocomplete="new-password"
          :rules="[(v: string) => !!v || 'Enter a password']"
          data-test="local-account-secret"
        />
        <q-linear-progress
          v-if="progress !== null"
          :value="progress"
          color="primary"
          data-test="local-account-progress"
        />
      </q-card-section>
      <q-card-actions align="right">
        <q-btn
          unelevated
          color="primary"
          type="submit"
          label="Set password"
          :loading="saving"
          data-test="local-account-save"
        />
      </q-card-actions>
    </q-form>

    <!-- The step answered without a context: the account exists already. -->
    <q-card-section v-else-if="store.answered" data-test="local-account-exists">
      <p class="text-body2 q-mb-none">
        This site's local administrator account exists. Its password is set, or
        it is being set by the administrator who created it.
      </p>
    </q-card-section>

    <!-- The step has not been taken in this view. -->
    <template v-else>
      <q-card-section>
        <p class="text-body2 q-mb-none">
          Create this site's one local administrator account, with a password of
          its own, beside your current sign-in.
        </p>
      </q-card-section>
      <q-card-actions align="right">
        <q-btn
          unelevated
          color="primary"
          label="Create local account"
          :loading="store.busy"
          data-test="local-account-create"
          @click="store.create"
        />
      </q-card-actions>
    </template>

    <q-card-section v-if="failure || store.error" class="q-pt-none">
      <q-banner class="bg-negative text-white" rounded>
        <template #avatar>
          <q-icon name="sym_o_error" />
        </template>
        {{ failure ?? store.error }}
      </q-banner>
    </q-card-section>
  </q-card>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { RpcError } from "@protobuf-ts/runtime-rpc";
import { createAuth } from "@structured-id/ui-core/profile";
import { loadPasswordClient } from "#admin/passwordClient";
import { useInstallationWorkStore } from "#admin/stores/installationWork";

const store = useInstallationWorkStore();

/** The password operations, with the console's client loaded on first use. */
const ceremonies = createAuth(loadPasswordClient);

/** Where a local login of this account works: never on the shared host. */
const whereItSignsIn =
  "Sign in with it where your organization offers local sign-in: on its own " +
  "domain once that is delegated to this site, or after the site moves to an " +
  "installation of its own. Here, keep signing in as you do now.";

const login = ref("");
const password = ref("");
const saving = ref(false);
const progress = ref<number | null>(null);
const enrolled = ref(false);
const failure = ref<string | null>(null);

/**
 * Set the password through the context the step opened. A context that
 * ended (spent, expired) is not retried here: the administrator takes the
 * step again for a new one, and nothing else is created.
 */
async function setPassword() {
  const context = store.enrollment;
  if (!context) return;
  saving.value = true;
  failure.value = null;
  try {
    await ceremonies.register(
      login.value.trim(),
      password.value,
      { enrollmentCsrf: context.browserCsrf },
      (p) => (progress.value = p.fraction),
    );
    enrolled.value = true;
    store.endEnrollment();
  } catch (err) {
    if (err instanceof RpcError && err.code === "FAILED_PRECONDITION") {
      store.offerAgain();
      failure.value =
        "This step ended before the password was set. Create the local account again to continue.";
    } else {
      failure.value =
        err instanceof Error ? err.message : "Failed to set the password";
    }
  } finally {
    password.value = "";
    progress.value = null;
    saving.value = false;
  }
}
</script>
