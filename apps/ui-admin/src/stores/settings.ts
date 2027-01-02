import { defineStore } from "pinia";
import { ref } from "vue";
import {
  RealmServiceClient,
  FeatureServiceClient,
} from "@structured-id/proto/sid/v1/admin/settings.client";
import { KeyServiceClient } from "@structured-id/proto/sid/v1/admin/keys.client";
import { SecurityServiceClient } from "@structured-id/proto/sid/v1/admin/security.client";
import type {
  RealmSettings,
  InstallationAddresses,
  ServedDomains,
  LoginSettings,
  SessionConfig,
  SessionCookieDomain,
  SessionCookieScope,
  TokenConfig,
  Feature,
  EmailSettings,
  LocalizationSettings,
  TranslationOverride,
  ExportRealmResponse,
  ImportRealmResponse,
  ImportPreviewResponse,
} from "@structured-id/proto/sid/v1/admin/settings";
import {
  ImportConflictStrategy,
  UpdateLoginSettingsRequest,
  type AdmittedSourceOrganization,
} from "@structured-id/proto/sid/v1/admin/settings";
import { ErrorReason } from "@structured-id/proto/sid/v1/common/errors";
import type { RpcMetadata } from "@protobuf-ts/runtime-rpc";
import type {
  SigningKey,
  KeyProvider,
} from "@structured-id/proto/sid/v1/admin/keys";
import { KeyProviderType } from "@structured-id/proto/sid/v1/admin/keys";
import type {
  PasswordPolicy,
  BruteForceConfig,
  SecurityHeaders,
} from "@structured-id/proto/sid/v1/admin/security";
import {
  getAccountTransport,
  refusalMessage,
  rpcRefusal,
} from "@structured-id/ui-core";
import { Empty } from "@structured-id/proto/google/protobuf/empty";
import { consoleIssuerHandle } from "#admin/console";

function getRealmClient() {
  return new RealmServiceClient(getAccountTransport());
}

function getFeatureClient() {
  return new FeatureServiceClient(getAccountTransport());
}

function getKeyClient() {
  return new KeyServiceClient(getAccountTransport());
}

function getSecurityClient() {
  return new SecurityServiceClient(getAccountTransport());
}

