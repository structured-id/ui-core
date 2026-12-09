<template>
  <div class="row q-col-gutter-lg" data-test="site-summary">
    <!-- Site -->
    <div class="col-12 col-md-6">
      <q-card flat bordered>
        <q-card-section class="row items-center">
          <div class="text-h6">Site</div>
          <q-space />
          <q-badge
            v-if="info"
            color="grey-7"
            :label="info.edition"
            class="text-weight-bold"
            data-test="site-edition"
          />
          <q-skeleton v-else type="QBadge" />
        </q-card-section>
        <q-separator />
        <q-list>
          <q-item>
            <q-item-section avatar>
              <q-icon name="sym_o_business" />
            </q-item-section>
            <q-item-section>
              <q-item-label caption>Site name</q-item-label>
              <q-item-label
                v-if="info"
                class="text-weight-medium"
                data-test="site-name"
              >
                {{ info.siteName || "Not set" }}
              </q-item-label>
              <q-skeleton v-else type="text" width="50%" />
            </q-item-section>
            <q-item-section side>
              <q-btn
                flat
                dense
                icon="sym_o_edit"
                aria-label="Edit the site name"
                data-test="edit-site-name"
                :disable="!info"
                @click="openEditName"
              />
            </q-item-section>
          </q-item>

          <q-item>
            <q-item-section avatar>
              <q-icon name="sym_o_info" />
            </q-item-section>
            <q-item-section>
              <q-item-label caption>Version</q-item-label>
              <q-item-label v-if="info">{{ info.version }}</q-item-label>
              <q-skeleton v-else type="text" width="30%" />
            </q-item-section>
          </q-item>

          <q-item>
            <q-item-section avatar>
              <q-icon name="sym_o_contact_mail" />
            </q-item-section>
            <q-item-section>
              <q-item-label caption>Administrator contact</q-item-label>
              <q-item-label v-if="info" data-test="site-admin-contact">
                {{ info.adminContact || "Not set" }}
              </q-item-label>
              <q-skeleton v-else type="text" width="40%" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </div>

    <!-- Organization -->
    <div class="col-12 col-md-6">
      <q-card flat bordered>
        <q-card-section class="row items-center">
          <div class="text-h6">Organization</div>
          <q-space />
          <q-badge
            v-if="organizationKind"
            outline
            color="primary"
            :label="organizationKind"
            data-test="organization-kind"
          />
        </q-card-section>
        <q-separator />
        <q-list>
          <q-item>
            <q-item-section avatar>
              <q-icon name="sym_o_fingerprint" />
            </q-item-section>
            <q-item-section>
              <q-item-label caption>Organization ID</q-item-label>
              <q-item-label
                v-if="info"
                class="text-mono"
                style="word-break: break-all"
                data-test="organization-id"
              >
                {{ organizationId }}
              </q-item-label>
              <q-skeleton v-else type="text" width="80%" />
            </q-item-section>
            <q-item-section side>
              <q-btn
                flat
                dense
                icon="sym_o_content_copy"
                aria-label="Copy the organization ID"
                data-test="copy-organization-id"
                :disable="!organizationId"
                @click="copyOrganizationId"
              />
            </q-item-section>
          </q-item>

          <q-item>
            <q-item-section avatar>
              <q-icon name="sym_o_dns" />
            </q-item-section>
            <q-item-section>
              <q-item-label caption>Domain</q-item-label>
              <q-item-label v-if="info" data-test="organization-domain">
                {{ info.primaryDomain || "Not configured" }}
              </q-item-label>
              <q-skeleton v-else type="text" width="50%" />
            </q-item-section>
          </q-item>
        </q-list>
      </q-card>
    </div>

    <!-- The local administrator account of a centrally managed site -->
    <div v-if="work.offered" class="col-12">
      <InstallationWorkCard />
    </div>

    <!-- Counts -->
    <div
      v-for="stat in statCards"
      :key="stat.label"
      class="col-12 col-sm-6 col-md-3"
    >
      <q-card flat bordered>
        <q-card-section class="text-center">
          <q-icon :name="stat.icon" size="32px" :color="stat.color" />
          <div
            v-if="stat.value !== null"
            class="text-h4 text-weight-bold q-mt-sm"
          >
            {{ formatNumber(stat.value) }}
          </div>
          <q-skeleton v-else type="text" class="text-h4 q-mt-sm" />
          <div class="text-caption text-grey-7">{{ stat.label }}</div>
        </q-card-section>
      </q-card>
    </div>

    <!-- Quick links -->
    <div class="col-12">
      <q-card flat bordered>
        <q-card-section>
          <div class="text-subtitle1 text-weight-medium q-mb-sm">
            Quick links
          </div>
          <div class="row q-gutter-sm">
            <q-btn
              outline
              no-caps
              icon="sym_o_group"
              label="Users"
              to="/users"
            />
            <q-btn
              outline
              no-caps
              icon="sym_o_apps"
              label="Applications"
              to="/applications"
            />
          </div>
        </q-card-section>
      </q-card>
    </div>

    <!-- Edit the site name -->
    <q-dialog v-model="editNameDialog">
      <q-card style="min-width: 400px">
        <q-card-section>
          <div class="text-h6">Site name</div>
        </q-card-section>
        <q-card-section>
          <q-input
            v-model="editName"
            label="Site name"
            hint="Leave empty to remove the name"
            outlined
            dense
            autofocus
            data-test="site-name-input"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancel" v-close-popup />
          <q-btn
            unelevated
            color="primary"
            label="Save"
            data-test="save-site-name"
            :loading="store.saving"
            @click="saveName"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <div v-if="store.error" class="col-12">
      <q-banner class="bg-negative text-white" rounded>
        <template #avatar>
          <q-icon name="sym_o_error" />
        </template>
        {{ store.error }}
      </q-banner>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { copyToClipboard, useQuasar } from "quasar";
