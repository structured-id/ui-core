<template>
  <div class="q-gutter-md" data-test="claim-mappings">
    <div class="text-subtitle2">Claim mappings</div>
    <div class="text-caption text-grey">
      Attributes your organization adds to this application's access tokens.
      Each is added under its own claim name; nothing here changes what SID
      itself puts in a token.
    </div>

    <q-card flat bordered class="q-pa-sm" data-test="system-fields">
      <div class="row items-center q-gutter-xs text-caption text-grey-7">
        <q-icon name="sym_o_lock" />
        <span>Produced by SID, not available for mapping:</span>
      </div>
      <div class="q-gutter-xs q-mt-xs">
        <q-badge
          v-for="field in SYSTEM_TOKEN_FIELDS"
          :key="field"
          color="grey-3"
          text-color="grey-7"
          :label="field"
        />
      </div>
    </q-card>

    <div
      v-if="!rows.length"
      class="text-caption text-grey-7"
      data-test="no-claim-mappings"
    >
      No claim mappings: tokens carry only what SID produces and what the holder
      shares.
    </div>

    <q-card
      v-for="(row, index) in rows"
      :key="index"
      flat
      bordered
      class="q-pa-sm"
      data-test="claim-mapping"
    >
      <div class="row q-col-gutter-sm items-start">
        <q-input
          v-model="row.target"
          outlined
          dense
          class="col-12 col-sm-4"
          label="Claim name"
          :readonly="locked"
          data-test="mapping-target"
        />
        <template v-if="row.raw?.source">
          <q-input
            :model-value="row.raw.source"
            outlined
            dense
            readonly
            class="col-12 col-sm-8"
            label="Source"
            hint="Stored in a form this page does not edit; kept as it is"
          />
        </template>
        <template v-else>
          <q-select
            v-model="row.source"
            outlined
            dense
            emit-value
            map-options
            class="col-12 col-sm-4"
            label="Source"
            :options="SOURCES"
            :readonly="locked"
            data-test="mapping-source"
            @update:model-value="row.value = ''"
          />
          <q-select
            v-if="row.source === 'holder'"
            v-model="row.value"
            outlined
            dense
            emit-value
            map-options
            class="col-12 col-sm-4"
            label="Field the holder shared"
            :options="HOLDER_FIELDS"
            :readonly="locked"
            data-test="mapping-value"
          />
          <q-input
            v-else
            v-model="row.value"
            outlined
            dense
            class="col-12 col-sm-4"
            :label="row.source === 'literal' ? 'Text' : 'Attribute key'"
            :readonly="locked"
            data-test="mapping-value"
          />
        </template>
        <q-select
          v-model="row.transform"
          outlined
          dense
          emit-value
          map-options
          class="col-12 col-sm-4"
          label="Change the value"
          :options="TRANSFORMS"
          :readonly="locked"
          data-test="mapping-transform"
        />
        <q-input
          v-if="row.transform === 'prefix' || row.transform === 'join'"
          v-model="row.argument"
          outlined
          dense
          class="col-12 col-sm-4"
          :label="row.transform === 'prefix' ? 'Prefix' : 'Separator'"
          :readonly="locked"
          data-test="mapping-argument"
        />
        <q-input
          v-if="row.raw?.when"
          :model-value="row.raw.when"
          outlined
          dense
          readonly
          class="col-12 col-sm-4"
          label="Condition"
        />
        <q-input
          v-else
          v-model="row.scope"
          outlined
          dense
          class="col-12 col-sm-4"
          label="Only with scope"
          hint="Empty: always added"
          :readonly="locked"
          data-test="mapping-scope"
        />
      </div>
      <div v-if="!readonly" class="row justify-end">
        <q-btn
          flat
          dense
          no-caps
          color="negative"
          label="Remove"
          :disable="saving"
          data-test="remove-mapping"
          @click="rows.splice(index, 1)"
        />
      </div>
    </q-card>

    <q-banner
      v-if="problem"
      dense
      rounded
      class="bg-orange-1 text-dark"
      data-test="mapping-problem"
    >
      {{ problem }}
    </q-banner>
    <q-banner
      v-if="failure"
      dense
      rounded
      class="bg-negative text-white"
      data-test="mapping-failure"
    >
      {{ failure }}
    </q-banner>

    <div v-if="!readonly" class="row q-gutter-sm">
      <q-btn
        outline
        color="primary"
        icon="sym_o_add"
        label="Add mapping"
        no-caps
        :disable="saving"
        data-test="add-mapping"
        @click="rows.push(emptyRow())"
      />
      <q-btn
        color="primary"
        label="Save mappings"
        no-caps
        :loading="saving"
        :disable="saving || !changed || problem !== null"
        data-test="save-mappings"
        @click="save"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useQuasar } from "quasar";
import { refusalMessage } from "@structured-id/ui-core";
import type { OAuthClient } from "@structured-id/proto/sid/v1/projects/projects";
import { useApplicationsStore } from "#admin/stores/applications";
import {
  HOLDER_FIELDS,
  SYSTEM_TOKEN_FIELDS,
  TRANSFORMS,
  emptyRow,
  mappingOf,
  problemOf,
  rowOf,
  type MappingRow,
  type SourceKind,
} from "#admin/claimMappings";

const props = defineProps<{
  /** The client whose mappings are shown. */
  client: OAuthClient;
  /** An application SID manages: its mappings are shown, not edited. */
  readonly?: boolean;
}>();

const store = useApplicationsStore();
const $q = useQuasar();

const SOURCES: { value: SourceKind; label: string }[] = [
  { value: "literal", label: "Fixed text" },
  { value: "attribute", label: "Organization attribute" },
  { value: "holder", label: "Field the holder shared" },
];

const rows = ref<MappingRow[]>([]);
const saving = ref(false);
const failure = ref<string | null>(null);

/** The stored mappings, as the list a save would send for them. */
function stored(): string {
  return JSON.stringify(
    (props.client.claimMappings ?? []).map((mapping) =>
      mappingOf(rowOf(mapping)),
    ),
  );
}

// The rows follow the stored mappings: they are read again when another
// client is shown or the stored mappings change (a save of them, another
// read). A save of some other setting answers the same client with the
// same mappings, and leaves what is being edited here alone.
watch(
  () => `${props.client.clientId}\n${stored()}`,
  () => {
    rows.value = (props.client.claimMappings ?? []).map(rowOf);
    failure.value = null;
  },
  { immediate: true },
);

// While a save is pending nothing is edited: an edit made after the list
// was sent would not be in it, and its answer refills the rows.
const locked = computed(() => props.readonly || saving.value);

const problem = computed(() => problemOf(rows.value));
const changed = computed(
  () => JSON.stringify(rows.value.map(mappingOf)) !== stored(),
);

async function save(): Promise<void> {
  if (problem.value !== null) return;
  saving.value = true;
  failure.value = null;
  try {
    // The whole list replaces the stored one; the other lists are left out,
    // which the call reads as unchanged.
    await store.updateClientRole({
      clientId: props.client.clientId,
      redirectUris: [],
      allowedScopes: [],
      grantTypes: [],
      claimMappings: { mappings: rows.value.map(mappingOf) },
    });
    $q.notify({ type: "positive", message: "Claim mappings saved" });
  } catch (e) {
    // What was entered stays for correction.
    failure.value = refusalMessage(e, "The claim mappings were not saved");
  } finally {
    saving.value = false;
  }
}
</script>
