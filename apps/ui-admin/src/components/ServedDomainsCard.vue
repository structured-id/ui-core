<template>
  <q-card flat bordered data-test="served-domains">
    <q-card-section>
      <div class="text-h6">Domains</div>
      <div class="text-caption text-grey">
        Domains whose users are found at this installation, such as acme.example
        for alice#acme.example. This is a route only: it proves no ownership of
        the domain.
      </div>
    </q-card-section>
    <q-separator />
    <q-card-section v-if="!store.addresses || site === undefined">
      <q-skeleton type="QInput" />
    </q-card-section>
    <q-card-section v-else>
      <q-banner
        v-if="siteFailure"
        dense
        rounded
        class="bg-warning q-mb-md"
        data-test="served-domains-site-failure"
      >
        {{ siteFailure }}
      </q-banner>
      <div
        v-else-if="!site"
        class="text-body2 q-mb-md"
        data-test="served-domains-unregistered"
      >
        This installation is not registered with StructuredID, so no other site
        looks for its users. Register it to add domains.
      </div>
      <div
        v-for="(row, index) in rows"
        :key="row.key"
        class="row q-col-gutter-sm items-start q-mb-sm"
        data-test="served-domain"
      >
        <q-input
          v-model="row.domain"
          label="Domain"
          hint="The whole domain; an international one in its xn-- form"
          outlined
          dense
          class="col-12 col-sm"
          data-test="served-domain-name"
        />
        <q-select
          v-model="row.mount"
          :options="mounts"
          label="Sign-in address"
          :error="!!row.mount && !mounts.includes(row.mount)"
          error-message="No longer an address of this installation"
          outlined
          dense
          class="col-12 col-sm"
          data-test="served-domain-mount"
        />
        <div class="col-auto">
          <q-btn
            flat
            round
            dense
            icon="sym_o_delete"
            aria-label="Remove the domain"
            data-test="remove-served-domain"
            @click="rows.splice(index, 1)"
          />
        </div>
      </div>
      <q-btn
        flat
        no-caps
        icon="sym_o_add"
        label="Add a domain"
        data-test="add-served-domain"
        :disable="!mounts.length"
        @click="add"
      />
    </q-card-section>
    <q-card-actions align="right">
      <q-btn
        label="Save"
        color="primary"
        data-test="save-served-domains"
        :disable="!store.addresses || !complete"
        :loading="saving"
        @click="save"
      />
    </q-card-actions>
  </q-card>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useQuasar } from "quasar";
import { FederationSiteServiceClient } from "@structured-id/proto/sid/v1/federation/site.client";
import type { FederationSite } from "@structured-id/proto/sid/v1/federation/site";
import { getAccountTransport, refusalMessage } from "@structured-id/ui-core";
import { useSettingsStore } from "#admin/stores/settings";

const $q = useQuasar();
const store = useSettingsStore();

/** The site this installation is registered as; undefined until read, null when none. */
const site = ref<FederationSite | null | undefined>(undefined);
const siteFailure = ref<string | null>(null);
/** The addresses a domain can lead to. */
const mounts = computed(() => site.value?.mounts ?? []);

/** One domain as edited; `key` keeps its fields while others come and go. */
interface Row {
  key: number;
  domain: string;
  mount: string;
}
let nextKey = 0;
const rows = ref<Row[]>([]);
const complete = computed(() =>
  rows.value.every(({ domain, mount }) => domain.trim() && mount),
);
const saving = ref(false);

// The form follows the stored domains. Another address saved meanwhile
// answers the same ones and leaves an unsaved edit here alone.
watch(
  () =>
    JSON.stringify(
      (store.addresses?.servedDomains ?? []).map(({ domain, mount }) => ({
        domain,
        mount,
      })),
    ),
  (stored) => {
    rows.value = (JSON.parse(stored) as Omit<Row, "key">[]).map((row) => ({
      key: nextKey++,
      ...row,
    }));
  },
  { immediate: true },
);

function add() {
  rows.value.push({
    key: nextKey++,
    domain: "",
    // The only address there is needs no choice.
    mount: mounts.value.length === 1 ? mounts.value[0]! : "",
  });
}

// The list replaces the stored one whole, so nothing is sent before the
// stored one was read.
async function save() {
  if (!store.addresses || !complete.value) return;
  saving.value = true;
  try {
    await store.updateAddresses({
      servedDomains: {
        domains: rows.value.map(({ domain, mount }) => ({
          domain: domain.trim().toLowerCase(),
          mount,
        })),
      },
    });
    $q.notify({ type: "positive", message: "Domains saved" });
  } catch {
    $q.notify({ type: "negative", message: store.error ?? "Failed to save" });
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  try {
    const { response } = await new FederationSiteServiceClient(
      getAccountTransport(),
    ).getFederationSite({});
    site.value = response.site ?? null;
  } catch (err) {
    site.value = null;
    siteFailure.value = refusalMessage(
      err,
      "The installation's addresses could not be read",
    );
  }
});
</script>
