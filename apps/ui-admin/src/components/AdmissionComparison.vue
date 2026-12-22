<template>
  <q-banner
    rounded
    :class="
      comparison.reason === AdmissionComparisonReason.RECOVERED
        ? 'bg-warning'
        : 'bg-blue-1'
    "
    data-test="admission-comparison"
  >
    <div class="text-subtitle2" data-test="admission-comparison-reason">
      {{ title }}
    </div>
    <div class="text-body2 q-mt-xs">{{ explanation }}</div>

    <div
      v-if="comparison.entries.length === 0"
      class="text-body2 q-mt-sm"
      data-test="admission-comparison-no-record"
    >
      The platform's record of this site has not been brought yet. Ask the
      organization's manager to read it from the platform and bring it with the
      site's certificate; until then the settings cannot be confirmed.
    </div>

    <q-list
      v-else
      dense
      bordered
      separator
      class="q-mt-sm bg-white rounded-borders"
      data-test="admission-comparison-entries"
    >
      <q-item
        v-for="entry in comparison.entries"
        :key="entry.mount"
        data-test="admission-comparison-entry"
      >
        <q-item-section>
          <q-item-label class="text-mono" style="word-break: break-all">
            {{ entry.mount }}
          </q-item-label>
          <q-item-label
            v-if="entry.accepted"
            caption
            data-test="admission-comparison-accepted"
          >
            Revision {{ entry.accepted.revision.toString() }}:
            {{ conditions(entry.accepted) }}
          </q-item-label>
          <q-item-label v-else caption data-test="admission-comparison-none">
            The platform holds no statement for this address.
          </q-item-label>
        </q-item-section>
      </q-item>
    </q-list>

    <template #action>
      <q-btn
        color="primary"
        no-caps
        label="Confirm these settings"
        data-test="confirm-comparison"
        :disable="comparison.entries.length === 0 || disable"
        :loading="loading"
        @click="emit('confirm')"
      />
    </template>
  </q-banner>
</template>

<script setup lang="ts">
import { computed } from "vue";
import {
  AdmissionComparisonReason,
  type AcceptedEntryAdmission,
  type AdmissionComparison,
} from "@structured-id/proto/sid/v1/admin/settings";
import { shown } from "#admin/ids";

const props = defineProps<{
  /** The login settings' comparison with the platform's record. */
  comparison: AdmissionComparison;
  /** Saving is in progress. */
  loading?: boolean;
  /** The settings shown may be outdated: nothing is decided on them. */
  disable?: boolean;
}>();

const emit = defineEmits<{
  /** The administrator confirms the settings as edited against this record. */
  confirm: [];
}>();

const title = computed(() =>
  props.comparison.reason === AdmissionComparisonReason.RECOVERED
    ? "Federated sign-in is closed until you confirm these settings"
    : "The platform did not accept the last statement of these settings",
);

const explanation = computed(() =>
  props.comparison.reason === AdmissionComparisonReason.RECOVERED
    ? "This site was recovered on an empty installation. Compare the settings above with what the platform last accepted at each address, change them if needed and confirm them. Saving other changes does not open sign-in."
    : "These settings still decide every sign-in here, but they are not stated to the platform again until you compare them with its record and confirm them.",
);

/** The conditions a statement accepted, in the terms of the settings above. */
function conditions(accepted: AcceptedEntryAdmission): string {
  const parts: string[] = [];
  if (accepted.allowPersonalProfiles) parts.push("Personal profiles");
  // As in the settings above: the organizations listed are accepted only
  // while Corporate profiles from other organizations are.
  if (
    accepted.allowForeignCorporateProfiles &&
    accepted.admittedSourceOrganizations.length > 0
  ) {
    const orgs = accepted.admittedSourceOrganizations.map(shown).join(", ");
    parts.push(`Corporate profiles of ${orgs}`);
  }
  return parts.length > 0 ? `accepts ${parts.join("; ")}` : "accepts nobody";
}
</script>
