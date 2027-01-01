<template>
  <q-card flat bordered>
    <q-card-section>
      <div class="text-h6">Email</div>
      <div class="text-body2 text-grey-7" data-test="email-source">
        {{ sourceText }}
      </div>
    </q-card-section>
    <q-separator />
    <q-form v-if="form" ref="formRef" @submit="save">
      <q-card-section>
        <div class="row q-col-gutter-md">
          <div class="col-12 col-md-6">
            <q-select
              :model-value="form.provider || null"
              label="Provider"
              :options="providerOptions"
              emit-value
              map-options
              filled
              :rules="[(v: EmailProvider | null) => !!v || 'Choose a provider']"
              data-test="email-provider"
              @update:model-value="chooseProvider"
            />
          </div>
          <div v-if="signIns.length" class="col-12 col-md-6">
            <q-select
              :model-value="signIn"
              label="Sign-in"
              :options="signIns"
              :readonly="signIns.length === 1"
              filled
              :rules="[(v: SignIn | undefined) => !!v || 'Choose a sign-in']"
              data-test="email-sign-in"
              @update:model-value="chooseSignIn"
            />
          </div>

          <template v-if="custom">
            <div class="col-12 col-md-6">
              <q-input
                v-model.trim="form.smtpHost"
                label="Server"
                filled
                :rules="[required]"
                data-test="email-host"
              />
            </div>
            <div class="col-12 col-md-3">
              <q-input
                v-model.number="form.smtpPort"
                label="Port"
                type="number"
                filled
                :rules="[
                  (v: number | string) =>
                    (Number.isInteger(v) && +v > 0 && +v < 65536) ||
                    'From 1 to 65535',
                ]"
              />
            </div>
            <div class="col-12 col-md-3">
              <q-select
                v-model="form.encryption"
                label="Encryption"
                :options="encryptionOptions"
                emit-value
                map-options
                filled
              />
            </div>
          </template>

          <div v-if="signIn && signIn.account" class="col-12 col-md-6">
            <q-input
              v-model.trim="form.username"
              :label="signIn.account"
              filled
              :hint="keptHint"
              :rules="[given]"
              data-test="email-username"
            />
          </div>
          <div v-if="byPassword" class="col-12 col-md-6">
            <q-input
              v-model="form.password"
              :label="custom ? 'Password' : 'App password'"
              type="password"
              autocomplete="new-password"
              filled
              :hint="keptHint"
              :rules="[given]"
              data-test="email-password"
            />
          </div>
          <template v-if="signIn?.tokens === M365">
            <div class="col-12 col-md-6">
              <q-input
                v-model.trim="form.xoauth2TenantId"
                label="Tenant ID"
                filled
                :rules="[
                  (v: string) =>
                    !!v || !!form?.xoauth2TokenEndpoint || REQUIRED,
                ]"
              />
            </div>
            <div class="col-12 col-md-6">
              <q-input
                v-model.trim="form.xoauth2ClientId"
                label="Client ID"
                filled
                :rules="[required]"
              />
            </div>
            <div class="col-12 col-md-6">
              <q-input
                v-model="form.xoauth2ClientSecret"
                label="Client secret"
                type="password"
                autocomplete="new-password"
                filled
                :hint="keptHint"
                :rules="[given]"
                data-test="email-client-secret"
              />
            </div>
          </template>
          <div v-if="signIn?.tokens === GOOGLE" class="col-12">
            <q-input
              v-model="form.xoauth2ServiceAccountKey"
              label="Service account key (JSON)"
              type="textarea"
              autogrow
              filled
              :hint="keptHint"
              :rules="[given]"
            />
          </div>
          <div v-if="custom && signIn?.tokens" class="col-12">
            <q-input
              v-model.trim="form.xoauth2TokenEndpoint"
              label="Token endpoint (optional)"
              hint="Left empty, the provider's standard endpoint is used"
              filled
            />
          </div>

          <div class="col-12 col-md-6">
            <q-input
              v-model.trim="form.fromAddress"
              :label="custom ? 'From address' : 'From address (optional)'"
              filled
              :hint="
                custom ? undefined : 'Left empty, the account address is used'
              "
              :rules="[(v: string) => !custom || !!v || REQUIRED]"
              data-test="email-from"
            />
          </div>
          <div class="col-12 col-md-6">
            <q-input
              v-model="form.fromDisplayName"
              label="From name (optional)"
              filled
            />
          </div>
          <div class="col-12 col-md-6">
            <q-input
              v-model.trim="form.replyTo"
              label="Reply-To (optional)"
              filled
            />
          </div>
        </div>
      </q-card-section>
      <q-card-actions align="right">
        <div class="text-caption text-grey-7 q-mr-md">
          The test goes to your own address with the saved settings.
        </div>
        <q-btn
          outline
          label="Send test email"
          icon="sym_o_send"
          :loading="testing"
          :disable="!configured"
          data-test="test-email"
          @click="test"
        />
        <q-btn
          type="submit"
          label="Save"
          color="primary"
          data-test="save-email"
          :loading="saving"
        />
      </q-card-actions>
    </q-form>
    <q-card-section v-else>
      <q-skeleton v-for="n in 4" :key="n" type="QInput" class="q-mb-md" />
    </q-card-section>
  </q-card>