import { useOrganizationsStore } from "#admin/stores/organizations";
import { useInstallationWorkStore } from "#admin/stores/installationWork";
import { shown } from "#admin/ids";
import InstallationWorkCard from "#admin/components/InstallationWorkCard.vue";

defineProps<{
  /**
   * What kind of organization this installation serves, as its composition
   * knows it. It is not the software's edition, so nothing is shown when the
   * composition does not say.
   */
  organizationKind?: string;
}>();

const store = useOrganizationsStore();
const work = useInstallationWorkStore();
const $q = useQuasar();

const info = computed(() => store.siteInfo);
const organizationId = computed(() => shown(info.value?.organizationId));

const editNameDialog = ref(false);
const editName = ref("");

/** The counts in their fixed places; null until the summary is read. */
const statCards = computed(() => {
  const stats = info.value?.stats;
  const value = (n: bigint | undefined) =>
    stats && n !== undefined ? Number(n) : null;
  return [
    {
      label: "Total users",
      value: value(stats?.totalUsers),
      icon: "sym_o_group",
      color: "primary",
    },
    {
      label: "Active sessions",
      value: value(stats?.activeSessions),
      icon: "sym_o_devices",
      color: "positive",
    },
    {
      label: "Applications",
      value: value(stats?.applicationsCount),
      icon: "sym_o_apps",
      color: "info",
    },
    {
      label: "External users",
      value: value(stats?.externalUsers),
      icon: "sym_o_public",
      color: "warning",
    },
  ];
});

function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

function openEditName() {
  editName.value = info.value?.siteName ?? "";
  editNameDialog.value = true;
}

// The name shown afterwards is the one the installation answers when it is
// read again, not the value typed here.
async function saveName() {
  await store.updateSiteName(editName.value);
  if (store.error) return;
  editNameDialog.value = false;
  await store.fetchSiteInfo();
  $q.notify({ type: "positive", message: "Site name saved" });
}

async function copyOrganizationId() {
  await copyToClipboard(organizationId.value);
  $q.notify({ type: "positive", message: "Organization ID copied" });
}

onMounted(() => {
  store.fetchSiteInfo();
  work.fetchOffered();
});
</script>
