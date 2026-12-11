<template>
  <ceremony-frame>
    <q-banner v-if="failure" class="bg-negative text-white" rounded>
      {{ failure }}
      <template #action>
        <q-btn flat label="Sign in" to="/account/login" />
      </template>
    </q-banner>
    <q-card v-else flat bordered>
      <q-card-section>
        <div class="text-h6">Sign in with this link</div>
        <div class="text-body2 q-mt-sm">
          The link signs you in once, in this browser.
        </div>
      </q-card-section>
      <q-card-section>
        <q-btn
          color="primary"
          class="full-width"
          label="Continue"
          :loading="busy"
          @click="signIn"
        />
      </q-card-section>
    </q-card>
  </ceremony-frame>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { MagicLinkId } from "@structured-id/ids";
import { useLoginSuccess, verifyMagicLink } from "../../index";
import { refusalMessage } from "../../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";

const route = useRoute();
const router = useRouter();
const failure = ref<string | null>(null);
const busy = ref(false);
const { onLoginSuccess } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

let link: { id: MagicLinkId; token: string } | null = null;

/**
 * The mailed link names its sign-in (`session`) and carries its `token`.
 * Opening the page only reads them: the single-use link is spent by the
 * user's Continue, never by loading, so a prerender or a mail scanner
 * running the page cannot consume it. The token then leaves the address
 * bar, so it stays out of the history and of any Referer.
 */
onMounted(() => {
  const { session, token } = route.query;
  try {
    if (typeof session !== "string" || typeof token !== "string") throw 0;
    link = { id: MagicLinkId.parse(session), token };
  } catch {
    failure.value = "This sign-in link is incomplete";
  }
  void router.replace({ path: route.path });
});

async function signIn() {
  if (!link) return;
  busy.value = true;
  try {
    const signedIn = await verifyMagicLink(link.id, link.token);
    await onLoginSuccess({ sessionId: signedIn.sessionId });
  } catch (e) {
    failure.value = refusalMessage(e, "This sign-in link cannot be used");
  } finally {
    busy.value = false;
  }
}
</script>
