<template>
  <q-layout view="hHh lpR fFf">
    <q-header bordered class="bg-white text-grey-9">
      <q-toolbar>
        <q-toolbar-title class="text-weight-medium">Account</q-toolbar-title>
        <div class="text-body2 q-mr-md gt-xs">{{ auth.displayName }}</div>
        <q-btn
          flat
          round
          icon="sym_o_logout"
          aria-label="Sign out"
          :loading="signingOut"
          @click="signOut"
        />
      </q-toolbar>
      <q-tabs align="left" no-caps active-color="primary" class="text-grey-8">
        <q-route-tab
          v-for="tab in tabs"
          :key="tab.name"
          :to="{ name: tab.name }"
          :exact="tab.exact"
          :label="tab.label"
        />
      </q-tabs>
    </q-header>

    <q-page-container>
      <!-- The security page adds passkeys itself. -->
      <sid-passkey-prompt
        :suspended="route.name === 'security'"
        @added="dialogs.notify('positive', 'Passkey added')"
      />
      <router-view />
    </q-page-container>
  </q-layout>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { bffLogout, useAuthStore } from "../../../index";
import { SidPasskeyPrompt, dropForeignPush } from "../../index";
import { forgetInvitation } from "../arrivedInvitation";
import { useAccountDialogs } from "../config";
import type { AccountTab } from "../routes";

const dialogs = useAccountDialogs();
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
// The self-service pages this application routes under the layout, in order.
const tabs = computed(
  () => (route.matched[0]?.meta.accountTabs as AccountTab[] | undefined) ?? [],
);
const signingOut = ref(false);

// A sign-in that did not end on these pages (through another provider) left
// the check of this browser's notifications to them. The invitation a sign-in
// began with is not for the next one.
onMounted(() => {
  void dropForeignPush("account");
  forgetInvitation();
});

/**
 * Ends the account session at its adapter; local state is cleared only once
 * the adapter confirms, then the sign-in page opens.
 */
async function signOut() {
  signingOut.value = true;
  const result = await bffLogout();
  signingOut.value = false;
  if (!result.ended) {
    dialogs.notify(
      "negative",
      "Sign-out failed; the session may still be active",
    );
    return;
  }
  auth.logout();
  // The account's own sign-in page, under the mount the pages are served at.
  await router.replace({ name: "login" });
}
</script>