</template>

<script setup lang="ts">
/**
 * How the installation sends mail: a provider and a way to sign in to it.
 * For a known provider the server supplies its address and encryption, so
 * the form asks only for the account.
 */
import { computed, ref, watch } from "vue";
import { useQuasar } from "quasar";
import {
  EmailProvider,
  EmailSettingsSource,
  SmtpAuthType,
  SmtpEncryptionType,
  XOAuth2ProviderType,
  type EmailSettings,
} from "@structured-id/proto/sid/v1/admin/settings";
import {
  emailProviderLabel,
  smtpEncryptionTypeLabel,
} from "#admin/composables/useEnumLabels";
import { useSettingsStore } from "#admin/stores/settings";

const M365 = XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_M365;
const GOOGLE = XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_GOOGLE;
const REQUIRED = "Required";

/** A way to sign in to a provider. */
interface SignIn {
  label: string;
  authType: SmtpAuthType;
  /** Whose tokens an XOAUTH2 sign-in uses. */
  tokens?: XOAuth2ProviderType;
  /** What its account is called; absent without an account. */
  account?: string;
}

const APP_PASSWORD: SignIn = {
  label: "App password",
  authType: SmtpAuthType.USERNAME_PASSWORD,
  account: "Account address",
};

/** The sign-ins each provider offers, as the installation admits them. */
const SIGN_INS: Record<EmailProvider, SignIn[]> = {
  [EmailProvider.UNSPECIFIED]: [],
  [EmailProvider.GOOGLE]: [
    APP_PASSWORD,
    {
      label: "Service account",
      authType: SmtpAuthType.XOAUTH2,
      tokens: GOOGLE,
      account: "Sending mailbox",
    },
  ],
  [EmailProvider.GOOGLE_RELAY]: [APP_PASSWORD],
  [EmailProvider.MICROSOFT365]: [
    {
      label: "Application (client credentials)",
      authType: SmtpAuthType.XOAUTH2,
      tokens: M365,
      account: "Sending mailbox",
    },
  ],
  [EmailProvider.CUSTOM]: [
    {
      label: "Username and password",
      authType: SmtpAuthType.USERNAME_PASSWORD,
      account: "Username",
    },
    {
      label: "XOAUTH2 with Microsoft 365 tokens",
      authType: SmtpAuthType.XOAUTH2,
      tokens: M365,
      account: "Sending mailbox",
    },
    {
      label: "XOAUTH2 with Google tokens",
      authType: SmtpAuthType.XOAUTH2,
      tokens: GOOGLE,
      account: "Sending mailbox",
    },
    { label: "None", authType: SmtpAuthType.NONE },
  ],
};

const providerOptions = [
  EmailProvider.GOOGLE,
  EmailProvider.GOOGLE_RELAY,
  EmailProvider.MICROSOFT365,
  EmailProvider.CUSTOM,
].map((value) => ({ value, label: emailProviderLabel(value) }));

const encryptionOptions = [
  SmtpEncryptionType.STARTTLS,
  SmtpEncryptionType.SSL_TLS,
  SmtpEncryptionType.NONE,
].map((value) => ({ value, label: smtpEncryptionTypeLabel(value) }));

