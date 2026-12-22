import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { createMemoryHistory, createRouter } from "vue-router";
import { h, markRaw, type Component } from "vue";
import { PasswordPolicyRuleType } from "@structured-id/proto/sid/v1/admin/security";

// Hoisted mocks — settings uses 4 different gRPC clients
const realmMocks = vi.hoisted(() => ({
  getRealm: vi.fn().mockResolvedValue({
    response: {
      realmName: "master",
      displayName: "Master Realm",
      enabled: true,
      userManagedAccess: false,
    },
  }),
  updateRealm: vi.fn().mockResolvedValue({ response: {} }),
  getInstallationAddresses: vi.fn().mockResolvedValue({
    response: {
      publicUrl: "https://sid.example.com/",
      publicUrlOverridden: false,
      consoleUrl: "https://sid.example.com/admin/",
    },
  }),
  updateInstallationAddresses: vi.fn(),
  // SessionCookieDomain: THIS_HOST 1, ALL_SUBDOMAINS 2, SELECTED_SUBDOMAINS 3.
  getSessionCookieScope: vi.fn().mockResolvedValue({
    response: {
      domain: 1,
      baseDomain: "sid.example.com",
      subdomains: [],
      subdomainPattern: "",
      revision: 0n,
    },
  }),
  updateSessionCookieScope: vi.fn(),
  getLoginSettings: vi.fn().mockResolvedValue({
    response: {
      registrationEnabled: true,
      forgotPasswordEnabled: true,
      emailVerificationRequired: false,
      rememberMeEnabled: true,
      loginWithEmail: true,
      identityFirstEnabled: false,
      defaultRoles: [],
      defaultGroups: [],
      requiredActions: [],
      allowPersonalProfiles: false,
      allowForeignCorporateProfiles: false,
      admittedSourceOrganizations: [],
      revision: 0n,
    },
  }),
  updateLoginSettings: vi.fn().mockResolvedValue({
    response: {
      defaultRoles: [],
      defaultGroups: [],
      requiredActions: [],
      allowPersonalProfiles: false,
      allowForeignCorporateProfiles: false,
      admittedSourceOrganizations: [],
      revision: 1n,
    },
  }),
  getEmailSettings: vi.fn().mockResolvedValue({ response: {} }),
  updateEmailSettings: vi.fn().mockResolvedValue({ response: {} }),
  testEmailConnection: vi.fn().mockResolvedValue({ response: {} }),
  getLocalizationSettings: vi.fn().mockResolvedValue({
    response: { defaultLocale: "en", supportedLocales: ["en"] },
  }),
  updateLocalizationSettings: vi.fn().mockResolvedValue({ response: {} }),
  listTranslationOverrides: vi.fn().mockResolvedValue({
    response: { overrides: [] },
  }),
  setTranslationOverride: vi.fn().mockResolvedValue({ response: {} }),
  deleteTranslationOverride: vi.fn().mockResolvedValue({ response: {} }),
  exportRealm: vi.fn(),
  importRealm: vi.fn(),
  previewImport: vi.fn(),
  getSessionConfig: vi.fn().mockResolvedValue({
    response: {
      sessionIdleTimeout: 1800,
      sessionMaxLifetime: 36000,
      ssoSessionIdleTimeout: 1800,
      ssoSessionMaxLifetime: 36000,
    },
  }),
  updateSessionConfig: vi.fn().mockResolvedValue({ response: {} }),
  getTokenConfig: vi.fn().mockResolvedValue({
    response: {
      accessTokenLifetime: 300,
      refreshTokenLifetime: 1800,
      idTokenLifetime: 300,
    },
  }),
  updateTokenConfig: vi.fn().mockResolvedValue({ response: {} }),
}));

const featureMocks = vi.hoisted(() => ({
  listFeatures: vi.fn().mockResolvedValue({
    response: { features: [] },
  }),
  setFeature: vi.fn().mockResolvedValue({ response: {} }),
}));

const keyMocks = vi.hoisted(() => ({
  listKeys: vi.fn().mockResolvedValue({ response: { keys: [] } }),
  listKeyProviders: vi.fn().mockResolvedValue({
    response: { providers: [] },
  }),
  addKeyProvider: vi.fn(),
  deleteKeyProvider: vi.fn(),
}));

// Hoisted above the imports, so the enums come in through a dynamic import.
const securityMocks = await vi.hoisted(async () => {
  const { BruteForceLockoutMode, PasswordPolicyRuleType } =
    await import("@structured-id/proto/sid/v1/admin/security");
  return {
    getPasswordPolicy: vi.fn().mockResolvedValue({
      response: {
        rules: [
          { type: PasswordPolicyRuleType.MIN_LENGTH, value: 8, pattern: "" },
          { type: PasswordPolicyRuleType.UPPERCASE, value: 1, pattern: "" },
        ],
      },
    }),
    updatePasswordPolicy: vi.fn().mockResolvedValue({ response: {} }),
    getBruteForceConfig: vi.fn().mockResolvedValue({
      response: {
        enabled: true,
        mode: BruteForceLockoutMode.TEMPORARY,
        maxLoginFailures: 5,
        lockoutDurationSeconds: 300,
        maxLockoutDurationSeconds: 3600,
        failureResetSeconds: 900,
        quickLoginCheckMs: 1000,
      },
    }),
    updateBruteForceConfig: vi.fn().mockResolvedValue({ response: {} }),
    getSecurityHeaders: vi.fn().mockResolvedValue({
      response: {
        xFrameOptions: "SAMEORIGIN",
        contentSecurityPolicy: "",
        strictTransportSecurity: "max-age=31536000",
      },
    }),
    updateSecurityHeaders: vi.fn().mockResolvedValue({ response: {} }),
  };
});

// A refusal the server answered carries its reason; a lost reply has none.
const uiCoreMocks = vi.hoisted(() => ({
  rpcRefusal: vi.fn(
    (_err: unknown): { reason: string; reasonCode: number } | null => null,
  ),
}));

vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
  refusalMessage: (_err: unknown, fallback: string) => fallback,
  rpcRefusal: uiCoreMocks.rpcRefusal,
}));

vi.mock("@structured-id/proto/google/protobuf/empty", () => ({
  Empty: { create: () => ({}) },
}));

