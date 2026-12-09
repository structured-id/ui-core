<template>
  <q-page class="flex flex-center">
    <div class="text-center">
      <template v-if="reason === 'no-sign-in'">
        <div class="text-h6 q-mb-sm">Sign-in is not available</div>
        <div class="text-body2 text-grey-7 q-mb-lg">
          This site offers no sign-in right now. Try again later.
        </div>
      </template>
      <template v-else>
        <div class="text-h6 q-mb-sm">The console cannot load</div>
        <div class="text-body2 text-grey-7 q-mb-lg">
          The site did not answer. Check your connection and try again.
        </div>
      </template>
      <q-btn color="primary" label="Try again" @click="retry" />
    </div>
  </q-page>
</template>

<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import { retryPage } from "#admin/console";

// What keeps the console from opening: its site could not be reached or
// read (`unavailable`), or the site offers no sign-in now (`no-sign-in`).
// Trying again loads afresh the console page the user opened.
defineProps<{ reason: "unavailable" | "no-sign-in" }>();

const router = useRouter();
const route = useRoute();

function retry() {
  window.location.assign(retryPage(router, route.query.from));
}
</script>