const SOURCE_TEXTS: Record<EmailSettingsSource, string> = {
  [EmailSettingsSource.UNSPECIFIED]: "",
  [EmailSettingsSource.NONE]:
    "Not configured: this installation sends no email.",
  [EmailSettingsSource.STORED]: "The settings saved here are in use.",
  [EmailSettingsSource.ENVIRONMENT]:
    "The settings of the server's environment are in use. Saving here replaces them.",
};

const $q = useQuasar();
const store = useSettingsStore();

const form = ref<EmailSettings | null>(null);
const saving = ref(false);
const testing = ref(false);

const source = computed(
  () => store.emailSettings?.source ?? EmailSettingsSource.UNSPECIFIED,
);
const sourceText = computed(() => SOURCE_TEXTS[source.value]);
const configured = computed(
  () =>
    source.value === EmailSettingsSource.STORED ||
    source.value === EmailSettingsSource.ENVIRONMENT,
);

watch(
  () => store.emailSettings,
  (stored) => {
    // The account and the credentials are never answered: the form starts
    // with them empty.
    form.value = stored
      ? {
          ...stored,
          username: "",
          password: "",
          xoauth2ClientSecret: "",
          xoauth2ServiceAccountKey: "",
        }
      : null;
  },
  { immediate: true },
);

const custom = computed(() => form.value?.provider === EmailProvider.CUSTOM);
const signIns = computed(
  () => SIGN_INS[form.value?.provider ?? EmailProvider.UNSPECIFIED] ?? [],
);
const signIn = computed(() => signIns.value.find((s) => holds(form.value, s)));
const byPassword = computed(
  () => signIn.value?.authType === SmtpAuthType.USERNAME_PASSWORD,
);

/** Whether `settings` sign in by `signIn`. */
function holds(settings: EmailSettings | null, { authType, tokens }: SignIn) {
  return (
    settings?.authType === authType &&
    (!tokens || settings.xoauth2Provider === tokens)
  );
}

/**
 * The installation holds an account for the chosen provider and sign-in: a
 * credential left empty keeps its stored value.
 */
const kept = computed(
  () =>
    source.value === EmailSettingsSource.STORED &&
    store.emailSettings?.provider === form.value?.provider &&
    !!signIn.value &&
    holds(store.emailSettings, signIn.value),
);
const keptHint = computed(() =>
  kept.value ? "Left empty, the saved value is kept" : undefined,
);

const required = (v: string) => !!v || REQUIRED;
const given = (v: string) => !!v || kept.value || REQUIRED;

/**
 * Another provider or sign-in is another account: what the former one used
 * is cleared, so it is never sent for the new one as if given.
 */
function useSignIn({ authType, tokens }: SignIn) {
  Object.assign(form.value!, {
    authType,
    xoauth2Provider:
      tokens ?? XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_UNSPECIFIED,
    username: "",
    password: "",
    xoauth2TenantId: "",
    xoauth2ClientId: "",
    xoauth2ClientSecret: "",
    xoauth2ServiceAccountKey: "",
    xoauth2TokenEndpoint: "",
  });
}

function chooseSignIn(next: SignIn) {
  if (next !== signIn.value) useSignIn(next);
}

function chooseProvider(provider: EmailProvider) {
  if (!form.value || form.value.provider === provider) return;
  const isCustom = provider === EmailProvider.CUSTOM;
  Object.assign(form.value, {
    provider,
    // Only a custom server is addressed here.
    smtpHost: "",
    smtpPort: isCustom ? 587 : 0,
    encryption: isCustom
      ? SmtpEncryptionType.STARTTLS
      : SmtpEncryptionType.UNSPECIFIED,
    fromAddress: "",
  });
  useSignIn(SIGN_INS[provider][0]!);
}

async function save() {
  if (!form.value) return;
  saving.value = true;
  try {
    await store.updateEmailSettings(form.value);
    $q.notify({ type: "positive", message: "Email settings saved" });
  } catch {
    $q.notify({ type: "negative", message: store.error ?? "Failed to save" });
  } finally {
    saving.value = false;
  }
}

async function test() {
  testing.value = true;
  try {
    await store.sendTestEmail();
    $q.notify({
      type: "positive",
      message: "The provider accepted the test message: check your inbox",
    });
  } catch {
    $q.notify({ type: "negative", message: store.error ?? "Test failed" });
  } finally {
    testing.value = false;
  }
}
</script>
