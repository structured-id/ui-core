<template>
  <q-list
    v-if="logins.length"
    bordered
    separator
    class="rounded-borders q-mb-md"
    data-test="remembered-logins"
  >
    <q-item
      v-for="entry in logins"
      :key="entry.login"
      clickable
      :active="entry.login === chosen"
      :disable="disable"
      data-test="remembered-login"
      @click="$emit('choose', entry.login)"
    >
      <q-item-section avatar>
        <q-icon
          :name="
            entry.method === 'passkey'
              ? 'sym_o_passkey'
              : 'sym_o_account_circle'
          "
        />
      </q-item-section>
      <q-item-section>
        <q-item-label class="ellipsis">{{ entry.login }}</q-item-label>
        <q-item-label v-if="entry.method" caption>
          {{ METHOD_TEXTS[entry.method] }}
        </q-item-label>
      </q-item-section>
      <q-item-section side>
        <!-- The item takes Enter and Space as a click on itself, also when
             they are pressed on this button. -->
        <q-btn
          flat
          round
          dense
          icon="sym_o_close"
          :aria-label="`Forget ${entry.login} in this browser`"
          :disable="disable"
          data-test="forget-login"
          @click.stop="$emit('forget', entry.login)"
          @keyup.stop
        >
          <q-tooltip>Forget in this browser</q-tooltip>
        </q-btn>
      </q-item-section>
    </q-item>
    <q-item
      clickable
      :disable="disable"
      data-test="another-login"
      @click="$emit('another')"
    >
      <q-item-section avatar>
        <q-icon name="sym_o_person_add" />
      </q-item-section>
      <q-item-section>Use another login</q-item-section>
    </q-item>
  </q-list>
</template>

<script setup lang="ts">
/**
 * The logins used in this browser, above the login field they fill in.
 * Choosing one is the same as typing it; another login is typed as usual.
 */
import type { RememberedLogin, SignInMethod } from "../rememberedLogins";

defineProps<{
  logins: RememberedLogin[];
  /** The login in the field now. */
  chosen?: string;
  disable?: boolean;
}>();

defineEmits<{
  choose: [login: string];
  forget: [login: string];
  another: [];
}>();

const METHOD_TEXTS: Record<SignInMethod, string> = {
  password: "Last signed in with a password",
  passkey: "Last signed in with a passkey",
};
</script>
