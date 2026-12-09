<template>
  <q-page class="flex flex-center">
    <div class="text-center">
      <div class="text-h6 q-mb-sm">You are signed out</div>
      <div class="text-body2 text-grey-7 q-mb-lg">
        Sign in again to administer this site.
      </div>
      <q-btn color="primary" label="Sign in" @click="signIn" />
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import { installationSignInUrl } from "@structured-id/ui-core";

// Where a site whose host names its own sign-in start ends after signing
// out: the next sign-in is the user's choice, never automatic, and returns
// to the console's start page.
const router = useRouter();

function signIn() {
  const start = new URL(router.resolve("/").href, window.location.origin);
  const signIn = installationSignInUrl(start.toString());
  if (signIn === null) {
    void router.push({ name: "console-no-sign-in" });
    return;
  }
  window.location.assign(signIn);
}
</script>