export const useSettingsStore = defineStore("settings", () => {
  // ── State ──
  const realm = ref<RealmSettings | null>(null);
  const addresses = ref<InstallationAddresses | null>(null);
  const cookieScope = ref<SessionCookieScope | null>(null);
  const loginSettings = ref<LoginSettings | null>(null);
  const sessionConfig = ref<SessionConfig | null>(null);
  const tokenConfig = ref<TokenConfig | null>(null);
  const features = ref<Feature[]>([]);
  const keys = ref<SigningKey[]>([]);
  const keyProviders = ref<KeyProvider[]>([]);
  const passwordPolicy = ref<PasswordPolicy | null>(null);
  const bruteForceConfig = ref<BruteForceConfig | null>(null);
  const securityHeaders = ref<SecurityHeaders | null>(null);
  const emailSettings = ref<EmailSettings | null>(null);
  const localizationSettings = ref<LocalizationSettings | null>(null);
  const translationOverrides = ref<TranslationOverride[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  // ── General ──

  async function fetchRealm() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getRealm({});
      realm.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load realm settings";
    } finally {
      loading.value = false;
    }
  }

  async function updateRealm(update: {
    displayName?: string;
    enabled?: boolean;
    userManagedAccess?: boolean;
  }) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().updateRealm(update);
      realm.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update realm settings";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Addresses ──

  async function fetchAddresses() {
    error.value = null;
    try {
      const { response } = await getRealmClient().getInstallationAddresses(
        Empty.create(),
      );
      addresses.value = response;
    } catch (err) {
      error.value = refusalMessage(err, "Failed to load the addresses");
    }
  }

  /**
   * Change the addresses `update` names; an empty string restores a default
   * (no public URL override, the console at /admin/). Served domains replace
   * the stored ones whole.
   */
  async function updateAddresses(update: {
    publicUrl?: string;
    consoleUrl?: string;
    servedDomains?: ServedDomains;
  }) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getRealmClient().updateInstallationAddresses(update);
      addresses.value = response;
      return response;
    } catch (err) {
      error.value = refusalMessage(err, "Failed to update the addresses");
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Session domain ──

  async function fetchCookieScope() {
    error.value = null;
    try {
      const { response } = await getRealmClient().getSessionCookieScope(
        Empty.create(),
      );
      cookieScope.value = response;
    } catch (err) {
      error.value = refusalMessage(err, "Failed to load the session domain");
    }
  }

  /** Replace the session domain scope whole with `scope`. */
  async function updateCookieScope(scope: {
    domain: SessionCookieDomain;
    subdomains: string[];
    subdomainPattern: string;
  }) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getRealmClient().updateSessionCookieScope(scope);
      cookieScope.value = response;
      return response;
    } catch (err) {
      error.value = refusalMessage(err, "Failed to update the session domain");
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Features ──

  async function fetchFeatures() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getFeatureClient().listFeatures(
        Empty.create(),
      );
      features.value = response.features;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load features";
    } finally {
      loading.value = false;
    }
  }

  async function setFeature(key: string, enabled: boolean) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getFeatureClient().setFeature({
        key,
        enabled,
      });
      const idx = features.value.findIndex((f) => f.key === key);
      if (idx !== -1) {
        features.value[idx] = response;
      }
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update feature";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Login ──

  /**
   * Whether the login settings shown may no longer be the current ones and
   * reading them again failed: no change is decided on them until they are
   * read again.
   */
  const loginSettingsUnread = ref(false);

  /** Read the current login settings; whether they were read. */
  async function fetchLoginSettings(): Promise<boolean> {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getLoginSettings({});
      loginSettings.value = response;
      loginSettingsUnread.value = false;
      return true;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load login settings";
      return false;
    } finally {
      loading.value = false;
    }
  }

  // The last login settings change whose answer never arrived, with the
  // headers naming it: it may have been made. The same change saved again is
  // sent under the same operation key, so the server answers with what it
  // recorded instead of making it twice.
  let unanswered: {
    request: UpdateLoginSettingsRequest;
    meta: RpcMetadata;
  } | null = null;

  /** Whether the last login settings change has no known outcome. */
  const loginChangeUnanswered = ref(false);

  async function updateLoginSettings(update: {
    selfRegistration?: boolean;
    forgotPassword?: boolean;
    rememberMe?: boolean;
    verifyEmail?: boolean;
    loginWithEmail?: boolean;
    identityFirstLogin?: boolean;
    defaultRoles: string[];
    defaultGroups: string[];
    requiredActions: number[];
    allowPersonalProfiles?: boolean;
    allowForeignCorporateProfiles?: boolean;
    /** The whole admitted list; absent keeps the stored one. */
    admittedSourceOrganizations?: AdmittedSourceOrganization[];
    /**
     * Confirm the settings waiting for comparison, as they stand after this
     * change, against the platform's record shown with them.
     */
    confirmComparison?: boolean;
  }) {
    // A change is decided on the settings as read: the server makes it only
    // while they are still at that revision, so an administrator's change
    // made meanwhile is never undone by this one.
    const read = loginSettings.value;
    if (!read || loginSettingsUnread.value) {
      error.value = read
        ? "Read the current login settings again before changing them"
        : "Load the login settings before changing them";
      throw new Error(error.value);
    }
    const { admittedSourceOrganizations, ...rest } = update;
    const request = UpdateLoginSettingsRequest.create({
      ...rest,
      admittedSourceOrganizations: admittedSourceOrganizations && {
        organizations: admittedSourceOrganizations,
      },
      expectedRevision: read.revision,
    });
    const retry =
      unanswered &&
      UpdateLoginSettingsRequest.equals(unanswered.request, request)
        ? unanswered.meta
        : undefined;
    loading.value = true;
    error.value = null;
    const call = getRealmClient().updateLoginSettings(
      request,
      retry ? { meta: retry } : {},
    );
    let answered: LoginSettings;
    try {
      answered = (await call).response;
    } catch (err) {
      const refusal = rpcRefusal(err);
      // No answer at all, or the server saying the command is still running
      // or its outcome is not yet known: it may still be made, so it stays
      // named by its key until a definite answer.
      const unresolved =
        !refusal?.reason ||
        refusal.reasonCode === ErrorReason.OPERATION_IN_PROGRESS ||
        refusal.reasonCode === ErrorReason.OPERATION_OUTCOME_UNKNOWN;
      if (unresolved) {
        unanswered = { request, meta: call.requestHeaders };
        loginChangeUnanswered.value = true;
      } else {
        // A definite answer: the command was refused and not made, or it was
        // made and only its recorded result is gone.
        unanswered = null;
        loginChangeUnanswered.value = false;
      }
      if (refusal?.reasonCode === ErrorReason.OPERATION_RESULT_UNAVAILABLE) {
        // Made, with no answer left to show: show the settings as they are.
        if (await fetchLoginSettings()) {
          error.value =
            "Your earlier change was saved. The current login settings are shown.";
        } else {
          loginSettingsUnread.value = true;
          error.value =
            "Your earlier change was saved, but reading the current login settings failed. Read them again before making another change.";
        }
      } else if (refusal?.reasonCode === ErrorReason.CONCURRENT_MODIFICATION) {
        // Decided on settings that have since changed: show the current ones
        // to be reviewed again rather than resending this decision.
        if (await fetchLoginSettings()) {
          error.value =
            "Another administrator changed the login settings. Review the current settings and save again.";
        } else {
          loginSettingsUnread.value = true;
          error.value =
            "Another administrator changed the login settings, and reading the current ones failed. The form still shows the settings you started from: read them again before saving.";
        }
      } else {
        error.value = loginChangeUnanswered.value
          ? "The change may or may not have been saved. Save again to repeat the same change; it is not applied twice."
          : refusalMessage(err, "Failed to update login settings");
      }
      loading.value = false;
      throw err;
    }
    unanswered = null;
    loginChangeUnanswered.value = false;
    if (!retry) {
      loading.value = false;
      loginSettings.value = answered;
      return answered;
    }
    // A repeat is answered with the result recorded when the change was
    // first made: it confirms that change, but the settings may have changed
    // since (another administrator removing an organization it added). The
    // current settings are read rather than taken from that answer.
    if (!(await fetchLoginSettings())) {
      loginSettingsUnread.value = true;
      error.value =
        "Your earlier change was saved, but reading the current login settings failed. Read them again before making another change.";
      throw new Error(error.value);
    }
    return answered;
  }

  // ── Keys ──

  async function fetchKeys() {
    loading.value = true;
    error.value = null;
    try {
      // The keys of the issuer the console administers.
      const { response } = await getKeyClient().listKeys({
        issuerHandle: consoleIssuerHandle(),
      });
      keys.value = response.keys;
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to load keys";
    } finally {
      loading.value = false;
    }
  }

  async function fetchKeyProviders() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getKeyClient().listKeyProviders(
        Empty.create(),
      );
      keyProviders.value = response.providers;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load key providers";
    } finally {
      loading.value = false;
    }
  }

  async function addKeyProvider(req: {
    name: string;
    providerType: KeyProviderType;
    priority: number;
    algorithm: string;
    keySize: number;
  }) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getKeyClient().addKeyProvider({
        ...req,
        keystoreData: new Uint8Array(),
        keystorePassword: "",
      });
      keyProviders.value.push(response);
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to add key provider";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function deleteKeyProvider(providerId: string) {
    loading.value = true;
    error.value = null;
    try {
      await getKeyClient().deleteKeyProvider({ providerId });
      keyProviders.value = keyProviders.value.filter(
        (p) => p.id !== providerId,
      );
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to delete key provider";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Security ──

  async function fetchPasswordPolicy() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getSecurityClient().getPasswordPolicy(
        Empty.create(),
      );
      passwordPolicy.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load password policy";
    } finally {
      loading.value = false;
    }
  }

  async function updatePasswordPolicy(policy: PasswordPolicy) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getSecurityClient().updatePasswordPolicy(policy);
      passwordPolicy.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update password policy";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function fetchBruteForceConfig() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getSecurityClient().getBruteForceConfig(
        Empty.create(),
      );
      bruteForceConfig.value = response;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Failed to load brute force config";
    } finally {
      loading.value = false;
    }
  }

  async function updateBruteForceConfig(config: BruteForceConfig) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getSecurityClient().updateBruteForceConfig(config);
      bruteForceConfig.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Failed to update brute force config";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function fetchSecurityHeaders() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getSecurityClient().getSecurityHeaders(
        Empty.create(),
      );
      securityHeaders.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load security headers";
    } finally {
      loading.value = false;
    }
  }

  async function updateSecurityHeaders(headers: SecurityHeaders) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getSecurityClient().updateSecurityHeaders(headers);
      securityHeaders.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error
          ? err.message
          : "Failed to update security headers";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Email ──

  async function fetchEmailSettings() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getEmailSettings(
        Empty.create(),
      );
      emailSettings.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load email settings";
    } finally {
      loading.value = false;
    }
  }

  async function updateEmailSettings(settings: EmailSettings) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().updateEmailSettings(settings);
      emailSettings.value = response;
      return response;
    } catch (err) {
      error.value = refusalMessage(err, "Failed to update email settings");
      throw err;
    } finally {
      loading.value = false;
    }
  }

  /**
   * Send a test message, with the settings in force, to the signed-in
   * administrator's own address. Resolves when the provider accepts it; a
   * refusal or an unknown outcome rejects, with its text in `error`.
   */
  async function sendTestEmail(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
      await getRealmClient().sendTestEmail(Empty.create());
    } catch (err) {
      error.value = refusalMessage(err, "Failed to send the test email");
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Localization ──

  async function fetchLocalizationSettings() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getLocalizationSettings(
        Empty.create(),
      );
      localizationSettings.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load localization";
    } finally {
      loading.value = false;
    }
  }

  async function updateLocalizationSettings(settings: LocalizationSettings) {
    loading.value = true;
    error.value = null;
    try {
      const { response } =
        await getRealmClient().updateLocalizationSettings(settings);
      localizationSettings.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update localization";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function fetchTranslationOverrides(locale: string, search = "") {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().listTranslationOverrides({
        locale,
        search,
      });
      translationOverrides.value = response.overrides;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load overrides";
    } finally {
      loading.value = false;
    }
  }

  async function setTranslationOverride(
    locale: string,
    key: string,
    overrideValue: string,
  ) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().setTranslationOverride({
        locale,
        key,
        overrideValue,
      });
      const idx = translationOverrides.value.findIndex(
        (o) => o.key === key && o.locale === locale,
      );
      if (idx !== -1) translationOverrides.value[idx] = response;
      else translationOverrides.value.push(response);
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to set override";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function deleteTranslationOverride(locale: string, key: string) {
    loading.value = true;
    error.value = null;
    try {
      await getRealmClient().deleteTranslationOverride({ locale, key });
      translationOverrides.value = translationOverrides.value.filter(
        (o) => !(o.key === key && o.locale === locale),
      );
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to delete override";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Import / Export ──

  async function exportRealm(opts: {
    includeUsers: boolean;
    includeClients: boolean;
    includeRoles: boolean;
    includeGroups: boolean;
  }): Promise<ExportRealmResponse> {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().exportRealm(opts);
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to export";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function importRealm(opts: {
    data: string;
    conflictStrategy: ImportConflictStrategy;
    includeUsers: boolean;
    includeClients: boolean;
    includeRoles: boolean;
    includeGroups: boolean;
  }): Promise<ImportRealmResponse> {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().importRealm(opts);
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to import";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function previewImport(opts: {
    data: string;
    conflictStrategy: ImportConflictStrategy;
    includeUsers: boolean;
    includeClients: boolean;
    includeRoles: boolean;
    includeGroups: boolean;
  }): Promise<ImportPreviewResponse> {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().previewImport(opts);
      return response;
    } catch (err) {
      error.value = err instanceof Error ? err.message : "Failed to preview";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  // ── Sessions & Tokens ──

  async function fetchSessionConfig() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getSessionConfig(
        Empty.create(),
      );
      sessionConfig.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load session config";
    } finally {
      loading.value = false;
    }
  }

  async function updateSessionConfig(config: SessionConfig) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().updateSessionConfig(config);
      sessionConfig.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update session config";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  async function fetchTokenConfig() {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().getTokenConfig(
        Empty.create(),
      );
      tokenConfig.value = response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to load token config";
    } finally {
      loading.value = false;
    }
  }

  async function updateTokenConfig(config: TokenConfig) {
    loading.value = true;
    error.value = null;
    try {
      const { response } = await getRealmClient().updateTokenConfig(config);
      tokenConfig.value = response;
      return response;
    } catch (err) {
      error.value =
        err instanceof Error ? err.message : "Failed to update token config";
      throw err;
    } finally {
      loading.value = false;
    }
  }

  return {
    realm,
    loginSettings,
    loginChangeUnanswered,
    loginSettingsUnread,
    sessionConfig,
    tokenConfig,
    features,
    keys,
    keyProviders,
    passwordPolicy,
    bruteForceConfig,
    securityHeaders,
    loading,
    error,
    fetchRealm,
    updateRealm,
    addresses,
    fetchAddresses,
    updateAddresses,
    cookieScope,
    fetchCookieScope,
    updateCookieScope,
    fetchFeatures,
    setFeature,
    fetchLoginSettings,
    updateLoginSettings,
    fetchKeys,
    fetchKeyProviders,
    addKeyProvider,
    deleteKeyProvider,
    fetchPasswordPolicy,
    updatePasswordPolicy,
    fetchBruteForceConfig,
    updateBruteForceConfig,
    fetchSecurityHeaders,
    updateSecurityHeaders,
    fetchSessionConfig,
    updateSessionConfig,
    fetchTokenConfig,
    updateTokenConfig,
    emailSettings,
    localizationSettings,
    translationOverrides,
    fetchEmailSettings,
    updateEmailSettings,
    sendTestEmail,
    fetchLocalizationSettings,
    updateLocalizationSettings,
    fetchTranslationOverrides,
    setTranslationOverride,
    deleteTranslationOverride,
    exportRealm,
    importRealm,
    previewImport,
  };
});
