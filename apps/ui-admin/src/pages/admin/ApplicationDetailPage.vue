<template>
  <q-page padding>
    <!-- Header -->
    <div class="row items-center q-mb-lg">
      <q-btn
        flat
        round
        icon="sym_o_arrow_back"
        :to="{ name: 'admin-applications' }"
      />
      <div class="col q-ml-sm">
        <div class="row items-center q-gutter-sm">
          <div class="text-h5">
            {{ store.currentApp?.name || "Application" }}
          </div>
          <q-badge
            v-if="client"
            :color="applicationTypeColor(client.type)"
            :label="applicationTypeLabel(client.type)"
          />
          <q-badge v-if="resource" color="teal" label="Resource" />
          <q-badge
            v-if="store.currentApp"
            :color="isApplicationActive(store.currentApp) ? 'positive' : 'grey'"
            :label="
              isApplicationActive(store.currentApp) ? 'Active' : 'Inactive'
            "
          />
          <q-badge
            v-if="client?.dynamicallyRegistered"
            color="info"
            label="DCR"
          />
          <q-badge v-if="isSystem" color="grey-7" label="Managed by SID" />
        </div>
        <div v-if="store.currentApp" class="text-caption text-grey">
          <template v-if="client">
            Client ID: {{ client.clientId }}
            <q-btn
              flat
              round
              dense
              size="xs"
              icon="sym_o_content_copy"
              @click="copyToClipboard(client.clientId)"
            />
          </template>
          <template v-if="store.currentApp.createdAt">
            · Created {{ formatDate(store.currentApp.createdAt) }}
          </template>
        </div>
      </div>
    </div>

    <q-linear-progress
      v-if="store.loading"
      indeterminate
      color="primary"
      class="q-mb-md"
    />

    <q-banner v-if="store.error" dense class="bg-negative text-white q-mb-md">
      {{ store.error }}
    </q-banner>

    <!-- Tabs -->
    <q-tabs v-model="tab" dense align="left" class="q-mb-lg" no-caps>
      <q-tab name="general" label="General" icon="sym_o_info" />
      <template v-if="client">
        <q-tab name="protocol" label="Protocol" icon="sym_o_settings" />
        <q-tab name="credentials" label="Credentials" icon="sym_o_key" />
        <q-tab name="access" label="Access" icon="sym_o_lock_open" />
        <q-tab name="scopes" label="Scopes & Claims" icon="sym_o_badge" />
        <q-tab
          name="device-auth"
          label="Device Auth"
          icon="sym_o_devices_other"
        />
      </template>
      <q-tab
        v-if="resource"
        name="resource"
        label="Resource"
        icon="sym_o_api"
      />
    </q-tabs>

    <!-- keep-alive: a section's unsaved entries (claim mappings, access)
         survive switching to another tab and back. -->
    <q-tab-panels v-model="tab" animated keep-alive>
      <!-- General Tab -->
      <q-tab-panel name="general">
        <div
          v-if="store.currentApp"
          class="q-gutter-md"
          style="max-width: 600px"
        >
          <q-banner v-if="isSystem" dense class="bg-grey-2 text-dark" rounded>
            SID provisions and keeps this integration: only its client's
            activity can be changed here.
          </q-banner>
          <q-input
            v-model="generalForm.name"
            outlined
            label="Application name"
            :readonly="isSystem"
            :rules="[(v: string) => !!v || 'Name is required']"
          />
          <div class="text-subtitle2">Operated by</div>
          <q-toggle
            v-model="generalForm.operated"
            label="This organization operates the application"
            :disable="isSystem"
            data-test="operated"
          />
          <div class="text-caption text-grey">
            {{ OPERATED_HINT }} Turning this off ends only the access given on
            this basis.
          </div>
          <template v-if="client">
            <div class="text-subtitle2">Client status</div>
            <q-toggle
              :model-value="client.active"
              :label="client.active ? 'Active' : 'Inactive'"
              color="positive"
              @update:model-value="toggleStatus"
            />
          </template>

          <q-btn
            v-if="!isSystem"
            color="primary"
            label="Save Changes"
            no-caps
            :loading="store.loading"
            :disable="!generalFormChanged"
            @click="saveGeneral"
          />

          <template v-if="!isSystem">
            <q-separator class="q-my-lg" />
            <application-pages-card :application="store.currentApp" />
          </template>

          <!-- Danger Zone -->
          <template v-if="!isSystem">
            <q-separator class="q-my-lg" />
            <div class="text-subtitle1 text-negative">Danger Zone</div>
            <q-card flat bordered class="q-pa-md">
              <div class="row items-center justify-between">
                <div>
                  <div class="text-subtitle2">Delete this application</div>
                  <div class="text-caption text-grey">
                    Its client and the client's access are deleted; its resource
                    is retired and access to it ends.
                  </div>
                </div>
                <q-btn
                  outline
                  color="negative"
                  label="Delete"
                  no-caps
                  @click="confirmDelete"
                />
              </div>
            </q-card>
          </template>
        </div>
      </q-tab-panel>

      <!-- Protocol Tab -->
      <q-tab-panel name="protocol">
        <div v-if="client" class="q-gutter-md" style="max-width: 600px">
          <!-- Redirect URIs (not for M2M) -->
          <template v-if="client.type !== ApplicationType.API">
            <div class="text-subtitle2">Redirect URIs</div>
            <div
              v-for="(uri, i) in protocolForm.redirectUris"
              :key="i"
              class="row items-center q-gutter-sm"
            >
              <q-input
                v-model="protocolForm.redirectUris[i]"
                outlined
                dense
                class="col"
                placeholder="https://app.example.com/callback"
              />
              <q-btn
                flat
                round
                dense
                icon="sym_o_close"
                @click="protocolForm.redirectUris.splice(i, 1)"
              />
            </div>
            <q-btn
              flat
              dense
              icon="sym_o_add"
              label="Add URI"
              no-caps
              @click="protocolForm.redirectUris.push('')"
            />
          </template>

          <!-- Grant Types -->
          <div class="text-subtitle2 q-mt-md">Grant Types</div>
          <div class="q-gutter-sm">
            <q-checkbox
              v-for="gt in grantTypeOptions"
              :key="gt.value"
              v-model="protocolForm.grantTypes"
              :val="gt.value"
              :label="gt.label"
            />
          </div>

          <!-- Allowed Scopes -->
          <div class="text-subtitle2 q-mt-md">Allowed Scopes</div>
          <div class="q-gutter-sm">
            <q-checkbox
              v-for="scope in scopeOptions"
              :key="scope"
              v-model="protocolForm.allowedScopes"
              :val="scope"
              :label="scope"
            />
          </div>

          <!-- Issuer (read-only, assigned at registration) -->
          <div class="text-subtitle2 q-mt-md">Issuer</div>
          <q-input
            :model-value="client.issuer"
            outlined
            dense
            readonly
            hint="The relying party configures this issuer verbatim"
          >
            <template #append>
              <q-btn
                flat
                round
                dense
                icon="sym_o_content_copy"
                @click="copyToClipboard(client.issuer)"
              />
            </template>
          </q-input>

          <!-- Response Types (read-only) -->
          <template v-if="client.responseTypes.length">
            <div class="text-subtitle2 q-mt-md">Response Types</div>
            <div class="q-gutter-xs">
              <q-badge
                v-for="rt in client.responseTypes"
                :key="rt"
                color="grey-3"
                text-color="grey-8"
                :label="rt"
              />
            </div>
          </template>

          <!-- Token Auth Method (read-only) -->
          <div class="text-subtitle2 q-mt-md">Token Endpoint Auth Method</div>
          <q-input
            :model-value="tokenAuthMethodLabel(client.tokenEndpointAuthMethod)"
            outlined
            dense
            readonly
            hint="Set at application creation"
          />

          <!-- Back-channel logout (sessions only exist for user clients) -->
          <template v-if="client.type !== ApplicationType.API">
            <div class="text-subtitle2 q-mt-md">Back-Channel Logout URI</div>
            <q-input
              v-model="protocolForm.logoutUri"
              type="url"
              outlined
              dense
              clearable
              :readonly="isSystem"
              :rules="[logoutUriRule]"
              placeholder="https://app.example.com/backchannel-logout"
              hint="Where the server posts a logout token when a user's session ends; empty sends none"
              data-test="logout-uri"
            />
            <q-toggle
              v-model="protocolForm.logoutSessionRequired"
              :disable="isSystem || !protocolForm.logoutUri?.trim()"
              label="The application needs the session in each logout token"
              data-test="logout-session-required"
            />
            <div class="text-subtitle2 q-mt-md">
              Back-Channel Logout Retries
            </div>
            <q-input
              v-model.number="protocolForm.logoutRetries"
              type="number"
              min="0"
              :max="MAX_LOGOUT_RETRIES"
              outlined
              dense
              :readonly="isSystem"
              :rules="[logoutRetriesRule]"
              hint="Further attempts after the first before a logout notice is kept as failed; logouts already owed keep their count"
              data-test="logout-retries"
            />
          </template>

          <!-- Contacts -->
          <template v-if="client.contacts.length">
            <div class="text-subtitle2 q-mt-md">Contacts</div>
            <div class="q-gutter-xs">
              <q-chip
                v-for="contact in client.contacts"
                :key="contact"
                dense
                icon="sym_o_mail"
                :label="contact"
              />
            </div>
          </template>

          <q-btn
            v-if="!isSystem"
            color="primary"
            label="Save Protocol"
            no-caps
            :disable="logoutRetries === null || logoutUri === null"
            :loading="store.loading"
            @click="saveProtocol"
          />
        </div>
      </q-tab-panel>

      <!-- Credentials Tab -->
      <q-tab-panel name="credentials">
        <div v-if="client" class="q-gutter-md" style="max-width: 600px">
          <div class="text-subtitle2">Client ID</div>
          <q-input :model-value="client.clientId" outlined readonly dense>
            <template #append>
              <q-btn
                flat
                round
                dense
                icon="sym_o_content_copy"
                @click="copyToClipboard(client.clientId)"
              />
            </template>
          </q-input>

          <div class="text-subtitle2">Client Authentication Method</div>
          <q-input
            :model-value="tokenAuthMethodLabel(client.tokenEndpointAuthMethod)"
            outlined
            readonly
            dense
          />

          <template
            v-if="
              client.tokenEndpointAuthMethod ===
                TokenEndpointAuthMethod.CLIENT_SECRET_BASIC ||
              client.tokenEndpointAuthMethod ===
                TokenEndpointAuthMethod.CLIENT_SECRET_POST
            "
          >
            <q-separator class="q-my-md" />
            <div class="text-subtitle2">Client Secret</div>
            <div class="text-caption text-grey q-mb-sm">
              The secret is only shown at creation time. Use "Regenerate" to
              create a new one.
            </div>
            <q-btn
              outline
              color="warning"
              label="Regenerate Secret"
              icon="sym_o_refresh"
              no-caps
              @click="confirmRegenerate"
            />
          </template>

          <!-- Secret expiry -->
          <template v-if="client.clientSecretExpiresAt">
            <div class="text-caption text-warning q-mt-sm">
              Secret expires:
              {{ formatDate(client.clientSecretExpiresAt) }}
            </div>
          </template>

          <!-- Show secret after regeneration -->
          <template v-if="newSecret">
            <q-banner class="bg-warning text-dark q-mt-md">
              <template #avatar>
                <q-icon name="sym_o_warning" />
              </template>
              Save the new client secret now. It will not be shown again.
            </q-banner>
            <q-input
              :model-value="newSecret"
              outlined
              readonly
              dense
              :type="showSecret ? 'text' : 'password'"
            >
              <template #append>
                <q-btn
                  flat
                  round
                  dense
                  :icon="
                    showSecret ? 'sym_o_visibility_off' : 'sym_o_visibility'
                  "
                  @click="showSecret = !showSecret"
                />
                <q-btn
                  flat
                  round
                  dense
                  icon="sym_o_content_copy"
                  @click="copyToClipboard(newSecret)"
                />
              </template>
            </q-input>
          </template>
        </div>
      </q-tab-panel>

      <!-- Access Tab: the resources this client may obtain tokens for -->
      <q-tab-panel name="access">
        <client-access-panel
          v-if="client"
          :client="client"
          :applications="store.applications"
          :readonly="isSystem"
        />
      </q-tab-panel>

      <!-- Scopes & Claims Tab -->
      <q-tab-panel name="scopes">
        <div v-if="client" class="q-gutter-md" style="max-width: 600px">
          <!-- Assigned Scopes -->
          <div class="text-subtitle2">Assigned Scopes</div>
          <div class="text-caption text-grey q-mb-sm">
            Scopes this client may request at all; access to a resource further
            limits them to what that access grants.
          </div>
          <div class="q-gutter-sm">
            <q-checkbox
              v-for="scope in allScopeOptions"
              :key="scope"
              v-model="scopeForm.allowedScopes"
              :val="scope"
              :label="scope"
            />
          </div>

          <q-btn
            v-if="!isSystem"
            color="primary"
            label="Save Scopes"
            no-caps
            :loading="store.loading"
            @click="saveScopes"
          />

          <!-- Claim mappings: attributes added to the client's access tokens -->
          <q-separator class="q-my-lg" />
          <client-claim-mappings-panel :client="client" :readonly="isSystem" />

          <!-- Subject Identifier -->
          <q-separator class="q-my-lg" />
          <div class="text-subtitle2">Subject Identifier</div>
          <q-card flat bordered class="q-pa-md">
            <div class="text-subtitle2">
              {{ subjectTypeLabel(client.subjectType) }}
            </div>
            <div class="text-caption text-grey">
              The subject a user gets is decided by the recipient organization
              and the user's relation to it, not by this setting: users of
              another organization always get an identifier for that
              organization alone. The subject type metadata never changes the
              users' subjects; moving them is an account migration.
            </div>
            <template v-if="client.orgId">
              <q-separator class="q-my-sm" />
              <div class="text-caption">
                <strong>Recipient organization:</strong>
                {{ client.orgId }}
              </div>
            </template>
          </q-card>
        </div>
      </q-tab-panel>

      <!-- Device Auth Tab (RFC 8628) -->
      <q-tab-panel name="device-auth">
        <div v-if="client" class="q-gutter-md" style="max-width: 600px">
          <q-banner class="bg-blue-1 text-dark q-mb-md" rounded>
            <template #avatar>
              <q-icon name="sym_o_info" color="primary" />
            </template>
            Device Authorization Grant (RFC 8628) enables login on devices with
            limited input capability — smart TVs, CLI tools, IoT devices. Users
            enter a short code on their phone or laptop to authorize the device.
          </q-banner>

          <!-- Enable toggle -->
          <div class="text-subtitle2">Enable Device Auth</div>
          <q-toggle
            v-model="deviceAuthForm.enabled"
            label="Allow device_code grant for this application"
            color="primary"
          />

          <!-- The grant itself is the application's only device setting the
               API stores; code format, lifetime and polling are the issuer's. -->
          <template v-if="deviceAuthForm.enabled">
            <!-- Verification URI (read-only) -->
            <div class="text-subtitle2 q-mt-md">Verification URI</div>
            <q-input
              :model-value="verificationUri"
              outlined
              dense
              readonly
              hint="Auto-configured. Users visit this URL to enter the code"
            >
              <template #append>
                <q-btn
                  flat
                  round
                  dense
                  icon="sym_o_content_copy"
                  @click="copyToClipboard(verificationUri)"
                />
              </template>
            </q-input>
          </template>

          <q-btn
            v-if="!isSystem"
            color="primary"
            label="Save Device Auth"
            no-caps
            :loading="store.loading"
            @click="saveDeviceAuth"
            class="q-mt-md"
          />
        </div>
      </q-tab-panel>

      <!-- Resource Tab -->
      <q-tab-panel name="resource">
        <div v-if="resource" class="q-gutter-md" style="max-width: 600px">
          <div class="text-subtitle2">Resource indicator</div>
          <q-input
            :model-value="resource.indicator"
            outlined
            readonly
            dense
            hint="The audience of every access token issued for this resource (RFC 8707)"
          >
            <template #append>
              <q-btn
                flat
                round
                dense
                icon="sym_o_content_copy"
                @click="copyToClipboard(resource.indicator)"
              />
            </template>
          </q-input>

          <div class="text-subtitle2">Issuer</div>
          <q-input
            :model-value="resource.issuer"
            outlined
            readonly
            dense
            hint="The resource accepts tokens of this issuer only"
          />

          <div class="text-subtitle2">Scopes</div>
          <div class="q-gutter-xs">
            <q-badge
              v-for="scope in resource.scopes"
              :key="scope"
              color="grey-3"
              text-color="grey-8"
              :label="scope"
            />
            <span v-if="!resource.scopes.length" class="text-caption text-grey"
              >No scopes</span
            >
          </div>

          <div class="text-subtitle2">State</div>
          <q-badge
            :color="resourceStateColor(resource.state)"
            :label="resourceStateLabel(resource.state)"
          />
        </div>
      </q-tab-panel>
    </q-tab-panels>

    <!-- Delete confirmation dialog -->
    <q-dialog v-model="deleteDialog">
      <q-card style="min-width: 400px">
        <q-card-section>
          <div class="text-h6">Delete Application</div>
        </q-card-section>
        <q-card-section>
          <p>
            Are you sure you want to delete
            <strong>{{ store.currentApp?.name }}</strong>?
          </p>
          <p class="text-negative text-caption">
            Its client and the client's access are deleted; its resource is
            retired and access to it ends. This cannot be undone.
          </p>
          <q-input
            v-model="deleteConfirmName"
            outlined
            dense
            :placeholder="`Type '${store.currentApp?.name}' to confirm`"
          />
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancel" v-close-popup />
          <q-btn
            flat
            color="negative"
            label="Delete"
            :disable="deleteConfirmName !== store.currentApp?.name"
            @click="executeDelete"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <!-- Regenerate secret confirmation -->
    <q-dialog v-model="regenerateDialog">
      <q-card style="min-width: 400px">
        <q-card-section>
          <div class="text-h6">Regenerate Client Secret</div>
        </q-card-section>
        <q-card-section>
          <p>
            This will invalidate the current secret. All integrations using the
            old secret will break.
          </p>
        </q-card-section>
        <q-card-actions align="right">
          <q-btn flat label="Cancel" v-close-popup />
          <q-btn
            flat
            color="warning"
            label="Regenerate"
            @click="executeRegenerate"
          />
        </q-card-actions>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup lang="ts">
