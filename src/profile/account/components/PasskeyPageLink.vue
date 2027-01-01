<template>
  <div>
    <q-btn
      :href="href"
      :label="label"
      icon="sym_o_passkey"
      outline
      no-caps
      color="primary"
      class="full-width"
      data-test="passkey-page"
    />
    <div class="text-caption text-grey-7 text-center q-mt-xs">
      Opens the page your passkeys are used on.
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The way on with a passkey from a page that cannot run its ceremony: a link
 * to the installation's own page that can.
 */
withDefaults(
  defineProps<{
    /** That page's address, continuing this page's request. */
    href: string;
    label?: string;
  }>(),
  { label: "Continue with passkey" },
);
</script>