vi.mock("@structured-id/proto/sid/v1/admin/settings.client", () => ({
  RealmServiceClient: class {
    getRealm = realmMocks.getRealm;
    updateRealm = realmMocks.updateRealm;
    getInstallationAddresses = realmMocks.getInstallationAddresses;
    updateInstallationAddresses = realmMocks.updateInstallationAddresses;
    getSessionCookieScope = realmMocks.getSessionCookieScope;
    updateSessionCookieScope = realmMocks.updateSessionCookieScope;
    getLoginSettings = realmMocks.getLoginSettings;
    updateLoginSettings = realmMocks.updateLoginSettings;
    getEmailSettings = realmMocks.getEmailSettings;
    updateEmailSettings = realmMocks.updateEmailSettings;
    testEmailConnection = realmMocks.testEmailConnection;
    getLocalizationSettings = realmMocks.getLocalizationSettings;
    updateLocalizationSettings = realmMocks.updateLocalizationSettings;
    listTranslationOverrides = realmMocks.listTranslationOverrides;
    setTranslationOverride = realmMocks.setTranslationOverride;
    deleteTranslationOverride = realmMocks.deleteTranslationOverride;
    exportRealm = realmMocks.exportRealm;
    importRealm = realmMocks.importRealm;
    previewImport = realmMocks.previewImport;
    getSessionConfig = realmMocks.getSessionConfig;
    updateSessionConfig = realmMocks.updateSessionConfig;
    getTokenConfig = realmMocks.getTokenConfig;
    updateTokenConfig = realmMocks.updateTokenConfig;
  },
  FeatureServiceClient: class {
    listFeatures = featureMocks.listFeatures;
    setFeature = featureMocks.setFeature;
  },
}));

vi.mock("@structured-id/proto/sid/v1/admin/keys.client", () => ({
  KeyServiceClient: class {
    listKeys = keyMocks.listKeys;
    listKeyProviders = keyMocks.listKeyProviders;
    addKeyProvider = keyMocks.addKeyProvider;
    deleteKeyProvider = keyMocks.deleteKeyProvider;
  },
}));

vi.mock("@structured-id/proto/sid/v1/admin/security.client", () => ({
  SecurityServiceClient: class {
    getPasswordPolicy = securityMocks.getPasswordPolicy;
    updatePasswordPolicy = securityMocks.updatePasswordPolicy;
    getBruteForceConfig = securityMocks.getBruteForceConfig;
    updateBruteForceConfig = securityMocks.updateBruteForceConfig;
    getSecurityHeaders = securityMocks.getSecurityHeaders;
    updateSecurityHeaders = securityMocks.updateSecurityHeaders;
  },
}));

// The Organization section reads the site summary.
const siteMocks = vi.hoisted(() => ({
  getSiteInfo: vi.fn().mockResolvedValue({
    response: {
      siteName: "Example site",
      version: "1.2.3",
      primaryDomain: "id.sid.example.com",
      adminContact: "",
      edition: "CE",
      organizationId: { value: new Uint8Array(16) },
      stats: {
        totalUsers: 1n,
        activeSessions: 0n,
        applicationsCount: 0n,
        externalUsers: 0n,
      },
    },
  }),
  updateSiteName: vi.fn(),
}));

vi.mock("@structured-id/proto/sid/v1/admin/organizations.client", () => ({
  SiteServiceClient: class {
    getSiteInfo = siteMocks.getSiteInfo;
    updateSiteName = siteMocks.updateSiteName;
  },
}));

// The Login section reads the federation site its admission is about.
const federationMocks = vi.hoisted(() => ({
  getFederationSite: vi.fn().mockResolvedValue({ response: {} }),
  signSiteAdmission: vi.fn(),
}));

vi.mock("@structured-id/proto/sid/v1/federation/site.client", () => ({
  FederationSiteServiceClient: class {
    getFederationSite = federationMocks.getFederationSite;
    signSiteAdmission = federationMocks.signSiteAdmission;
  },
}));

vi.mock("quasar", () => ({
  copyToClipboard: vi.fn(),
  useQuasar: () => ({ notify: vi.fn() }),
}));

import SettingsPage from "./SettingsPage.vue";
import AdmissionComparison from "#admin/components/AdmissionComparison.vue";
import { AdmissionComparisonReason } from "@structured-id/proto/sid/v1/admin/settings";
import { useSettingsStore } from "#admin/stores/settings";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";
import { OrgId, formatUuid } from "@structured-id/ids";

/** A router for the address the settings page is shown at. */
function settingsRouter() {
  return createRouter({
    history: createMemoryHistory(),
    // Every address matches, the initial one included.
    routes: [{ path: "/:address(.*)*", component: { render: () => null } }],
  });
}

function mountPage(
  pinia = createPinia(),
  props: {
    section?: string;
    organizationKind?: string;
    loginSections?: Component[];
  } = {},
  router = settingsRouter(),
) {
  return mount(SettingsPage, {
    props,
    global: {
      plugins: [pinia, router],
      stubs: quasarStubs,
    },
  });
}

const ACME = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d01";
const GLOBEX = "0192f3a4-7c1e-7b2a-9d4e-3f5a6b7c8d02";

/** `text` as the organization reference an answer carries. */
function org(text: string) {
  return OrgId.parse(text).toWire();
}

/** Login settings as the installation answers them, with `fields` set. */
function loginSettings(fields: Record<string, unknown> = {}) {
  return {
    defaultRoles: [],
    defaultGroups: [],
    requiredActions: [],
    allowPersonalProfiles: false,
    allowForeignCorporateProfiles: false,
    admittedSourceOrganizations: [],
    revision: 0n,
    ...fields,
  };
}

/** A sent call: thenable like the transport's, showing the headers it went with. */
function sentCall<T>(
  answer: Promise<T>,
  requestHeaders: Record<string, string>,
) {
  answer.catch(() => undefined);
  return Object.assign(answer, { requestHeaders });
}

/** The control `testId` names given `value`, as the administrator does. */
async function emitValue(
  wrapper: ReturnType<typeof mountPage>,
  testId: string,
  value: unknown,
) {
  const control = wrapper.findComponent(
    `[data-test="${testId}"]`,
  ) as VueWrapper;
  control.vm.$emit("update:modelValue", value);
  await flushPromises();
}

/** The organization IDs the source list shows, in order. */
function sourceIds(wrapper: ReturnType<typeof mountPage>) {
  return wrapper.findAll('[data-test="source-id"]').map((s) => s.text());
}

/** The login settings change the page sent with its last save. */
async function saveLogin(wrapper: ReturnType<typeof mountPage>) {
  await wrapper.get('[data-test="save-login"]').trigger("click");
  await flushPromises();
  return realmMocks.updateLoginSettings.mock.lastCall?.[0];
}

