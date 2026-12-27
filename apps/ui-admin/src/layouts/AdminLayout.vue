<template>
  <ConsoleLayout
    title="Admin"
    :user-name="auth.displayName ?? undefined"
    :user-email="auth.email ?? undefined"
    :account-url="ACCOUNT_PAGES"
    @sign-out="signOut"
  />
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import { useQuasar } from "quasar";
import {
  endInstallationSession,
  installationAccountUrl,
  refusalMessage,
} from "@structured-id/ui-core";
import ConsoleLayout from "#admin/layouts/ConsoleLayout.vue";
import { useAuthStore } from "#admin/stores/auth";

const $q = useQuasar();
const auth = useAuthStore();
const router = useRouter();

// The installation's own account pages, where the user manages and ends
// the session the console acts in; none for a site whose host names its
// own sign-in start.
const ACCOUNT_PAGES = installationAccountUrl();

// The console acts in the installation's own session: signing out ends it,
// and only once it has ended does the page leave, for the account pages or,
// on a site without them, the console's signed-out page, which starts no
// sign-in by itself. A failure keeps the user here, told why, rather than
// showing them signed out while the session lives on.
async function signOut() {
  try {
    await endInstallationSession();
  } catch (err) {
    $q.notify({
      type: "negative",
      message: refusalMessage(err, "Sign-out failed"),
    });
    return;
  }
  auth.logout();
  if (ACCOUNT_PAGES) {
    window.location.assign(ACCOUNT_PAGES);
    return;
  }
  await router.replace({ name: "signed-out" });
}
</script>
