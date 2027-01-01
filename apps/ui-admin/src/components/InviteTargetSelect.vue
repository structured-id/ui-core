<template>
  <q-skeleton v-if="!targets && !failed" type="QInput" />
  <q-banner
    v-else-if="failed"
    dense
    rounded
    class="bg-warning"
    data-test="targets-unread"
  >
    The applications could not be read. An invite created now opens the
    installation's own page.
    <template #action>
      <q-btn flat no-caps label="Retry" @click="load" />
    </template>
  </q-banner>
  <q-select
    v-else-if="targets?.length"
    v-model="target"
    :options="targets"
    option-value="id"
    emit-value
    map-options
    label="Registers at (optional)"
    hint="Left empty, the link opens the installation's own page"
    outlined
    dense
    clearable
    data-test="invited-to"
  />
</template>

<script setup lang="ts">
/**
 * The application invited users register at: any application of the
 * installation that serves an invite page, none for the installation's own.
 */
import { onMounted, ref } from "vue";
import {
  useApplicationsStore,
  type InviteTarget,
} from "#admin/stores/applications";

const target = defineModel<InviteTarget["id"] | null>({ required: true });

const store = useApplicationsStore();
const targets = ref<InviteTarget[] | null>(null);
const failed = ref(false);

async function load() {
  failed.value = false;
  try {
    targets.value = await store.readInviteTargets();
  } catch {
    failed.value = true;
  }
}

onMounted(load);
</script>
