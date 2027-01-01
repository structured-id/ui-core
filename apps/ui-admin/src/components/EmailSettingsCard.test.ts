import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import type { ComponentPublicInstance } from "vue";
import {
  EmailProvider,
  EmailSettings,
  EmailSettingsSource,
  SmtpAuthType,
  SmtpEncryptionType,
  XOAuth2ProviderType,
} from "@structured-id/proto/sid/v1/admin/settings";

const rpc = vi.hoisted(() => ({
  getEmailSettings: vi.fn(),
  updateEmailSettings: vi.fn(),
  sendTestEmail: vi.fn(),
}));
vi.mock("@structured-id/proto/sid/v1/admin/settings.client", () => ({
  RealmServiceClient: class {
    getEmailSettings = rpc.getEmailSettings;
    updateEmailSettings = rpc.updateEmailSettings;
    sendTestEmail = rpc.sendTestEmail;
  },
  FeatureServiceClient: class {},
}));
vi.mock("@structured-id/ui-core", () => ({
  getAccountTransport: () => ({}),
  refusalMessage: (e: unknown, fallback: string) =>
    e instanceof Error ? e.message : fallback,
}));
const notify = vi.hoisted(() => vi.fn());
vi.mock("quasar", () => ({ useQuasar: () => ({ notify }) }));

import EmailSettingsCard from "./EmailSettingsCard.vue";
import { useSettingsStore } from "#admin/stores/settings";
import { quasarStubs } from "#admin/test-utils/quasar-stubs";

const field = (name: string) => ({
  name,
  props: ["modelValue", "label", "options", "rules", "hint"],
  emits: ["update:modelValue"],
  template: "<div />",
});

const stubs = {
  ...quasarStubs,
  QForm: {
    name: "QForm",
    emits: ["submit"],
    template: "<form><slot /></form>",
  },
  QSkeleton: { template: "<i class='skeleton' />" },
  QInput: field("QInput"),
  QSelect: field("QSelect"),
  QBtn: {
    props: ["label", "disable", "loading"],
    template: "<button :disabled='disable'>{{ label }}</button>",
  },
};

/** The card over `settings`, as the installation answers them. */
async function mountCard(settings: Partial<EmailSettings>) {
  rpc.getEmailSettings.mockResolvedValue({
    response: EmailSettings.create(settings),
  });
  await useSettingsStore().fetchEmailSettings();
  const w = mount(EmailSettingsCard, { global: { stubs } });
  await flushPromises();
  return w;
}
type Card = Awaited<ReturnType<typeof mountCard>>;
type Field = VueWrapper<ComponentPublicInstance<Record<string, unknown>>>;

const input = (w: Card, id: string) =>
  w.findComponent(`[data-test="${id}"]`) as Field;
async function enter(w: Card, id: string, value: unknown) {
  input(w, id).vm.$emit("update:modelValue", value);
  await flushPromises();
}
const labels = (w: Card) =>
  [
    ...w.findAllComponents({ name: "QInput" }),
    ...w.findAllComponents({ name: "QSelect" }),
  ].map((f) => f.props("label") as string);

/** The sign-in of the chosen provider called `label`. */
async function chooseSignIn(w: Card, label: string) {
  const options = input(w, "email-sign-in").props("options") as {
    label: string;
  }[];
  const chosen = options.find((o) => o.label === label);
  expect(chosen, label).toBeDefined();
  await enter(w, "email-sign-in", chosen);
}

/** The settings the card sends when saved. */
async function saved(w: Card): Promise<EmailSettings> {
  rpc.updateEmailSettings.mockResolvedValue({
    response: EmailSettings.create(),
  });
  w.findComponent({ name: "QForm" }).vm.$emit("submit");
  await flushPromises();
  return rpc.updateEmailSettings.mock.lastCall![0];
}

/** Whether the form lets `value` be saved in the field `id`. */
const admits = (w: Card, id: string, value: string) =>
  (input(w, id).props("rules") as ((v: string) => true | string)[]).every(
    (rule) => rule(value) === true,
  );

const M365: Partial<EmailSettings> = {
  provider: EmailProvider.MICROSOFT365,
  source: EmailSettingsSource.STORED,
  authType: SmtpAuthType.XOAUTH2,
  xoauth2Provider: XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_M365,
  xoauth2TenantId: "tenant",
  xoauth2ClientId: "client",
  fromAddress: "noreply@sid.example.com",
};