describe("SettingsPage", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  it("renders the page heading", async () => {
    const wrapper = mountPage();
    await flushPromises();
    expect(wrapper.text()).toContain("Settings");
  });

  it("fetches all settings on mount", async () => {
    mountPage();
    await flushPromises();
    expect(realmMocks.getRealm).toHaveBeenCalledOnce();
    expect(featureMocks.listFeatures).toHaveBeenCalledOnce();
    expect(realmMocks.getLoginSettings).toHaveBeenCalledOnce();
    expect(keyMocks.listKeys).toHaveBeenCalledOnce();
    expect(securityMocks.getPasswordPolicy).toHaveBeenCalledOnce();
    expect(securityMocks.getBruteForceConfig).toHaveBeenCalledOnce();
  });

  // The site summary is a section of Settings: it shows the installation's
  // organization and the kind the composition names for it.
  it("shows the site summary in its Organization section", async () => {
    const wrapper = mountPage(createPinia(), {
      section: "organization",
      organizationKind: "Community",
    });
    await flushPromises();
    expect(siteMocks.getSiteInfo).toHaveBeenCalledOnce();
    // Opened directly, the section asks for its summary and nothing else:
    // no other setting is read, so none can fail over it.
    expect(realmMocks.getRealm).not.toHaveBeenCalled();
    expect(realmMocks.getInstallationAddresses).not.toHaveBeenCalled();
    expect(keyMocks.listKeys).not.toHaveBeenCalled();
    expect(securityMocks.getPasswordPolicy).not.toHaveBeenCalled();
    expect(useSettingsStore().error).toBeNull();
    // Going on to another section reads the settings, once.
    (wrapper.vm as unknown as { tab: string }).tab = "general";
    await flushPromises();
    expect(realmMocks.getRealm).toHaveBeenCalledOnce();
    expect(keyMocks.listKeys).toHaveBeenCalledOnce();
    (wrapper.vm as unknown as { tab: string }).tab = "keys";
    await flushPromises();
    expect(realmMocks.getRealm).toHaveBeenCalledOnce();
    const summary = wrapper.get('[data-test="site-summary"]');
    expect(summary.get('[data-test="site-name"]').text()).toBe("Example site");
    expect(summary.get('[data-test="organization-domain"]').text()).toBe(
      "id.sid.example.com",
    );
    expect(summary.get('[data-test="organization-kind"]').text()).toBe(
      "Community",
    );
  });

  // A setting that fails after the administrator moved on to Organization
  // is not shown over the summary that was read: the settings' progress and
  // error belong to the sections that show the settings, and are there
  // again when one of them is opened.
  it("keeps a late settings failure off the Organization section", async () => {
    let failRealm: (reason: Error) => void = () => {};
    realmMocks.getRealm.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRealm = reject;
      }),
    );
    const wrapper = mountPage(createPinia(), { organizationKind: "Community" });
    await flushPromises();
    const vm = wrapper.vm as unknown as { tab: string };

    vm.tab = "organization";
    await flushPromises();
    failRealm(new Error("Auth required"));
    await flushPromises();

    expect(useSettingsStore().error).toBeTruthy();
    expect(wrapper.find('[data-test="settings-error"]').exists()).toBe(false);
    expect(wrapper.find('[data-test="settings-progress"]').exists()).toBe(
      false,
    );
    expect(wrapper.get('[data-test="site-name"]').text()).toBe("Example site");

    vm.tab = "general";
    await flushPromises();
    expect(wrapper.get('[data-test="settings-error"]').text()).toContain(
      "Auth required",
    );
  });

  // A composing application's own login setting is shown in the Login
  // section, after the console's login settings; the console adds none.
  it("shows the application's own login sections in Login", async () => {
    const own = { render: () => h("div", { "data-test": "own-setting" }) };
    const extended = mountPage(createPinia(), {
      section: "login",
      loginSections: [markRaw(own)],
    });
    await flushPromises();
    expect(extended.findAll('[data-test="own-setting"]')).toHaveLength(1);
    const plain = mountPage(createPinia(), { section: "login" });
    await flushPromises();
    expect(plain.find('[data-test="login-extension"]').exists()).toBe(false);
  });

  // Login offers the site's signed admission in every console, CE and EE:
  // without it a receiving installation's administrator has nothing to hand
  // to the organization whose Corporate Profiles are to sign in here.
  it("offers the site's admission in Login", async () => {
    const wrapper = mountPage(createPinia(), { section: "login" });
    await flushPromises();
    expect(wrapper.find('[data-test="site-admission"]').exists()).toBe(true);
    expect(federationMocks.getFederationSite).toHaveBeenCalledOnce();
  });

  // The route names the section to open; a name the page does not have
  // opens General.
  it("opens the section the route names", async () => {
    const named = mountPage(createPinia(), { section: "organization" });
    await flushPromises();
    expect((named.vm as unknown as { tab: string }).tab).toBe("organization");
    const unknown = mountPage(createPinia(), { section: "nowhere" });
    await flushPromises();
    expect((unknown.vm as unknown as { tab: string }).tab).toBe("general");
    await unknown.setProps({ section: "organization" });
    expect((unknown.vm as unknown as { tab: string }).tab).toBe("organization");
  });

  // The open section is named in the address: after the Organization entry
  // opened its section and the administrator chose another one, the entry
  // leads to an address that differs from the current one, so it opens the
  // summary again. Bug prevented: the address kept naming Organization, the
  // entry navigated to the same address, and nothing reopened the section.
  it("names the chosen section in the address", async () => {
    const router = settingsRouter();
    await router.push("/settings?tab=organization&other=kept");
    const wrapper = mountPage(
      createPinia(),
      { section: "organization" },
      router,
    );
    await flushPromises();
    const vm = wrapper.vm as unknown as { tab: string };

    vm.tab = "general";
    await flushPromises();
    expect(router.currentRoute.value.query).toEqual({
      tab: "general",
      other: "kept",
    });

    // The route hands the page the section its address names.
    await wrapper.setProps({ section: "general" });

    // The entry's address now differs, and the section it names is opened.
    await router.push("/settings?tab=organization");
    await wrapper.setProps({ section: "organization" });
    await flushPromises();
    expect(vm.tab).toBe("organization");
    expect(router.currentRoute.value.query.tab).toBe("organization");
  });

  // An address that names no section opens General, also when the page is
  // already shown (the Settings entry, or going back): the address decides,
  // and is not rewritten to say what it already means. Bug prevented: the
  // Organization section stayed open at the plain Settings address, where a
  // fresh load shows General, and the other settings were never read.
  it("opens General when the address stops naming a section", async () => {
    const router = settingsRouter();
    await router.push("/settings?tab=organization");
    const wrapper = mountPage(
      createPinia(),
      { section: "organization" },
      router,
    );
    await flushPromises();
    expect(realmMocks.getRealm).not.toHaveBeenCalled();

    await router.push("/settings");
    await wrapper.setProps({ section: undefined });
    await flushPromises();
    expect((wrapper.vm as unknown as { tab: string }).tab).toBe("general");
    expect(realmMocks.getRealm).toHaveBeenCalledOnce();
    expect(router.currentRoute.value.query).toEqual({});
  });

  // Opening Settings without a section names none: the address is left as
  // it was entered.
  it("leaves the address alone until a section is chosen", async () => {
    const router = settingsRouter();
    await router.push("/settings");
    mountPage(createPinia(), {}, router);
    await flushPromises();
    expect(router.currentRoute.value.query).toEqual({});
  });

  it("renders all 10 tab labels", async () => {
    const wrapper = mountPage();
    await flushPromises();
    const tabNames = [
      "General",
      "Organization",
      "Login",
      "Email",
      "Branding",
      "Localization",
      "Keys",
      "Security",
      "Sessions & Tokens",
      "Import / Export",
    ];
    for (const tab of tabNames) {
      expect(wrapper.text()).toContain(tab);
    }
  });

  it("renders General tab content by default", async () => {
    const wrapper = mountPage();
    await flushPromises();
    expect(wrapper.text()).toContain("Realm Settings");
    expect(wrapper.text()).toContain("Features");
  });

  it("populates store with realm data", async () => {
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    expect(store.realm).not.toBeNull();
    expect(store.realm?.realmName).toBe("master");
  });

  it("shows error banner when fetch fails", async () => {
    realmMocks.getRealm.mockRejectedValueOnce(new Error("Auth required"));
    const wrapper = mountPage();
    await flushPromises();
    const store = useSettingsStore();
    expect(store.error).toBeTruthy();
    expect(wrapper.find(".q-banner").exists()).toBe(true);
  });

  it("fetches session and token config on mount", async () => {
    mountPage();
    await flushPromises();
    expect(realmMocks.getSessionConfig).toHaveBeenCalledOnce();
    expect(realmMocks.getTokenConfig).toHaveBeenCalledOnce();
  });

  it("populates password policy from security client", async () => {
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    expect(store.passwordPolicy).not.toBeNull();
    expect(store.passwordPolicy?.rules[0]).toEqual({
      type: PasswordPolicyRuleType.MIN_LENGTH,
      value: 8,
      pattern: "",
    });
  });

  it("store.updateRealm calls gRPC", async () => {
    realmMocks.updateRealm.mockResolvedValue({
      response: {
        realmName: "master",
        displayName: "Updated Realm",
        enabled: true,
        userManagedAccess: false,
      },
    });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();

    await store.updateRealm({ displayName: "Updated Realm" });
    expect(realmMocks.updateRealm).toHaveBeenCalledOnce();
    expect(store.realm?.displayName).toBe("Updated Realm");
  });

  // The addresses load with the page; the installation's own URL is shown
  // as no override, and an emptied console address is sent as the empty
  // string that restores /admin/, not left out.
  it("loads the addresses and sends an emptied console address", async () => {
    realmMocks.updateInstallationAddresses.mockResolvedValue({
      response: {
        publicUrl: "https://sid.example.com/",
        publicUrlOverridden: false,
        consoleUrl: "https://sid.example.com/admin/",
      },
    });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    expect(store.addresses?.consoleUrl).toBe("https://sid.example.com/admin/");

    await store.updateAddresses({ publicUrl: "", consoleUrl: "" });
    expect(realmMocks.updateInstallationAddresses).toHaveBeenCalledWith({
      publicUrl: "",
      consoleUrl: "",
    });
  });

  // Empty fields restore the defaults, so saving before the addresses were
  // read would wipe a public URL override and move the console back to
  // /admin/. Bug prevented: Save stayed live after the read failed and sent
  // the empty form.
  it("does not save addresses it has not read", async () => {
    realmMocks.getInstallationAddresses.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    const wrapper = mountPage();
    await flushPromises();
    expect(useSettingsStore().addresses).toBeNull();

    const save = wrapper.find('[data-test="save-addresses"]');
    expect(save.exists()).toBe(true);
    await save.trigger("click");
    await flushPromises();
    expect(realmMocks.updateInstallationAddresses).not.toHaveBeenCalled();
  });

  // Returning to Settings shows the addresses the store already holds while
  // they refresh. Bug prevented: the new form started empty until the
  // refresh answered, so a Save meanwhile wiped the override and moved the
  // console back to /admin/.
  it("fills the address form from addresses already read", async () => {
    const pinia = createPinia();
    realmMocks.getInstallationAddresses.mockResolvedValueOnce({
      response: {
        publicUrl: "https://proxy.example.com/",
        publicUrlOverridden: true,
        consoleUrl: "https://sid.example.com/console/",
      },
    });
    mountPage(pinia).unmount();
    await flushPromises();

    realmMocks.getInstallationAddresses.mockReturnValueOnce(
      new Promise(() => {}),
    );
    realmMocks.updateInstallationAddresses.mockResolvedValueOnce({
      response: {
        publicUrl: "https://proxy.example.com/",
        publicUrlOverridden: true,
        consoleUrl: "https://sid.example.com/console/",
      },
    });
    const wrapper = mountPage(pinia);
    await flushPromises();
    await wrapper.find('[data-test="save-addresses"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateInstallationAddresses).toHaveBeenCalledWith({
      publicUrl: "https://proxy.example.com/",
      consoleUrl: "https://sid.example.com/console/",
    });
  });

  /** The session scope the installation answers, read or saved. */
  function scope(
    domain: number,
    subdomains: string[] = [],
    subdomainPattern = "",
  ) {
    return {
      response: {
        domain,
        baseDomain: "sid.example.com",
        subdomains,
        subdomainPattern,
        revision: 1n,
      },
    };
  }

  // The session domain loads with the page, with the base domain it derives
  // from, and a saved scope is the one the page shows when it is opened
  // again: a list of selected subdomains is sent as that list and no
  // expression. Bug prevented: a console with no control for the scope the
  // installation serves, or one that forgets the saved scope.
  it("saves a list of selected subdomains and shows it when reopened", async () => {
    const pinia = createPinia();
    realmMocks.getSessionCookieScope.mockResolvedValueOnce(
      scope(3, ["app.sid.example.com", "wiki.sid.example.com"]),
    );
    realmMocks.updateSessionCookieScope.mockResolvedValueOnce(
      scope(3, ["app.sid.example.com", "wiki.sid.example.com"]),
    );
    const wrapper = mountPage(pinia);
    await flushPromises();
    expect(wrapper.find('[data-test="session-base-domain"]').text()).toBe(
      "sid.example.com",
    );

    await wrapper.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateSessionCookieScope).toHaveBeenCalledWith({
      domain: 3,
      subdomains: ["app.sid.example.com", "wiki.sid.example.com"],
      subdomainPattern: "",
    });
    wrapper.unmount();

    // Reopened while the refresh is still on its way: the saved scope is
    // what the form holds and what a save sends.
    realmMocks.getSessionCookieScope.mockReturnValueOnce(new Promise(() => {}));
    realmMocks.updateSessionCookieScope.mockResolvedValueOnce(
      scope(3, ["app.sid.example.com", "wiki.sid.example.com"]),
    );
    const reopened = mountPage(pinia);
    await flushPromises();
    await reopened.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateSessionCookieScope).toHaveBeenLastCalledWith({
      domain: 3,
      subdomains: ["app.sid.example.com", "wiki.sid.example.com"],
      subdomainPattern: "",
    });
  });

  // The other way to select subdomains: a stored expression is sent as the
  // expression, with no list beside it.
  it("saves an expression of selected subdomains", async () => {
    const pattern = "^[a-z]+\\.apps\\.sid\\.example\\.com$";
    realmMocks.getSessionCookieScope.mockResolvedValueOnce(
      scope(3, [], pattern),
    );
    realmMocks.updateSessionCookieScope.mockResolvedValueOnce(
      scope(3, [], pattern),
    );
    const wrapper = mountPage();
    await flushPromises();
    await wrapper.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateSessionCookieScope).toHaveBeenCalledWith({
      domain: 3,
      subdomains: [],
      subdomainPattern: pattern,
    });
  });

  // A scope that selects no subdomains sends none: all subdomains is the
  // scope alone.
  it("saves all subdomains without a selection", async () => {
    realmMocks.getSessionCookieScope.mockResolvedValueOnce(scope(2));
    realmMocks.updateSessionCookieScope.mockResolvedValueOnce(scope(2));
    const wrapper = mountPage();
    await flushPromises();
    await wrapper.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateSessionCookieScope).toHaveBeenCalledWith({
      domain: 2,
      subdomains: [],
      subdomainPattern: "",
    });
  });

  // Saving before the scope was read would replace it with the form's
  // default, this domain only, and sign out the browsers that shared a wider
  // one.
  it("does not save a session domain it has not read", async () => {
    realmMocks.getSessionCookieScope.mockRejectedValueOnce(
      new Error("unavailable"),
    );
    const wrapper = mountPage();
    await flushPromises();
    expect(useSettingsStore().cookieScope).toBeNull();

    await wrapper.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    expect(realmMocks.updateSessionCookieScope).not.toHaveBeenCalled();
  });

  // A scope the installation refuses stays in the form, and the stored scope
  // is not replaced by what was refused.
  it("keeps the stored scope when the installation refuses a change", async () => {
    realmMocks.getSessionCookieScope.mockResolvedValueOnce(scope(2));
    realmMocks.updateSessionCookieScope.mockRejectedValueOnce(
      new Error("refused"),
    );
    const wrapper = mountPage();
    await flushPromises();
    await wrapper.find('[data-test="save-session-scope"]').trigger("click");
    await flushPromises();
    const store = useSettingsStore();
    expect(store.cookieScope?.domain).toBe(2);
    expect(store.error).toBe("Failed to update the session domain");
  });

  /** Stored Microsoft 365 mail settings, as the installation reads them back. */
  async function m365Settings() {
    const { SmtpAuthType, SmtpEncryptionType, XOAuth2ProviderType } =
      await import("@structured-id/proto/sid/v1/admin/settings");
    return {
      SmtpAuthType,
      XOAuth2ProviderType,
      response: {
        smtpHost: "smtp.office365.com",
        smtpPort: 587,
        fromAddress: "noreply@sid.example.com",
        fromDisplayName: "",
        replyTo: "",
        encryption: SmtpEncryptionType.STARTTLS,
        authType: SmtpAuthType.XOAUTH2,
        username: "",
        password: "",
        xoauth2Provider: XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_M365,
        xoauth2TenantId: "tenant",
        xoauth2ClientId: "client",
        xoauth2ClientSecret: "",
        xoauth2ServiceAccountKey: "",
        xoauth2TokenEndpoint: "https://login.sid.example.com/token",
      },
    };
  }

  /** Choose `value` in the select `testId` names, as the administrator does. */
  async function choose(
    wrapper: ReturnType<typeof mountPage>,
    testId: string,
    value: number,
  ) {
    const select = wrapper.findComponent(
      `[data-test="${testId}"]`,
    ) as VueWrapper;
    select.vm.$emit("update:modelValue", value);
    await flushPromises();
  }

  /** The email settings the page sent with its last save. */
  async function saveEmail(wrapper: ReturnType<typeof mountPage>) {
    await wrapper.get('[data-test="save-email"]').trigger("click");
    await flushPromises();
    return realmMocks.updateEmailSettings.mock.lastCall?.[0];
  }

  // A save without a switch sends the stored settings as they were read:
  // loading them clears nothing the administrator did not change.
  it("saves the stored mail settings as read", async () => {
    const stored = await m365Settings();
    realmMocks.getEmailSettings.mockResolvedValueOnce({
      response: stored.response,
    });
    const wrapper = mountPage(createPinia(), { section: "email" });
    await flushPromises();
    const sent = await saveEmail(wrapper);
    expect(sent).toMatchObject({
      xoauth2Provider: stored.response.xoauth2Provider,
      xoauth2TenantId: "tenant",
      xoauth2ClientId: "client",
      xoauth2TokenEndpoint: "https://login.sid.example.com/token",
    });
  });

  // Switching the provider is another account: the former one's tenant,
  // client, endpoint override and any secret typed for it are cleared, so
  // none of them reaches the new provider as if it had been given. Bug
  // prevented: the Microsoft 365 endpoint and secret were sent for Google.
  it("clears the former provider's values when the provider is switched", async () => {
    const stored = await m365Settings();
    realmMocks.getEmailSettings.mockResolvedValueOnce({
      response: stored.response,
    });
    const wrapper = mountPage(createPinia(), { section: "email" });
    await flushPromises();
    const form = (
      wrapper.vm as unknown as {
        emailForm: { xoauth2ClientSecret: string; password: string };
      }
    ).emailForm;
    form.xoauth2ClientSecret = "typed-m365-secret";
    await choose(
      wrapper,
      "email-xoauth2-provider",
      stored.XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_GOOGLE,
    );
    const sent = await saveEmail(wrapper);
    expect(sent).toMatchObject({
      xoauth2Provider: stored.XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_GOOGLE,
      xoauth2TenantId: "",
      xoauth2ClientId: "",
      xoauth2ClientSecret: "",
      xoauth2ServiceAccountKey: "",
      xoauth2TokenEndpoint: "",
    });
  });

  // Switching the authentication clears what the former one used: a
  // password typed for username-and-password does not go to XOAUTH2, and
  // the XOAUTH2 values do not stay behind a switch to a password.
  it("clears the former authentication's values when it is switched", async () => {
    const stored = await m365Settings();
    realmMocks.getEmailSettings.mockResolvedValueOnce({
      response: stored.response,
    });
    const wrapper = mountPage(createPinia(), { section: "email" });
    await flushPromises();
    await choose(
      wrapper,
      "email-auth-type",
      stored.SmtpAuthType.USERNAME_PASSWORD,
    );
    const form = (
      wrapper.vm as unknown as {
        emailForm: { username: string; password: string };
      }
    ).emailForm;
    form.username = "smtp@sid.example.com";
    form.password = "typed-password";
    let sent = await saveEmail(wrapper);
    expect(sent).toMatchObject({
      authType: stored.SmtpAuthType.USERNAME_PASSWORD,
      username: "smtp@sid.example.com",
      password: "typed-password",
      xoauth2TenantId: "",
      xoauth2ClientId: "",
      xoauth2TokenEndpoint: "",
    });

    await choose(wrapper, "email-auth-type", stored.SmtpAuthType.XOAUTH2);
    sent = await saveEmail(wrapper);
    expect(sent).toMatchObject({
      authType: stored.SmtpAuthType.XOAUTH2,
      username: "",
      password: "",
    });
  });

  it("store.setFeature calls gRPC", async () => {
    featureMocks.setFeature.mockResolvedValue({ response: {} });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();

    await store.setFeature("mfa", true);
    expect(featureMocks.setFeature).toHaveBeenCalledOnce();
  });

  // A login settings change names the revision it was decided on, so the
  // server refuses it over another administrator's later change. Bug
  // prevented: the change was sent without a revision and replaced settings
  // changed meanwhile.
  it("saves login settings at the revision they were read at", async () => {
    realmMocks.getLoginSettings.mockResolvedValueOnce({
      response: loginSettings({ revision: 7n }),
    });
    realmMocks.updateLoginSettings.mockResolvedValueOnce({
      response: loginSettings({ revision: 8n }),
    });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();

    await store.updateLoginSettings({
      defaultRoles: [],
      defaultGroups: [],
      requiredActions: [],
    });
    expect(realmMocks.updateLoginSettings).toHaveBeenCalledWith(
      expect.objectContaining({ expectedRevision: 7n }),
      expect.anything(),
    );
  });

  // A change whose reply was lost may have been made. Saving the same change
  // again sends the first attempt's operation key and period, so the server
  // answers with what it recorded instead of making it twice. Bug prevented:
  // a retry under a fresh key applied the change a second time, or was
  // refused as stale although the first attempt had succeeded.
  it("repeats a change whose reply was lost under its first operation key", async () => {
    const firstHeaders = {
      "idempotency-key": '"first"',
      "sid-operation-period": "3",
    };
    realmMocks.updateLoginSettings
      .mockReturnValueOnce(
        sentCall(Promise.reject(new Error("network down")), firstHeaders),
      )
      .mockReturnValueOnce(
        sentCall(
          Promise.resolve({ response: loginSettings({ revision: 1n }) }),
          {},
        ),
      );
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    const change = {
      defaultRoles: [],
      defaultGroups: [],
      requiredActions: [],
      allowPersonalProfiles: true,
    };

    await expect(store.updateLoginSettings(change)).rejects.toThrow();
    expect(store.loginChangeUnanswered).toBe(true);
    await store.updateLoginSettings(change);

    expect(realmMocks.updateLoginSettings.mock.calls[0][1]).toEqual({});
    expect(realmMocks.updateLoginSettings.mock.calls[1][1]).toEqual({
      meta: firstHeaders,
    });
    expect(store.loginChangeUnanswered).toBe(false);
  });

  // Only the same change is a repeat: a different decision is a new command
  // under a fresh key, and an answered refusal leaves nothing to repeat.
  it("names a different change, or one after an answered refusal, anew", async () => {
    realmMocks.updateLoginSettings
      .mockReturnValueOnce(
        sentCall(Promise.reject(new Error("network down")), {
          "idempotency-key": '"first"',
        }),
      )
      .mockReturnValueOnce(
        sentCall(Promise.reject(new Error("refused")), {
          "idempotency-key": '"second"',
        }),
      )
      .mockReturnValueOnce(
        sentCall(
          Promise.resolve({ response: loginSettings({ revision: 1n }) }),
          {},
        ),
      );
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    const base = { defaultRoles: [], defaultGroups: [], requiredActions: [] };

    await expect(
      store.updateLoginSettings({ ...base, allowPersonalProfiles: true }),
    ).rejects.toThrow();
    uiCoreMocks.rpcRefusal.mockReturnValueOnce({
      reason: "INVALID_FIELD_VALUE",
      reasonCode: 0,
    });
    await expect(
      store.updateLoginSettings({ ...base, allowPersonalProfiles: false }),
    ).rejects.toThrow();
    expect(store.loginChangeUnanswered).toBe(false);
    await store.updateLoginSettings({ ...base, allowPersonalProfiles: false });

    expect(realmMocks.updateLoginSettings.mock.calls[1][1]).toEqual({});
    expect(realmMocks.updateLoginSettings.mock.calls[2][1]).toEqual({});
  });

  // A change decided on settings another administrator has since changed is
  // refused; the console then shows the current settings to be reviewed
  // again. Bug prevented: the stale source list stayed in the form and the
  // next save restored an organization the other administrator removed.
  it("reloads the settings for a fresh review after a concurrent change", async () => {
    const { ErrorReason } =
      await import("@structured-id/proto/sid/v1/common/errors");
    realmMocks.getLoginSettings
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations: [
            { organization: org(ACME), name: "Acme" },
          ],
          revision: 4n,
        }),
      })
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations: [],
          revision: 5n,
        }),
      });
    realmMocks.updateLoginSettings.mockReturnValueOnce(
      sentCall(Promise.reject(new Error("aborted")), {}),
    );
    uiCoreMocks.rpcRefusal.mockReturnValueOnce({
      reason: "CONCURRENT_MODIFICATION",
      reasonCode: ErrorReason.CONCURRENT_MODIFICATION,
    });
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();
    expect(sourceIds(wrapper)).toEqual([ACME]);

    await emitValue(wrapper, "new-source-id", GLOBEX);
    await wrapper.get('[data-test="add-source"]').trigger("click");
    await saveLogin(wrapper);

    const store = useSettingsStore();
    expect(realmMocks.getLoginSettings).toHaveBeenCalledTimes(2);
    expect(store.loginSettings?.revision).toBe(5n);
    expect(store.error).toContain("Review the current settings");
    expect(sourceIds(wrapper)).toEqual([]);
    expect(store.loginChangeUnanswered).toBe(false);
  });

  // A repeat is answered with the result recorded when the change was first
  // made, which may be outdated. Bug prevented: after the first save of A
  // went through with its reply lost and another administrator removed A,
  // the repeat's recorded answer was shown as current and A reappeared.
  it("shows the current settings, not the recorded answer, after a repeat", async () => {
    realmMocks.getLoginSettings
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          revision: 0n,
        }),
      })
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations: [],
          revision: 2n,
        }),
      });
    realmMocks.updateLoginSettings
      .mockReturnValueOnce(
        sentCall(Promise.reject(new Error("network down")), {
          "idempotency-key": '"first"',
        }),
      )
      .mockReturnValueOnce(
        sentCall(
          Promise.resolve({
            response: loginSettings({
              allowForeignCorporateProfiles: true,
              admittedSourceOrganizations: [
                { organization: org(ACME), name: "" },
              ],
              revision: 1n,
            }),
          }),
          {},
        ),
      );
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();
    await emitValue(wrapper, "new-source-id", ACME);
    await wrapper.get('[data-test="add-source"]').trigger("click");

    await saveLogin(wrapper);
    expect(useSettingsStore().loginChangeUnanswered).toBe(true);
    await saveLogin(wrapper);

    const store = useSettingsStore();
    expect(realmMocks.updateLoginSettings.mock.calls[1][1]).toEqual({
      meta: { "idempotency-key": '"first"' },
    });
    expect(realmMocks.getLoginSettings).toHaveBeenCalledTimes(2);
    expect(store.loginSettings?.revision).toBe(2n);
    expect(sourceIds(wrapper)).toEqual([]);
    expect(store.loginChangeUnanswered).toBe(false);
  });

  // "Still running" and "outcome not yet known" are not refusals: the change
  // may still be made, so it keeps its key. Bug prevented: such an answer
  // dropped the key, and the next save went out as a new command, refused
  // as concurrent although the first one had succeeded.
  it.each(["OPERATION_IN_PROGRESS", "OPERATION_OUTCOME_UNKNOWN"] as const)(
    "keeps the operation key after %s",
    async (reason) => {
      const { ErrorReason } =
        await import("@structured-id/proto/sid/v1/common/errors");
      const firstHeaders = { "idempotency-key": '"first"' };
      realmMocks.updateLoginSettings
        .mockReturnValueOnce(
          sentCall(Promise.reject(new Error(reason)), firstHeaders),
        )
        .mockReturnValueOnce(
          sentCall(
            Promise.resolve({ response: loginSettings({ revision: 1n }) }),
            firstHeaders,
          ),
        );
      uiCoreMocks.rpcRefusal.mockReturnValueOnce({
        reason,
        reasonCode: ErrorReason[reason],
      });
      mountPage();
      await flushPromises();
      const store = useSettingsStore();
      const change = {
        defaultRoles: [],
        defaultGroups: [],
        requiredActions: [],
        allowPersonalProfiles: true,
      };

      await expect(store.updateLoginSettings(change)).rejects.toThrow();
      expect(store.loginChangeUnanswered).toBe(true);
      await store.updateLoginSettings(change);
      expect(realmMocks.updateLoginSettings.mock.calls[1][1]).toEqual({
        meta: firstHeaders,
      });
    },
  );

  // A change made whose recorded result is gone is settled: the current
  // settings are read and nothing is left to repeat.
  it("reads the current settings when a made change has no result left", async () => {
    const { ErrorReason } =
      await import("@structured-id/proto/sid/v1/common/errors");
    realmMocks.getLoginSettings
      .mockResolvedValueOnce({ response: loginSettings({ revision: 0n }) })
      .mockResolvedValueOnce({
        response: loginSettings({ allowPersonalProfiles: true, revision: 1n }),
      });
    realmMocks.updateLoginSettings.mockReturnValueOnce(
      sentCall(Promise.reject(new Error("gone")), {}),
    );
    uiCoreMocks.rpcRefusal.mockReturnValueOnce({
      reason: "OPERATION_RESULT_UNAVAILABLE",
      reasonCode: ErrorReason.OPERATION_RESULT_UNAVAILABLE,
    });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();

    await expect(
      store.updateLoginSettings({
        defaultRoles: [],
        defaultGroups: [],
        requiredActions: [],
        allowPersonalProfiles: true,
      }),
    ).rejects.toThrow();
    expect(store.loginChangeUnanswered).toBe(false);
    expect(store.loginSettings?.revision).toBe(1n);
    expect(store.error).toContain("earlier change was saved");
  });

  // An ordinary save takes its answer as current: no extra read.
  it("takes an ordinary save's answer without reading again", async () => {
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();
    await saveLogin(wrapper);
    expect(realmMocks.getLoginSettings).toHaveBeenCalledOnce();
    expect(useSettingsStore().loginSettings?.revision).toBe(1n);
  });

  // When reading the current settings after a concurrent change fails, the
  // form still shows the old ones. Bug prevented: the failed read was
  // swallowed and the page asked to review "the current settings" while
  // showing stale ones, which could then be saved.
  it("reports a failed read after a concurrent change and reads again before saving", async () => {
    const { ErrorReason } =
      await import("@structured-id/proto/sid/v1/common/errors");
    realmMocks.getLoginSettings
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations: [
            { organization: org(ACME), name: "Acme" },
          ],
          revision: 4n,
        }),
      })
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations: [],
          revision: 5n,
        }),
      });
    realmMocks.updateLoginSettings.mockReturnValueOnce(
      sentCall(Promise.reject(new Error("aborted")), {}),
    );
    uiCoreMocks.rpcRefusal.mockReturnValueOnce({
      reason: "CONCURRENT_MODIFICATION",
      reasonCode: ErrorReason.CONCURRENT_MODIFICATION,
    });
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();

    await saveLogin(wrapper);
    const store = useSettingsStore();
    expect(store.loginSettingsUnread).toBe(true);
    expect(store.error).toContain("reading the current ones failed");
    expect(wrapper.find('[data-test="login-settings-unread"]').exists()).toBe(
      true,
    );
    expect(sourceIds(wrapper)).toEqual([ACME]);

    // No change is decided on the stale settings.
    await expect(
      store.updateLoginSettings({
        defaultRoles: [],
        defaultGroups: [],
        requiredActions: [],
      }),
    ).rejects.toThrow();
    expect(realmMocks.updateLoginSettings).toHaveBeenCalledOnce();

    await wrapper.get('[data-test="reread-login"]').trigger("click");
    await flushPromises();
    expect(store.loginSettingsUnread).toBe(false);
    expect(store.loginSettings?.revision).toBe(5n);
    expect(sourceIds(wrapper)).toEqual([]);
    expect(wrapper.find('[data-test="login-settings-unread"]').exists()).toBe(
      false,
    );
  });

  // The form reads both kinds and the source list as saved, and an
  // unrelated save leaves the list as stored. Bug prevented: the form did
  // not show the admissions at all, and every save could replace them.
  it("reads the admissions and keeps the source list on an unrelated save", async () => {
    realmMocks.getLoginSettings.mockResolvedValueOnce({
      response: loginSettings({
        allowPersonalProfiles: true,
        allowForeignCorporateProfiles: true,
        admittedSourceOrganizations: [
          { organization: org(ACME), name: "Acme" },
        ],
        revision: 2n,
      }),
    });
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();
    expect(sourceIds(wrapper)).toEqual([ACME]);
    expect(wrapper.get('[data-test="federation-indicator"]').text()).toBe("On");

    const sent = await saveLogin(wrapper);
    expect(sent).toMatchObject({
      allowPersonalProfiles: true,
      allowForeignCorporateProfiles: true,
      expectedRevision: 2n,
    });
    expect(sent.admittedSourceOrganizations).toBeUndefined();
  });

  // Settings waiting for comparison after a recovery: an ordinary save sends
  // no confirmation and leaves them waiting; only the comparison's explicit
  // confirmation sends one, with the settings as edited. Bug prevented: a
  // normal save confirming a recovered site and opening incoming entry.
  it("confirms a waiting comparison only on the explicit confirmation", async () => {
    const waiting = loginSettings({
      allowPersonalProfiles: true,
      revision: 1n,
      comparison: {
        reason: AdmissionComparisonReason.RECOVERED,
        entries: [
          {
            mount: "https://login.sid.example.com/i/0123456789abcdef",
            accepted: {
              revision: 2n,
              allowPersonalProfiles: true,
              allowForeignCorporateProfiles: false,
              admittedSourceOrganizations: [],
            },
          },
        ],
      },
    });
    realmMocks.getLoginSettings.mockResolvedValueOnce({ response: waiting });
    realmMocks.updateLoginSettings
      .mockReturnValueOnce(
        sentCall(
          Promise.resolve({ response: { ...waiting, revision: 1n } }),
          {},
        ),
      )
      .mockReturnValueOnce(
        sentCall(
          Promise.resolve({
            response: loginSettings({
              allowPersonalProfiles: true,
              revision: 2n,
            }),
          }),
          {},
        ),
      );
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();
    const comparison = wrapper.findComponent(AdmissionComparison);
    expect(comparison.exists()).toBe(true);

    const saved = await saveLogin(wrapper);
    expect(saved.confirmComparison).toBe(false);
    expect(wrapper.findComponent(AdmissionComparison).exists()).toBe(true);

    wrapper.findComponent(AdmissionComparison).vm.$emit("confirm");
    await flushPromises();
    const confirmed = realmMocks.updateLoginSettings.mock.lastCall?.[0];
    expect(confirmed).toMatchObject({
      confirmComparison: true,
      allowPersonalProfiles: true,
      expectedRevision: 1n,
    });
    expect(wrapper.findComponent(AdmissionComparison).exists()).toBe(false);
  });

  // Each of the four combinations is sent as chosen: one kind never turns
  // the other on or off.
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])(
    "saves Personal %s and foreign Corporate %s as chosen",
    async (personal, corporate) => {
      const wrapper = mountPage(undefined, { section: "login" });
      await flushPromises();
      await emitValue(wrapper, "allow-personal", personal);
      await emitValue(wrapper, "allow-foreign-corporate", corporate);

      const sent = await saveLogin(wrapper);
      expect(sent.allowPersonalProfiles).toBe(personal);
      expect(sent.allowForeignCorporateProfiles).toBe(corporate);
    },
  );

  // A changed list is sent whole, by organization ID, with its local names;
  // removing every organization sends an empty list, which admits none.
  it("sends a changed source list whole, and an emptied one as empty", async () => {
    realmMocks.getLoginSettings.mockResolvedValueOnce({
      response: loginSettings({
        allowForeignCorporateProfiles: true,
        admittedSourceOrganizations: [
          { organization: org(ACME), name: "Acme" },
        ],
        revision: 3n,
      }),
    });
    // The server answers each change with the list it now holds.
    const answer = (
      request: {
        admittedSourceOrganizations?: { organizations: unknown[] };
      },
      revision: bigint,
    ) =>
      Promise.resolve({
        response: loginSettings({
          allowForeignCorporateProfiles: true,
          admittedSourceOrganizations:
            request.admittedSourceOrganizations?.organizations ?? [],
          revision,
        }),
      });
    realmMocks.updateLoginSettings
      .mockImplementationOnce((request) => answer(request, 4n))
      .mockImplementationOnce((request) => answer(request, 5n));
    const wrapper = mountPage(undefined, { section: "login" });
    await flushPromises();

    await emitValue(wrapper, "new-source-id", GLOBEX);
    await emitValue(wrapper, "new-source-name", "Globex");
    await wrapper.get('[data-test="add-source"]').trigger("click");
    let sent = await saveLogin(wrapper);
    expect(
      sent.admittedSourceOrganizations?.organizations.map(
        (s: { organization: { value: Uint8Array }; name?: string }) => [
          formatUuid(s.organization.value),
          s.name,
        ],
      ),
    ).toEqual([
      [ACME, "Acme"],
      [GLOBEX, "Globex"],
    ]);
    await flushPromises();
    expect(sourceIds(wrapper)).toEqual([ACME, GLOBEX]);

    for (const button of wrapper.findAll('[data-test="remove-source"]')) {
      await button.trigger("click");
    }
    sent = await saveLogin(wrapper);
    expect(sent.admittedSourceOrganizations).toEqual({ organizations: [] });
    expect(sent.expectedRevision).toBe(4n);
  });

  it("store.updatePasswordPolicy calls security client", async () => {
    const policy = {
      rules: [
        { type: PasswordPolicyRuleType.MIN_LENGTH, value: 12, pattern: "" },
      ],
    };
    securityMocks.updatePasswordPolicy.mockResolvedValue({ response: policy });
    mountPage();
    await flushPromises();
    const store = useSettingsStore();

    await store.updatePasswordPolicy(policy);
    expect(securityMocks.updatePasswordPolicy).toHaveBeenCalledOnce();
    expect(store.passwordPolicy).toEqual(policy);
  });

  it("populates brute force config from security client", async () => {
    mountPage();
    await flushPromises();
    const store = useSettingsStore();
    expect(store.bruteForceConfig).not.toBeNull();
    expect(store.bruteForceConfig?.maxLoginFailures).toBe(5);
  });

  // Regression: SettingsPage.vue:628 crashes on store.passwordPolicy.rules.length
  // when API returns passwordPolicy without rules field (rules=undefined).
  it("does not crash when passwordPolicy has no rules field", async () => {
    securityMocks.getPasswordPolicy.mockResolvedValue({
      // rules intentionally missing: triggers the bug
      response: {},
    });
    const wrapper = mountPage();
    await flushPromises();
    // Should render without crash — "No password policy rules" or empty list
    expect(wrapper.text()).toContain("Settings");
  });
});
