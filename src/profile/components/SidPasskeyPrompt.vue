<template>
  <template v-if="!suspended">
    <q-banner
      v-if="form === 'banner'"
      class="bg-blue-1 text-grey-9"
      data-test="passkey-prompt"
    >
      <template #avatar>
        <q-icon name="sym_o_passkey" color="primary" />
      </template>
      <template v-if="required">
        This account needs a passkey. Set it up now.
      </template>
      <template v-else>
        Passkeys are faster and more secure. Set one up?
      </template>
      <div v-if="error" class="text-negative" data-test="passkey-prompt-error">
        {{ error }}
      </div>
      <template #action>
        <q-btn
          v-if="!required"
          flat
          no-caps
          label="Not now"
          :disable="adding"
          data-test="passkey-prompt-dismiss"
          @click="dismiss"
        />
        <q-btn
          flat
          no-caps
          color="primary"
          label="Set up passkey"
          :loading="adding"
          data-test="passkey-prompt-add"
          @click="addPasskey()"
        />
      </template>
    </q-banner>
    <q-dialog v-else :model-value="form === 'modal'" persistent>
      <q-card data-test="passkey-prompt">
        <q-card-section class="row items-center no-wrap">
          <q-icon name="sym_o_passkey" color="primary" size="md" />
          <div class="text-h6 q-ml-md">Sign in with a passkey</div>
        </q-card-section>
        <q-card-section>
          A passkey cannot be stolen by a fake sign-in page, and it takes a
          touch or a glance instead of typing a password.
          <div
            v-if="error"
            class="text-negative q-mt-sm"
            data-test="passkey-prompt-error"
          >
            {{ error }}
          </div>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn
            flat
            no-caps
            label="Remind me later"
            :disable="adding"
            data-test="passkey-prompt-dismiss"
            @click="dismiss"
          />
          <q-btn
            unelevated
            no-caps
            color="primary"
            label="Set up passkey"
            :loading="adding"
            data-test="passkey-prompt-add"
            @click="addPasskey()"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </template>
</template>

<script setup lang="ts">
/**
 * Prompts a signed-in user without a passkey to register one, as the
 * installation decides: a banner first, a dialog after several dismissals.
 */
import { watch } from "vue";
import { usePasskeyPrompt } from "../composables/usePasskeyPrompt";
import { usePasskeyRegistration } from "../composables/usePasskeyRegistration";

const props = defineProps<{
  /**
   * The page shown adds passkeys itself: nothing is prompted beside it, and
   * the installation is asked again after it.
   */
  suspended?: boolean;
}>();
const emit = defineEmits<{ added: [] }>();

const { form, required, load, added, dismiss } = usePasskeyPrompt();
const { adding, error, addPasskey } = usePasskeyRegistration(() => {
  added();
  emit("added");
});

watch(
  () => props.suspended,
  (suspended) => {
    if (!suspended) void load();
  },
  { immediate: true },
);
</script>