import { ref, reactive, computed, onMounted, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { copyToClipboard, useQuasar } from "quasar";
import {
  OPERATED_HINT,
  useApplicationsStore,
  isApplicationActive,
  isManagedApplication,
} from "#admin/stores/applications";
import {
  ApplicationType,
  TokenEndpointAuthMethod,
  type UpdateClientRoleRequest,
} from "@structured-id/proto/sid/v1/projects/projects";
import { Timestamp } from "@structured-id/proto/google/protobuf/timestamp";
import { ApplicationId, ProjectId, required } from "@structured-id/ids";
import ApplicationPagesCard from "#admin/components/ApplicationPagesCard.vue";
import ClientAccessPanel from "#admin/components/ClientAccessPanel.vue";
import ClientClaimMappingsPanel from "#admin/components/ClientClaimMappingsPanel.vue";
import {
  applicationTypeLabel,
  applicationTypeColor,
  tokenAuthMethodLabel,
  subjectTypeLabel,
  resourceStateLabel,
  resourceStateColor,
} from "#admin/composables/useEnumLabels";

const store = useApplicationsStore();
const route = useRoute();
const router = useRouter();
const $q = useQuasar();

const tab = ref("general");
const deleteDialog = ref(false);
const deleteConfirmName = ref("");
const regenerateDialog = ref(false);
const newSecret = ref<string | null>(null);
const showSecret = ref(false);

const generalForm = reactive({
  name: "",
  operated: false,
});

const protocolForm = reactive({
  redirectUris: [] as string[],
  grantTypes: [] as string[],
  allowedScopes: [] as string[],
  logoutRetries: 0 as number | string,
  logoutUri: "" as string | null,
  logoutSessionRequired: false,
});

/**
 * The entered logout endpoint: "" for none, the URI when it is an absolute
 * https URL with a host and no fragment or credentials (the server's rule,
 * OIDC Back-Channel Logout 1.0 §2.2), else null.
 */
const logoutUri = computed(() => {
  const entered = (protocolForm.logoutUri ?? "").trim();
  if (entered === "") return "";
  try {
    const url = new URL(entered);
    return url.protocol === "https:" &&
      url.hostname !== "" &&
      url.hash === "" &&
      !entered.includes("#") &&
      url.username === "" &&
      url.password === ""
      ? entered
      : null;
  } catch {
    return null;
  }
});

const logoutUriRule = () =>
  logoutUri.value !== null ||
  "An absolute https URL without a fragment, or empty";

/** The largest back-channel logout retry budget the server accepts. */
const MAX_LOGOUT_RETRIES = 2147483646;

/** The entered retry budget as a whole number in range, or null. */
const logoutRetries = computed(() => {
  const value = Number(protocolForm.logoutRetries);
  return protocolForm.logoutRetries !== "" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_LOGOUT_RETRIES
    ? value
    : null;
});

const logoutRetriesRule = () =>
  logoutRetries.value !== null ||
  `A whole number from 0 to ${MAX_LOGOUT_RETRIES}`;

const scopeForm = reactive({
  allowedScopes: [] as string[],
});

const deviceAuthForm = reactive({
  enabled: false,
});

const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";

const verificationUri = computed(() => {
  return `${window.location.origin}/device`;
});

const client = computed(() => store.currentApp?.client);
const resource = computed(() => store.currentApp?.resource);
const isSystem = computed(
  () => !!store.currentApp && isManagedApplication(store.currentApp),
);

/**
 * What the General section changes. An unchanged field is left out, so saving
 * one never repeats an older value of the other over a change made meanwhile.
 */
const generalChange = computed(() => {
  const app = store.currentApp;
  if (!app) return {};
  return {
    ...(generalForm.name !== app.name ? { name: generalForm.name } : {}),
    ...(generalForm.operated !== app.operatedByOrganization
      ? { operatedByOrganization: generalForm.operated }
      : {}),
  };
});
const generalFormChanged = computed(
  () => Object.keys(generalChange.value).length > 0,
);

const grantTypeOptions = [
  { value: "authorization_code", label: "Authorization Code" },
  { value: "client_credentials", label: "Client Credentials" },
  { value: "refresh_token", label: "Refresh Token" },
  {
    value: "urn:ietf:params:oauth:grant-type:device_code",
    label: "Device Code",
  },
];

const scopeOptions = ["openid", "profile", "email", "address", "phone"];

const allScopeOptions = [
  "openid",
  "profile",
  "email",
  "address",
  "phone",
  "offline_access",
];

/**
 * Fills a form's entries from `stored()` when the application shown is
 * another one or what is stored for those entries changed. A save of some
 * other section answers the same stored value here, and leaves what is being
 * entered in this one alone.
 */
function follow<T>(stored: () => T, fill: (value: T) => void) {
  watch(
    () =>
      store.currentApp
        ? JSON.stringify([
            store.currentApp.id?.value
              ? Array.from(store.currentApp.id.value)
              : null,
            stored(),
          ])
        : null,
    (key) => {
      if (key !== null) fill(stored());
    },
    { immediate: true },
  );
}

follow(
  () => store.currentApp?.name ?? "",
  (name) => (generalForm.name = name),
);
follow(
  () => store.currentApp?.operatedByOrganization ?? false,
  (operated) => (generalForm.operated = operated),
);
follow(
  () => client.value?.backchannelLogoutRetries ?? 0,
  (retries) => (protocolForm.logoutRetries = retries),
);
follow(
  () =>
    [
      client.value?.backchannelLogoutUri ?? "",
      client.value?.backchannelLogoutSessionRequired ?? false,
    ] as const,
  ([uri, sessionRequired]) => {
    protocolForm.logoutUri = uri;
    protocolForm.logoutSessionRequired = sessionRequired;
  },
);
follow(
  () => client.value?.redirectUris ?? [],
  (uris) => (protocolForm.redirectUris = [...uris]),
);
follow(
  () => client.value?.grantTypes ?? [],
  (grants) => {
    protocolForm.grantTypes = [...grants];
    deviceAuthForm.enabled = grants.includes(DEVICE_CODE_GRANT);
  },
);
follow(
  () => client.value?.allowedScopes ?? [],
  (scopes) => {
    protocolForm.allowedScopes = [...scopes];
    scopeForm.allowedScopes = [...scopes];
  },
);

function formatDate(ts?: { seconds: bigint; nanos: number }): string {
  if (!ts) return "—";
  return Timestamp.toDate(ts).toLocaleDateString();
}

/**
 * Sends only the changed client settings: the server keeps every list that
 * arrives empty, so an untouched list is never resent.
 */
async function updateClient(
  change: Omit<
    UpdateClientRoleRequest,
    "clientId" | "redirectUris" | "allowedScopes" | "grantTypes"
  > &
    Partial<
      Pick<
        UpdateClientRoleRequest,
        "redirectUris" | "allowedScopes" | "grantTypes"
      >
    >,
  success: string,
) {
  if (!client.value) return;
  // The API reads an empty redirect URI, scope or grant list as "unchanged",
  // so clearing a list that has entries cannot be saved; saying it was would
  // be false. A list that was empty and stays empty (an API client's redirect
  // URIs) is simply not sent.
  const current = client.value;
  const emptied = (
    [
      ["redirectUris", "redirect URI"],
      ["allowedScopes", "allowed scope"],
      ["grantTypes", "grant type"],
    ] as const
  ).find(
    ([field]) =>
      change[field] !== undefined &&
      change[field]!.length === 0 &&
      current[field].length > 0,
  );
  if (emptied) {
    $q.notify({
      type: "warning",
      message: `A client keeps at least one ${emptied[1]}; this list cannot be emptied.`,
    });
    return;
  }
  try {
    await store.updateClientRole({
      clientId: client.value.clientId,
      redirectUris: [],
      allowedScopes: [],
      grantTypes: [],
      ...change,
    });
    $q.notify({ type: "positive", message: success });
  } catch {
    $q.notify({ type: "negative", message: store.error || "Update failed" });
  }
}

async function toggleStatus(val: boolean) {
  await updateClient(
    { active: val },
    val ? "Client activated" : "Client deactivated",
  );
}

async function saveGeneral() {
  if (!store.currentApp) return;
  try {
    await store.updateApplication({
      id: store.currentApp.id,
      ...generalChange.value,
      endPreviousPages: false,
    });
    $q.notify({ type: "positive", message: "Application updated" });
  } catch {
    $q.notify({ type: "negative", message: store.error || "Update failed" });
  }
}

async function saveProtocol() {
  const retries = logoutRetries.value;
  const uri = logoutUri.value;
  if (retries === null || uri === null) return;
  // Without an endpoint there is no token whose session it could name.
  const sessionRequired = uri !== "" && protocolForm.logoutSessionRequired;
  const endpointChanged =
    uri !== (client.value?.backchannelLogoutUri ?? "") ||
    sessionRequired !==
      (client.value?.backchannelLogoutSessionRequired ?? false);
  await updateClient(
    {
      redirectUris: protocolForm.redirectUris.filter((u) => u.trim()),
      grantTypes: protocolForm.grantTypes,
      allowedScopes: protocolForm.allowedScopes,
      // Left out unless changed: the server keeps a budget that is not sent.
      ...(retries !== client.value?.backchannelLogoutRetries
        ? { backchannelLogoutRetries: retries }
        : {}),
      // Sent as a whole when changed; an empty URI removes the endpoint.
      ...(endpointChanged
        ? { backchannelLogout: { uri, sessionRequired } }
        : {}),
    },
    "Protocol settings updated",
  );
}

async function saveScopes() {
  await updateClient(
    { allowedScopes: scopeForm.allowedScopes },
    "Scopes updated",
  );
}

async function saveDeviceAuth() {
  if (!client.value) return;
  const currentGrants = client.value.grantTypes.filter(
    (g) => g !== DEVICE_CODE_GRANT,
  );
  const grantTypes = deviceAuthForm.enabled
    ? [...currentGrants, DEVICE_CODE_GRANT]
    : currentGrants;
  await updateClient(
    { grantTypes },
    deviceAuthForm.enabled
      ? "Device authorization enabled"
      : "Device authorization disabled",
  );
}

function confirmDelete() {
  deleteConfirmName.value = "";
  deleteDialog.value = true;
}

async function executeDelete() {
  if (!store.currentApp) return;
  try {
    await store.deleteApplication(required(ApplicationId, store.currentApp.id));
    deleteDialog.value = false;
    $q.notify({ type: "positive", message: "Application deleted" });
    router.push({ name: "admin-applications" });
  } catch {
    $q.notify({ type: "negative", message: store.error || "Delete failed" });
  }
}

function confirmRegenerate() {
  regenerateDialog.value = true;
}

async function executeRegenerate() {
  if (!store.currentApp) return;
  try {
    // TODO: call RotateClientSecret RPC when available
    // For now, re-create would be needed — this is a placeholder
    regenerateDialog.value = false;
    $q.notify({
      type: "info",
      message: "Secret regeneration not yet implemented in backend",
    });
  } catch {
    $q.notify({
      type: "negative",
      message: store.error || "Regeneration failed",
    });
  }
}

onMounted(async () => {
  // The route names the application by its UUID text. An address that names
  // none is said so on the page, not thrown out of the mount.
  const id = route.params.id as string;
  if (id) {
    let named: ApplicationId;
    try {
      named = ApplicationId.parse(id);
    } catch {
      store.currentApp = null;
      store.error = "This address names no application.";
      return;
    }
    await store.getApplication(named);
  }
  // The Access tab names resources by their applications; a page opened by
  // its address has no list yet. The console administers the installation's
  // own project.
  if (!store.applications.length) {
    await store.fetchApplications(ProjectId.system());
  }
});
</script>
