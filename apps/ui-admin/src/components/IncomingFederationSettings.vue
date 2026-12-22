<template>
  <div data-test="incoming-federation">
    <div class="row items-center q-gutter-sm q-mb-xs">
      <div class="text-subtitle2">Federated sign-in</div>
      <q-chip
        dense
        :color="enabled ? 'positive' : 'grey-5'"
        text-color="white"
        :label="enabled ? 'On' : 'Off'"
        data-test="federation-indicator"
      />
    </div>
    <div class="text-caption text-grey-8 q-mb-sm">
      Who may sign in here with an account from outside this organization. This
      allows sign-in. Access permissions are managed separately. Local accounts
      and your own organization's sign-in keep their own settings.
    </div>
    <q-toggle
      v-model="personal"
      label="Personal profiles"
      data-test="allow-personal"
    />
    <q-toggle
      v-model="foreign"
      label="Corporate profiles from other organizations"
      data-test="allow-foreign-corporate"
    />

    <div v-if="foreign" class="q-mt-sm q-pl-md" data-test="admitted-sources">
      <div class="text-subtitle2">
        Accept Corporate profiles from these organizations
      </div>
      <div
        v-if="sources.length === 0"
        class="text-caption text-grey-8 q-mb-sm"
        data-test="no-sources"
      >
        No organization is listed, so no Corporate profile from another
        organization is accepted.
      </div>
      <template v-else>
        <q-input
          v-model="search"
          dense
          filled
          clearable
          label="Find by name or organization ID"
          class="q-mb-sm"
          data-test="source-search"
        >
          <template #prepend><q-icon name="sym_o_search" /></template>
        </q-input>
        <q-list bordered separator dense>
          <q-item
            v-for="source in shownSources"
            :key="source.organization"
            data-test="source-row"
          >
            <q-item-section>
              <q-item-label data-test="source-name">
                {{ source.name || "Unnamed organization" }}
                <q-popup-edit
                  v-slot="scope"
                  :model-value="source.name"
                  buttons
                  label-set="Save"
                  @save="(name: string) => rename(source.organization, name)"
                >
                  <q-input
                    v-model="scope.value"
                    dense
                    autofocus
                    label="Name shown here"
                    :rules="[nameRule]"
                    maxlength="128"
                  />
                </q-popup-edit>
              </q-item-label>
              <q-item-label caption data-test="source-id">
                {{ source.organization }}
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <q-btn
                flat
                round
                dense
                icon="sym_o_delete"
                :aria-label="`Stop accepting ${source.name || source.organization}`"
                data-test="remove-source"
                @click="remove(source.organization)"
              />
            </q-item-section>
          </q-item>
          <q-item v-if="shownSources.length === 0" data-test="no-match">
            <q-item-section class="text-grey-8">
              No listed organization matches the search.
            </q-item-section>
          </q-item>
        </q-list>
      </template>

      <div class="row q-col-gutter-sm items-start q-mt-sm">
        <div class="col-12 col-md-5">
          <q-input
            v-model="newId"
            dense
            filled
            label="Organization ID"
            :error="newIdError !== null"
            :error-message="newIdError ?? undefined"
            data-test="new-source-id"
          />
        </div>
        <div class="col-12 col-md-5">
          <q-input
            v-model="newName"
            dense
            filled
            label="Name shown here"
            maxlength="128"
            :rules="[nameRule]"
            data-test="new-source-name"
          />
        </div>
        <div class="col-12 col-md-2">
          <q-btn
            label="Add"
            color="primary"
            outline
            :disable="!canAdd"
            data-test="add-source"
            @click="add"
          />
        </div>
      </div>
      <div class="text-caption text-grey-8">
        The name is shown only to this organization's administrators. Only the
        organization ID decides who is accepted.
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { OrgId } from "@structured-id/ids";

/** One admitted organization as the form holds it. */
export interface AdmittedSource {
  /** The organization ID as UUID text: the only thing admission is decided on. */
  organization: string;
  /** The local name, empty when none is held. */
  name: string;
}

const personal = defineModel<boolean>("personal", { required: true });
const foreign = defineModel<boolean>("foreign", { required: true });
const sources = defineModel<AdmittedSource[]>("sources", { required: true });

/** Federated sign-in is available when either kind is admitted. */
const enabled = computed(() => personal.value || foreign.value);

const search = ref<string | null>("");
const newId = ref("");
const newName = ref("");

// A name is at most 128 characters without control characters.
const CONTROL = /\p{Cc}/u;
function nameRule(value: string): true | string {
  return CONTROL.test(value ?? "")
    ? "A name cannot contain control characters"
    : true;
}

/** The listed organizations matching the search by name or ID. */
const shownSources = computed(() => {
  const needle = (search.value ?? "").trim().toLowerCase();
  if (!needle) return sources.value;
  return sources.value.filter(
    (s) =>
      s.name.toLowerCase().includes(needle) || s.organization.includes(needle),
  );
});

/** The typed ID as an organization ID, or why it is not one. */
const parsedNew = computed<{ id: string } | { error: string } | null>(() => {
  const text = newId.value.trim().toLowerCase();
  if (!text) return null;
  let id: string;
  try {
    id = OrgId.parse(text).toString();
  } catch {
    return { error: "Not an organization ID" };
  }
  if (sources.value.some((s) => s.organization === id)) {
    return { error: "This organization is already listed" };
  }
  return { id };
});

const newIdError = computed(() => {
  const parsed = parsedNew.value;
  return parsed && "error" in parsed ? parsed.error : null;
});

const canAdd = computed(() => {
  const parsed = parsedNew.value;
  return parsed !== null && "id" in parsed && nameRule(newName.value) === true;
});

function add() {
  const parsed = parsedNew.value;
  if (!parsed || !("id" in parsed) || !canAdd.value) return;
  sources.value = [
    ...sources.value,
    { organization: parsed.id, name: newName.value.trim() },
  ];
  newId.value = "";
  newName.value = "";
}

function rename(organization: string, name: string) {
  if (nameRule(name) !== true) return;
  sources.value = sources.value.map((s) =>
    s.organization === organization ? { ...s, name: name.trim() } : s,
  );
}

function remove(organization: string) {
  sources.value = sources.value.filter((s) => s.organization !== organization);
}
</script>