describe("EmailSettingsCard", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.clearAllMocks();
  });

  // What is tested: Google mail is set up with an account and an app
  // password alone. Bug prevented: a server address sent for a known
  // provider, which the installation refuses.
  it("connects Google with an account and an app password", async () => {
    const w = await mountCard({ source: EmailSettingsSource.NONE });
    await enter(w, "email-provider", EmailProvider.GOOGLE);
    expect(labels(w)).not.toContain("Server");
    expect(labels(w)).not.toContain("Encryption");

    await enter(w, "email-username", "robot@sid.example.com");
    await enter(w, "email-password", "app-password");
    expect(await saved(w)).toMatchObject({
      provider: EmailProvider.GOOGLE,
      authType: SmtpAuthType.USERNAME_PASSWORD,
      username: "robot@sid.example.com",
      password: "app-password",
      smtpHost: "",
      smtpPort: 0,
      encryption: SmtpEncryptionType.UNSPECIFIED,
      fromAddress: "",
    });
  });

  // What is tested: each sign-in asks for what it uses and nothing else.
  it("asks only for what the sign-in uses", async () => {
    const w = await mountCard({ source: EmailSettingsSource.NONE });
    await enter(w, "email-provider", EmailProvider.GOOGLE);
    await chooseSignIn(w, "Service account");
    expect(labels(w)).toContain("Service account key (JSON)");
    expect(labels(w)).not.toContain("App password");
    expect(labels(w)).not.toContain("Client ID");

    await enter(w, "email-provider", EmailProvider.MICROSOFT365);
    expect(labels(w)).toEqual(
      expect.arrayContaining(["Tenant ID", "Client ID", "Client secret"]),
    );
    expect(labels(w)).not.toContain("Token endpoint (optional)");

    await enter(w, "email-provider", EmailProvider.CUSTOM);
    expect(labels(w)).toEqual(
      expect.arrayContaining(["Server", "Port", "Encryption", "From address"]),
    );
    await chooseSignIn(w, "None");
    expect(labels(w)).not.toContain("Username");
    expect(labels(w)).not.toContain("Password");
  });

  // What is tested: a save without a switch sends the stored settings as
  // read, and an empty credential keeps the stored one.
  it("saves the stored settings as read", async () => {
    const w = await mountCard(M365);
    expect(admits(w, "email-client-secret", "")).toBe(true);
    expect(await saved(w)).toMatchObject({
      ...M365,
      xoauth2ClientSecret: "",
    });
  });

  // What is tested: the settings in force come from the environment; a save
  // stores new ones, which hold no credential yet, so it must be entered.
  it("asks for the credentials when it replaces the environment's settings", async () => {
    const w = await mountCard({
      ...M365,
      source: EmailSettingsSource.ENVIRONMENT,
    });
    expect(w.find('[data-test="email-source"]').text()).toContain(
      "Saving here replaces them",
    );
    expect(admits(w, "email-client-secret", "")).toBe(false);
    expect(admits(w, "email-client-secret", "secret")).toBe(true);
  });

  // Another provider or sign-in is another account. Bug prevented: the
  // former one's tenant, client or typed secret sent for the new one as if
  // it had been given.
  it("clears the former account when the provider or sign-in changes", async () => {
    const w = await mountCard(M365);
    await enter(w, "email-client-secret", "typed-secret");
    await enter(w, "email-provider", EmailProvider.CUSTOM);
    expect(admits(w, "email-password", "")).toBe(false);
    await enter(w, "email-password", "typed-password");
    await chooseSignIn(w, "XOAUTH2 with Google tokens");
    expect(await saved(w)).toMatchObject({
      provider: EmailProvider.CUSTOM,
      smtpPort: 587,
      encryption: SmtpEncryptionType.STARTTLS,
      authType: SmtpAuthType.XOAUTH2,
      xoauth2Provider: XOAuth2ProviderType.XOAUTH2_PROVIDER_TYPE_GOOGLE,
      password: "",
      xoauth2TenantId: "",
      xoauth2ClientId: "",
      xoauth2ClientSecret: "",
    });
  });

  // What is tested: the test message needs settings in force, and a refusal
  // is shown in the installation's words.
  it("sends a test message only with settings in force", async () => {
    const none = await mountCard({ source: EmailSettingsSource.NONE });
    expect(
      none.find('[data-test="test-email"]').attributes("disabled"),
    ).toBeDefined();

    const w = await mountCard(M365);
    rpc.sendTestEmail.mockRejectedValueOnce(
      new Error("The provider refused the sign-in."),
    );
    await w.find('[data-test="test-email"]').trigger("click");
    await flushPromises();
    expect(notify).toHaveBeenCalledWith({
      type: "negative",
      message: "The provider refused the sign-in.",
    });
  });
});
