<template>
  <ceremony-frame>
    <q-card flat bordered>
      <q-card-section>
        <div class="text-h6">You are signed in</div>
        <div class="text-body2 text-grey-7" data-test="return-state">
          {{
            failed
              ? "Your request could not be continued right now. You do not need to sign in again."
              : "Returning to the page you came from."
          }}
        </div>
      </q-card-section>
      <q-card-section>
        <q-btn
          color="primary"
          class="full-width"
          label="Try again"
          :loading="!failed"
          data-test="return-retry"
          @click="resume"
        />
      </q-card-section>
    </q-card>
  </ceremony-frame>
</template>

<script setup lang="ts">
/**
 * Where a completed sign-in waits for the installation to confirm the
 * request it was made for. It repeats that read alone, on the user's retry;
 * a request the installation refuses leads into the account.
 */
import { onMounted, ref } from "vue";
import { useLoginSuccess } from "../../index";
import CeremonyFrame from "../components/CeremonyFrame.vue";

const { returnToRequest } = useLoginSuccess("/account", {
  issuerOrigin: window.location.origin,
});

const failed = ref(false);

async function resume() {
  failed.value = false;
  failed.value = !(await returnToRequest());
}

onMounted(resume);
</script>
